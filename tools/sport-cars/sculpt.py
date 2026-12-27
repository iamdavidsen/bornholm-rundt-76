"""Blend the new shells with the film's full moving rigs and pack them using
the same conversion code. Nothing in production/ or the first 20 cars is written.
Run with Blender 5.2 in background mode. See README.md.
"""
import json,sys,os
from pathlib import Path
sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
PROJECT=HERE.parents[2]
WORK=HERE/'.work'
sys.path[:0]=[str(HERE),str(HERE.parent/'vehicle'),str(PROJECT/'production'/'vehicles')]
import extract,occlusion
from roster import ENTRIES
from cars import V,X,Y,Z
import numpy as np
from patina import _optical_register

def registry(car):
    # The sun strip, wiper blades and the rain shader must sit on exactly
    # the same curved pane, without approximating its lower edge as level.
    def optical(mesh,tags,xyz,optics,kind):
        _optical_register(mesh,tags,xyz,optics,kind)
        if 'glass' not in tags or 'bodyprint' not in tags:return
        polygon=extract.grab(mesh.polygons,'material_index',dtype='i4')
        labels=np.array([s=='glass' for s in tags])
        first=extract.grab(mesh.polygons,'loop_start',dtype='i4')
        counts=extract.grab(mesh.polygons,'loop_total',dtype='i4')
        verts=extract.grab(mesh.loops,'vertex_index',dtype='i4')
        optics[verts[labels[np.repeat(polygon,counts)]]]=0
        for i,t in car.windVerts:
            optics[i]=(.5+.5*xyz[i,0]/car.F[2],t,-1)
    extract.patina._optical_register=optical

def body(kind):
    if kind=='arrow':
        from arrow import Arrow
        return Arrow()
    if kind=='estate':
        from estate import Estate
        return Estate()
    raise ValueError(kind)

original_mirror=extract.mirror_frames
def mirrors(car):
    frames=original_mirror(car)
    if car.blue:
        for i,s in enumerate((-1,1)):frames[i+1]['center'][0]=s*.884
    return frames

def sculpt(kind):
    entry=ENTRIES[kind]
    extract.WORK=WORK
    extract.ROSTER=[dict(body='arrow'),dict(body='estate')]
    kept=[]
    def factory(index):
        car=body(kind)
        kept.append(car)
        registry(car)
        return car
    extract.Car=factory
    extract.mirror_frames=mirrors
    extract.dress=lambda car,kind:None
    extract.run_car(int(kind=='estate'))
    car=kept[0]
    directory=WORK/kind
    props=json.loads((directory/'source.json').read_text())
    props['base']=entry['id']
    props['widthRatio']=round(entry['tyre'][1]/entry['tyre'][0],6)
    (directory/'source.json').write_text(json.dumps(props,indent=2))
    def point(p):return extract.vals(extract.TO_GAME@np.asarray(p))
    spec={k:entry[k] for k in ('width','length','height','wheelbase','radius','track','rearTrack')}
    spec.update(wheels=props['wheels'],lamps=[point(p) for p in car.rig['lamp_centers']],
        exhausts=[point(p) for p in car.rig['exhausts']],eyes=point(car.rig['eyes']),dash=point(car.rig['dash']))
    data={k:entry[k] for k in ('team','model','color','stripe','accent','numbers','drivers')}
    data.update(spec=spec,screen=dict(f=[*entry['screen'],1,1]))
    (directory/'spec.json').write_text(json.dumps(data,indent=2,ensure_ascii=False))
    xyz=np.array(car.mesh.v)
    print(kind,'bounds',np.round(xyz.min(axis=0),4),np.round(xyz.max(axis=0),4),'lamp positions',spec['lamps'],flush=True)

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    WORK.mkdir(exist_ok=True,parents=True)
    if args and args[0]=='ao':
        occlusion.WORK=WORK
        for name in args[1:] or ENTRIES:occlusion.bake(name)
    else:
        for name in args or ENTRIES:sculpt(name)
    sys.stdout.flush()
    os._exit(0)
