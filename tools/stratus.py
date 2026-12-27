"""Bake optical depth and scattering through a periodic Baltic cloud bank.
Run with the same environment as materials.py. Output is a linear data map.
"""
import cv2 as cv
import numpy as np
from materials import web

def overcast(n=1024, layers=18):
    rng=np.random.default_rng(1474)
    z,x=np.mgrid[:n,:n].astype('f4')/n

    def grid(k,u=x,v=z):
        a=rng.standard_normal((k,k),dtype='f4')
        return cv.remap(a,u*k,v*k,cv.INTER_CUBIC,borderMode=cv.BORDER_WRAP)

    def drift(field,dx,dy):
        return np.roll(field,(dy,dx),axis=(0,1))

    def flow():
        return sum(grid(freq)*gain for freq,gain in ((4,.029),(8,.014),(19,.006),(39,.0027),(104,.0016)))

    # Large frontal structure with progressively finer shear at the edges.
    u,v=x+flow(),z+flow()
    front=grid(4,u,v)*.62+grid(9,u,v)*.324
    layers3d=[]
    puffs=[(grid(k,u,v),grid(k),gain,k)
           for k,gain in ((5,.42),(12,.31),(26,.255),(53,.182),(106,.141),(228,.083),(433,.049))]
    for j in range(layers):
        h=(j+.5)/layers
        f=front+.15-.81*abs(h-.5)**1.5
        for a,b,w,k in puffs:
            t=h*k*.275
            field=drift(a,j*2,-j)*np.cos(t)+drift(b,j,-j*2)*np.sin(t)
            f+=w*(.57-np.abs(field))
        density=np.clip(f*1.72+.425,0,1)*np.sin(np.pi*h)**.47
        layers3d.append(density.astype('f4')*.391)

    # Integrate from the top of the slab. Broad sky fill and a glancing
    # direct component have different optical paths through the cloud.
    tau=np.zeros_like(front)
    beam=np.zeros_like(front)
    diffuse=np.ones_like(front)
    silver=np.ones_like(front)
    for density in reversed(layers3d):
        transmit=np.exp(-density)
        diffuse=diffuse*transmit+(1-transmit)*(.126+.874*np.exp(-tau*.41))
        silver=silver*transmit+(1-transmit)*np.exp(-beam*.84)
        tau+=density
        beam=drift(beam,6,-5)+density
    web('stratus',np.stack([diffuse,1-np.exp(-tau*.69),silver],axis=-1)*255,94)

if __name__=='__main__':
    overcast()

