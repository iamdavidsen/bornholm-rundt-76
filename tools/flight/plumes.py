"""Bake a rolling cloud to a linear-data sheet. No scene dependencies.
   R = scattered light, G = emission, B = hot core, A = extinction.
   Run with numpy, scipy and Pillow. Four frames wide, five rows high.
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy.ndimage import map_coordinates
from PIL import Image

OUT=Path(__file__).resolve().parents[2]/'public/flight'
SIDE=224
yy,xx=np.mgrid[-1.:1.:complex(SIDE),-1.:1.:complex(SIDE)].astype('f')
rng=np.random.default_rng(7633)
lut=rng.random((64,64,64),dtype='f')
def sample(x,y,z):
    return map_coordinates(lut,[x,y,z],order=1,mode='grid-wrap',prefilter=False)-.5
def sat(x):return np.clip(x,0,1)
def turbulence(x,y,z,t):
    # Slowly advect the centre, wind the outer layers more vigorously.
    g=np.zeros_like(x)
    w=.595
    for octave in range(6):
        g+=w*sample(x+2*t,y,z+1.5*t)
        x,y,z=1.729*x+1.1*z+3.16,2.053*y-1.42,1.729*z-1.1*x+8.1
        w*=.523
    return g
def pack(*channels):
    return Image.fromarray(np.rint(sat(np.stack(np.broadcast_arrays(*channels),axis=-1))*255).astype('uint8'))
def fire(j):
    life=j/15
    a=1.-(1.-life)**2.1
    lum=np.zeros_like(xx)
    trans=np.ones_like(xx)
    heat=np.zeros_like(xx)
    flash=np.zeros_like(xx)
    for v in np.linspace(-.9,.9,64,dtype='f'):
        # Multiple advecting scales. Optical depth increases in cool ash.
        x=xx+.096*life
        y=yy+.133*life
        r=np.sqrt(x*x+y*y+v*v)
        s=2.37/(.896+a*.5)
        z=v+xx*0
        n=turbulence(x*s+9,y*s+life*1.41+4,z*s+7,life)
        billows=.093*np.sin(11*x+life*2)*np.sin(9*y+life)*np.cos(8*z)
        shell=r-.386*n-billows
        d=sat((.268+.393*a-shell)*5.7)*sat((.97-r)*6)
        mass=1.-np.exp(-d*(.102+.191*life))
        flame=sat((.579+.133*(1-a)-shell+.477*n-.455*life)*2.554)
        part=mass*trans
        light=sat(.46-.5*yy-.36*xx-.37*z+.663*n)
        lum+=light*part
        heat+=flame*part
        flash+=flame**3*part
        trans*=1.-mass
    opacity=1.-trans
    inv=1/np.maximum(.03,opacity)
    return pack(lum*inv,heat*inv,flash*inv,opacity)
def auxiliary(i):
    q=np.sqrt(xx*xx+yy*yy)
    n=turbulence(xx*3.1,yy*3.1,xx*0,.2)
    if i==0: # grey, wind-sheared vapour
        l=sat(.66-.386*yy-.23*xx+.511*n)
        return pack(l,0,0,sat((.793-q+.33*n)*1.97)**1.39)
    if i==1: # beam of variable width
        return pack(1,1,1,(np.exp(-10*yy*yy)*.72+.28*np.exp(-64*yy*yy)))
    if i==2: # lens scatter around a hot point
        return pack(1,1,1,sat(1-q)*(.36*np.exp(-5*q)+.49*np.exp(-32*q*q)+.42*np.exp(-321*q*q)))
    # Diffraction wave
    return pack(1,1,1,sat((.74+1.11*n))*np.exp(-abs(q-.773+.036*n)*27))
atlas=Image.new('RGBA',(SIDE*4,SIDE*5))
with ThreadPoolExecutor(max_workers=5) as pool:
    for i,frame in enumerate(pool.map(fire,range(16))):
        atlas.paste(frame,(SIDE*(i%4),SIDE*(i//4)))
for i in range(4):atlas.paste(auxiliary(i),(SIDE*i,SIDE*4))
atlas.save(OUT/'plumes.webp',quality=96,method=6,exact=True)
