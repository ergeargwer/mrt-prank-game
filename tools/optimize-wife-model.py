#!/usr/bin/env python3
"""Optimize the Ara-generated wife passenger model for the MRT game.

Pipeline (rerunnable):
  1. Simplify 50,438 -> ~11.7k triangles (skinning preserved):
       npx --yes @gltf-transform/cli@4 simplify wife.glb wife-simplified.glb \
           --ratio 0.20 --error 0.005
  2. This script merges the 22 materials / 22 primitives into 5 draw calls:
       - opaque atlas (JPEG 1024): skin, eyes, outfit, hat, handbag + all
         solid-colour parts (baseColorFactor baked into COLOR_0, UV -> white tile)
       - alpha atlas (PNG 512): hair (MASK) + skin details / brows / lashes /
         lenses (BLEND)
       - jacket and sneaker leather keep their own resized 256px textures
         because their UVs tile outside 0..1 (atlas fract() would seam)
     Normal / roughness maps are dropped (not visible at passenger scale).
     JOINTS_0 / WEIGHTS_0 are quantized to ubyte; animation + skin copied as-is.

Usage:
  python3 tools/optimize-wife-model.py <wife.glb> <wife-simplified.glb> public/models/wife.glb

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

# primitive index -> (group, atlas tile name or None for white tile / keep UV)
PRIM_MAP = {
    0: ("opaque", "skin"),
    1: ("blend", "details"),
    2: ("opaque", "eyes"),
    3: ("blend", "brows"),
    4: ("blend", "lashes"),
    5: ("opaque", "outfit"),
    6: ("jacket", None),
    7: ("opaque", "white"),
    8: ("opaque", "white"),
    9: ("opaque", "white"),
    10: ("opaque", "white"),
    11: ("opaque", "white"),
    12: ("blend", "white"),
    13: ("sneaker", None),
    14: ("opaque", "white"),
    15: ("opaque", "white"),
    16: ("opaque", "white"),
    17: ("sneaker", None),
    18: ("mask", "hair"),
    19: ("opaque", "hat"),
    20: ("opaque", "handbag"),
    21: ("opaque", "white"),
}

# tile name -> (image index in source glb, x, y, size) on its atlas
OPAQUE_TILES = {
    "skin": (0, 0, 0, 512),
    "hat": (13, 512, 0, 512),
    "outfit": (6, 0, 512, 256),
    "handbag": (15, 256, 512, 256),
    "eyes": (3, 512, 512, 256),
    "white": (None, 768, 512, 64),
}
ALPHA_TILES = {
    "hair": (12, 0, 0, 256),
    "details": (2, 256, 0, 256),
    "brows": (4, 0, 256, 128),
    "lashes": (5, 128, 256, 128),
    "white": (None, 256, 256, 64),
}
PAD = 4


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


def build_atlas(gltf, buf, tiles, size, mode, bg):
    atlas = Image.new(mode, (size, size), bg)
    for _name, (img_idx, x, y, s) in tiles.items():
        if img_idx is None:
            tile = Image.new(mode, (s, s), (255, 255, 255, 255) if mode == "RGBA" else (255, 255, 255))
        else:
            tile = Image.open(io.BytesIO(image_bytes(gltf, buf, img_idx))).convert(mode)
            tile = tile.resize((s, s), Image.LANCZOS)
        atlas.paste(tile, (x, y))
    return atlas


def remap_uv(uv, tile, atlas_size):
    _img, x, y, s = tile
    u = np.clip(uv[:, 0], 0.0, 1.0)
    v = np.clip(uv[:, 1], 0.0, 1.0)
    out = np.empty_like(uv)
    out[:, 0] = (x + PAD + u * (s - 2 * PAD)) / atlas_size
    out[:, 1] = (y + PAD + v * (s - 2 * PAD)) / atlas_size
    return out


def main():
    orig_path, src, dst = sys.argv[1], sys.argv[2], sys.argv[3]
    gltf, buf = load_glb(src)
    orig, orig_buf = load_glb(orig_path)

    opaque_atlas = build_atlas(gltf, buf, OPAQUE_TILES, 1024, "RGB", (128, 128, 128))
    alpha_atlas = build_atlas(gltf, buf, ALPHA_TILES, 512, "RGBA", (0, 0, 0, 0))
    jacket = Image.open(io.BytesIO(image_bytes(gltf, buf, 8))).convert("RGB").resize((256, 256), Image.LANCZOS)
    sneaker = Image.open(io.BytesIO(image_bytes(gltf, buf, 10))).convert("RGB").resize((256, 256), Image.LANCZOS)

    def encode(img, fmt, **kw):
        b = io.BytesIO()
        img.save(b, fmt, **kw)
        return b.getvalue()

    images = [
        ("opaque-atlas.jpg", "image/jpeg", encode(opaque_atlas, "JPEG", quality=84)),
        ("alpha-atlas.png", "image/png", encode(alpha_atlas, "PNG", optimize=True)),
        ("jacket.jpg", "image/jpeg", encode(jacket, "JPEG", quality=84)),
        ("sneaker.jpg", "image/jpeg", encode(sneaker, "JPEG", quality=84)),
    ]

    # Merge primitives by group.
    groups = {}
    for prim_idx, prim in enumerate(gltf["meshes"][0]["primitives"]):
        group, tile_name = PRIM_MAP[prim_idx]
        mat = gltf["materials"][prim["material"]]
        factor = mat.get("pbrMetallicRoughness", {}).get("baseColorFactor", [1, 1, 1, 1])
        pos = accessor_array(gltf, buf, prim["attributes"]["POSITION"]).astype(np.float32)
        nor = accessor_array(gltf, buf, prim["attributes"]["NORMAL"]).astype(np.float32)
        nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-6)
        uv = accessor_array(gltf, buf, prim["attributes"]["TEXCOORD_0"]).astype(np.float32)
        # Re-transfer skinning from nearest original vertex (simplify corrupts it).
        from scipy.spatial import cKDTree
        oprim = orig["meshes"][0]["primitives"][prim_idx]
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
        if group == "opaque":
            uv = remap_uv(uv, OPAQUE_TILES[tile_name], 1024)
        elif group in ("blend", "mask"):
            uv = remap_uv(uv, ALPHA_TILES[tile_name], 512)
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

    # Copy skin inverse-bind matrices + animation sampler accessors verbatim.
    copied = {}
    needed = [gltf["skins"][0]["inverseBindMatrices"]]
    for anim in gltf["animations"]:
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

    materials = [
        {"name": "WifeOpaque", "pbrMetallicRoughness": {"baseColorTexture": {"index": 0},
         "metallicFactor": 0, "roughnessFactor": 0.72}, "doubleSided": True},
        {"name": "WifeBlend", "pbrMetallicRoughness": {"baseColorTexture": {"index": 1},
         "metallicFactor": 0, "roughnessFactor": 0.6}, "alphaMode": "BLEND", "doubleSided": True},
        {"name": "WifeHair", "pbrMetallicRoughness": {"baseColorTexture": {"index": 1},
         "metallicFactor": 0, "roughnessFactor": 0.65}, "alphaMode": "MASK",
         "alphaCutoff": 0.5, "doubleSided": True},
        {"name": "WifeJacket", "pbrMetallicRoughness": {"baseColorTexture": {"index": 2},
         "metallicFactor": 0, "roughnessFactor": 0.61}, "doubleSided": True},
        {"name": "WifeSneaker", "pbrMetallicRoughness": {"baseColorTexture": {"index": 3},
         "metallicFactor": 0, "roughnessFactor": 0.5}, "doubleSided": True},
    ]
    group_material = {"opaque": 0, "blend": 1, "mask": 2, "jacket": 3, "sneaker": 4}

    primitives = []
    total_tris = 0
    for group in ["opaque", "blend", "mask", "jacket", "sneaker"]:
        g = groups[group]
        pos = np.concatenate(g["pos"])
        idx = np.concatenate(g["idx"])
        total_tris += len(idx) // 3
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
    for anim in gltf["animations"]:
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
        "asset": {"version": "2.0", "generator": "mrt-prank-game tools/optimize-wife-model.py"},
        "scene": 0,
        "scenes": gltf["scenes"],
        "nodes": gltf["nodes"],
        "meshes": [{"name": "wife", "primitives": primitives}],
        "materials": materials,
        "textures": [{"sampler": 0, "source": i} for i in range(len(images))],
        "images": [{"name": name, "mimeType": mime, "bufferView": image_views[i]}
                   for i, (name, mime, _d) in enumerate(images)],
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
          f"{len(images)} textures ({[len(d)//1024 for _n, _m, d in images]} KB)")


if __name__ == "__main__":
    main()
