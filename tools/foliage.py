"""Convert the film's original nursery into the game's forest.

Run from the game directory with ../.venv-bornholm/bin/python tools/foliage.py.
The branch meshes include colour, access to the sky and leaf-cluster normals.
The distant textures contain eight views of that same geometry, along with
directional irradiance coefficients so they follow the sun in the game.
"""
from pathlib import Path
import json
import shutil
import subprocess
import sys
import cv2
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.interpolate import CubicSpline

GAME=Path(__file__).resolve().parents[1]
src=GAME.parent/'production/assets/nursery'
out=GAME/'public/world'
tmp=GAME/'tools/.work/forest'
next_build=tmp/'next'
names=[(t,i) for t,n in [('beech',4),('pine',3),('bush',3)] for i in range(n)]
Y=np.array([0.,1.,0.])
rng=np.random.default_rng(4332)
r=rng.uniform


def save(image,path):
    a=np.array(image)
    # Fill guard colour under transparent texels to protect mips and edges.
    alpha=a[:,:,3]
    b=alpha==0
    a[:,:,:3][b]=cv2.dilate(a[:,:,:3],np.ones((7,7),np.uint8))[b]
    Image.fromarray(a).save(path,quality=91,method=5)


def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1.e-6)


def daylight(centres,corners,bush):
    """Sample a two-scale volume of the canopy. An occluded twig leans
    towards the nearest sky opening. A lone shoot keeps its own normal."""
    pitch=.108 if bush else .224
    origin=centres.min(0)-pitch*10
    ijk=((centres-origin)/pitch).round().astype(int)
    density=np.zeros(tuple(ijk.max(0)+12),'f4')
    np.add.at(density,tuple(ijk.T),1)
    fine=ndimage.gaussian_filter(density,1.96)
    broad=ndimage.gaussian_filter(density,4.7)
    def sample(field):
        return ndimage.map_coordinates(field,((corners-origin)/pitch).T,order=1,mode='nearest')
    def blocked(field):
        return np.clip(sample(field)/np.percentile(field[tuple(ijk.T)],94),0,1.24)
    # Above the crown, diffuse skylight arrives through the largest solid angle.
    column=np.cumsum(fine[:,::-1,:],axis=1)[:,::-1,:]
    shade=.24*blocked(column)+.21*blocked(fine)+.12*blocked(broad)
    grad=lambda f:unit(-np.stack([sample(g) for g in np.gradient(f)],axis=1))
    return np.maximum(.33,1-shade),unit(grad(fine)+.79*grad(broad)+Y*.34)


