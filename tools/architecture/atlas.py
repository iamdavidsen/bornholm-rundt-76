"""Bake physical surface sheets shared by all Bornholm building types.

The left half is a set of padded material islands. The right half is reserved
for matching oblique and elevation colours on the lightweight house meshes.
These are the film's local textures and original pigments, never oblique photos.
"""
from pathlib import Path
import os
import numpy as np
from PIL import Image
import cv2
import json
from street import BLOCKS

HERE=Path(__file__).resolve().parent
WORK=HERE/'.work'
OUT=WORK/'rebuilt' if os.environ.get('ARCHITECTURE_CHECK') else HERE.parents[1]/'public'/'architecture'
SOURCE=HERE.parents[2]/'production'/'locations'
W,H=4096,2048
PAD=8
# x, y, width, height, physical repeats on this sheet
ISLANDS={
    'tile':(0,0,1280,600,64,24),
    'wash':(0,600,1280,760,4,2),
    'grain':(0,1360,1280,264,4,1),
    'shake':(0,1624,732,424,1,1),
    'reed':(732,1624,548,424,3,1),
    'fieldstone':(1280,0,400,480,2,2),
    'brick':(1680,0,368,480,2,2),
    'castle':(1280,480,400,400,2,2),
    'nexo':(1680,480,368,400,1,2),
    'interior':(1280,880,416,416,1,1),
    'granite':(1696,880,352,416,2,2),
    'bond':(1280,1296,768,416,4,2),
}
for i,name in enumerate(('plain','cap','iron','metal','glass','glaze','lamp','fresnel',
                        'leaf','paint','cloth','pitch','soil','sash','ochre','copper')):
    ISLANDS[name]=(1280+i%8*96,1712+i//8*168,96,168,1,1)

HOUSES={
 'house1':(12.,6.4,3.04,2.63),'house2':(9.,6.,2.93,2.61),
 'house3':(15.,7.,5.57,2.98),'house4':(11.,6.4,3.22,2.82),
 'house5':(13.5,7.,3.39,3.06),'house6':(8.5,6.4,3.09,2.92),
 'bakery':(11.6,6.6,3.573,2.691),'inn':(16.2,7.2,6.126,3.12),
 'smokehouse':(18.,8.,3.42,1.02),**BLOCKS
}

# The two detached farm wings use the final strip of elevation space.
# Each entry gives x/y centre, width, depth, eaves, rise and its atlas boxes.
WINGS=[
  (-4.42,6.96,24.,7.6,3.115,3.712,[(2048,1920,464,128),(2512,1920,464,128),
                                    (2976,1920,136,128),(3112,1920,136,128)]),
  (13.097,-1.28,7.94,18.55,3.892,3.942,[(3248,1920,116,128),(3364,1920,116,128),
                                        (3480,1920,308,128),(3788,1920,308,128)]),
]

def assign_facades():
    # Allocate the most pixels to the fronts that carry signs and stock.
    # Garden walls and gable ends are seen obliquely from the course.
    for scale in range(50,20,-1):
        faces=[]
        for key,(width,depth,eave,rise) in HOUSES.items():
            for i in range(4):
                a,b=(width,eave) if i<2 else (depth,eave+rise)
                density=scale*(1 if i==0 else .7 if i==1 else .755)
                w=int(np.ceil(a*density/4))*4+16
                h=int(np.ceil(b*density/4))*4+16
                faces.append((key,i,w,h))
        faces.sort(key=lambda t:(-t[3],-t[2]))
        rows=[]
        slots={}
        y=0
        for key,i,w,h in faces:
            for row in rows:
                if row[2]>=h and row[0]+w<=4096:break
            else:
                row=[2048,y,h]
                rows.append(row)
                y+=h
            slots[key+str(i)]=(row[0],row[1],w,h)
            row[0]+=w
        if y<=1920:return slots,scale
    raise ValueError('Elevation packing failed')
FACADES,PPM=assign_facades()

def raw(name):
    data=np.array(Image.open(SOURCE/(name+'.png')))
    return data.astype('f')/255.

def resize(data,w,h):
    return cv2.resize(data,(w,h),interpolation=cv2.INTER_AREA if data.shape[1]>w else cv2.INTER_CUBIC)

def patch(a,w,h,nx=1,ny=1):
    return resize(np.tile(resize(a,max(1,w//nx),max(1,h//ny)),(ny,nx,1)),w,h)

def smoothstep(a,b,x):
    r=np.clip((x-a)/(b-a),0.,1.)
    return r*r*(3.-2.*r)

def normal(height,strength):
    gx=cv2.Sobel(height,cv2.CV_32F,1,0,ksize=3)*(strength/8.)
    gy=cv2.Sobel(height,cv2.CV_32F,0,1,ksize=3)*(strength/8.)
    v=np.stack((-gx,gy,np.ones_like(gx)),axis=-1)
    return .5+.5*v/np.sqrt((v*v).sum(axis=-1,keepdims=True))

def macro(r,w,h,scale):
    a=resize(r.uniform(-1.,1.,(max(3,h//scale),max(3,w//scale))).astype('f'),w,h)
    return np.clip(a,-1.,1.)

def texels(a):return np.clip(a*255+.5,0,255).astype('u1')

def surfaces():
    rng=np.random.default_rng(763824)
    color=np.full((H,W,3),[179,152,119],np.uint8)
    relief=np.full_like(color,[128,128,255])
    orm=np.full_like(color,[255,210,0])
    emission=np.zeros_like(color)
    def stamp(im,data,box):
        x,y,w,h=box[:4]
        if np.isscalar(data):
            im[y:y+h,x:x+w]=round(data*255)
            return
        if np.ndim(data)==2:data=np.repeat(data[:,:,None],3,axis=-1)
        if np.ndim(data)<2:im[y:y+h,x:x+w]=texels(np.array(data));return
        pad=cv2.copyMakeBorder(texels(data),PAD,PAD,PAD,PAD,cv2.BORDER_REPLICATE)
        im[y:y+h,x:x+w]=pad
    for name,box in ISLANDS.items():
        w=box[2]-16;h=box[3]-16
        nx,ny=box[4:]
        dark=macro(rng,w,h,61)
        patina=macro(rng,w,h,21)
        c=.996
        spec=.745
        metal=0.
        strength=0.
        lamp=None
        if name=='tile':
            scan=raw('kiln')
            X,Y=np.meshgrid(np.arange(w,dtype='f')+.5,np.arange(h,dtype='f')+.5)
            i=X*nx/w;j=Y*ny/h
            t=i%1.;u=j%1.
            rows=j.astype('i');cols=i.astype('i')
            idx=rng.integers(0,32,(ny,nx))[rows,cols]
            maps=cv2.remap(scan,((idx%8+.012+t*.976)*128).astype('f'),
                         ((idx//8+.012+u*.976)*256).astype('f'),cv2.INTER_LINEAR)
            clay,lichen,soot,grit=maps.transpose(2,0,1)
            palette=np.array([[184,78,40],[197,91,47],[176,69,32],[172,68,33],
                              [196,79,34],[202,98,53],[166,68,31],[193,87,46]],dtype='f')/255.
            pigment=palette[rng.integers(0,len(palette),(ny,nx))[rows,cols]]
            age=.482+.36*dark+.222*patina
            rolled=.55-.486*np.cos((t-.302)*np.pi*2.)
            fine_rim=np.exp(-((t-.97)/.073)**2)
            step=smoothstep(.062,.0,u)*.26+smoothstep(.963,1.,u)*.243
            shade=.811+.177*rolled+.055*dark-.243*fine_rim-step
            loss=smoothstep(.396,.998,.741*soot+.568*age)
            c=pigment*(shade*(.798+.295*clay)*(1.-.255*loss))[:,:,None]
            fleck=smoothstep(.791,1.268,.938*lichen+.552*age)*.66
            c+=fleck[:,:,None]*(np.array([.639,.601,.526])-c)
            height=.641*rolled-.164*fine_rim+.195*grit-.28*step+.113*u
            strength=6.9
            spec=.657+.143*loss+.056*patina
        elif name in ('wash','bond'):
            body,dirt,joint,bump=patch(raw('weathercoat'),w,h,nx,ny).transpose(2,0,1)
            tint=.577+.473*body+.065*dark+.058*patina
            cloud=smoothstep(.46,.937,.814*dirt+.232*dark+.196*patina)
            c=(tint-.137*cloud)[:,:,None]*np.array([.991,.982,.966])
            height=.834*bump+.185*body+.127*patina
            strength=1.77
            if name=='bond':
                c*=np.clip(.85+.214*joint,.782,1.)[:,:,None]
                height+=.243*joint
            spec=.814+.11*cloud
        elif name=='grain':
            grain,split,peel,bump=patch(raw('grain'),w,h,nx,ny).transpose(2,0,1)
            c=(.659+.376*grain-.094*split-.064*peel+.016*patina)[:,:,None]*np.array([1.,.992,.98])
            height=bump+.092*grain
            strength=1.06
            spec=.659+.134*split
        elif name in ('nexo','brick','castle','fieldstone','reed'):
            im=patch(raw(name),w,h,nx,ny)
            c=im[:,:,:3]*(1.04+.103*dark+.048*patina)[:,:,None]
            height=im[:,:,3]+.044*patina
            strength=1.488 if name!='fieldstone' else 1.97
            spec=.872+.058*dark
        elif name=='granite':
            base,cracks,grime,bump=patch(raw('granite'),w,h,nx,ny).transpose(2,0,1)
            c=.573+.453*base-.096*cracks-.092*grime+.032*patina
            height=bump+.16*base
            strength=2.21
            spec=.814
        elif name=='shake':
            # Split oak shakes, laid in staggered courses on the church roof.
            x,y=np.meshgrid(np.arange(w),np.arange(h))
            u=y/11.73
            v=x/10.142+np.floor(u)*.431
            shade=rng.uniform(.696,.988,(h//11+2,w//10+27))[u.astype('i'),v.astype('i')]
            rim=.245*smoothstep(.188,.006,v%1.)+.289*smoothstep(.22,.012,u%1.)
            c=(shade-rim+.089*dark+.066*patina)[:,:,None]*np.array([.977,1.,.978])
            height=(.214*(u%1.)+.221*shade-.517*rim).astype('f')
            strength=2.628
            spec=.804
        elif name=='interior':
            c=patch(raw(name),w,h)[:,:,:3]
            c=c*np.array([.783,.818,.849])+np.array([.039,.061,.084])
            height=patina
            strength=.027
            spec=.173
            metal=.087
            lamp=np.maximum(c-.279,0.)*.293
        else:
            spec,metal={'plain':(.843,.0),'cap':(.687,.0),'iron':(.484,.464),
                        'metal':(.332,.657),'glass':(.143,.15),'glaze':(.257,.143),
                        'lamp':(.31,.02),'fresnel':(.218,.11),'leaf':(.81,.0),
                        'paint':(.572,.024),'cloth':(.904,.0),'pitch':(.635,.0),
                        'soil':(.91,.0),'sash':(.671,.0),'ochre':(.72,.0),'copper':(.45,.43)}[name]
            if name in ('lamp','fresnel'):
                lamp=(.718,.571,.29) if name=='lamp' else (1.,.696,.278)
        stamp(color,c,box)
        if strength>0:stamp(relief,normal(height.astype('f'),strength),box)
        wet=np.zeros((h,w,3),'f')
        wet[:,:,0]=1.
        wet[:,:,1]=spec
        wet[:,:,2]=metal
        stamp(orm,wet,box)
        if lamp is not None:stamp(emission,lamp,box)
    return color,relief,orm,emission

def save_atlas(color,relief,orm,emission):
    # The normal map has a uniform right half. Mipmaps stay within each
    # island's guard band at the distances where its relief is visible.
    OUT.mkdir(exist_ok=True,parents=True)
    for name,data,w,h,q in [('Baltic',color,4096,2048,91),('Courses',relief,2048,1024,93),
                            ('Enamel',orm,1024,512,91),('Panes',emission,512,256,91)]:
        img=Image.fromarray(resize(data,w,h))
        img.save(OUT/(name+'.webp'),method=5,quality=q,lossless=name=='Enamel')

if __name__=='__main__':
    cv2.setNumThreads(1)
    WORK.mkdir(exist_ok=True)
    print(f'Elevation pages use {PPM} texels per metre')
    color,relief,orm,emission=surfaces()
    np.save(WORK/'sheet.npy',color)
    np.save(WORK/'relief.npy',relief)
    np.save(WORK/'orm.npy',orm)
    np.save(WORK/'emission.npy',emission)
    Image.fromarray(color[:,:2048]).save(WORK/'swatches.png')

