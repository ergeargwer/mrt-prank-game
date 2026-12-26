#!/usr/bin/env python3
"""Optimize an Ara 3D Gen passenger GLB for the MRT game (generic version
of tools/optimize-wife-model.py, which was hard-coded to the wife model).

Pipeline (rerunnable):
  1. Simplify to ~8-12k triangles (skinning preserved):
       npx --yes @gltf-transform/cli@4 simplify in.glb in-simplified.glb \
           --ratio <target/source> --error 0.005
  2. This script merges all primitives into <=5 draw calls:
       - opaque atlas (JPEG 1024): OPAQUE textured parts whose UVs stay in
         0..1, plus solid-colour parts (baseColorFactor baked into COLOR_0,
         UV -> white tile)
       - alpha atlas (PNG 512/1024): MASK parts (hair, some outfits) and
         BLEND parts (skin details / brows / lashes), two materials sharing
         one atlas
       - OPAQUE textured parts whose UVs tile outside 0..1 (separate garment
         pieces, shoe leather, backpacks): the texture is baked into the
         opaque atlas as a repeat tile (repeat = ceil(UV span), capped 16)
         and UVs are rescaled into it, so they merge into the opaque draw
         call instead of one draw call per image
     - BLEND/MASK parts with tiling UVs keep their own 256px texture
     Normal / roughness maps are dropped (not visible at passenger scale).
     Only the Idle animation clip is kept. JOINTS_0 / WEIGHTS_0 are
     quantized to ubyte; skin + Idle animation copied as-is.

Usage:
  python3 tools/optimize-ara-model.py <orig.glb> <simplified.glb> <out.glb> [name]

NOTE: glTF Transform's simplify interpolates JOINTS_0/WEIGHTS_0 as continuous
attributes, corrupting skinning. This script therefore re-transfers joints +
weights from the nearest vertex of the original model (per primitive).

Requires: numpy, Pillow, scipy. Source: Ara 3D Gen (MIT) / MakeHuman (CC0).
"""
import io
import json
import struct
import sys

import numpy as np
from PIL import Image

PAD = 4
# Atlas tile size by material name (fallback 256).
TILE_SIZE = {"Skin": 512, "Outfit": 512, "Hair": 256, "Skin details": 256,
             "Eyes": 256, "Eyebrows": 128, "Eyelashes": 128}


def load_glb(path):
    d = open(path, "rb").read()
    clen = struct.unpack("<I", d[12:16])[0]
    gltf = json.loads(d[20:20 + clen])
    off = 20 + clen
    blen = struct.unpack("<I", d[off:off + 4])[0]
    return gltf, d[off + 8:off + 8 + blen]


def accessor_array(gltf, buf, idx):
    a = gltf["accessors"][idx]
    bv = gltf["bufferViews"][a["bufferView"]]
    dt = {5126: "f4", 5123: "u2", 5125: "u4", 5121: "u1"}[a["componentType"]]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride")
    if stride and stride != np.dtype(dt).itemsize * n:
        raw = np.frombuffer(buf, dtype=np.uint8, offset=start)
        view = np.lib.stride_tricks.as_strided(
            raw, shape=(a["count"], n * np.dtype(dt).itemsize), strides=(stride, 1))
        return view.copy().view(dt).reshape(a["count"], n)
    return np.frombuffer(buf, dtype=dt, count=a["count"] * n, offset=start).reshape(-1, n).copy()


def accessor_raw(gltf, buf, idx):
    a = gltf["accessors"][idx]
    bv = gltf["bufferViews"][a["bufferView"]]
    size = {5126: 4, 5123: 2, 5125: 4, 5121: 1}[a["componentType"]]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
    start = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    return buf[start:start + a["count"] * n * size]


def image_bytes(gltf, buf, idx):
    bv = gltf["bufferViews"][gltf["images"][idx]["bufferView"]]
    start = bv.get("byteOffset", 0)
    return buf[start:start + bv["byteLength"]]


def pack_tiles(tiles, atlas_size):
    """Shelf-pack [(key, size)] largest first. Returns {key: (x, y, size)} or None."""
    placed = {}
    x = y = shelf_h = 0
    for key, s in sorted(tiles, key=lambda t: -t[1]):
        if x + s > atlas_size:
            y += shelf_h
            x = shelf_h = 0
        if y + s > atlas_size:
            return None
        placed[key] = (x, y, s)
        x += s
        shelf_h = max(shelf_h, s)
    return placed


