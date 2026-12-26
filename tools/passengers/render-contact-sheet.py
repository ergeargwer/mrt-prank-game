#!/usr/bin/env python3
"""Software-render the Ara roster contact sheet (no GPU/browser needed).

Reads *uncompressed* GLBs (the pre-meshopt optimized outputs; meshopt files in
public/models/ can be decoded first with:
  npx @gltf-transform/cli@4 copy in.glb out.glb   # warns: decoded meshopt
but KHR_mesh_quantization accessors are not handled here).
Applies the Idle clip at t=0.4s via CPU skinning, orthographic front view,
per-triangle texture-centroid sampling + lambert shading, painter sort.

Usage:
  python3 tools/passengers/render-contact-sheet.py <models_dir> <out.png>
  # models_dir must contain passenger-XX.glb for the 20 new spawns plus
  # passenger-a/b/c.glb and wife.glb (any mix of dirs: pass several dirs
  # separated by ':'; first match wins)
"""
import io
import json
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROSTER = [
    (0, 'passenger-00', '高中男'), (1, 'passenger-01', '高中女·坐'),
    (2, 'passenger-02', '年長男·坐'), (3, 'passenger-03', '中年女·坐'),
    (4, 'passenger-b', '通勤男'), (5, 'passenger-05', '上班族男'),
    (6, 'wife', '采吟'), (7, 'passenger-07', '上班女'),
    (8, 'passenger-08', '運動男'), (9, 'passenger-a', '上班族女'),
    (10, 'passenger-10', '年長女·坐'), (11, 'passenger-c', '年長女'),
    (12, 'passenger-12', '大學生男'), (13, 'passenger-13', '大學生女'),
    (14, 'passenger-14', '退休男·坐'), (15, 'passenger-15', '上班族女2'),
    (16, 'passenger-16', '技師男'), (17, 'passenger-17', '中年上班女·坐'),
    (18, 'passenger-18', '籃球青年'), (19, 'passenger-19', '休閒女'),
    (20, 'passenger-20', '中年休閒男'), (21, 'passenger-21', '高中女2'),
    (22, 'passenger-22', '年長男2'), (23, 'passenger-23', '運動女'),
]
DT = {5126: 'f4', 5123: 'u2', 5125: 'u4', 5121: 'u1', 5122: 'i2', 5120: 'i1'}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load_glb(path):
    d = open(path, 'rb').read()
    clen = struct.unpack('<I', d[12:16])[0]
    gltf = json.loads(d[20:20 + clen])
    off = 20 + clen
    blen = struct.unpack('<I', d[off:off + 4])[0]
    return gltf, d[off + 8:off + 8 + blen]


