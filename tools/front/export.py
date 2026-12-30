"""Build the island watch and the walkers. Requires NumPy and Pillow.

From the game root run python tools/front/export.py. All artwork is
constructed in model space. No source scenes or downloaded assets needed.
"""
from pathlib import Path
import gzip,json,struct
from forge import Bench
from finish import surface
from service import service
import numpy as np
import sys

def shape(name,h,sy,hy,th,sh,up,lo,sw,reach,right,y,dip,step,ankle=.104):
    return dict(name=name,height=h,shoulder=sy,hip=hy,thigh=th,shin=sh,upper=up,lower=lo,
                width=sw,forward=reach,right=right,up=y,dip=dip,step=step,ankle=ankle)
rigs=[
 shape('rifle',1.8,1.48,.942,.449,.431,.323,.298,.205,.81,.19,1.43,.46,1.1),
 shape('heavy',1.91,1.55,1.001,.481,.452,.355,.32,.227,.94,.23,1.5,.46,1.08),
 shape('hunter',2.12,1.69,1.088,.527,.469,.404,.362,.258,.86,.24,1.62,.50,1.23,.207),
 shape('brute',2.74,2.16,1.314,.647,.578,.515,.457,.361,1.1,.38,2.04,.55,1.34,.235),
 shape('drone',2,1.6,1.6,0,0,0,0,0,.73,0,1.6,0,0,.4)]
folder=Path(__file__).resolve().parents[2]/'public/front'
folder.mkdir(exist_ok=True,parents=True)

def pack(points,idx):
    # Component streams: positions, normals, swatch UVs, sRGB, PBR values,
    # limb, lower segment blend. All coordinates fit signed Q13 metres.
    assert np.isfinite(points).all()
    xyz=points[:,0:3]
    assert np.max(np.abs(xyz))<3.99
    norm=points[:,3:6]
    length=np.linalg.norm(norm,axis=1)
    if np.min(length)<.8:raise ValueError('zero normal')
    assert np.max(length)<1.001
    assert np.min(points[:,6:8])>=0 and np.max(points[:,6:8])<=1
    assert points[:,14].max()<20
    # Merge seam vertices with identical colours and UVs only.
    arrays=[(xyz*8192).round().astype('<i2'),(norm*127).round().astype('i1'),(points[:,6:8]*65535).round().astype('<u2'),
            points[:,8:11].round().clip(0,255).astype('u1'),(points[:,11:14]*255).round().astype('u1'),
            points[:,14].astype('u1'),(points[:,15]*255).round().astype('u1'),idx.astype('<u2')]
    return b''.join(a.tobytes()for a in arrays)

def build():
    people=[]
    payload=[]
    for rig in rigs:
        name=rig['name']
        if name in ('rifle','heavy'):
            model=service
        else:
            if '--human' in sys.argv:continue
            from visitors import build_visitor
            model=build_visitor
        sizes=[]
        for lod in range(3):
            b=Bench(lod)
            model(b,rig)
            v,t=b.finish()
            sizes.append([len(v),t.size])
            payload.append(pack(v,t))
        print(name,[(a,n//3)for a,n in sizes],flush=True)
        people.append([rig,sizes])
    header=json.dumps(people,separators=(',',':')).encode('ascii')
    raw=b'B76F'+struct.pack('<I',len(header))+header+b''.join(payload)
    data=gzip.compress(raw,compresslevel=9,mtime=0)
    (folder/'infantry.bin.gz').write_bytes(data)
    if '--reuse' not in sys.argv:surface(folder/'gear.webp')
    print('bytes',len(raw),len(data),flush=True)

if __name__=='__main__':build()