def geometry(typ,idx):
    # The nursery was built by production/director/grow.py. Each tube starts
    # at a complete ring in its indexed triangle list, followed by its children.
    data=np.load(src/(typ+str(idx)+'.npz'))
    v=data['v'][:,[0,2,1]].copy().astype(float)
    v[:,2]*=-1
    f=data['f']
    wood_count=int(np.argmax(data['ids']>0))
    pine=typ=='pine'
    bush=typ=='bush'
    if typ=='beech':
        v*=np.array([(1.1,1,1.13),(1.24,.92,1.16),(1.14,1.07,1.14),(1.31,.86,1.17)])[idx]
        # Older open-grown crowns spread away from the stem.
        spread=np.clip((v[:,1]-2)/8,0,1)
        v[:,[0,2]]*=(1+(.09,.16,.03,.24)[idx]*spread)[:,None]
    if pine and idx==2:
        # An older, wind-sculpted tree with its crown lifted above the path.
        v[:,0]+=np.clip((v[:,1]-3.)*.106,0,1)**2*1.35
    if bush:
        v*=np.array([(1.08,.82,1.14),(1.07,1.08,1.11),(1.23,.87,1.24)])[idx]
    name=typ+str(idx)
    wood=[];faces=[];shoots=[]
    vertex_count=0
    def rings(start,sides,count):
        first=int(f[start,0])
        return v[first:first+count*sides].reshape(count,sides,3)

    def trunk(start,sides,count,gain=1.,root=False,reach=1.,turn=0.,primary=False):
        nonlocal vertex_count
        rings3=rings(start,sides,count)
        centre=rings3.mean(1)
        ring=rings3-centre[:,None]
        thick=np.linalg.norm(ring[0,0])
        if root:
            # Splay the trunk at the ground. Bury its base through the small
            # height differences between the terrain levels of detail.
            ring[0]*=1.57 if pine else 1.11
            centre[0,1]-=.43 if not bush else .15
            ring[1]*=1.09
            if not bush:
                # Interpolate centreline and ring orientation separately, then
                # form irregular flutes where the trunk flares into the roots.
                u=np.arange(count)
                s=np.linspace(0,count-1,count*2-1)
                centre=CubicSpline(u,centre,bc_type='natural')(s)
                ring=CubicSpline(u,ring,bc_type='natural')(s)
                ring=CubicSpline(np.arange(sides+1),np.concatenate([ring,ring[:,:1]],1),
                                 axis=1,bc_type='periodic')(np.arange(0,sides,.5))
                sides*=2
                count=len(s)
                angle=np.arange(sides)*np.pi*2/sides+idx
                h=np.maximum(0,centre[:,1,None])
                ridges=.042*np.sin(angle*3+h*.56)+.025*np.sin(angle*7-h*.46)
                bulge=.17*np.exp(-h*2.7)*(1+np.sin(angle*5+.68*h))
                ring*=1+(ridges+bulge)[:,:,None]
        elif pine:
            length=centre-centre[:1]
            length[:,[0,2]]*=reach
            length[:,1]*=min(1,reach)
            length[:,1]+=np.array([0.,turn*.25,turn])
            centre=centre[0]+length
        elif primary:
            # Round over the swollen collar of each main limb. Retain the
            # original junctions at 1, 2 and 3 along its centreline.
            u=np.array([0.,.31,.67,1.,1.51,2.,2.52,3.])
            centre=CubicSpline(np.arange(count),centre,bc_type='natural')(u)
            ring=CubicSpline(np.arange(count),ring,bc_type='natural')(u)
            ring[:3]*=np.array([1.66,1.42,1.12])[:,None,None]
            count=len(u)
        elif thick>.064:
            # A collar reinforces the base of a large limb.
            ring[0]*=1.35
        pts=centre[:,None]+ring*gain
        radial=unit(np.cross(np.roll(pts,-1,axis=1)-np.roll(pts,1,axis=1),np.gradient(pts,axis=0)))
        # Unwrap with one seam following the grain and a continuous second
        # coordinate measured in metres along the actual curved branch.
        dist=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(centre,axis=0),axis=1))])
        u=np.linspace(0,1,sides+1)+r(.01,1)
        t=dist/np.clip(8*thick,.52,1.89)+r(.01,1)
        uv=np.stack(np.meshgrid(u,t),axis=2)
        tint=np.array([1.,1.,1.])*r(.89,1.09)
        if pine:tint*=np.array([1.13,1.06,.97])
        elif not bush:tint*=np.array([.92,.93,.95])*(.9+.064*idx)
        if not root:tint*=.84
        ground=np.clip(1-pts[:,:,1]/(.29 if bush else 1.1),0,1)
        moss=np.array([.36,.62,.32])[None,None,:]
        col=tint*(1+(moss-1)*ground[:,:,None])
        mesh=np.concatenate([pts,radial,col],axis=2)
        mesh=np.concatenate([mesh,mesh[:,:1]],axis=1)
        mesh=np.concatenate([mesh[:,:,:6],uv,mesh[:,:,6:]],axis=2)
        wood.append(mesh.reshape(-1,11))
        for j in range(count-1):
            for i in range(sides):
                a=vertex_count+(sides+1)*j+i
                faces.extend([(a,a+1,a+sides+2),(a,a+sides+2,a+sides+1)])
        vertex_count+=count*(sides+1)
        return centre

    def shoot(base,d,w,length,tile,angle):
        # The spine and folded edges have separate vertices. Base is the
        # actual attachment on the visible wood, not the crown's centre.
        axis=unit(d)
        side=unit(np.cross(axis,Y))
        if np.linalg.norm(side)<.01:side=np.array([1.,0.,0.])
        side=unit(side*np.cos(angle)+np.cross(side,axis)*np.sin(angle))
        n=unit(np.cross(side,axis))
        if n[1]<0:n=-n
        shoots.append((base,axis,side,n,w,length,tile))

    if not pine:
        stem=trunk(0,11,17,1.14,True)
        for k in range(6):trunk(352+k*24,6,3)
        size=.51 if bush else 1.
        growth=np.random.default_rng(4130+idx)
        def branch(start,depth):
            if depth:
                wide=depth>=2
                if depth==3:
                    # Bend the entire family together so all the laterals
                    # follow the same weight and twist as the main limb.
                    base=rings(start,6,4).mean(axis=1)
                    span=36+3*(36+3*(24+3*36))
                    limb=v[f[start,0]:f[start+span,0]]
                    radial=unit(base[-1]-base[0])
                    transverse=unit(np.cross(Y,radial))
                    reach=np.maximum(0,(limb-base[0])@radial)
                    twist=growth.uniform(-.26,.26)*np.sin(reach*1.72)
                    pull=(1-np.exp(-reach*1.25))*growth.uniform(.08,.51)
                    swing=.19*np.sin(reach*2.15)-pull
                    limb+=transverse*twist[:,None]+Y*swing[:,None]
                line=trunk(start,6 if wide else 4,4,1.16,primary=depth==3)
                if not bush and wide and line[0,1]<7.9 and growth.random()<.78:
                    # Fresh shoots on shaded, exposed lower forks.
                    for j in range(growth.integers(2,6)):
                        k=growth.integers(len(line)-1)
                        d=unit(line[k+1]-line[k])
                        origin=line[k]+growth.random()*(line[k+1]-line[k])
                        direction=unit(.53*d+growth.normal(0,.64,3)-.2*Y)
                        shoot(origin,direction,growth.uniform(.46,.79),growth.uniform(.46,.96),
                              growth.integers(6),growth.uniform(-1.28,1.28))
                start+=36 if wide else 24
                for _ in range(3):start=branch(start,depth-1)
                return start
            # Two peripheral twigs and a central leader emerge from each
            # terminal limb. They share the starting point with the stem.
            twig=rings(start,4,4).mean(axis=1)
            central=unit(twig[-1]-twig[0])
            hue=int(rng.integers(6))
            for j in range(3):
                if j==2:
                    d=unit(central+rng.normal(0,.19,3))
                    length=np.linalg.norm(twig[-1]-twig[0])+size*r(.36,.6)
                else:
                    twig2=rings(start+24+j*6,3,2).mean(axis=1)
                    d=unit((twig2[1]-twig2[0])+central*(.265*size)+Y*r(-.134,.124)*size)
                    length=r(.85,1.24)*size
                if bush:tile=rng.choice([6,7,14,15,hue] if idx!=1 else [14,15,hue])
                else:tile=hue if j==2 else int(rng.integers(6))
                shoot(twig[0],d,r(.78,1.19)*size,length,tile,r(-1.43,1.43))
            return start+36
        start=496
        for _ in range(8 if bush else 16):start=branch(start,2 if bush else 3)
        assert start==wood_count
    else:
        stem=trunk(0,8,28,1.28,True)
        for start in range(432,wood_count,104):
            h=rings(start,5,3)[0,:,1].mean()/stem[-1,1]
            # Lower whorls receive too little light, leaving snapped-off
            # stubs on mature trees. The oldest has a wide, asymmetrical crown.
            dry=h<(.33,.21,.53)[idx] and r(0,1)<(.53,.42,.98)[idx]
            if dry:
                if r(0,1)<.45:
                    trunk(start,5,3,.83,reach=r(.05,.36),turn=r(-.18,.08))
                continue
            reach=r(.85,1.11)
            if idx==2:reach*=.76+1.12*max(0,min(1,(h-.44)*2.87))
            line=trunk(start,5,3,1.1,reach=reach,turn=r(-.24,.31) if idx!=2 else r(-.06,.61))
            root,mid,end=line
            length=np.linalg.norm(end-root)
            limb=unit(end-root)
            cnt=max(4,round(4+length*3.23))
            for k in range(cnt):
                j=min(13,round(k*14/cnt))
                twig=rings(start+20+6*j,3,2).mean(axis=1)
                p=(k+r(.08,.75))/cnt
                origin=root+(mid-root)*(2*p) if p<.5 else mid+(end-mid)*(2*p-1)
                forward=unit((mid-root) if p<.5 else (end-mid))
                dr=unit(twig[1]-twig[0])
                d=unit(dr+forward*r(.21,.89)+Y*(r(-.65,.23)+.48*p*p))
                size=(.68+.13*length)*(1-.21*p)*r(.68,1.22)
                shoot(origin,d,size*r(.65,1.05),size*r(.92,1.38),rng.integers(8,14),r(-1.36,1.36))
            shoot(mid,limb,r(.54,.91),.54*length+r(.32,.66),rng.integers(8,14),r(-.84,.84))
        for step in range(6):
            q=step*np.pi/3
            shoot(stem[-2],Y+.44*np.array([np.sin(q),0,np.cos(q)]),.4,.84,rng.integers(8,14),q)
    # Climbing leaves on the sheltered side of select mature stems.
    climbers=len(shoots)
    if typ=='beech' and idx in (0,3):
        vine=np.random.default_rng(11621+idx)
        for line in range(2 if idx==0 else 1):
            spin=vine.uniform(0,6.28)
            for h in np.arange(.03,vine.uniform(1.7,3.8),.091):
                angle=spin+h*.79+vine.uniform(-.33,.33)
                k=min(len(stem)-1,max(1,np.searchsorted(stem[:,1],h)))
                loc=stem[k-1]+(stem[k]-stem[k-1])*(h-stem[k-1,1])/(stem[k,1]-stem[k-1,1])
                outward=np.array([np.sin(angle),0,np.cos(angle)])
                radius=(.3+.095*np.exp(-3*h))*(1-.05*h)
                direction=Y+outward*.18+np.cross(Y,outward)*vine.uniform(-1.1,1.1)
                shoot(loc+outward*radius,direction,vine.uniform(.23,.48),vine.uniform(.29,.64),
                      int(vine.integers(0,6)),vine.uniform(-.64,.64))
    # Two strips meet at the spine and turn down at different angles.
    # Evergreen shoots also twist axially and bow under their own weight.
    base,d,side,n,w,length,tile=(np.array(q) for q in zip(*shoots))
    count=len(base)
    x,y=np.meshgrid([-1.,0.,1.],[0.,.5,1.] if pine else [0.,1.])
    x,y=x.reshape((1,-1,1)),y.reshape((1,-1,1))
    fold=r(.057,.2,(count,1,1))
    width=w[:,None,None]
    local_side,local_n=side[:,None],n[:,None]
    sag=0.
    if pine:
        bend=np.random.default_rng(9183+idx)
        twist=bend.uniform(-1.2,1.2,(count,1,1))*(y-.43)
        local_side=side[:,None]*np.cos(twist)+n[:,None]*np.sin(twist)
        local_n=n[:,None]*np.cos(twist)-side[:,None]*np.sin(twist)
        sag=Y*length[:,None,None]*np.sin(np.pi*y)*bend.uniform(.08,.22,(count,1,1))
    p=(base[:,None]+d[:,None]*(y-.016)*length[:,None,None]+local_side*x*.5*width
       -np.abs(x)*local_n*width*fold*(.56+.66*y)-sag)
    centres=p.mean(1)
    ao,access=daylight(centres,p.reshape(-1,3),bush)
    ao=ao.reshape(count,-1,1)
    access=access.reshape(count,-1,3)
    # Bend toward the sky, but keep the undersides of overhanging boughs.
    outward=unit(centres*np.array([1.,0.,1.])+Y*(.37 if bush else .9))
    normals=unit(.77*access+.48*outward[:,None]+.48*local_n+.32*x*local_side+Y*.18)
    t=((p[:,:,1]/v[:,1].max()).clip(0,1))[:,:,None]
    shade=(.75+.42*t)*(.44+.68*ao)*r(.72,1.32,(count,1,1))
    age=r(-.18,.21,(count,1,1))
    tint=shade*(np.array([.98,1.,1.])+age*np.array([1.,.22,-.67]))
    if bush:tint*=np.array([.94,1.,.92])*(.57+.56*t)
    if pine:
        tint*=np.array([.88,1.01,1.12])*(.98+.078*idx)
        # Spring growth at the ends catches light before the old needles.
        tint*=1+np.array([.24,.15,-.02])*y*y
    tint*=1+.24*(y-.5)
    tint[climbers:]*=np.array([.71,.96,1.18])
    u=tile[:,None,None]%4+(x+1)*.497+.003
    v0=tile[:,None,None]//4+(1-y)*.994+.003
    attrs=np.concatenate([p,normals,u*.25,1-v0*.25,tint],axis=2)
    np.concatenate(wood).astype('f4').tofile(tmp/(name+'.wood'))
    np.asarray(faces).astype('u4').tofile(tmp/(name+'.faces'))
    attrs.astype('f4').tofile(tmp/(name+'.shoots'))
    radius=np.linalg.norm(p[:,:,[0,2]],axis=2).max()*1.04
    return dict(name=name,radius=round(float(radius),5),top=round(float(p[:,:,1].max()*1.024),5),
                bottom=-.53 if bush else -.93,height=256 if bush else 384)