def build_atlas(gltf, buf, placed, atlas_size, mode):
    bg = (0, 0, 0, 0) if mode == "RGBA" else (128, 128, 128)
    atlas = Image.new(mode, (atlas_size, atlas_size), bg)
    for key, (x, y, s) in placed.items():
        if key is None:  # white tile for solid-colour parts
            tile = Image.new(mode, (s, s), (255, 255, 255, 255) if mode == "RGBA" else (255, 255, 255))
        elif isinstance(key, tuple):  # ('rep', img, ru, rv, umin, vmin): repeat bake
            _, img, ru, rv = key[:4]
            src = Image.open(io.BytesIO(image_bytes(gltf, buf, img))).convert(mode)
            cell = src.resize((max(1, s // ru), max(1, s // rv)), Image.LANCZOS)
            tile = Image.new(mode, (s, s))
            for j in range(rv):
                for i in range(ru):
                    tile.paste(cell, (i * cell.width, j * cell.height))
        else:
            tile = Image.open(io.BytesIO(image_bytes(gltf, buf, key))).convert(mode)
            tile = tile.resize((s, s), Image.LANCZOS)
        atlas.paste(tile, (x, y))
    return atlas


def remap_uv(uv, tile, atlas_size):
    x, y, s = tile
    u = np.clip(uv[:, 0], 0.0, 1.0)
    v = np.clip(uv[:, 1], 0.0, 1.0)
    out = np.empty_like(uv)
    out[:, 0] = (x + PAD + u * (s - 2 * PAD)) / atlas_size
    out[:, 1] = (y + PAD + v * (s - 2 * PAD)) / atlas_size
    return out


def remap_uv_rep(uv, tile, atlas_size, key):
    """Map tiling UVs into a repeat-baked atlas tile (see build_atlas)."""
    _, _img, ru, rv, umin, vmin = key
    x, y, s = tile
    u = np.clip((uv[:, 0] - umin) / ru, 0.0, 1.0)
    v = np.clip((uv[:, 1] - vmin) / rv, 0.0, 1.0)
    out = np.empty_like(uv)
    out[:, 0] = (x + PAD + u * (s - 2 * PAD)) / atlas_size
    out[:, 1] = (y + PAD + v * (s - 2 * PAD)) / atlas_size
    return out


def main():
    orig_path, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    name = sys.argv[4] if len(sys.argv) > 4 else "ara-passenger"
    gltf, buf = load_glb(src)
    orig, orig_buf = load_glb(orig_path)
    prims = gltf["meshes"][0]["primitives"]
    oprims = orig["meshes"][0]["primitives"]
    assert len(prims) == len(oprims), "simplify changed primitive count"

    # Classify each primitive: group = opaque | blend | mask | own:<img>
    # tile key = source image index, or None for the white tile.
    # UV tiling is judged on the ORIGINAL model's indexed vertex subset
    # (all primitives share one vertex buffer there).
    ouv_all = accessor_array(orig, orig_buf, oprims[0]["attributes"]["TEXCOORD_0"]).astype(np.float32)
    # Pre-pass: per-image UV span for OPAQUE tiling parts (repeat bake).
    rep_info = {}
    prim_info = []
    for prim_idx, prim in enumerate(prims):
        mat = gltf["materials"][prim["material"]]
        alpha = mat.get("alphaMode", "OPAQUE")
        tex = mat.get("pbrMetallicRoughness", {}).get("baseColorTexture", {}).get("index")
        img = gltf["textures"][tex]["source"] if tex is not None else None
        tiling = False
        if img is not None:
            oidx = np.unique(accessor_array(orig, orig_buf, oprims[prim_idx]["indices"]).ravel())
            uv = ouv_all[oidx]
            tiling = bool(uv.min() < -0.01 or uv.max() > 1.01)
            if tiling and alpha == "OPAQUE":
                lo, hi = uv.min(axis=0), uv.max(axis=0)
                cur = rep_info.get(img)
                if cur is None:
                    rep_info[img] = [float(lo[0]), float(lo[1]), float(hi[0]), float(hi[1])]
                else:
                    cur[0] = min(cur[0], float(lo[0])); cur[1] = min(cur[1], float(lo[1]))
                    cur[2] = max(cur[2], float(hi[0])); cur[3] = max(cur[3], float(hi[1]))
        prim_info.append((alpha, img, tiling))
    classified = []
    for alpha, img, tiling in prim_info:
        group = {"OPAQUE": "opaque", "BLEND": "blend", "MASK": "mask"}[alpha]
        if img is None:
            classified.append((group, None))
        elif not tiling:
            classified.append((group, img))
        elif alpha == "OPAQUE":
            umin, vmin, umax, vmax = rep_info[img]
            ru = int(min(16, max(1, np.ceil(umax - umin))))
            rv = int(min(16, max(1, np.ceil(vmax - vmin))))
            classified.append((group, ("rep", img, ru, rv, umin, vmin)))
        else:
            classified.append((f"own:{img}:{alpha}", None))

    # Atlas tiles per atlas (opaque atlas; alpha atlas shared by blend+mask).
    def tiles_for(groups):
        tiles = {}
        for (group, img), prim in zip(classified, prims):
            if group not in groups:
                continue
            if img is None:
                tiles[None] = 64
            elif img not in tiles:
                if isinstance(img, tuple):  # repeat-baked garment/prop texture
                    tiles[img] = 256
                else:
                    mat_name = gltf["materials"][prim["material"]].get("name", "")
                    tiles[img] = TILE_SIZE.get(mat_name, 256)
        return list(tiles.items())

    opaque_tiles = tiles_for({"opaque"})
    alpha_tiles = tiles_for({"blend", "mask"})
    opaque_placed = pack_tiles(opaque_tiles, 1024)
    for shrink in (192, 128, 96):  # shrink repeat tiles until the atlas fits
        if opaque_placed:
            break
        opaque_tiles = [(k, shrink if isinstance(k, tuple) else s) for k, s in opaque_tiles]
        opaque_placed = pack_tiles(opaque_tiles, 1024)
    assert opaque_placed, "opaque atlas overflow"
    alpha_size = 512
    alpha_placed = pack_tiles(alpha_tiles, alpha_size)
    if alpha_placed is None:
        alpha_size = 1024
        alpha_placed = pack_tiles(alpha_tiles, alpha_size)
    assert alpha_placed, "alpha atlas overflow"

    def encode(img, fmt, **kw):
        b = io.BytesIO()
        img.save(b, fmt, **kw)
        return b.getvalue()

    images = []  # (name, mime, bytes)
    image_index = {}
    if opaque_tiles:
        atlas = build_atlas(gltf, buf, opaque_placed, 1024, "RGB")
        image_index["opaque"] = len(images)
        images.append(("opaque-atlas.jpg", "image/jpeg", encode(atlas, "JPEG", quality=84)))
    if alpha_tiles:
        atlas = build_atlas(gltf, buf, alpha_placed, alpha_size, "RGBA")
        image_index["alpha"] = len(images)
        images.append(("alpha-atlas.png", "image/png", encode(atlas, "PNG", optimize=True)))
    own_groups = sorted({g for g, _ in classified if g.startswith("own:")})
    for group in own_groups:
        img = int(group.split(":")[1])
        alpha = group.split(":")[2]
        if alpha == "OPAQUE":
            tex_img = Image.open(io.BytesIO(image_bytes(gltf, buf, img))).convert("RGB")
            tex_img = tex_img.resize((256, 256), Image.LANCZOS)
            image_index[group] = len(images)
            images.append((f"own-{img}.jpg", "image/jpeg", encode(tex_img, "JPEG", quality=84)))
        else:
            tex_img = Image.open(io.BytesIO(image_bytes(gltf, buf, img))).convert("RGBA")
            tex_img = tex_img.resize((256, 256), Image.LANCZOS)
            image_index[group] = len(images)
            images.append((f"own-{img}.png", "image/png", encode(tex_img, "PNG", optimize=True)))

    # Merge primitives by group.
    from scipy.spatial import cKDTree
    groups = {}
    for prim_idx, prim in enumerate(prims):
        group, tile_key = classified[prim_idx]
        mat = gltf["materials"][prim["material"]]
        factor = mat.get("pbrMetallicRoughness", {}).get("baseColorFactor", [1, 1, 1, 1])
        pos = accessor_array(gltf, buf, prim["attributes"]["POSITION"]).astype(np.float32)
        nor = accessor_array(gltf, buf, prim["attributes"]["NORMAL"]).astype(np.float32)
        nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-6)
        uv = accessor_array(gltf, buf, prim["attributes"]["TEXCOORD_0"]).astype(np.float32)
        # Re-transfer skinning from nearest original vertex (simplify corrupts it).
        oprim = oprims[prim_idx]
        opos_all = accessor_array(orig, orig_buf, oprim["attributes"]["POSITION"]).astype(np.float32)
        oidx = np.unique(accessor_array(orig, orig_buf, oprim["indices"]).ravel())
        ojoints = accessor_array(orig, orig_buf, oprim["attributes"]["JOINTS_0"])[oidx].astype(np.uint8)
        oweights = accessor_array(orig, orig_buf, oprim["attributes"]["WEIGHTS_0"])[oidx].astype(np.float32)
        _dist, nearest = cKDTree(opos_all[oidx]).query(pos)
        joints = ojoints[nearest]
        weights = oweights[nearest]
        weights /= np.maximum(weights.sum(axis=1, keepdims=True), 1e-6)
        # Largest-remainder quantization so weights sum to exactly 255.
        scaled = weights * 255
        weights_u8 = np.floor(scaled).astype(np.int32)
        remainder = 255 - weights_u8.sum(axis=1)
        order = np.argsort(-(scaled - weights_u8), axis=1)
        for row in range(len(weights_u8)):
            for k in range(int(remainder[row])):
                weights_u8[row, order[row, k % 4]] += 1
        weights_u8 = weights_u8.astype(np.uint8)
        joints = np.where(weights_u8 == 0, 0, joints).astype(np.uint8)
        idx = accessor_array(gltf, buf, prim["indices"]).ravel().astype(np.uint32)
        if group == "opaque" and isinstance(tile_key, tuple):
            uv = remap_uv_rep(uv, opaque_placed[tile_key], 1024, tile_key)
        elif group == "opaque":
            uv = remap_uv(uv, opaque_placed[tile_key], 1024)
        elif group in ("blend", "mask"):
            uv = remap_uv(uv, alpha_placed[tile_key], alpha_size)
        color = np.tile((np.array(factor) * 255).round().astype(np.uint8), (len(pos), 1))
        g = groups.setdefault(group, {"pos": [], "nor": [], "uv": [], "joints": [],
                                      "weights": [], "color": [], "idx": [], "verts": 0})
        g["idx"].append(idx + g["verts"])
        g["verts"] += len(pos)
        for key, arr in [("pos", pos), ("nor", nor), ("uv", uv), ("joints", joints),
                         ("weights", weights_u8), ("color", color)]:
            g[key].append(arr)

    # Assemble output buffer.
    out_buf = bytearray()
    buffer_views = []
    accessors = []

    def add_view(data, target=None):
        while len(out_buf) % 4:
            out_buf.append(0)
        view = {"buffer": 0, "byteOffset": len(out_buf), "byteLength": len(data)}
        if target:
            view["target"] = target
        out_buf.extend(data)
        buffer_views.append(view)
        return len(buffer_views) - 1

    def add_accessor(data, comp_type, acc_type, normalized=False, minmax=None):
        view = add_view(data, 34962 if acc_type != "SCALAR" else 34963)
        acc = {"bufferView": view, "componentType": comp_type,
               "count": len(data) // (np.dtype({5126: "f4", 5125: "u4", 5121: "u1"}[comp_type]).itemsize *
                                      {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[acc_type]),
               "type": acc_type}
        if normalized:
            acc["normalized"] = True
        if minmax is not None:
            acc["min"], acc["max"] = minmax
        accessors.append(acc)
        return len(accessors) - 1

    # Keep only the Idle clip (standing pose); other clips dropped for size.
    animations_src = gltf.get("animations", [])
    idle = [a for a in animations_src if a.get("name") == "Idle"] or animations_src[:1]

    copied = {}
    needed = [gltf["skins"][0]["inverseBindMatrices"]]
    for anim in idle:
        for sampler in anim["samplers"]:
            needed += [sampler["input"], sampler["output"]]
    for acc_idx in dict.fromkeys(needed):
        a = gltf["accessors"][acc_idx]
        raw = accessor_raw(gltf, buf, acc_idx)
        view = add_view(raw)
        acc = {"bufferView": view, "componentType": a["componentType"],
               "count": a["count"], "type": a["type"]}
        for k in ("min", "max"):
            if k in a:
                acc[k] = a[k]
        accessors.append(acc)
        copied[acc_idx] = len(accessors) - 1

    def material_for(group):
        if group == "opaque":
            return {"name": "AraOpaque", "pbrMetallicRoughness": {
                "baseColorTexture": {"index": image_index["opaque"]},
                "metallicFactor": 0, "roughnessFactor": 0.72}, "doubleSided": True}
        if group == "blend":
            return {"name": "AraBlend", "pbrMetallicRoughness": {
                "baseColorTexture": {"index": image_index["alpha"]},
                "metallicFactor": 0, "roughnessFactor": 0.6},
                "alphaMode": "BLEND", "doubleSided": True}
        if group == "mask":
            return {"name": "AraMask", "pbrMetallicRoughness": {
                "baseColorTexture": {"index": image_index["alpha"]},
                "metallicFactor": 0, "roughnessFactor": 0.65},
                "alphaMode": "MASK", "alphaCutoff": 0.5, "doubleSided": True}
        alpha = group.split(":")[2]
        mat = {"name": f"AraOwn{group.split(':')[1]}", "pbrMetallicRoughness": {
            "baseColorTexture": {"index": image_index[group]},
            "metallicFactor": 0, "roughnessFactor": 0.6}, "doubleSided": True}
        if alpha != "OPAQUE":
            mat["alphaMode"] = alpha
            if alpha == "MASK":
                mat["alphaCutoff"] = 0.5
        return mat

    group_order = [g for g in ["opaque", "blend", "mask"] if g in groups] + own_groups
    materials = [material_for(g) for g in group_order]
    group_material = {g: i for i, g in enumerate(group_order)}

    primitives = []
    total_tris = 0
    bbox_min = np.array([np.inf] * 3)
    bbox_max = np.array([-np.inf] * 3)
    for group in group_order:
        g = groups[group]
        pos = np.concatenate(g["pos"])
        idx = np.concatenate(g["idx"])
        total_tris += len(idx) // 3
        bbox_min = np.minimum(bbox_min, pos.min(axis=0))
        bbox_max = np.maximum(bbox_max, pos.max(axis=0))
        attrs = {
            "POSITION": add_accessor(pos.tobytes(), 5126, "VEC3",
                                     minmax=(pos.min(axis=0).tolist(), pos.max(axis=0).tolist())),
            "NORMAL": add_accessor(np.concatenate(g["nor"]).tobytes(), 5126, "VEC3"),
            "TEXCOORD_0": add_accessor(np.concatenate(g["uv"]).astype(np.float32).tobytes(), 5126, "VEC2"),
            "JOINTS_0": add_accessor(np.concatenate(g["joints"]).tobytes(), 5121, "VEC4"),
            "WEIGHTS_0": add_accessor(np.concatenate(g["weights"]).tobytes(), 5121, "VEC4", normalized=True),
            "COLOR_0": add_accessor(np.concatenate(g["color"]).tobytes(), 5121, "VEC4", normalized=True),
        }
        primitives.append({"attributes": attrs,
                           "indices": add_accessor(idx.tobytes(), 5125, "SCALAR"),
                           "material": group_material[group]})

    image_views = [add_view(data) for _name, _mime, data in images]
    animations = []
    for anim in idle:
        animations.append({
            "name": anim.get("name", "Idle"),
            "channels": anim["channels"],
            "samplers": [{"input": copied[s["input"]], "output": copied[s["output"]],
                          "interpolation": s.get("interpolation", "LINEAR")}
                         for s in anim["samplers"]],
        })
    skin = dict(gltf["skins"][0])
    skin["inverseBindMatrices"] = copied[skin["inverseBindMatrices"]]

    out = {
        "asset": {"version": "2.0", "generator": "mrt-prank-game tools/optimize-ara-model.py"},
        "scene": 0,
        "scenes": gltf["scenes"],
        "nodes": gltf["nodes"],
        "meshes": [{"name": name, "primitives": primitives}],
        "materials": materials,
        "textures": [{"sampler": 0, "source": i} for i in range(len(images))],
        "images": [{"name": n, "mimeType": mime, "bufferView": image_views[i]}
                   for i, (n, mime, _d) in enumerate(images)],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "skins": [skin],
        "animations": animations,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(out_buf)}],
    }
    json_bytes = json.dumps(out, separators=(",", ":")).encode()
    json_bytes += b" " * ((4 - len(json_bytes) % 4) % 4)
    bin_bytes = bytes(out_buf)
    bin_bytes += b"\x00" * ((4 - len(bin_bytes) % 4) % 4)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_bytes), 0x004E4942))
        f.write(bin_bytes)
    print(f"{dst}: {total/1024:.0f} KB, {total_tris} tris, {len(primitives)} primitives, "
          f"{len(images)} textures ({[len(d)//1024 for _n, _m, d in images]} KB), "
          f"height {bbox_max[1]-bbox_min[1]:.2f}m, groups {group_order}")


if __name__ == "__main__":
    main()
