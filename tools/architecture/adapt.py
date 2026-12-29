"""Reduce procedural meshes, project measured materials and build the LOD cuts."""
from atlas import *
from street import WASHED
import ctypes as C
from math import *
import sys
import time
from functools import lru_cache

lib=C.CDLL(str(WORK/'raster.so'))
arr=np.ctypeslib.ndpointer
f=arr(dtype='f',flags='C_CONTIGUOUS')
i=arr(dtype='i',flags='C_CONTIGUOUS')
lib.visible.argtypes=[C.c_int,f,C.c_int,f,C.c_int,C.c_int,i]
lib.visible.restype=None
lib.project.argtypes=[C.c_int,f,f,C.c_int,C.c_int,i,f,f]
lib.project.restype=None
BOATS={'cutter','cutter2','sailboat','sailboat_open'}

def visible(p,name):
    visible=np.zeros(len(p),'i')
    lo=p.min(axis=(0,1))
    hi=p.max(axis=(0,1))
    center=.5*(lo+hi)
    length=np.linalg.norm(hi-lo)+.148
    ppm=76 if name in HOUSES else 42
    size=int(np.clip(length*ppm,464,1354))
    axes=[]
    for el,bearings,shift in ((-8,8,.014),(4,12,.0),(23,8,.17),(47,7,.35),(79,4,.02)):
        s=sin(radians(el))
        e=cos(radians(el))
        for j in range(bearings):
            a=tau*(j+shift)/bearings
            right=np.array([cos(a),sin(a),0.])
            eye=np.array([sin(a)*e,-cos(a)*e,s])
            up=np.cross(eye,right)
            axes0=np.stack([right*(size/length),-up*(size/length),eye])
            translate=np.array([.5*size,.5*size,.0])-axes0@center
            axes.append(np.vstack([axes0,translate]))
    lib.visible(len(p),np.ascontiguousarray(p,'f'),len(axes),np.array(axes,'f'),size,size,visible)
    return visible

def put(island,uv):
    x,y,w,h=island[:4]
    uv=uv.copy()
    uv[...,0]=(x+8.5+uv[...,0]*(w-17.))/W
    uv[...,1]=(y+8.5+(1.-uv[...,1])*(h-17.))/H
    return uv

def periodic(uv,faces,period,offset):
    # Keep one continuous mapping across the triangles of a polygon. Where a
    # large wall is wider than one surface sheet it spans the sheet just once.
    count=int(faces.max()+1)
    lo=np.full((count,2),1.e7,'f')
    hi=-lo.copy()
    np.minimum.at(lo,faces,uv.min(axis=1))
    np.maximum.at(hi,faces,uv.max(axis=1))
    lo,hi=lo[faces],hi[faces]
    size=np.maximum(hi-lo,1.e-5)
    delta=period-size
    frac=(lo+offset)%1.
    start=frac+np.maximum(0.,np.floor((delta-frac)*.5))
    start=np.minimum(start,np.maximum(0.,delta))
    return np.clip((uv-lo[:,None,:]+start[:,None,:])/np.maximum(period,size)[:,None,:],.0,1.)

