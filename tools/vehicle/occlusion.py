"""Bake local cavity shading on every retained corner, in the uncut film mesh.

No renderer and no GPU are involved. Occlusion of a rim by the body is
intentionally excluded so that fender shadows don't rotate with a tyre.
"""
import os
import sys
import time
import json
from pathlib import Path
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE=Path(__file__).resolve().parent
WORK=HERE/'.work'
def hemisphere(count):
    # Fibonacci sphere. Reuse the same deterministic world directions at
    # every point to avoid noise across adjacent panels.
    angle=np.arange(count)*2.399963229728653
    z=(np.arange(count)+.5)*(2/count)-1.
    r=np.sqrt(1.-z*z)
    return [Vector(v) for v in np.column_stack((r*np.cos(angle),r*np.sin(angle),z))]

def trace(local,tree,directions):
    vals=np.ones(len(local),np.float32)
    cast=tree.ray_cast
    for j,row in enumerate(local):
        n=Vector(row[3:6])
        p=Vector(row[:3])+n*.0029
        blocked=0.
        weight=.01
        dmax=float(row[6])
        for r in directions:
            cosine=r.dot(n)
            if cosine<=.025:continue
            hit=cast(p,r,dmax)[3]
            weight+=cosine
            if hit is not None:
                t=1.-hit/dmax
                blocked+=cosine*t*t
        vals[j]=(1.-.775*min(.985,blocked/weight))**1.36
    return vals

def bake(name,samples=78):
    directory=WORK/name
    start=time.monotonic()
    data=json.loads((directory/'source.json').read_text())
    source=(directory/'source.bin').read_bytes()
    selected=np.fromfile(directory/'used.bin','u1').astype(bool)
    values=np.ones(len(selected),np.float32)
    directions=hemisphere(samples)
    for wheel in (True,False):
        faces=[]
        points=[]
        indices=[]
        slot=0
        count=0
        for item in data['pieces']:
            offset,nv,ni=item['offset'],item['nv'],item['ni']
            k=item['key']
            group=item['role']
            mask=selected[slot:slot+nv]
            base=slot
            slot+=nv
            if (group=='wheel')!=wheel or group=='glass':continue
            coords=np.ndarray((nv,9),'<f4',buffer=source,offset=offset)
            ids=np.ndarray((ni//3,3),'<u4',buffer=source,offset=offset+36*nv)
            limit=.122 if wheel else .198 if group in ('exterior','screen') else .298
            pts=coords[:,:7].copy()
            pts[:,6]=limit
            faces.append(ids+count)
            points.append(pts)
            indices.append(mask.nonzero()[0]+count)
            count+=nv
        pts=np.concatenate(points)
        ids=np.concatenate(faces)
        idx=np.concatenate(indices)
        tree=BVHTree.FromPolygons(pts[:,:3].tolist(),ids.tolist(),all_triangles=True)
        sampled=trace(pts[idx],tree,directions)
        # Match the concatenated visible vertices to the full input order.
        slot=0
        count=0
        for item in data['pieces']:
            group=item['role']
            nv=item['nv']
            mask=selected[slot:slot+nv]
            if (group=='wheel')==wheel and group!='glass':
                n=mask.sum()
                part=sampled[count:count+n]
                key=item['key']
                if key in ('instruments','beam','amber','brake','reflector','ink','ruby','hot'):
                    part=.55+.45*part
                elif key=='bodyprint':
                    # The enamel is tessellated independently of the Dzus
                    # fasteners. Keep submillimetre shadows off long faces.
                    part=.824+.176*part
                elif key=='paint':
                    part=.65+.35*part
                if key not in ('instruments','ink','ruby','hot','gearlabel'):
                    if group in ('cabin','dashboard','lining'):
                        part*=.48 if key in ('cage','hide','dashboard','mirrorfilm') else .61
                    elif group in ('helmet','steering','sleeveL','sleeveR'):
                        part*=.81
                values[slot:slot+nv][mask]=part
                count+=n
            slot+=nv
        print(name,'wheel' if wheel else 'shell',len(idx),'retained',
              np.round(np.percentile(sampled,[5,50,95]),3),round(time.monotonic()-start,1),'s',flush=True)
    values.tofile(directory/'ao.bin')

if __name__=='__main__':
    try:
        args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
        for name in args or ('gt','rs','rally','wedge'):bake(name)
    except Exception:
        import traceback
        traceback.print_exc()
        sys.stderr.flush()
        os._exit(1)
    sys.stdout.flush()
    os._exit(0)
