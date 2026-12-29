"""Export the intact distant fleet from the original Blender study.

Run from the game directory with
blender -b --factory-startup -noaudio -t 3 --python-exit-code 1 -P tools/flotilla/extract.py
Only the packed display models are distributed with the game.
"""
import sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
WORK = HERE / '.work'
WORK.mkdir(exist_ok=True)
SOURCE = HERE.parents[2] / 'watchtower/art/navy'
sys.path.insert(0, str(SOURCE))
import navy
from wt_yard import COATS, PREFIX


def mesh(ob):
    me = ob.data
    me.calc_loop_triangles()
    def read(items, key, n, dtype='f'):
        values = np.empty(len(items)*n, dtype=dtype)
        items.foreach_get(key, values)
        return values.reshape(-1, n)
    m = np.asarray(ob.matrix_world, 'f')
    p = read(me.vertices, 'co', 3) @ m[:3, :3].T + m[:3, 3]
    rgb = read(me.color_attributes['Coating'].data, 'color', 4)[:, :3]
    corners = read(me.loops, 'vertex_index', 1, 'i').ravel()
    normals = read(me.corner_normals, 'vector', 3) @ m[:3, :3].T
    triangles = read(me.loop_triangles, 'loops', 3, 'i')
    # Keep the anti-skid deck a separate field for its plan projection.
    coats = []
    for mat in me.materials:
        key = mat.name.removeprefix(PREFIX)
        if key.startswith('deck_'):
            coats.append((.68, .113, 0, 1))
        else:
            coats.append((*COATS[key], 0))
    ids = read(me.loop_triangles, 'material_index', 1, 'i').ravel()
    finish = np.repeat(np.array(coats, 'f')[ids], 3, axis=0)
    idx = triangles.ravel()
    rows = np.column_stack((p[corners[idx]], normals[idx], rgb[corners[idx]], finish))
    rows[rows[:, 12] > .5, 6:9] = 1  # Deck albedo comes from the runway atlas.
    rows[:, 3:6] = np.round(rows[:, 3:6], 3)
    return rows


def bake(rows, tri):
    """Local cavity lighting for galleries, rails and the bridge underside."""
    tree = BVHTree.FromPolygons(rows[:, :3].tolist(), tri.reshape(-1, 3).tolist(), all_triangles=True)
    k = np.arange(30)
    a = 2.39996323*k
    z = (k+.5)*2/len(k)-1
    r = np.sqrt(1-z*z)
    rays = [Vector(d) for d in np.column_stack((r*np.cos(a), r*np.sin(a), z))]
    trace = tree.ray_cast
    for row in rows:
        normal = Vector(row[3:6])
        origin = Vector(row[:3]) + .034*normal
        shadow, total = 0., .0001
        for ray in rays:
            weight = normal.dot(ray)
            if weight <= .025:
                continue
            hit = trace(origin, ray, 7.5)[3]
            total += weight
            if hit is not None:
                shadow += weight*(1-hit/7.5)**2
        row[6:9] *= 1-.78*shadow/total


for kind in ['carrier', 'destroyer', 'frigate']:
    root = navy.spawn(kind, 1, 'far')
    bpy.context.view_layer.update()
    parts = [mesh(ob) for ob in root.children_recursive if ob.type == 'MESH']
    raw = np.concatenate(parts)
    points, indices = np.unique(raw, axis=0, return_inverse=True)
    if not np.isfinite(points).all():
        raise ValueError(f'Bad mesh in {kind}')
    print(kind, len(points), len(raw)//3, flush=True)
    bake(points, indices)
    for k in (0, 3):
        points[:, [k+1, k+2]] = points[:, [k+2, k+1]]
        points[:, k+2] *= -1
    points.astype('<f4').tofile(WORK / (kind+'.v'))
    indices.astype('<u4').tofile(WORK / (kind+'.i'))
