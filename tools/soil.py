"""Track weathering, gravel tyre wear and high-frequency field relief.
Rebuild with the reference scans from the film. All generated data repeat in world space.
"""
from materials import get,band,web,src,normalize,out
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image
cv.setNumThreads(3)
rng=np.random.default_rng(108295)
r=rng.uniform
def noise(n,m,w,h):
    a=rng.standard_normal((m,n),'f')
    px,py=np.meshgrid(np.arange(w,dtype='f')*(n/w),np.arange(h,dtype='f')*(m/h))
    return cv.remap(a,px,py,cv.INTER_CUBIC,borderMode=cv.BORDER_WRAP)
def sat(a):
    return np.clip(a,0,1)
def mid(a,contrast):
    return np.clip((a-a.mean())/a.std(),-2.85,2.85)*contrast
def profile():
    # 42 m of drifting tyre pairs and overlapping sets of tyre bars.
    w=1024
    h=4608
    wd=8.7
    x=np.arange(w,dtype='f')*(wd/w)-wd*.5
    y=np.arange(h,dtype='f')[:,None]/h*42
    track=np.zeros((h,w),'f')
    rough=np.zeros((h,w),'f')
    small=np.zeros((h,w),'f')
    pit=np.zeros((h,w),'f')
    stain=np.zeros((h,w),'f')
    smooth=lambda a,b,c: sat((c-a)/(b-a))
    for j in range(13):
        lane=[0,-1.69,1.81,-.43,.57,.97,-1.31,1.41,-1.98,-.25,2.2,-2.14,.55][j]
        center=lane+np.sin(y*(2*np.pi/42)*r(1,1)+r(-3,3))*r(.115,.481)
        center+=np.sin(y*(2*np.pi/42)*rng.choice([2,3])+r(-2,3))*r(.065,.19)
        center+=noise(1,9,1,h)*.039
        width=r(.68,.85)
        intensity=r(.45,.83)
        for side in (-1,1):
            offset=x-center-width*side
            dist=np.abs(offset)
            pressure=np.clip(.53+.33*noise(1,4,1,h)+.09*noise(10,38,w,h),.08,1.2)
            v=np.clip(.117+r(0,.11)+noise(1,7,1,h)*.017,.09,.235)
            bed=smooth(v+.29,v-.075,dist)
            mount=smooth(v+.075,v-.09,dist)
            roll=(.63*bed+.37*mount)*pressure
            track+=roll*intensity
            rough+=.55*np.exp(-np.power((dist-v-.113)/.12,2))*pressure
            # Individual chevrons, water grooves and lugs in the dry mud.
            stamp=y/42*int(r(315,524))+.52*(offset*side+dist)*5
            grooves=.86+.14*np.sin(174*offset)
            lugs=grooves*(.51+.49*smooth(.28,.11,np.abs(np.remainder(stamp,1)-.5)))
            small+=lugs*pressure*mount
    for _ in range(53):
        ix=int(r(51,w-52));iy=int(r(60,h-60))
        radius=r(6,54)
        pts=np.asarray([[ix+np.cos(i*.314)*radius*r(.7,1.09)*.75,
                    iy+np.sin(i*.314)*radius*r(.89,1.46)] for i in range(20)],np.int32)
        cv.fillPoly(pit,[pts],float(r(.24,.96)))
    blur=lambda a,s:cv.GaussianBlur(a,(0,0),s)
    pits=blur(pit,3.8)
    noiseA=noise(17,18,w,h)*.06+noise(47,25,w,h)*.05+noise(101,58,w,h)*.024
    noiseB=noise(150,561,w,h)*.034+noise(420,1670,w,h)*.031
    track=sat(track*.79+noiseA+.11*(pits-.26))
    rough=sat(rough*.66+noiseA+noiseB)
    small=sat(small*.71)
    press=sat(track*.75+small*.35+pits*.37)
    wet=sat(.09+noiseA*1.6+noiseB*1.17+pits*.62+track*.36+small*.12)
    colour=sat(.49+rough*.25-track*.21-small*.16+noiseA*.69+noiseB*.65-.36*pits)
    web('ruts',np.stack([colour,press,wet],axis=2)*255,94)
    print('gravel ruts',press.mean(),wet.mean(),flush=True)
def ground():
    n=2048
    path=band(get('gravel_road',size=n))
    crumb=band(get('rocky_gravel',size=n))
    mat=band(get('rock_01',size=n))
    height=band(get('gravel_road','disp',size=n))
    a=mid(path,23)+mid(mat,11)+mid(crumb,22)+mid(height,8)
    grit=mid(crumb,27)+mid(height,23)
    dx=np.roll(grit,-1,1)-np.roll(grit,1,1)
    dy=np.roll(grit,-1,0)-np.roll(grit,1,0)
    nor=get('gravel_road','nor_gl',n)[:,:,:2]-127.5
    web('grus',np.stack([127.5-nor[:,:,0]+dx*.51,127.5-nor[:,:,1]-dy*.51,128+a],axis=2),97)
    crop=get('rocky_terrain_02',size=n)
    grass=get('grass_ground',size=n)
    ly=band(grass)
    tint=np.clip(mid(grass[:,:,1]-grass[:,:,0],.25)+.36,0,1)
    row=mid(ly,23)+mid(band(get('withered_grass',size=n)),16)
    base=crop*.68+grass*.22+np.array([9.,6.,2.])
    base+=(row*.82)[:,:,None]
    base+=tint[:,:,None]*np.array([-18.,5.,4.])
    web('tussock',base,93)
    nor=get('rocky_terrain_02','nor_gl',n)[:,:,:2]-127.5
    forest=mid(band(get('aerial_grass_rock',size=n)),37)+row*.67
    web('tussock-grain',np.stack([128+1.55*nor[:,:,0],128+1.55*nor[:,:,1],128+forest],axis=2),92)
    t=cv.imread(str(src/'roadcraft'/'traffic.png'))[:,:,::-1].astype('f')
    web('race-wear',cv.resize(t,(832,5120),interpolation=cv.INTER_AREA),97)
    print('surface packs',flush=True)
if __name__=='__main__':ground();profile()