def acc(gltf, buf, idx):
    a = gltf['accessors'][idx]
    bv = gltf['bufferViews'][a['bufferView']]
    dt, n = DT[a['componentType']], NC[a['type']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    arr = np.frombuffer(buf, dtype=dt, count=a['count'] * n,
                        offset=start).reshape(-1, n).copy()
    if a.get('normalized'):
        arr = arr.astype(np.float32) / np.iinfo(dt).max
    return arr


def quat_mat(q):
    x, y, z, w = q / np.linalg.norm(q)
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def slerp(q0, q1, t):
    d = np.dot(q0, q1)
    if d < 0:
        q1, d = -q1, -d
    if d > 0.9995:
        q = q0 + t * (q1 - q0)
        return q / np.linalg.norm(q)
    th = np.arccos(np.clip(d, -1, 1))
    return (np.sin((1 - t) * th) * q0 + np.sin(t * th) * q1) / np.sin(th)


def pose_matrices(gltf, buf, t=0.4):
    """Global node matrices with the Idle clip applied at time t."""
    local = {}
    for i, node in enumerate(gltf['nodes']):
        m = np.eye(4)
        if 'matrix' in node:
            m = np.array(node['matrix']).reshape(4, 4).T
        else:
            if 'rotation' in node:
                m[:3, :3] = quat_mat(np.array(node['rotation'], float))
            if 'scale' in node:
                m[:3, :3] = m[:3, :3] @ np.diag(node['scale'])
            if 'translation' in node:
                m[:3, 3] = node['translation']
        local[i] = m
    anim = next(a for a in gltf['animations'] if a['name'] == 'Idle')
    for ch in anim['channels']:
        s = anim['samplers'][ch['sampler']]
        times = acc(gltf, buf, s['input']).ravel()
        vals = acc(gltf, buf, s['output']).astype(float)
        k = int(np.clip(np.searchsorted(times, t) - 1, 0, len(times) - 2))
        f = 0.0 if times[k + 1] == times[k] else (t - times[k]) / (times[k + 1] - times[k])
        node, path = ch['target']['node'], ch['target']['path']
        m = local[node]
        if path == 'rotation':
            scale = np.linalg.norm(m[:3, :3], axis=0)
            m[:3, :3] = quat_mat(slerp(vals[k], vals[k + 1], f)) @ np.diag(scale)
        elif path == 'translation':
            m[:3, 3] = vals[k] * (1 - f) + vals[k + 1] * f
    parent = {}
    for i, node in enumerate(gltf['nodes']):
        for c in node.get('children', []):
            parent[c] = i
    glob = {}

    def resolve(i):
        if i not in glob:
            glob[i] = (resolve(parent[i]) @ local[i]) if i in parent else local[i]
        return glob[i]

    for i in range(len(gltf['nodes'])):
        resolve(i)
    return glob


def skinned_tris(path):
    """Return (positions Nx3x3, colours Nx3 uint8, depth N) in model space."""
    gltf, buf = load_glb(path)
    glob = pose_matrices(gltf, buf)
    skin = gltf['skins'][0]
    ibm = acc(gltf, buf, skin['inverseBindMatrices']).reshape(-1, 4, 4)
    ibm = np.transpose(ibm, (0, 2, 1))  # column-major -> row-major
    joint_mats = np.stack([glob[j] @ ibm[k] for k, j in enumerate(skin['joints'])])
    images = []
    for img in gltf.get('images', []):
        bv = gltf['bufferViews'][img['bufferView']]
        raw = buf[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        images.append(np.asarray(Image.open(io.BytesIO(raw)).convert('RGBA'),
                                 dtype=np.float32) / 255.0)
    light = np.array([0.35, 0.55, 0.76])
    light /= np.linalg.norm(light)
    all_pos, all_col = [], []
    for prim in gltf['meshes'][0]['primitives']:
        at = prim['attributes']
        pos = acc(gltf, buf, at['POSITION']).astype(float)
        nrm = acc(gltf, buf, at['NORMAL']).astype(float)
        joints = acc(gltf, buf, at['JOINTS_0']).astype(int)
        weights = acc(gltf, buf, at['WEIGHTS_0']).astype(float)
        weights /= np.maximum(weights.sum(1, keepdims=True), 1e-9)
        jm = joint_mats[joints]                       # V x 4 x 4 x 4
        skinned = np.einsum('vk,vkij,vj->vi', weights, jm[:, :, :3, :3], pos) \
            + np.einsum('vk,vki->vi', weights, jm[:, :, :3, 3])
        snrm = np.einsum('vk,vkij,vj->vi', weights, jm[:, :, :3, :3], nrm)
        snrm /= np.maximum(np.linalg.norm(snrm, axis=1, keepdims=True), 1e-9)
        idx = acc(gltf, buf, prim['indices']).ravel().astype(int).reshape(-1, 3)
        tri_pos = skinned[idx]
        tri_nrm = snrm[idx].mean(1)
        shade = 0.45 + 0.55 * np.clip(tri_nrm @ light, 0, 1)
        mat = gltf['materials'][prim['material']]
        pbr = mat.get('pbrMetallicRoughness', {})
        factor = np.array(pbr.get('baseColorFactor', [1, 1, 1, 1]), float)
        col = np.tile(factor[:3], (len(idx), 1))
        alpha = np.full(len(idx), factor[3])
        if 'baseColorTexture' in pbr and 'TEXCOORD_0' in at:
            tex = images[gltf['textures'][pbr['baseColorTexture']['index']]['source']]
            uv = acc(gltf, buf, at['TEXCOORD_0']).astype(float)[idx].mean(1)
            px = np.clip((uv[:, 0] % 1.0) * (tex.shape[1] - 1), 0, tex.shape[1] - 1).astype(int)
            py = np.clip((uv[:, 1] % 1.0) * (tex.shape[0] - 1), 0, tex.shape[0] - 1).astype(int)
            sampled = tex[py, px]
            col *= sampled[:, :3]
            alpha *= sampled[:, 3]
        if 'COLOR_0' in at:
            col *= acc(gltf, buf, at['COLOR_0']).astype(float)[idx].mean(1)[:, :3]
        mode = mat.get('alphaMode', 'OPAQUE')
        keep = alpha >= (0.5 if mode == 'MASK' else 0.35 if mode == 'BLEND' else 0.0)
        # back-face cull (front view, +Z toward viewer) except alpha materials
        e1 = tri_pos[:, 1] - tri_pos[:, 0]
        e2 = tri_pos[:, 2] - tri_pos[:, 0]
        facing = np.cross(e1, e2)[:, 2] > 0
        if mode == 'OPAQUE':
            keep &= facing
        all_pos.append(tri_pos[keep])
        all_col.append(np.clip(col[keep] * shade[keep, None], 0, 1))
    pos = np.concatenate(all_pos)
    col = (np.concatenate(all_col) ** (1 / 2.2) * 255).astype(np.uint8)
    return pos, col


def main():
    dirs = sys.argv[1].split(':')
    out = sys.argv[2]
    W, H, COLS, ROWS = 2048, 1980, 8, 3
    img = Image.new('RGB', (W, H), (223, 229, 234))
    draw = ImageDraw.Draw(img)
    font = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 27)
    title = 'Ara 乘客 24 人（spawn index 0–23，Idle 姿勢，相對身高，軟體渲染）'
    draw.text((W / 2, 34), title, fill=(34, 51, 68), font=font, anchor='mm')
    cell_w, cell_h, top = W / COLS, (H - 70) / ROWS, 70
    scale = 295.0  # px per metre, shared so heights are comparable
    for i, (idx, name, label) in enumerate(ROSTER):
        path = next(os.path.join(d, name + '.glb') for d in dirs
                    if os.path.exists(os.path.join(d, name + '.glb')))
        pos, col = skinned_tris(path)
        cx = (i % COLS + 0.5) * cell_w
        feet_y = top + (i // COLS + 1) * cell_h - 52
        xs = cx + pos[:, :, 0] * scale
        ys = feet_y - pos[:, :, 1] * scale
        order = np.argsort(pos[:, :, 2].mean(1))  # far first
        for k in order:
            draw.polygon([(xs[k, 0], ys[k, 0]), (xs[k, 1], ys[k, 1]),
                          (xs[k, 2], ys[k, 2])], fill=tuple(col[k]))
        draw.line([(cx - cell_w / 2 + 12, feet_y + 4), (cx + cell_w / 2 - 12, feet_y + 4)],
                  fill=(159, 176, 191), width=3)
        draw.text((cx, feet_y + 28), f'{idx} {label}', fill=(34, 51, 68),
                  font=font, anchor='mm')
        print(idx, name, 'height %.2fm' % pos[:, :, 1].max(), len(pos), 'tris drawn')
    img.save(out)
    print('wrote', out)


if __name__ == '__main__':
    main()
