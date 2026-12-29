"""Capture the film's procedural architecture as tagged triangle streams.

The read-only film sources use Blender Z up, fronts toward -Y and boats toward
+Y. Store the source frame so the texture baker can use the physical UVs.
No Cycles render, GPU, downloads, scene or survey textures are needed.
"""
from pathlib import Path
from math import *
import sys
import os
import json
import functools
import time
import bpy
import numpy as np

HERE=Path(__file__).resolve().parent
WORK=HERE/'.work'
ROOT=HERE.parents[2]
sys.path[:0]=[str(HERE)]+[str(ROOT/'production'/p) for p in ['locations','director','vehicles']]
sys.dont_write_bytecode=True
import landmarks as L
import street
from street import BLOCKS,street_model

NAMES=['house1','house2','house3','house4','house5','house6','inn','bakery','smokehouse',
       'farm','cutter','cutter2','sailboat','sailboat_open','church','churchyard','lighthouse',
       'mill','aarsdale','dueodde','hammershus',*BLOCKS]
HARBOURS=['klippebris','havnekran','kornlager','bagfyr','nicolai','gudhjem','pakhus',
          'baadehavn','sildehuset','havnekontor','ishus','davit','gods','garn','jolle',
          'varevogn','lastvogn','redning','sildekasser','landgang']
TAGS=[]
STACK=[]
origmesh=L.Kit.mesh
origfinish=L.Kit.finish

def tag(mod,key):
    base=getattr(mod,key)
    @functools.wraps(base)
    def visit(*args,**kwargs):
        STACK.append(key)
        try:return base(*args,**kwargs)
        finally:STACK.pop()
    setattr(mod,key,visit)

def tagged(self,*args,**kwargs):
    if not hasattr(self,'parts'):self.parts=[]
    label='/'.join(STACK or ('plain',))
    if label not in TAGS:TAGS.append(label)
    self.parts.append((len(self.v),len(self.f),TAGS.index(label)))
    return origmesh(self,*args,**kwargs)

def finish(self):
    me=origfinish(self)
    tab=np.asarray(self.parts,np.int32)
    counts=np.diff(np.r_[tab[:,1],len(me.polygons)])
    pg=me.attributes.new("component",'INT','FACE')
    pg.data.foreach_set('value',np.repeat(np.arange(len(tab),dtype='i'),counts))
    me['branch']=tab[:,2].astype(int).tolist()
    me['material_names']=list(self.m.keys())
    return me

L.Kit.mesh=tagged
L.Kit.finish=finish
L.material=functools.lru_cache(maxsize=None)(lambda key:bpy.data.materials.new(str(key)))
for method in ('blade','display','balcony'):
    tag(street,method)
for method in ('label','round','box','cyl','rod','beam','poly_yz','poly_xz','pipe','taper'):
    tag(L.Kit,method)
for method in ('pitched','gutter','aperture','entry','angle_posts','stack','flowers','dormer',
               'sky_window','leaf','geranium','umbel','lantern','sign','awning','hanger',
               'flower_tub','showcase','reed_roof','cone_shakes','fencewall','hedge','marker',
               'fyr_rail','lantern_room','catenary','flag_dk','mill_gallery','mill_light','mill_cap',
               'ring','deck_coil','life','porthole','rig_cut','mooring_details','canvas'):
    tag(L,method)

