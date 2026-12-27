"""Deterministic capillary beads for the damp lacquer and glass shader.
The tile is 0.79 metres across in body space. R/G are signed gradients, B
is thickness, A distinguishes the film left by a drop from the meniscus.
"""
from pathlib import Path
import math
import numpy as np
from PIL import Image
import cv2

def dew(size=1024):
    rng=np.random.default_rng(76373)
    n=2*size
    a=np.zeros((n,n),'f')
    water=np.zeros_like(a)
    for count,mm0,mm1 in [(12200,.29,.69),(4180,.69,1.51),(1320,1.51,2.38),(370,2.38,3.54),(95,3.54,4.76)]:
        for i in range(count):
            x0,y0=rng.random(2)*n
            radius=rng.uniform(mm0,mm1)*n/790.
            length=radius*rng.uniform(.81,1.27)
            lean=rng.uniform(-.35,.35)
            trail=radius>4 and rng.random()<.071
            sizeY=length+rng.uniform(3.2,12)*radius if trail else length*1.6
            rows=np.arange(math.floor(y0-length*1.6),math.ceil(y0+sizeY))
            cols=np.arange(math.floor(x0-sizeY*.45-radius*1.65),math.ceil(x0+sizeY*.45+radius*1.65))
            v=(rows[:,None]-y0)/length
            u=(cols[None,:]-x0+(rows[:,None]-y0)*lean)/radius
            u=u*(1-.09*np.minimum(v,1.))
            cap=np.sqrt(np.clip(1.-u*u-v*v,0.,1.))
            h=cap*radius*.42
            w=cap
            if trail:
                trace=np.clip(1.-u*u*1.85,0,1)*np.clip(1.-(v*length/sizeY)**2,0,1)*(v>0)
                h+=trace*radius*.036
                w=np.maximum(w,trace*.45)
            ix=np.ix_(rows%n,cols%n)
            a[ix]=np.maximum(a[ix],h)
            water[ix]=np.maximum(water[ix],w)
    a=cv2.GaussianBlur(a,(3,3),.69)
    gx=.5*(np.roll(a,1,1)-np.roll(a,-1,1))
    gy=.5*(np.roll(a,1,0)-np.roll(a,-1,0))
    out=np.stack((.502+gx*.82,.502+gy*.82,np.minimum(1.,a*.28),.004+.996*water),axis=2)
    return np.clip(np.round(cv2.resize(out,(size,size),interpolation=cv2.INTER_AREA)*255),0,255).astype('u1')

if __name__=='__main__':
    target=Path(__file__).resolve().parents[2]/'public'/'cars'/'beads.webp'
    Image.fromarray(dew()).save(target,lossless=True,method=6)
    print(target.name,target.stat().st_size)
