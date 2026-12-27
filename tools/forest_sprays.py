"""Bake the leaf and bark textures used by Bornholm's nursery.

Source photographs, CC0 from the film's Poly Haven study library:
  https://polyhaven.com/a/tree_small_02      beech bark
  https://polyhaven.com/a/pine_sapling_small pine bark
  https://polyhaven.com/a/shrub_03           broad leaves
  https://polyhaven.com/a/shrub_02           narrow leaves
The shoots and conifer needle arrangements are grown here. The other RGB
texture stores per-leaf changes in normal, separate from the open-sky
direction baked at each vertex.
"""
from functools import lru_cache
from pathlib import Path
import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

ASSETS=Path(__file__).resolve().parents[2]/'production/assets/scans'
TILE=512
rng=np.random.default_rng(81490)
r=rng.uniform


def scan(name,kind):
    return np.array(Image.open(next((ASSETS/name/'textures').glob('*_'+kind+'_1k.*'))).convert('RGB'))


def paint_bark(out):
    for typ,asset,tex,albedo in [('beech','tree_small_02','branch',(122,112,97)),
                                  ('pine','pine_sapling_small','bark',(108,92,77))]:
        a=scan(asset,tex+'_diff').astype('f4')
        b=scan(asset,tex+'_nor_gl').astype('f4')
        a=(a-a.mean((0,1)))*(1.43 if typ=='pine' else 1.06)+albedo
        # The older trunks carry patches of pale grey-green lichen. Vary at
        # multiple scales without a lighting direction baked into the scan.
        grain=rng.normal(size=a.shape[:2]).astype('f4')
        pat=sum(s*ndimage.gaussian_filter(grain,s,mode='wrap') for s in (1,4,11,32))
        lichen=np.clip((pat-.81)*3.3,0,.92)[:,:,None]
        a+=lichen*(np.array([41,46,40])+grain[:,:,None]*5)
        image=Image.fromarray(np.uint8(a.clip(0,255)))
        image.save(out/(typ+'Bark.webp'),quality=85,method=5)
        image=Image.fromarray(np.uint8(b))
        image.save(out/(typ+'Grain.webp'),quality=85,method=5)


@lru_cache(None)
def leaves(narrow):
    name='shrub_02' if narrow else 'shrub_03'
    mask=scan(name,'alpha')[:,:,0]
    a=scan(name,'diff').astype('f4')
    n=scan(name,'nor_gl').astype('f4')/127.5-1
    _,labels,boxes,_=cv2.connectedComponentsWithStats(np.uint8(mask>127))
    forms=[]
    for k in ([2,4,6,7,9] if narrow else [1,3,5,6,10,11,12]):
        x,y,w,h,_=boxes[k]
        ys,xs=slice(y,y+h),slice(x,x+w)
        part=np.uint8(labels[ys,xs]==k)*255
        # Exclude padding around UV islands before laying out our own shoots.
        rad=17 if narrow else 9
        part=cv2.morphologyEx(part,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(rad,rad)))
        col=a[ys,xs]
        col=col/np.maximum(col[part>0].mean(0),16)
        # Keep the scanned veins, spots and serrated margin, including their relief.
        tex=np.dstack([col,part.astype('f4')/255,n[ys,xs,:2]])
        forms.append(tex.astype('f4'))
    return forms


def unit(a):
    return a/max(.00001,np.linalg.norm(a))


def side(d):
    return np.array([-d[1],d[0]])


def paint_leaf(img,grain,root,v,w,narrow,pal):
    forms=leaves(narrow)
    src=forms[rng.integers(len(forms))]
    h,b=src.shape[:2]
    base=np.array(root)
    corners=np.stack([base-w,base+w,base+v+w,base+v-w])
    wh=np.array(img.shape[1::-1])
    x,y=np.maximum(0,np.floor(corners.min(0))).astype(int)
    a,c=np.minimum(wh,np.ceil(corners.max(0))).astype(int)
    if a<=x or c<=y:return
    warp=np.stack([w*2/b,-v/h,base-w+v-[x,y]],1)
    leaf=cv2.warpAffine(src,warp,(a-x,c-y),flags=cv2.INTER_LINEAR)
    active=leaf[:,:,3]>.48
    rgb=leaf[:,:,0:3][active]
    nx,ny=leaf[:,:,4:6][active].T
    # Fold along the midrib. Vary leaf hue separately from exposure.
    gy,gx=np.nonzero(active)
    local=(gx+x-base[0])*w[0]+(gy+y-base[1])*w[1]
    across=local/max(1,np.dot(w,w))
    bend=r(-.49,.49)
    tilt=r(-.64,.64)
    fold=np.tanh(across*36)
    gold=r(-.16,.19)
    age=np.array([1+gold,1+gold*.19,1-gold*.61])
    sheen=1+.09*fold*np.sign(bend)+np.abs(across)*.084
    rgb=rgb*pal*age*r(.77,1.19)*sheen[:,None]
    offset=np.outer(bend+nx*.65+fold*r(.08,.38),unit(w))+np.outer(tilt+ny*.48,unit(v))
    N=np.stack([offset[:,0],-offset[:,1],rng.uniform(-.59,.59)+nx*.4],1)
    img[y:c,x:a,:3][active]=rgb.clip(0,255)
    img[y:c,x:a,3][active]=255
    grain[y:c,x:a][active]=np.clip(N*111+128,0,255)