# Keep the actual roof planes, rakes and projecting eaves, substituting a
# normal-mapped clay sheet for the tens of thousands of individual pantiles.
# The original still runs, preserving its random draws for all later objects.
import inspect
pitched=L.pitched
pitch_spec=inspect.signature(pitched)
def mapped_roof(g,*args,**kw):
    settings=pitch_spec.bind(g,*args,**kw)
    settings.apply_defaults()
    p=settings.arguments
    pitched(g,*args,**kw)
    r=p['rise'];d=p['d']*.5
    x=p['w']*.5+p['ext'];y=d+p['over']
    e=p['eave']-r*p['over']/d;h=p['eave']+r
    width=hypot(y,h-e)
    clay=p['roof']==L.CLAY
    black=clay and g.name in ('house4','inn','Gudhjem • shed 5') and not p['dormer']
    # This tone multiplies the clay sheet's intrinsic firing colour.
    aged={'house1':'f4efe6','house2':'d4c3ac','house3':'dfcbb9','house4':'fff0de',
          'house5':'e4d7cd','house6':'f5ddcf','bakery':'d5bcaf','inn':'f8dac3',
          'apotek':'988a85','radio':'d6bcac','altan':'c6ab92','vaerksted':'b99681',
          'stadsgaard':'f6efdb','fisk':'fff2d6','keramik':'dbb6a4'}
    pigment=aged.get(g.name,'f0e2d5') if clay else '686864'
    STACK.append('tilefield')
    for j in (0,1):
        with g.at(a=pi*j):
            g.mesh([(-x,-y,e+.088),(x,-y,e+.088),(x,0,h+.062),(-x,0,h+.062)],
                [(0,1,2,3)],pigment,L.K_TILE,
                [[(0.,0.),(2*x,0.),(2*x,width),(0.,width)]])
            g.face([(-x,-y,e+.032),(x,-y,e+.032),(x,-y,e+.088),(-x,-y,e+.088)],
                 '79371e' if clay else '454447',L.K_RIDGE)
            for end in (-1,1):
                if black:
                    g.rod((x*end,-y,e+.092),(x*end,0,h+.091),.083,'292727',L.K_GLAZE,n=7)
                else:
                    g.face([(x*end,-y,e+.033),(x*end,0,h+.032),(x*end,0,h+.062),
                           (x*end,-y,e+.088)],'87462a' if clay else '444341',L.K_RIDGE)
    g.rod((-x-.062,0,h+.083),(x+.063,0,h+.083),.133,
          '282524' if black else 'ad4d2a' if clay else '474645',L.K_GLAZE if black else L.K_RIDGE,n=8)
    STACK.pop()
L.pitched=mapped_roof

# Building a sparse second skin on the original station curves is more
# economical and more reliable than collapsing dozens of independent planks.
# In particular, preserve the boot stripe, deck and sheer right to the ends.
draw_hull=L.Hull.draw
def draw_vessel(self):
    self.n=40
    self.s=[self.stern+(self.bow-self.stern)*(.5-.5*cos(i*pi/self.n)) for i in range(self.n+1)]
    STACK.append('hull')
    draw_hull(self)
    STACK.pop()
    STACK.append('seaShell')
    g=self.g
    ys=self.s[::2]
    n=len(ys)
    if self.yacht:
        rows=[(-.861,L.REDOX),(-.06,L.REDOX),(.07,L.NAVY),(.134,self.trim),
              (.735,self.paint),(.797,self.trim),(.93,self.paint),(1.,L.NAVY)]
    else:
        rows=[(-.861,L.REDOX),(-.061,L.REDOX),(.063,L.CHAR),(.132,self.trim),
              (.78,self.paint),(.816,'d7af62'),(.93,self.trim),(1.,L.NAVY)]
    for s in (-1,1):
        vs=[self.point(s,y,u)for u,_ in rows for y in ys]
        fs=[];colour=[]
        for j,(_,tint) in enumerate(rows[1:]):
            for i in range(n-1):
                a=i+n*j
                face=(a,a+1,a+n+1,a+n)
                fs.append(face if s==1 else tuple(reversed(face)))
                colour.append(L.tone(tint,1.))
        g.mesh(vs,fs,self.paint,L.K_TRIM,smooth=True)
        g.c[-len(colour):]=colour
    for y in (ys[0],ys[-1]):
        for (u,_),(v,tint) in zip(rows,rows[1:]):
            g.face([self.point(-1,y,u),self.point(1,y,u),self.point(1,y,v),
                    self.point(-1,y,v)],tint,L.K_TRIM)
    def deck(s,y):
        x,_,_=self.rim(s,y)
        return x*.987,y,self.deck(y)
    for y,t in zip(ys,ys[1:]):
        g.face([deck(-1,y),deck(1,y),deck(1,t),deck(-1,t)],'a37751',L.K_WOOD)
        for s in (-1,1):
            g.face([deck(s,y),deck(s,t),self.rim(s,t),self.rim(s,y)],self.trim,L.K_TRIM)
    STACK.pop()
L.Hull.draw=draw_vessel

rig=L.catenary
def standing_rig(g,p,q,sag=.081,r=.017,c=L.STAY,n=8):
    rig(g,p,q,sag,r,c,n)
    if dist(p,q)>2.:
        STACK.append('seaStay')
        g.rod(p,q,max(.018,r),c,L.K_WOOD,n=3)
        STACK.pop()
