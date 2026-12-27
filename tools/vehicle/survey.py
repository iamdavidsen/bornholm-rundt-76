"""Measure the untouched film vehicles. Run in background Blender."""
import os,sys,json
from pathlib import Path
import numpy as np
import bpy
sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
PROJECT=HERE.parents[2]
sys.path.insert(0,str(PROJECT/'production'/'vehicles'))
from cars import build_car
from teams import ROSTER

def survey(rig):
    root,body=rig['root'],rig['body']
    bpy.context.view_layer.update()
    arrays=[]
    for o in root.children_recursive:
        if o.type!='MESH':continue
        pos=np.empty((len(o.data.vertices),3),np.float32)
        o.data.vertices.foreach_get('co',pos.ravel())
        matrix=np.array(o.matrix_world)
        xyz=pos@matrix[:3,:3].T+matrix[:3,3]
        arrays.append(xyz)
        print(o.name,len(o.data.vertices),len(o.data.loop_triangles),np.round(xyz.min(axis=0),3),np.round(xyz.max(axis=0),3))
    xyz=np.concatenate(arrays)
    def game(v):
        return [round(float(u),5) for u in (v[0],v[2],-v[1])]
    wheels=[game(o.matrix_world.translation) for o,spin,r in rig['wheels']]
    lo=game(np.amin(xyz,axis=0))
    hi=game(np.amax(xyz,axis=0))
    f,b=-hi[2],lo[2]
    result=dict(width=round(hi[0]-lo[0],4),length=round(f+b,4),height=hi[1],front=f,rear=b,
                radius=rig['wheels'][0][2],wheelbase=round(rig['wheelbase'],6),track=round(wheels[1][0]*2,6),
                rearTrack=round(wheels[3][0]*2,6),wheels=wheels,
                lamps=[game(v) for v in rig['lamp_centers']],exhausts=[game(v) for v in rig['exhausts']],
                eyes=game(rig['eyes']),dash=game(rig['dash']))
    print('BOUNDS',result,flush=True)
    return result

if __name__=='__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    out={}
    for i in [0,1,2,3,4,6]:
        rig=build_car(i)
        out[str(i)]=survey(rig)
    (HERE/'survey.json').write_text(json.dumps(out,indent=2))
    sys.stdout.flush()
    os._exit(0)
