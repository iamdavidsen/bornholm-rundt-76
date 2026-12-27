"""Bake local contact into the retained architectural corners.

We trace in the reduced local volumes, independently for moving sails.
Broad daylight and the actual moving directional shadows remain in game.
"""
from pathlib import Path
import math
import os
import sys
import time
import json
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).resolve().parent
WORK=HERE/'.work'

def hemisphere(n=32):
    i=np.arange(n)
    z=(i+.5)*(2./n)-1.
    theta=i*2.39996323
    r=np.sqrt(1.-z*z)
    return [Vector(p) for p in np.stack((r*np.cos(theta),r*np.sin(theta),z),axis=1)]

def cavity(name):
    start=time.monotonic()
    d=np.load(WORK/(name+'.cut.npz'))
    p=d['p']
    faces=np.arange(len(p)*3).reshape(-1,3)
    tree=BVHTree.FromPolygons(p.reshape(-1,3).tolist(),faces[d['near']].tolist(),all_triangles=True)
    pn=np.concatenate((p,d['n']),axis=2).reshape(-1,6)
    idx,back=np.unique(np.round(pn*1306).astype('i'),axis=0,return_index=True,return_inverse=True)[1:]
    points=pn[idx]
    back=back.reshape(-1)
    vessel=name.startswith(('cutter','sailboat'))
    radius=.456 if vessel else 1.73 if name=='hammershus' else .987
    directions=hemisphere(22 if name=='hammershus' else 30)
    cast=tree.ray_cast
    ao=np.empty(len(points),'f')
    for j,item in enumerate(points):
        n=Vector(item[3:])
        position=Vector(item[:3])+n*.0043
        blocked=0.
        weight=.01
        for direction in directions:
            cosine=direction.dot(n)
            if cosine<=.04:continue
            w=cosine*(.882+.431*direction.z)
            hit=cast(position,direction,radius)[3]
            weight+=w
            if hit is not None:
                blocked+=w*(1.-hit/radius)**2
        ao[j]=max(.262,1.-.747*blocked/weight)
    shaded=ao[back].reshape(-1,3)
    kind=d['keys'][d['material']]
    protect=np.isin(kind,['Fresnel','Lantern','Hollyhocks','Crown glass','Windows'])
    shaded[protect]=.679+.321*shaded[protect]
    main=np.isin(kind,['Granite','Sandstone','Plaster','Whitewash','Brick','Red clay','Rendered brick'])
    shaded[main]=.493+.507*shaded[main]
    if vessel:shaded[~d['near']]=.931
    if not vessel and not name.endswith('-sails'):
        sock=np.clip((p[:,:,2]+.081)/1.27,0.,1.)
        shaded*=.691+.309*sock
    shaded[d['mode']==2]=.914+.086*shaded[d['mode']==2]
    np.save(WORK/(name+'.ao.npy'),shaded)
    print(f'{name:17s} {len(points):7d} points  {np.percentile(shaded,[5,50,95]).round(3)}  {time.monotonic()-start:.2f}s',flush=True)

if __name__=='__main__':
    try:
        args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
        for name in args or json.loads((WORK/'source.json').read_text()):cavity(name)
    except Exception:
        import traceback
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)
    sys.stdout.flush()
    os._exit(0)