def mapped(name,p,ids,keys,uv,tints,fac,materials,branch,parts,taglist):
    settings={'Red clay':'tile','Plaster':'wash','Whitewash':'wash','Rendered brick':'bond',
          'Pitch and salt':'granite','Tarred':'grain','Paint':'grain','Timber':'grain',
          'Reed':'reed','Stonework':'granite','Sandstone':'nexo','Brick':'brick',
          'Granite':'fieldstone','Mantel brick':'castle','Crown glass':'interior',
          'Windows':'glass','Lantern':'lamp','Fresnel':'fresnel','Fired caps':'cap',
          'Black glaze':'glaze','Turf':'leaf','Hollyhocks':'leaf','Zinc':'metal','Iron':'iron'}
    choices=list(ISLANDS)
    material=np.array([choices.index(settings.get(k,'plain')) for k in keys])[materials]
    if name in WASHED:
        # Isolate the original wall pigment from mouldings, sash paint,
        # downpipes and dormer trim. Rendered masonry has its own UV island.
        shell=(taglist[branch[parts]]=='pitched/poly_yz')&np.isin(keys[materials],['Plaster','Rendered brick'])
        pigment=tints[shell][0]
        washed=np.all(np.abs(tints-pigment)<.001,axis=1)&np.isin(keys[materials],['Plaster','Rendered brick'])
        material[washed]=choices.index('bond')
        tints[washed]=1.
    shakes=np.array(['cone_shakes/cyl' in key for key in taglist])[branch[parts]]
    material[shakes]=choices.index('shake')
    if name=='smokehouse':material[material==choices.index('tile')]=choices.index('shake')
    result=np.zeros_like(uv)
    seed=sum(ord(c)*(j+1) for j,c in enumerate(name))
    for j,key in enumerate(choices):
        mask=material==j
        if not mask.any():continue
        region=ISLANDS[key]
        original=uv[mask]
        if key=='tile':
            cap=original.max(axis=1)
            den=np.array([.233*64,.342*24])
            coords=original/np.maximum(den,cap)[:,None,:]
            # Match the fired clay tone after filmic exposure.
            tints[mask]*=1.044
        elif key=='shake':
            if name=='smokehouse':
                coords=original/np.maximum(np.array([18.4,6.]),original.max(axis=1))[:,None,:]
            else:
                q=p[mask]
                groups=parts[mask]
                n=int(groups.max()+1)
                a=np.full((n,3),1.e8);b=-a.copy()
                np.minimum.at(a,groups,q.min(1))
                np.maximum.at(b,groups,q.max(1))
                ext=b[groups]-a[groups]
                middle=.5*(a[groups]+b[groups])
                theta=np.arctan2(q[:,:,0]-middle[:,None,0],middle[:,None,1]-q[:,:,1])/tau
                wrap=theta.max(1)-theta.min(1)>.6
                theta[wrap]%=1.
                turns=np.maximum(1,np.rint(ext[:,0]*pi/7.6))
                angle=theta*turns[:,None]
                angle-=np.floor(angle.min(axis=1,keepdims=True))
                head=(q[:,:,2]-a[groups,None,2])/np.maximum(ext[:,None,2],.013)
                coords=np.stack((angle,head),axis=2)
                tints[mask]=np.array([.079,.077,.068])
        elif key=='interior':
            coords=original
            tints[mask]=.932
        elif key in ('wash','bond','fieldstone','nexo','castle','brick','grain','granite','reed'):
            phase=np.array([seed*.23317%1.,seed*.11931%1.])
            coords=periodic(original,fac[mask],np.array(region[4:]),phase)
            if key=='grain':tints[mask]*=1.035
            if key=='nexo' and name=='lighthouse':tints[mask]*=1.21
            if key=='wash' and name=='dueodde':tints[mask]*=.946
        else:
            coords=original*.0+.5
        result[mask]=put(region,np.clip(coords,0.,1.))
    return result,np.clip(tints,0.,1.)

def is_part(tags,rule):
    return np.array([rule(k)for k in tags])

def load(name):
    data=np.load(WORK/(name+'.npz'))
    src={k:data[k] for k in data.files}
    return src

def ranges(xyz,tri,groups,count):
    lo=np.full((count,3),1.e6,'f');hi=-lo
    q=xyz[tri]
    np.minimum.at(lo,groups,q.min(axis=1))
    np.maximum.at(hi,groups,q.max(axis=1))
    return lo,hi

