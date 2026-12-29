"""Bake the distant elevations from their actual detailed meshes and atlas."""
from adapt import *

def wash_mask(orm):
    """Project the wall mask through the same depth and UVs as the facades.
    Red in the surface map was unused. Reuse it for the old street colours
    with no extra texture in the scene or per-fragment fetch for a mask.
    """
    mask=np.zeros_like(orm)
    x,y,w,h=ISLANDS['bond'][:4]
    mask[y:y+h,x:x+w]=255
    for name in sorted(WASHED):
        data=np.load(WORK/(name+'.cut.npz'))
        p,u,near=data['p'],data['u'],data['near']
        house_atlas(name,p,u,np.ones_like(p),mask,near,False)
    orm[:,:,0]=255-mask[:,:,0]
    return orm

def srgb(a):
    return np.where(a<.0031308,12.92*a,1.055*np.maximum(a,0.)**(1./2.4)-.055)

def linear(a):
    return np.where(a<.04045,a/12.92,((a+.055)/1.055)**2.4)

def render_projection(pos,uv,rgb,atlas,frame,w,h,ss=2,ambient=False,preview=False):
    w*=ss;h*=ss
    frame=frame.copy()
    frame[:2]*=ss
    frame[3,:2]=frame[3,:2]*ss+.5*(ss-1)
    ids=np.empty((h,w),'i');depth=np.empty((h,w),'f');bc=np.zeros((h,w,2),'f')
    lib.project(len(pos),np.ascontiguousarray(pos,'f'),np.ascontiguousarray(frame,'f'),w,h,ids,depth,bc)
    weights=np.stack((1.-bc.sum(axis=2),bc[:,:,0],bc[:,:,1]),axis=2)
    tx=np.einsum('ijk,ijkl->ijl',weights,uv[ids])
    coord=tx*np.array([W,H],dtype='f')-.5
    pig=np.einsum('ijk,ijkl->ijl',weights,rgb[ids])
    sample=cv2.remap(atlas,coord,None,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    c=linear(sample.astype('f')/255.)*pig
    if ambient:
        valid=ids>=0
        # The projection stores occlusion from recesses and projecting sills.
        # It carries no fixed directional sunlight from a specific race time.
        nearby=np.maximum(cv2.dilate(depth,np.ones((13,13),'u1'))-depth,0.)
        shelter=np.clip(nearby*1.123,.0,.226)
        shelter=cv2.GaussianBlur(shelter,(9,9),2.1)
        c*=(1.-shelter[:,:,None])
        if preview:
            c[~valid]=linear(np.array([.301,.351,.407]))
        else:
            c[~valid]=linear(np.array([.743,.623,.493]))
    else:
        c[ids<0]=0.
    return resize(texels(srgb(c)),w//ss,h//ss)

def house_atlas(name,p,uv,rgb,atlas,near,ambient=True):
    width,depth,eave,rise=HOUSES[name]
    for i in range(4):
        box=FACADES[name+str(i)]
        x,y,w,h=box
        a,b=w-16,h-16
        sw,sh=(width,eave) if i<2 else (depth,eave+rise)
        u=[a/sw,.0,.0] if i<2 else [.0,a/sw,.0]
        v=[.0,.0,-b/sh]
        outward=([0,-1,0],[0,1,0],[-1,0,0],[1,0,0])[i]
        translate=[a*.5-.5,b-.5,0.]
        frame=np.array([u,v,outward,translate],dtype='f')
        im=render_projection(p[near],uv[near],rgb[near],atlas,frame,a,b,3,ambient)
        atlas[y:y+h,x:x+w]=cv2.copyMakeBorder(im,8,8,8,8,cv2.BORDER_REPLICATE)

def project_walls(name,p,uv,rgb,walls):
    width,depth,eave,rise=HOUSES[name]
    for i in range(4):
        sw,sh=(width,eave) if i<2 else (depth,eave+rise)
        label=1 if i<2 else 0
        plane=(depth if i<2 else width)*(.5 if i%2 else -.5)
        use=walls&(np.max(np.abs(p[:,:,label]-plane),axis=1)<.01)
        coords=np.stack([p[use,:,1-label]/sw+.5,p[use,:,2]/sh],axis=2)
        uv[use]=put(FACADES[name+str(i)],np.clip(coords,0.,1.))
        rgb[use]=1.

def farm_walls(p,uv,rgb,walls,atlas,near,ambient=True):
    # Project each wing separately so its courtyard, fence and neighbouring
    # barn never cast a permanent silhouette on the other building.
    for j,(cx,cy,width,depth,eave,rise,boxes) in enumerate(WINGS):
        points=p-np.array([cx,cy,.0],dtype='f')
        c=points.mean(axis=1)
        region=near&(np.abs(c[:,0])<width*.5+.52)&(np.abs(c[:,1])<depth*.5+.52)
        for i,(x,y,w,h) in enumerate(boxes):
            a,b=w-16,h-16
            sw=width if i<2 else depth
            sh=eave+(rise if (i<2)==bool(j) else 0.)
            u=[a/sw,.0,.0] if i<2 else [.0,a/sw,.0]
            v=[.0,.0,-b/sh]
            outward=([0,-1,0],[0,1,0],[-1,0,0],[1,0,0])[i]
            frame=np.array([u,v,outward,[a*.5-.5,b-.5,0.]],dtype='f')
            im=render_projection(points[region],uv[region],rgb[region],atlas,frame,a,b,4,ambient)
            atlas[y:y+h,x:x+w]=cv2.copyMakeBorder(im,8,8,8,8,cv2.BORDER_REPLICATE)
            label=1 if i<2 else 0
            plane=(depth if i<2 else width)*(.5 if i%2 else -.5)
            active=walls&(np.max(np.abs(points[:,:,label]-plane),axis=1)<.01)
            coords=np.stack([points[active,:,1-label]/sw+.5,points[active,:,2]/sh],axis=2)
            uv[active]=put(boxes[i],np.clip(coords,0.,1.))
            rgb[active]=1.

def write_cut(name,key,p,n,uv,rgb,mode,mask):
    # Quantise only for welding here. The packer does the final storage grid.
    sign=-1. if name in BOATS else 1.
    xyz=(p[mask][:,:,[0,2,1]]*np.array([sign,1.,-sign],dtype='f'))
    nor=(n[mask][:,:,[0,2,1]]*np.array([sign,1.,-sign],dtype='f'))
    rgba=rgb[mask]
    uv=uv[mask]
    rows=np.concatenate((xyz,nor,uv,rgba),axis=2).reshape(-1,11)
    assert np.isfinite(rows).all() and len(rows)
    rows[:,:3]=np.round(rows[:,:3]*4096.)/4096.
    rows[:,3:6]=np.round(np.clip(rows[:,3:6],-1.,1.)*127.)/127.
    rows[:,6:8]=np.round(np.clip(rows[:,6:8],0.,1.)*65535.)/65535.
    rows[:,8:]=np.round(np.clip(rows[:,8:],0.,1.)*2039.)/2039.
    verts,indices=np.unique(rows,axis=0,return_inverse=True)
    path=WORK/(name+'.'+key)
    with path.open('wb') as stream:
        np.array([len(verts),indices.size],dtype='<u4').tofile(stream)
        verts.astype('<f4').tofile(stream)
        indices.astype('<u4').tofile(stream)
        mode[mask].astype('u1').tofile(stream)

def compile(name,atlas):
    d=np.load(WORK/(name+'.cut.npz'))
    ao=np.load(WORK/(name+'.ao.npy'))
    p,n,u,c,mode=(d[k] for k in ('p','n','u','c','mode'))
    near,far=d['near'],d['far']
    names=d['labels'][d['tags']]
    rgb=(c[:,None,:]*ao[:,:,None]).astype('f')
    if name in HOUSES:
        house_atlas(name,p,u,rgb,atlas,near)
    write_cut(name,'near',p,n,u,rgb,mode,near)
    if name=='farm':
        farm_walls(p,u,rgb,d['wall'],atlas,near)
    if name in HOUSES:
        # Keep the terracotta overhangs, dormer gables, shutters and uncovered
        # ridges. Tiny metal fittings no longer appear at 70 metres.
        project_walls(name,p,u,rgb,d['wall'])
        mode[d['wall']]=4
        stop=(names=='dormer/aperture/box')&((n[:,:,1].mean(axis=1)>-.85)|(d['keys'][d['material']]=='Timber'))
        stop|=(names=='dormer/pitched/poly_yz')&(d['keys'][d['material']]=='Timber')
        stop|=(names=='tilefield/rod')&(name in ('inn','house4'))
        stop|=(names=='tilefield')&(np.ptp(p[:,:,2],axis=1)<.101)
        mode[names=='dormer/aperture/box']=4
        far&=~stop
    write_cut(name,'far',p,n,u,rgb,mode,far)
    print(f'{name:17s} near {near.sum():6d}   far {far.sum():6d}',flush=True)

if __name__=='__main__':
    cv2.setNumThreads(1)
    names=sys.argv[1:] or list(json.loads((WORK/'source.json').read_text()))
    sheet=np.load(WORK/'sheet.npy')
    if (WORK/'complete.npy').is_file() and sys.argv[1:]:
        sheet[:,2048:]=np.load(WORK/'complete.npy')[:,2048:]
    for name in names:compile(name,sheet)
    if 'farm' in names or any(n in HOUSES for n in names):
        np.save(WORK/'complete.npy',sheet)
        Image.fromarray(sheet[:,2048:]).save(WORK/'facades.png')
        save_atlas(sheet,np.load(WORK/'relief.npy'),wash_mask(np.load(WORK/'orm.npy')),np.load(WORK/'emission.npy'))