def bake_canopy(entries):
    # Supersampled attributes are downsampled and padded per view. This is
    # important for the tiny isolated silhouettes seen across farmland.
    color_maps=[]
    irradiance_maps=[]
    for e in entries:
        name=e['name']
        h=e['height']
        raster=np.fromfile(tmp/(name+'.canopy'),dtype='u1').reshape(h,2048,7)
        a=raster[:,:,3]
        mask=a<12
        offsets=ndimage.distance_transform_edt(mask,return_distances=False,return_indices=True)
        raster[mask]=raster[tuple(offsets[:,mask])]
        raster[mask,3]=1
        color_maps.append(raster[:,:,:4])
        irradiance_maps.append(cv2.resize(raster[:,:,4:],(1024,h//2),interpolation=cv2.INTER_AREA))
    Image.fromarray(np.concatenate(color_maps)).save(next_build/'canopy.webp',quality=84,method=5,exact=True)
    Image.fromarray(np.concatenate(irradiance_maps)).save(next_build/'canopyLight.webp',quality=81,method=5)

if __name__=='__main__':
    next_build.mkdir(exist_ok=True,parents=True)
    if '--reuse-shoots' not in sys.argv:
        from forest_sprays import atlas
        atlas(next_build,tmp)
    entries=[geometry(typ,idx) for typ,idx in names]
    (next_build/'grove.json').write_text(json.dumps(entries,separators=(',',':')))
    subprocess.run(['node',str(GAME/'tools/grove.mjs')],check=True)
    bake_canopy(entries)
    if '--stage' not in sys.argv:
        for path in next_build.iterdir():shutil.copy(path,out/path.name)