def adapt(name):
    d=load(name)
    src,fac,tri,corner=d['xyz'],d['fac'],d['tri'],d['corner']
    part=d['part'][fac]
    keys=d['keys']
    tags=d['tags']
    branch=d['branch']
    branch_names=tags[branch]
    lo,hi=ranges(src,tri,part,len(branch))
    span=hi-lo
    centre=.5*(lo+hi)
    radius=np.linalg.norm(span,axis=1)
    x,y,z=centre.T
    z0=lo[:,2];z1=hi[:,2]
    dx,dy,dz=span.T
    longest=np.max(span,axis=1)
    middle=np.sort(span,axis=1)[:,1]
    area=np.bincount(part,np.linalg.norm(np.cross(src[tri[:,1]]-src[tri[:,0]],src[tri[:,2]]-src[tri[:,0]]),axis=1)*.5,minlength=len(branch))
    girth=area/np.maximum(longest,1.e-6)
    matidx=d['mats'][fac]
    typeid=np.zeros(len(branch),'i')
    typeid[part]=matidx
    kinds=keys[typeid]
    def mat(*values):return np.isin(kinds,values)
    def has(*parts):return np.array([any(part in tag for part in parts)for tag in tags])[branch]
    def tagged(*b):return np.isin(branch_names,b)
    # Discard the original high-order roof geometry only after its complete
    # random sequence has been evaluated. The new sheet uses the same slope.
    keep=~(has('pitched/rod')&mat('Fired caps','Black glaze'))
    keep&=~(mat('Red clay')&~has('tilefield'))
    keep&=~tagged('cone_shakes','reed_roof/rod/round')
    keep&=~(has('reed_roof/rod')&mat('Timber')&(longest<.57))
    # Mill railings, boat rigging and silhouettes have a lower
    # projected threshold than hinges and hidden interior material stacks.
    text=has('label')
    leaf=mat('Hollyhocks')
    wire=has('catenary','flag_dk','rig_cut','fyr_rail','awning')
    core=has('tilefield')|mat('Crown glass','Whitewash','Granite','Brick','Sandstone',
                              'Mantel brick','Rendered brick','Plaster','Pitch and salt','Reed')
    if name in BOATS:
        keep&=(radius>.125)|wire|text|mat('Windows')
        keep&=~has('deck_coil')
        keep&=~(has('ring')&(radius<.423))
    elif name=='hammershus':
        keep&=~(has('stone')&((radius<.786)|(girth<.485)))
        keep&=~has('/round')
    elif name=='churchyard':
        keep&=~has('hedge/round','fencewall/round')
        keep&=~(radius<.217)
    else:
        keep&=(radius>.107)|text|leaf|core|wire|mat('Windows','Lantern','Fresnel')
        keep&=(girth>.038)|text|leaf|core|wire
        keep&=~(has('aperture/rod','aperture/cyl','aperture/geranium/rod')&(longest<.137))
        keep&=~(has('geranium/umbel')&(radius<.048))
        keep&=~(has('aperture/geranium/leaf')&(radius<.118)&(np.arange(len(keep))%3!=0))
        keep&=~(tagged('leaf')&(radius<.095)&(np.arange(len(keep))%3!=0))
        if name=='farm':keep&=~has('ring')
    # Keep narrow, structurally important parts from being folded or pruned.
    # Alternate surfaces are generated directly on the source section curves.
    essential=np.zeros(len(branch),bool)
    alternate=np.zeros(len(branch),bool)
    # One solid chimney shaft with its bottom stone cap survives in the
    # distance. The four tiny corner risers and second slab are near-only.
    stack=has('stack/box')&((dz>.74)|((dx>.83)&(dz>.062)&(dz<.082)))
    if name in HOUSES:
        essential=stack
        keep|=has('display','blade')&(radius>.057)
    elif name=='farm':
        shell=tagged('poly_yz')|(tagged('pitched/poly_yz')&(dx>7.93))
        plinth=tagged('box')&mat('Granite')&(longest>17.)
        rails=tagged('taper','beam/poly_xz','box')&mat('Timber')&((x<-16.27)|(y<-10.571))
        rails|=tagged('box','beam/poly_xz')&(x>-8.1)&(x<-5.1)&(y<-8.)&mat('Timber')
        essential=shell|plinth|stack|(rails&(z1<1.61))
    elif name=='churchyard':
        essential=tagged('box')&mat('Stonework')&(longest>2.8)&(z1<.162)
        essential|=tagged('fencewall/box','hedge/taper')
    elif name=='church':
        essential=(z1>23.1)&~tagged('cone_shakes')
        essential|=mat('Whitewash')&(longest>2.61)
    elif name=='lighthouse':
        essential=tagged('lantern_room','lantern_room/cyl','lantern_room/round')&(z1>17.71)
    elif name=='hammershus':
        essential=tagged('curtain','gatehouse','inner','magazine','brew','plumtower','rooms','tower')
        essential&=mat('Granite','Mantel brick','Sandstone','Stonework')&(area>.043)
    elif name in ('havnekran','davit'):
        # Jibs and the four falls of the hook may only be a pixel wide.
        essential=has('rod','beam')&(longest>.94)
    elif name=='klippebris':
        essential=has('flag_dk') | (has('rod')&(longest>6.1)&(z1>12.2))
        essential|=tagged('box')&mat('Windows')
    elif name in ('varevogn','lastvogn'):
        essential=(has('ring')&(longest>.52)&mat('Tarred'))|tagged('plain')
    elif name=='garn':
        essential=has('rod')&(longest>1.0)
    elif name=='jolle':
        essential=tagged('plain','beam/poly_xz')
    elif name=='landgang':
        essential=has('beam')|mat('Timber')
    elif name=='redning':
        essential=tagged('box')
    elif name=='gudhjem':
        # The little eastern turret is a separate masonry shaft, behind
        # the eaves from ground level. Preserve the shaft, its stepped cap,
        # bell posts and the hip surfaces even when reducing the roof.
        essential=(z1>8.38)&(x>8.24)&tagged('box','plain','cyl')
        essential|=(x<-6.93)&(z1>9.51)&tagged('box','taper','plain','cyl')
        essential|=(z0>20.73)&tagged('rod')&mat('Iron')
    elif name=='nicolai':
        essential=has('tilefield')|((longest>4.1)&mat('Whitewash'))
        # The flared octagonal skirt and needle must meet at both LODs.
        # Retain the panels and finial, simplify the solder seams.
        essential|=(z0>19.81)&tagged('plain','cyl','poly_xz')
    elif name in BOATS:
        alternate=has('seaShell','seaCanvas','seaStay')
        essential=(has('rod','cyl')&(longest>1.22)&(z1>2.13)&~has('catenary','canvas'))
        essential|=has('flag_dk')
    keep|=essential|alternate
    keep&=(area>1.e-8)
    # Capture genuine hidden-surface masks. Retain all window bores and
    # projecting roof volumes whose back sides may be seen by the low camera.
    selected=(keep&~alternate)[part]
    q=src[tri[selected]]
    hits=visible(q,name)
    scores=np.bincount(fac[selected],weights=hits,minlength=len(d['part']))
    seen=scores[fac]>.01
    floor=-1.98 if name in BOATS else -.85
    if name.endswith('-sails'):floor=-99.
    ground=src[:,2][tri].max(axis=1)>floor
    main=core|(radius>4.67)
    if name=='hammershus':
        main=~has('/stone','/box','/poly_xz','/round')
    if name in BOATS:
        main|=tagged('hull','plain','canvas')|has('flag_dk')
    use=selected&ground&(seen|main[part])
    if name in HOUSES:
        use&=~(has('umbel')[part]&(scores[fac]<.83))
    # Select a second silhouette. House facades are projected directly from
    # their full near LOD. Storeys and shop lettering therefore survive.
    if name in HOUSES:
        shell=tagged('pitched/poly_yz')&mat('Plaster','Rendered brick','Whitewash')
        lod=shell|(tagged('pitched/poly_yz')&mat('Timber'))|tagged('tilefield')
        lod|=tagged('tilefield/rod')&mat('Fired caps','Black glaze')&(radius>2.171)
        lod|=tagged('box')&((z0<-.1)&(radius>5.))
        lod|=stack
        lod|=tagged('dormer/box')&(dz>1.3)&(dx>1.)
        lod|=tagged('dormer/pitched/poly_yz')|tagged('dormer/tilefield')
        lod|=tagged('dormer/aperture')&mat('Crown glass')
        lod|=tagged('dormer/aperture/box')&mat('Timber')&(radius>1.264)
        lod|=tagged('dormer/aperture/box')&mat('Paint')&(middle>.031)
        lod|=tagged('sky_window/box')&mat('Windows','Timber','Paint')&(radius>.61)
        lod|=tagged('awning')&(longest>.281)&(z1>2.19)
        if name=='smokehouse':
            lod|=tagged('taper')&(dz>.3)
            lod|=tagged('box')&(z0>7.)&((dz>.105)|(z0>11.14))
            lod|=tagged('box')&mat('Tarred')&(dx>3.)
        low=lod[part]&ground&selected
        wall=shell[part]
    else:
        wall=np.zeros(len(fac),bool)
        if name=='hammershus':
            lod=~has('/stone','/poly_xz','/round','/box')|(has('/box')&(radius>2.8))
            low=lod[part]&ground&selected
        elif name=='farm':
            lod=tagged('reed_roof','reed_roof/rod')&mat('Reed')
            lod|=tagged('reed_roof/poly_xz','tilefield','tilefield/rod')
            lod|=tagged('box')&mat('Reed')
            low=lod[part]&ground&selected
            wall=shell[part]
        elif name in BOATS:
            lod=((radius>.424)&(girth>.19))|tagged('plain')|mat('Windows')|has('flag_dk')
            lod|=(radius>1.32)&(girth>.076)
            lod&=~has('label','ring','/round','hull','catenary','canvas')
            low=(use&lod[part])|alternate[part]
        elif name.endswith('-sails'):
            use=selected
            low=use&((radius>.519)|(girth>.481))[part]
        else:
            lod=(radius>.627)&(girth>.186)
            lod|=core|(radius>2.214)&(girth>.118)
            lod|=mat('Windows','Fresnel')
            lod&=~has('marker','round','label','hedge/','flowers','leaf','antenna','ring')
            lod&=~(has('aperture/box')&(girth<.387))
            lod&=~(has('fencewall')&~tagged('fencewall/box'))
            lod&=~(has('cone_shakes/box'))
            if name in ('lighthouse','dueodde'):lod|=has('fyr_rail')&(radius>2.134)
            if name in ('sildehuset','ishus','havnekontor','baadehavn','pakhus'):
                lod&=(girth>.367)|(longest>3.1)|mat('Windows','Plaster')
            if name=='nicolai':lod&=(girth>.53)|(longest>2.44)|mat('Windows')
            if name=='sildekasser':lod|=tagged('box')
            low=use&lod[part]
    stable=essential[part]&selected&ground
    use|=stable
    low|=stable
    allids=use|low
    selected=allids.nonzero()[0]
    p=src[tri[selected]]
    nor=d['norm'][corner[selected]]
    tint=d['rgb'][fac[selected]]
    uvs=d['uv'][corner[selected]]
    uv,c=mapped(name,p,selected,keys,uvs,tint,fac[selected],matidx[selected],branch,part[selected],tags)
    tri_area=np.linalg.norm(np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0]),axis=1)*.5
    # Grouping preserves thin lettering and the roof trim when reducing.
    group=np.zeros(len(branch),np.uint8)
    group[(radius<1.6)|has('cone_shakes','ring','rod','round','cyl','reed_roof')]=1
    group[text]=2
    group[core]=3
    group[has('tilefield')|tagged('awning')]=4
    group[has('display','blade','balcony')]=4
    if name.endswith('-sails'):group[:]=4
    if name=='hammershus':
        group[has('/stone','/box','/poly_xz')]=1
    if name in BOATS:
        group[tagged('hull')&(longest>8.)&mat('Paint')]=4
    if name in ('klippebris','varevogn','lastvogn','gudhjem','nicolai','baadehavn'):
        # A half-collapsed window leaves an obvious diagonal on a white facade.
        group[mat('Windows')&(girth>.36)]=4
    # Keep the four small corner supports under each of the farm's stone
    # chimney caps. Pruning them leaves a slab suspended above the roof.
    if name=='farm':group[has('stack/box')]=4
    group[essential|alternate]=4
    mode=group[part[selected]]
    raw=WORK/(name+'.cut.npz')
    near=use[selected]&(tri_area>1.e-9)
    far=low[selected]&(tri_area>1.e-9)
    np.savez(raw,p=p,n=nor,u=uv,c=c,near=near,far=far,mode=mode,wall=wall[selected],
             tags=branch[part[selected]],labels=tags,material=matidx[selected],keys=keys)
    print(f'{name:17s} {len(selected):6d} kept   {near.sum():6d} near   {far.sum():6d} far   {wall.sum():2d} main walls',flush=True)

if __name__=='__main__':
    cv2.setNumThreads(1)
    for name in sys.argv[1:] or list(json.loads((WORK/'source.json').read_text())):
        adapt(name)

