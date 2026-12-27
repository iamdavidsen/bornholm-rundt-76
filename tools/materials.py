"""Cook film textures as game-ready, seamless PBR data maps."""
from pathlib import Path
import cv2,numpy as np
from PIL import Image
GAME=Path(__file__).resolve().parents[1]
src=GAME.parent/'production'/'assets'
out=GAME/'public/world'
out.mkdir(parents=True,exist_ok=True)
def web(name,img,quality=91):
    Image.fromarray(np.ascontiguousarray(img).clip(0,255).astype('uint8')).save(out/(name+'.webp'),quality=quality,method=5)
def get(name,kind='diff',size=1024):
    a=cv2.imread(str(next(src.glob(name+'_'+kind+'_*jpg'))))
    return cv2.resize(a,(size,size),interpolation=cv2.INTER_AREA).astype('f4')[:,:,::-1]
def normalize(a,c=128,contrast=1):
    return (a-a.mean())*contrast+c
def band(a:int):
    return cv2.cvtColor(a.copy(),cv2.COLOR_RGB2GRAY)
def cook():
    a=band(get('asphalt_04',size=2048))
    # Preserve the scan's small stones and cracks after downsampling.
    a=normalize(a,105,1.04)+.33*(a-cv2.GaussianBlur(a,(0,0),1.2))
    web('macadam',a,94)
    nor=get('asphalt_04','nor_gl',1024)
    web('aggregate',np.dstack((nor[:,:,:2],get('asphalt_04','rough',1024)[:,:,0])),94)
    def long(n):
        return cv2.resize(cv2.imread(str(src/'roadcraft'/(n+'.png')))[:,:,::-1],(640,4096),interpolation=cv2.INTER_AREA)
    t,r=long('traffic'),long('repairs')
    web('worn',np.stack([np.maximum(r[:,:,0],r[:,:,2]),r[:,:,1],np.maximum(t[:,:,0],t[:,:,1])],2),95)
    stone=band(get('rock_01',size=1536))
    b=band(get('gravel_road',size=1536))
    web('gravel',normalize(stone,.0,.55)+normalize(b,119,.85),91)
    a=get('rocky_terrain_02')
    b=get('grass_ground')
    grass=normalize(band(a),0,.6)+normalize(band(b),128,.95)
    sand=normalize(band(get('sand_03')),128,1.32)
    lichen=normalize(band(get('aerial_grass_rock')),128,1.2)
    web('field',np.stack([grass,sand,lichen],axis=2),93)
    face=get('rock_face',size=1536)
    y=band(face)
    web('granite',((face-y[:,:,None])*.39+normalize(y,111,1.23)[:,:,None]),93)
    web('cleavage',get('rock_face','nor_gl'),92)
    web('setts',get('cobblestone_floor_05'),88)
    # Wavelets, cloud shadows and road edge breakup all tile across world coordinates.
    rng=np.random.default_rng(7633)
    def grid(size,anis=1):
        a=rng.standard_normal((size*anis,size),dtype='f4')
        k=1024//size
        p=cv2.resize(np.pad(a,1,mode='wrap'),(1024+2*k,1024+2*k//anis),interpolation=cv2.INTER_CUBIC)
        return p[k//anis:k//anis+1024,k:k+1024]
    heights=sum(grid(i,2)*(.55**j) for j,i in enumerate([8,16,32,64,128,256]))
    dy=(np.roll(heights,1,0)-np.roll(heights,-1,0))
    dx=(np.roll(heights,1,1)-np.roll(heights,-1,1))
    noise=sum(grid(i)*(.65**j) for j,i in enumerate([8,16,32,64,128,256,512]))
    web('weather',np.stack([128+44*dx/dx.std(),128+44*dy/dy.std(),128+42*noise/noise.std()],axis=2),94)
def strand():
    """Wind corrugation over the film's CC0 Sand 03 scan, in tileable world metres."""
    size=1536
    scan=band(get('sand_03',size=size))
    n=get('sand_03','nor_gl',size)
    rng=np.random.default_rng(411)
    z,x=np.mgrid[:size,:size].astype('f4')/size
    def grid(gx,gz):
        values=rng.standard_normal((gz,gx),dtype='f4')
        return cv2.remap(values,x*gx,z*gz,cv2.INTER_CUBIC,borderMode=cv2.BORDER_WRAP)
    # Prevailing wind stretches the lee face and breaks crest continuity.
    phase=np.pi*2*(z*24+x*5+.42*grid(3,5)+.119*grid(7,11)+.042*grid(22,28))
    amplitude=np.clip(.53+.33*grid(4,4)+.097*grid(9,8),.04,1.)
    ridge=(np.sin(phase)+.21*np.sin(phase*2+.24)+.067*np.sin(phase*3+.33))*amplitude
    def normal(axis):
        return (np.roll(ridge,1,axis)-np.roll(ridge,-1,axis))*83
    nx=(n[:,:,0]-128)*1.44+normal(1)+128
    nz=(128-n[:,:,1])*1.44+normal(0)+128
    shade=normalize(scan,127,1.44)+ridge*7.8+grid(2,8)*2.1
    web('foreshore',np.stack([nx,nz,shade],axis=2),94)
def skies():
    # The source sun is 0.595 of the way around the texture and 48 degrees high.
    # Rotate to our easterly sun and lower it against the Bornholm horizon.
    hdr=cv2.imread(str(src/'kloofendal_48d_partly_cloudy_puresky_4k.hdr'),cv2.IMREAD_UNCHANGED)[:,:,::-1].copy()
    sy,sx=np.unravel_index(hdr.max(2).argmax(),hdr.shape[:2])
    theta=np.arctan2(-.66,.74)
    phi=np.arctan2(.47,np.hypot(.66,.74))
    u,v=np.meshgrid(np.linspace(-np.pi,np.pi,hdr.shape[1],dtype='f4',endpoint=False),np.linspace(np.pi/2,-np.pi/2,hdr.shape[0],dtype='f4',endpoint=False))
    uu=(sx+(u-theta)*hdr.shape[1]/(np.pi*2))%hdr.shape[1]
    vv=1024-(1024-sy)*np.where(v<=phi,v/phi,1+(v-phi)*sy/(1024-sy)/(np.pi*.5-phi))
    a=cv2.remap(hdr,uu.astype('f4'),vv.astype('f4'),cv2.INTER_CUBIC,borderMode=cv2.BORDER_WRAP)
    a=np.clip(a,.025,20)
    atmo=np.exp(-np.power(v/.171,2))
    sunny=np.clip(.5+.5*np.cos(u-theta),0,1)**4
    m=np.minimum(1,v.clip(0,1)*18)
    a=a*np.array([1.13,.99,.89],dtype='f4')*.88
    a+=sunny[:,:,None]*atmo[:,:,None]*np.array([.56,.28,.085],dtype='f4')
    a=a*m[:,:,None]+(1-m[:,:,None])*np.array([1.02,1.18,1.27],dtype='f4')
    # Square-root RGBE-style transfer in the visible dome avoids 4K HDR startup cost.
    web('sky',np.sqrt(a*.28)*255,94)
    # A calmer ground hemisphere in the reflection map, with a bright directional sun.
    sky=a
    ground=np.clip((-v+.005)*14,0,1)[:,:,None]
    sky=sky*(1-ground)+ground*np.array([.126,.122,.098],dtype='f4')
    env=cv2.resize(sky,(1024,512),interpolation=cv2.INTER_AREA)
    env[int(256-phi*512/np.pi),int(512+theta*512/np.pi)]=[640,489,348]
    cv2.imwrite(str(out/'baltic.hdr'),env[:,:,::-1])
    print('sun',np.round([.74,.47,-.66],2),'sky range',np.round(np.percentile(a[:1024],[10,50,80,97,100]),3))
if __name__=='__main__':cook();strand();skies()