L.catenary=standing_rig

# Draw the distant reefing bands on the same curved sections as the film.
canvas=L.canvas
def canvas_projection(g,*args,**kw):
    start=len(g.v);offset=len(g.c)
    canvas(g,*args,**kw)
    STACK.append('seaCanvas')
    rows=[0,7,14,21,27,29,30,33,36,40]
    cols=[0,5,11,16,21]
    for j,k in zip(rows,rows[1:]):
        for a,b in zip(cols,cols[1:]):
            pts=[g.v[start+i*22+x]for i,x in [(j,a),(j,b),(k,b),(k,a)]]
            g.face(pts,L.BONE,L.K_WOOD)
            g.c[-1]=g.c[offset+j*21+a]
    STACK.pop()
L.canvas=canvas_projection

def castle():
    import mantelborg as H
    tag(H.Mason,'stone')
    # The upper ward and its actual mantle, without the film's bespoke hill,
    # lower earthworks and bridge. The game generator supplies the terrain.
    items=[(718,H.tower,H.ANGLE),(719,H.inner,H.ANGLE),(721,H.rooms,H.ANGLE),
           (774,H.curtain,.0),(736,H.brew,.0),(762,H.plumtower,.0),
           (742,H.magazine,.0),(756,H.gatehouse,.0)]
    g=H.Mason('Upper ward',718)
    for seed,fn,angle in items:
        STACK.append(fn.__name__)
        g.r.seed(seed)
        with g.at(a=angle):fn(g)
        STACK.pop()
    return finish(g)

def dueodde():
    import dueodde as D
    class Ready(Exception): pass
    base=D.add_object
    def capture(me,*args,**kwargs):
        raise Ready(me)
    D.add_object=capture
    try:D.lighthouse()
    except Ready as signal:return signal.args[0]
    finally:D.add_object=base

def harbour_model(name):
    import roenne_assets as R
    import roenne_yard as Y
    import harbour as H
    if name in ('varevogn','lastvogn'):
        import roenne_vehicles as V
        # The registered glass and paint are evaluated by the shared atlas.
        original=V.tin
        V.tin=lambda surface:L.material(surface)
        try:return V.van(0) if name=='varevogn' else V.flatbed(1)
        finally:V.tin=original
    if name=='landgang':
        stair=Y.gangway()
        # Move the pivot from the ship's water line to the stairway.
        for p in stair.vertices:
            p.co.x+=11.348
            p.co.y+=6.787
            p.co.z-=2.44
        return stair
    if name=='gudhjem':
        import chapel
        # Bake the nave's overlapping slates into rows. The geometry at the
        # eaves and the completely separate belfry and apse are left intact.
        original=chapel.slate
        def slate(g):
            w,run,h=10.132,5.359,4.64
            for side in (-1,1):
                with g.at(a=pi if side>0 else 0):
                    g.poly_yz([(-run,h-.135),(0.,9.317),(0.,9.475),(-run,h+.04)],-w,w,'333335',L.K_TAR)
                    for j in range(26):
                        t=j/26;u=min(1.,(j+1.12)/26)
                        y=run*(t-1);v=run*(u-1)
                        a=h+4.812*t+.068;b=h+4.812*u+.025
                        color=('535353','494949','4b4949','47474a','505151')[j%5]
                        g.mesh([(-w,y,a-.045),(w,y,a-.045),(-w,y,a),(w,y,a),(w,v,b),(-w,v,b)],
                               [(0,1,3,2),(2,3,4,5)],color,L.K_CUT)
                    for s in (-1,1):
                        g.beam((w*s,-run,h+.036),(w*s,0,9.488),.104,.126,chapel.COPPER,L.K_METAL)
                    L.gutter(g,20.208,run*2+.054,h,.037)
        chapel.slate=slate
        try:
            root=chapel.make()
            return next(o for o in root.children if o.type=='MESH').data
        finally:
            chapel.slate=original
    if name=='nicolai':
        from mathutils import Vector
        original=R.tiles
        def hips(g,a,b,c,d,*args,**kw):
            # Coordinate each trapezoid on a single clay field, aligning
            # the courses with its own horizontal eave.
            a,b,c,d=map(Vector,(a,b,c,d))
            u=(b-a).normalized()
            v=(c-a-u*u.dot(c-a)).normalized()
            normal=u.cross(v)
            corners=[a,b,c] if (c-d).length<.001 else [a,b,c,d]
            pts=[(u.dot(p-a),v.dot(p-a)) for p in corners]
            x=min(p[0] for p in pts)
            STACK.append('tilefield')
            try:
                g.face([p+normal*.057 for p in corners],'f1e0cf',L.K_TILE,uv=[(a-x,b) for a,b in pts])
            finally:STACK.pop()
        R.tiles=hips
        try:return R.nicolai()
        finally:R.tiles=original
    return {
        'klippebris':R.ferry,'havnekran':Y.crane,'kornlager':Y.silos,'bagfyr':R.bagfyr,
        'baadehavn':R.harbour_office,'pakhus':lambda:Y.bonded(0),
        'ishus':lambda:H.cabin_mesh(0),'havnekontor':lambda:H.cabin_mesh(2),
        'sildehuset':lambda:H.cabin_mesh(3),'davit':lambda:H.yard_gear('davit'),
        'gods':lambda:Y.freight(0),'garn':lambda:H.yard_gear('nets'),'jolle':lambda:H.yard_gear('dinghy'),
        'redning':lambda:H.dock_prop('rescue'),'sildekasser':lambda:H.dock_prop('boxes'),
    }[name]()

