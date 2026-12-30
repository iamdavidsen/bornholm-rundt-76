"""One-time game adaptation of the production flight rigs. Blender 5.
   watchtower/blender --python game/tools/flight/capture.py
   Run skins.py separately with Pillow. The game uses only the baked assets.
"""
from pathlib import Path
import math, gzip, json, struct, sys
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = HERE.parents[1]/'public/flight'
OUT.mkdir(exist_ok=True)
sys.dont_write_bytecode=True
sys.path[:0]=[str(ROOT/'watchtower/art/aircraft'),str(ROOT/'crosswind/art/foes')]
import aircraft, needle, needleforge, darkstar, starforge
sys.path.insert(0,str(HERE))
import vanguard
vanguard.install()

# Split vertex corners on paint, hard normals and UV seams. All airframes
# share a single material and draw, except articulated landing gear and
# the four counter-rotating rings of the mothership.
def read(items,key,width,dtype='f'):
    a=np.empty((len(items),width),dtype)
    items.foreach_get(key,a.ravel())
    return a
def rgb8(c):
    return np.clip(np.rint(np.where(c<=.0031308,12.92*c,c**(1/2.4)*1.055-.055)*255),0,255)
def paint(m,k,n):
    key=m.name.split(' • ')[-1]
    c=np.array(m.diffuse_color[:3]);rough=m.roughness;metal=m.metallic
    region=0
    if k=='needle':
        glow=needleforge.GLOW.get(key,0.)
    elif k in darkstar.TYPES:
        glow=starforge.FIRES.get(key,('',0.))[1]
        if not glow and key in ('shell','jet','wing','edge','iron','pit','ash','umber','gold','leaf'):
            region=8
    else:
        glow=m.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value
        if key=='skin':
            region=5+(k=='mako')
        if key in ('ink','tailart'):
            region=n+2*(k=='mako')
            c=np.ones(3)
        if key=='dullglass':
            c=np.array([.131,.087,.069]);metal=.87;rough=.086
    if k=='needle' and glow==0:region=7
    return [*c,rough,metal,glow,region]
def unpack(ob,k,n):
    m=ob.data;m.calc_loop_triangles()
    poly=read(m.loop_triangles,'loops',3,'i').ravel()
    ids=read(m.loops,'vertex_index',1,'i').ravel()[poly]
    mat=read(m.loop_triangles,'material_index',1,'i').ravel()
    colors=np.array([paint(slot.material,k,n) for slot in ob.material_slots])
    M=np.array(ob.matrix_world)
    pos=(read(m.vertices,'co',3)[ids]@M[:3,:3].T+M[:3,3])[:,[0,2,1]]
    pos[:,2]*=-1
    norm=(read(m.corner_normals,'vector',3)[poly]@np.linalg.inv(M[:3,:3]))[:,[0,2,1]]
    norm[:,2]*=-1
    uv=np.zeros((len(poly),2))
    if m.uv_layers.active:
        uv=read(m.uv_layers.active.data,'uv',2)[poly]
    return np.column_stack((pos,norm,uv,np.repeat(colors[mat],3,0)))
def occlusion(p,n,tris,scale):
    # Fixed hemisphere relative to each normal. A short reach keeps the
    # shell bright while recesses and the undersides of fins keep contact.
    tree=BVHTree.FromPolygons(p.tolist(),tris.tolist(),all_triangles=True)
    rays=12
    a=np.arange(rays)*2.39996323
    r=np.sqrt((np.arange(rays)+.45)/rays)
    helper=np.zeros_like(n)
    helper[:,1]=1.
    helper[np.abs(n[:,1])>.923]=[1,0,0]
    t=np.cross(n,helper);t/=np.maximum(.00001,np.linalg.norm(t,axis=1)[:,None])
    v=np.cross(n,t)
    org=(p+n*.0037*scale).tolist()
    ao=np.ones(len(p))
    reach=1.92*scale
    for i in range(rays):
        direction=(t*(r[i]*math.cos(a[i]))+v*(r[i]*math.sin(a[i]))+n*math.sqrt(1.-r[i]*r[i]))
        for j,q in enumerate(direction.tolist()):
            d=tree.ray_cast(org[j],q,reach)[3]
            if d!=None:ao[j]-=.78*(1.-d/reach)/rays
    return np.clip(ao,.3,1.)
parts=[]
data=bytearray()
def bake(key,obs,k,n,omega=0.):
    raw=np.vstack([unpack(o,k,n) for o in obs])
    raw[:,6:8]=np.where((raw[:,14]==0)[:,None],0,raw[:,6:8])
    verts,ind=np.unique(np.round(raw,5),axis=0,return_inverse=True)
    tris=ind.reshape(-1,3)
    p,norm=verts[:,:3],verts[:,3:6]
    metal=verts[:,11:13]
    albedo=verts[:,8:11]
    glow=verts[:,13]
    region=verts[:,14]
    span=max(.1,float(abs(p).max()))
    scale=span/32760.
    ao=occlusion(p,norm,tris,max(.43,span/8.))
    albedo*=np.where(glow>0,1.,ao)[:,None]
    count=len(p)
    assert count<65535 and np.isfinite(verts).all()
    # Store structure-of-arrays for portable, compressible geometry.
    data.extend(np.rint(p/scale).astype('<i2').tobytes())
    data.extend(np.rint(norm*127).clip(-127,127).astype('i1').tobytes())
    data.extend(np.rint(np.clip(verts[:,6:8],0,1)*65535).astype('<u2').tobytes())
    data.extend(rgb8(albedo).astype('u1').tobytes())
    data.extend(np.rint(metal*255).astype('u1').tobytes())
    data.extend(np.rint(np.sqrt(glow)*48).clip(0,255).astype('u1').tobytes())
    data.extend(region.astype('u1').tobytes())
    data.extend(tris.astype('<u2').tobytes())
    parts.append([key,count,len(tris)*3,scale,omega])
    print(key,len(tris),'tris',count,'vertices',flush=True)
def convert(k,n=1):
    if k in ('mako','lark'):
        root=aircraft.spawn(k,n,gear=True,armed=True,detail='far')
        aircraft.gear(root,1)
    elif k=='needle':root=needle.spawn(detail='far')
    else:root=darkstar.spawn(k,detail='far')
    bpy.context.view_layer.update()
    mesh=[o for o in [root,*root.children_recursive] if o.type=='MESH']
    if k in ('mako','lark'):
        gear=[o for o in mesh if o.get('air_part','').startswith('gear')]
        bake(k+str(n),[o for o in mesh if o not in gear],k,n)
        if n==1:bake(k+'Gear',gear,k,n)
    elif k=='eclipse':
        for i,speed in enumerate(sorted(set(o['omega'] for o in mesh))):
            bake(k+str(i),[o for o in mesh if o['omega']==speed],k,n,math.radians(speed))
    else:bake(k,mesh,k,n)

for k in ('lark','mako'):
    for n in (1,2):convert(k,n)
for k in ('needle','talon','anvil','eclipse'):convert(k)
out=OUT/'squadron.bin.gz'
meta=json.dumps(parts,separators=(',',':')).encode('ascii')
out.write_bytes(gzip.compress(struct.pack('<4sI',b'BSA1',len(meta))+meta+data,compresslevel=9,mtime=0))
print(out.name,out.stat().st_size,flush=True)