def spray(index):
    S=TILE*2
    rgba=np.zeros((S,S,4),np.uint8)
    bump=np.full((S,S,3),128,np.uint8)
    pine=8<=index<=13
    narrow=6<=index<=7
    young=index>13
    def p(v):return tuple(np.rint(v*S).astype(int))
    def stroke(a,b,width,col,bend=(0,0,0)):
        w=max(1,int(round(width*S)))
        cv2.line(rgba,p(a),p(b),(*np.clip(col,0,255).astype(int).tolist(),255),w)
        cv2.line(bump,p(a),p(b),np.clip(128+np.array(bend)*114,0,255).astype(int).tolist(),w)
    def twig(a,b,w):
        stroke(a,b,w,np.array([102,84,54]))
        stroke(a,b,w*.49,np.array([129,114,80]))
    def fir(start,end):
        d=end-start
        u=unit(d);l=side(u)
        j=r(-.3,.3)
        color=np.array([76,102,65])*r(.77,1.16)
        n=round(np.linalg.norm(d)*363)
        for t in (np.arange(n)+r(.2,.8))/n:
            x=start+d*t
            e=1 if r(0,1)<.5 else -1
            shape=(.36+.66*(1-t*t))
            y=x+(u*r(.48,1.17)+l*(e*r(.07,1.11)+j))*(shape*.038)
            c=color*r(.62,1.32)+np.array([53,42,3])*t**2
            normal=(r(-.81,.81),r(-.76,.91),r(-.52,.51))
            stroke(x,y,r(.0011,.0026),c,normal)
        stroke(start,end,.0029,color*1.1)
    # A bent, tapering leader. Secondary shoots alternate above and below it.
    base=np.array([.5,.987]);tip=np.array([r(.36,.64),.122])
    bend=np.array([r(-.105,.105),0])
    def leader(t):return base+(tip-base)*t+bend*np.sin(t*np.pi)
    limbs=(11+index%4*2) if pine else (11 if narrow else 10)
    stems=[]
    for i in range(limbs):
        t=(i+r(.31,.77))/limbs
        twig(leader(i/limbs),leader((i+1)/limbs),(.019 if pine else .013)*(1-.81*t))
        sign=1 if i%2 else -1
        span=np.interp(t,[0,.36,1],[.21,.34,.031] if pine else [.16,.24,.036])*r(.71,1.17)
        a=leader(t)
        b=a+np.array([span*sign,r(-.25,-.026)*(1-t*.58)])
        b=np.clip(b,.11,.89)
        elbow=(a+b)*.5+np.array([r(-.04,.04),r(-.036,.055)])
        twig(a,elbow,.007)
        twig(elbow,b,.0045)
        stems.append((a,elbow,b))
    blades=[]
    for a,h,b in stems:
        count=(5+index%3) if pine else (8 if narrow else 6)
        for j in range(count):
            u=(j+r(.34,.95))/count
            start=a+(h-a)*(2*u) if u<.5 else h+(b-h)*(2*u-1)
            d=unit((h-a)*(1-u)+(b-h)*u)
            flip=(-1)**j
            v=unit(d*r(.29,1.35)+side(d)*r(.52,1.4)*flip)
            length=(.155 if pine else .207 if narrow else .163)*r(.56,1.21)*(1-u*.12)
            tip=np.clip(start+length*v,.046,.954)
            v=tip-start
            if pine:
                fir(start,tip)
                if j%2==0:
                    m=start+v*.54
                    fir(m,m+.64*v+side(v)*r(-.62,.62))
            else:
                stalk=start+v*.135
                twig(start,stalk+v*.25,.0036)
                radius=r(.55,1.07)*(.167 if narrow else .34)
                blades.append((stalk,v,side(v)*radius))
        if pine:fir(a,b)
    if pine:
        for i in range(6):
            a=leader(.74+.041*i)
            fir(a,a+[r(-.071,.071),r(-.1,-.04)])
    else:
        rng.shuffle(blades)
        palette=np.array([91,121,55] if not young else [113,138,63])
        if narrow:palette=np.array([85,119,72])
        for a,v,w in blades:
            paint_leaf(rgba,bump,a*S,v*S,w*S,narrow,palette*(1.09-.13*a[1]))
    # Disable the wrapping of even obliquely viewed sprays into the next tile.
    rgba[:12]=rgba[-12:]=0
    rgba[:,:12]=rgba[:,-12:]=0
    # Extrude, rather than blacken, RGB outside the alpha support. Store a
    # compact analogue of each folded leaf normal for dapple and glints.
    m=rgba[:,:,3]==0
    closest=ndimage.distance_transform_edt(m,return_distances=False,return_indices=True)
    rgba[:,:,:3][m]=rgba[:,:,:3][tuple(closest[:,m])]
    bump[m]=bump[tuple(closest[:,m])]
    return (cv2.resize(rgba,(TILE,TILE),interpolation=cv2.INTER_AREA),
            cv2.resize(bump,(TILE//2,TILE//2),interpolation=cv2.INTER_AREA))


def atlas(out,tmp):
    paint_bark(out)
    rgba=np.empty((4*TILE,4*TILE,4),np.uint8)
    normals=np.empty((2*TILE,2*TILE,3),np.uint8)
    for i in range(16):
        a,b=spray(i)
        u,v=(i%4)*TILE,(i//4)*TILE
        rgba[v:v+TILE,u:u+TILE]=a
        normals[v//2:(v+TILE)//2,u//2:(u+TILE)//2]=b
        print('shoot',i,round(a[:,:,3].mean()/255,3),flush=True)
    # WebP keeps alpha lossless. The decoder clears the RGB of fully
    # transparent pixels, so retain a single alpha step in the bleed region.
    rgba[:,:,3]=np.maximum(rgba[:,:,3],1)
    Image.fromarray(rgba).save(out/'branches.webp',quality=89,method=5,exact=True)
    Image.fromarray(normals).save(out/'branchFold.webp',quality=84,method=5)
    rgba.tofile(tmp/'shoots.rgba')