def build(name):
    if name in BLOCKS:return [(street_model(name),1.)]
    if name in HARBOURS:return [(harbour_model(name),1.)]
    if name=='hammershus':return [(castle(),1.)]
    if name=='dueodde':return [(dueodde(),1.)]
    if name=='aarsdale':
        import aarsdale as A
        root=A.mill()
        scale=.825
    else:
        root=L.make(name)
        scale=1.
    primary=next(o for o in root.children if o.type=='MESH')
    meshes=[(primary.data,scale)]
    if name in ('mill','aarsdale'):
        rotor=next(o for o in root.children_recursive if o.type=='MESH' and o!=primary)
        meshes.append((rotor.data,scale))
    return meshes

def gather(attr,key,shape=1,dtype='f'):
    values=np.empty((len(attr),shape),dtype)
    attr.foreach_get(key,values.ravel())
    if shape==1:return values.ravel()
    return values

def record(name,mesh,scale):
    mesh.calc_loop_triangles()
    xyz=gather(mesh.vertices,'co',3)*scale
    tri=gather(mesh.loop_triangles,'vertices',3,'i')
    fac=gather(mesh.loop_triangles,'polygon_index',1,'i')
    corner=gather(mesh.loop_triangles,'loops',3,'i')
    norm=gather(mesh.corner_normals,'vector',3)
    uv=gather(mesh.uv_layers[0].data,'uv',2)
    rgb=gather(mesh.attributes['Baltic tint'].data,'color',4)[:,:3]
    mats=gather(mesh.polygons,'material_index',1,'i')
    part=gather(mesh.attributes['component'].data,'value',1,'i')
    branch=np.array(mesh['branch'],np.int32)
    keys=list(mesh['material_names'])
    np.savez(WORK/(name+'.npz'),xyz=xyz,tri=tri,fac=fac,corner=corner,norm=norm,uv=uv,
             rgb=rgb,mats=mats,part=part,branch=branch,keys=keys,tags=TAGS)
    sign=-1. if name in ('cutter','cutter2','sailboat','sailboat_open') else 1.
    game=xyz[:,[0,2,1]]*[sign,1.,-sign]
    minimum=game.min(0).round(3)
    maximum=game.max(0).round(3)
    print(f'{name:17s} {len(xyz):7d} v  {len(tri):7d} tris  {len(branch):6d} parts   {minimum} → {maximum}',flush=True)
    return dict(name=name,min=minimum.tolist(),max=maximum.tolist(),triangles=len(tri))

def main():
    WORK.mkdir(exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    names=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    report={}
    for name in names or NAMES+HARBOURS:
        for i,(mesh,scale) in enumerate(build(name)):
            key=name+'-sails' if i else name
            report[key]=record(key,mesh,scale)
    path=WORK/'source.json'
    if names and path.is_file():
        report={**json.loads(path.read_text()),**report}
    path.write_text(json.dumps(report,indent=2))

if __name__=='__main__':
    try:main()
    except Exception:
        import traceback
        traceback.print_exc()
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(1)
    sys.stdout.flush()
    os._exit(0)

