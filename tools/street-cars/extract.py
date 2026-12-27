"""Read the actual film rigs in Blender and freeze the neutral pose in metres.

Every corner keeps its split normal and the original screen-print coordinate.
The two glazing materials remain separate from the bodywork. Wheels are taken
in their own space so a single rim can be spun at each corner.
"""
import json
import os
import sys
import time
from pathlib import Path
import numpy as np
import bpy

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
PROJECT=HERE.parents[2]
sys.path[:0]=[str(PROJECT/'production'/'vehicles'),str(HERE)]
from cars import Car, Batch, V, X, Y, Z, seq, frame
from coach import Street
from entries import MODELS,MARQUES
import patina

WORK=HERE/'.work'
TO_GAME=np.array([[1.,0.,0.],[0.,0.,1.],[0.,-1.,0.]])

def grab(items,name,width=1,dtype='f4'):
    out=np.empty(len(items)*width,dtype)
    items.foreach_get(name,out)
    return out.reshape(-1,width) if width>1 else out

def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-8)

def connected(faces,count):
    # Label physically separate pieces such as the screws and grill wires
    # so we can drop only the ones smaller than a pixel at a given range.
    parent=np.arange(count,dtype='i4')
    while True:
        root=parent[faces]
        lo=root.min(axis=1)
        if not np.any(lo!=root.max(axis=1)):break
        for j in range(3):np.minimum.at(parent,root[:,j],lo)
        while True:
            nxt=parent[parent]
            if np.array_equal(nxt,parent):break
            parent=nxt
    return parent

def vals(v):
    return [round(float(c),6) for c in v]

def paint(m):
    p=m.node_tree.nodes.get('Principled BSDF')
    if not p:return {'color':vals(m.diffuse_color[:3]),'metal':0.,'rough':.45,'coat':0.}
    return {'color':vals(p.inputs['Base Color'].default_value[:3]),
            'metal':round(p.inputs['Metallic'].default_value,4),
            'rough':round(p.inputs['Roughness'].default_value,4),
            'coat':round(p.inputs['Coat Weight'].default_value,4)}

def inner_trim(car,rig):
    """Close the area below the film camera's hood line for a playable cockpit."""
    m=Batch(car)
    span=seq(50,-1.,1.)
    def cowl(q,t):
        rubber=car.wind(True,q,0.)
        lip=V((q*.711,car.dash_y+.139,car.dash_z+.061))
        end=rubber+Y*.002-Z*.004
        v=lip.lerp(end,t)
        v.z-=.0061*t*(1.-t)
        return v
    m.surf(cowl,span,6,'hide')
    m.grid([[car.wind(True,q,0.)-Z*z for q in span] for z in (0.,.096)],'black')
    m.pipe([car.wind(True,q,0.)-Y*.011-Z*.005 for q in span],.011,'black',12)
    m.pipe([cowl(q,.697)+Z*.001 for q in span],.0018,'black',7)
    # Cloth backing to the printed sun strip. This stops the outside
    # graphics being read in reverse through the top of the windscreen.
    m.surf(lambda u,t:car.wind(True,u,t)-Y*.004-Z*.004,
           seq(40,-.966,.966),seq(6,.843,.997),'black')
    for sign in (-1,1):
        path=[car.wind(True,sign,t)-X*(sign*.005)-Y*.019-Z*.007 for t in seq(23)]
        m.pipe(path,.0295,'hide',16)
        m.pipe([p-X*(sign*.023)-Y*.019 for p in path],.0018,'black',7)
        # A continuous padded window sill conceals the door shell from eye
        # height. Its slightly rounded edge catches the low afternoon sun.
        bead=[car.sideglass(sign,u,0)-Z*.006 for u in seq(42)]
        m.grid([[p-X*(sign*x)+Z*z for p in bead] for x,z in (
            (-.005,-.033),(-.003,0.),(.011,.005),(.023,.002),(.033,-.006),(.035,-.028))],'hide')
        m.pipe([p-X*(sign*.034)-Z*.017 for p in bead],.002,'black',7)
    # A taut anti-glare pad with a stitched leading return, built as a grid
    # so the gauge shadows don't interpolate across a single large ngon.
    cy,z=car.dash_y,car.dash_z+.0706
    def pad(x,v):
        return V((x,cy-.022+v*.338,z+.0017*(1.-(x/.686)**4)+.0008*v))
    m.surf(pad,seq(70,-.682,.682),16,'hide')
    m.pipe([pad(x,.032)+Z*.00035 for x in seq(45,-.682,.682)],.00125,'black',7)
    for i in range(114):
        start=-.672+.0118*i
        m.rod(pad(start,.024),pad(start+.007,.024),.00047,'glove',5)
    return m.finish('Screen lining',rig['body'])

def light_uv(vertices,components):
    """Project fluted lens trimmings onto the light's actual footprint."""
    for group in np.unique(components):
        mask=components==group
        xy=vertices[mask,:2]
        lo=xy.min(axis=0)
        size=xy.max(axis=0)-lo
        if size.min()<.013:
            vertices[mask,6:8]=.5
        else:
            vertices[mask,6:8]=(xy-lo)/size

def mirror_frames(car):
    """Lenses in car space, including the rally and wedge body scaling."""
    m=TO_GAME@np.diag(np.asarray(car.body.scale))
    right,up,n=frame((-.315,-.946,.024))
    front=car.wind(True,0,.823)-Z*.064-Y*.079
    result=[dict(center=vals(m@(front+n*.0212)),right=vals(m@right),up=vals(m@up),
                 size=[.202,.051],radius=.012)]
    for sign in (-1,1):
        foot=car.hood(sign*car.sxw,car.mirrory)
        lens=foot+V((sign*.115,-.046,.125))
        target=lens-Y*(.0559 if car.blue else .0927)
        result.append(dict(center=vals(m@target),right=vals(m@X),up=vals(m@Z),
                           size=[.152,.079] if car.blue else [.132,.087],
                           radius=.018 if car.blue else .041))
    return result

def run_car(kind):
    start=time.monotonic()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    spec=MODELS[kind]
    directory=WORK/kind
    directory.mkdir(exist_ok=True,parents=True)
    car=Street(kind)
    index=int(car.small)
    # Index selects the base instrument panel, wheel and helmet programme.
    begin=[]
    dashboard=[]
    screen=[]
    make_interior=car.interior
    make_dash=car.dashboard
    make_screen=car.greenhouse
    def mark_dash():
        dashboard.append(len(car.mesh.faces))
        make_dash()
        dashboard.append(len(car.mesh.faces))
    def mark_screen():
        screen.append(len(car.mesh.faces))
        make_screen()
        screen.append(len(car.mesh.faces))
    def mark_interior():
        begin.append(len(car.mesh.faces))
        make_interior()
    car.dashboard=mark_dash
    car.interior=mark_interior
    car.greenhouse=mark_screen
    rig=car.build()
    # The original studio pose is 57° and -8°. Export both at zero for
    # gauges that read correctly when animated by the driving simulation.
    rig['tach'].rotation_euler.y=0.
    rig['speedo'].rotation_euler.y=0.
    lining=inner_trim(car,rig)
    bpy.context.view_layer.update()
    refs=rig['wheels']
    wheelbase=float(refs[3][0].location.y*-2)
    tyre_w=spec['tyres']
    pivots={}
    for part in ('steering','helmet','tach','speedo'):
        m=np.asarray(rig[part].matrix_world)
        pivots[part]={'at':vals(TO_GAME@m[:3,3]),'axis':vals(unit(TO_GAME@m[:3,1]))}
    pivots['wheel']={'at':vals(TO_GAME@np.asarray(refs[1][0].location))}
    props=dict(body=kind,base=spec['base'],tyres=tyre_w,pivots=pivots,mirrors=mirror_frames(car),
               wheelbase=wheelbase,widthRatio=round(tyre_w[1]/tyre_w[0],6),
               wheels=[vals(TO_GAME@np.asarray(j[0].location)) for j in refs],
               material={key:paint(mat) for key,mat in car.mat.items()})
    props['material']['canopy']={'color':[.032,.065,.088],'rough':.17,'metal':.61,'coat':.81}
    if 'wheelpaint' not in props['material']:
        props['material']['wheelpaint']=props['material']['ivory' if index==1 else 'gold']
    props['material']['fogglass']={'color':[.465,.452,.391],'rough':.17,'metal':.23,'coat':.67}
    for key,c,r,m in (
        ('cage',[.126,.136,.14],.37,.64),('instrumenttrim',[.38,.387,.373],.232,.855),
        ('dashboard',[.011,.013,.016],.528,.21),('paneltrim',[.121,.116,.109],.304,.67),
        ('mirrorfilm',[.031,.055,.064],.271,.16)):
        props['material'][key]={'color':c,'rough':r,'metal':m,'coat':.09}
    mats={m.name:k for k,m in car.mat.items()}
    fp=(directory/'source.bin').open('wb')
    weather=(directory/'finish.bin').open('wb')
    pieces=[]
    total=0
    work=set(refs[1][1].children_recursive)
    for o in sorted(rig['root'].children_recursive,key=lambda q:q.name):
        if o.type!='MESH':continue
        family=[]
        p=o.parent
        while p is not None:
            family.append(p)
            p=p.parent
        iswheel=o in work
        if not iswheel and rig['body'] not in family:continue
        part='cabin'
        if o==lining:part='lining'
        elif iswheel:part='wheel'
        elif rig['helmet'] in family:part='helmet'
        elif rig['steering'] in family:part='steering'
        elif o==rig['tach'] or rig['tach'] in family:part='tach'
        elif o==rig['speedo'] or rig['speedo'] in family:part='speedo'
        elif 'forearm' in o.name:
            p=TO_GAME@np.asarray(o.matrix_world.translation)
            part='sleeveL' if p[0]<-.35 else 'sleeveR'
            target=next(c.target for c in o.constraints if getattr(c,'target',None))
            pivots[part]=dict(at=vals(p),wrist=vals(TO_GAME@np.asarray(target.matrix_world.translation)))
        elif o==rig['coachwork'] or ' / spot' in o.name:part='exterior'
        mesh=o.data
        patina._register(o)
        if patina._ROAD in mesh.attributes:
            coverage=grab(mesh.attributes[patina._ROAD].data,'vector',3)
            optical=grab(mesh.attributes[patina._OPTIC].data,'vector',3)
        else:
            coverage=np.zeros((len(mesh.vertices),3))
            optical=np.zeros_like(coverage)
        mesh.calc_loop_triangles()
        matrix=np.array(o.matrix_world)
        pos=grab(mesh.vertices,'co',3)
        pos=(pos@matrix[:3,:3].T+matrix[:3,3])@TO_GAME.T
        normal=unit(grab(mesh.corner_normals,'vector',3)@np.linalg.inv(matrix[:3,:3])@TO_GAME.T)
        ids=grab(mesh.loops,'vertex_index',dtype='i4')
        uv=grab(mesh.uv_layers.active.uv,'vector',2) if mesh.uv_layers else np.zeros((len(ids),2))
        uv[:,1]=1.-uv[:,1]
        loops=grab(mesh.loop_triangles,'loops',3,'i4')
        face_ids=grab(mesh.loop_triangles,'polygon_index',1,'i4')
        materials=grab(mesh.polygons,'material_index',1,'i4')[face_ids]
        groups=materials.copy()
        if o==rig['coachwork']:
            groups[(face_ids>=screen[0])&(face_ids<screen[1])]+=3072
            for idx,sections in ((4,car.rolled),(5,car.turned)):
                for a,b in sections:
                    sel=(face_ids>=a)&(face_ids<b)
                    groups[sel]=materials[sel]+idx*1024
            if index<2:groups[face_ids>=begin[0]]+=1024
        if (index<2 and o==rig['coachwork']) or o.name.endswith(' / cabin'):
            groups[(face_ids>=dashboard[0])&(face_ids<dashboard[1])]=materials[(face_ids>=dashboard[0])&(face_ids<dashboard[1])]+2048
        membership=connected(ids[loops],len(pos))
        for group in np.unique(groups):
            group=int(group)
            key=mats[o.material_slots[group%1024].material.name]
            role=(part,'cabin','dashboard','screen','deck','seal')[group//1024]
            if key=='glass' or key=='lampglass':
                if role not in ('exterior','wheel','screen'):continue
                role='glass'
            if role=='cabin' and key in ('alloy','steel'):key='cage'
            if role=='dashboard':
                key={'graphite':'dashboard','chrome':'instrumenttrim','alloy':'paneltrim'}.get(key,key)
            if key=='mirror':key='mirrorfilm'
            if role=='wheel' and key in ('gold','ivory'):key='wheelpaint'
            ll=loops[groups==group].ravel()
            # Preserve split normals. Duplicated normals rounded only for the
            # identity test, all vectors in the saved stream are originals.
            attr=np.column_stack([ids[ll],np.rint(normal[ll]*24000.),np.rint(uv[ll]*131072.)]).astype('i4')
            _,take,remap=np.unique(attr.view('V24').ravel(),return_index=True,return_inverse=True)
            take=ll[take]
            points=np.column_stack([pos[ids[take]],normal[take],uv[take],membership[ids[take]]]).astype('<f4')
            if key in ('beam','brake','amber','ruby','reflector','mirrorfilm'):light_uv(points,points[:,8])
            optics=optical[ids[take]]
            if key=='glass':
                # Unwrap from the actual curved windscreen stations. The
                # inherited film pane slopes and size differ on both cars.
                mask=points[:,6]>.99
                points[mask,6]-=1.
                optics[:,2]=np.where(mask,-1.,0.)
            elif key in ('beam','reflector','lampglass'):
                # Centre each lens around its own reflector to keep the
                # Fresnel prisms continuous across all of its fluted wires.
                optics[:,2]=0.
                radii=.103 if car.small else .083
                local=points[:,:3].copy()
                local[:,0]/=car.sx
                local[:,2]/=car.sy
                for centre in rig['lamp_centers']:
                    origin=TO_GAME@np.asarray(centre)
                    tilt=.062*np.sign(origin[0])
                    right=unit(np.array([1.,0.,tilt]))
                    forward=unit(np.array([tilt,.028,-1.]))
                    up=np.cross(right,forward)
                    d=local-origin
                    rel=d@np.column_stack([right,up,forward])
                    mask=(np.abs(rel[:,2]+.035)<.053)&(np.linalg.norm(rel[:,:2],axis=1)<radii*1.04)
                    points[mask,6:8]=np.clip(.5+rel[mask,:2]*(.398/radii),0.,1.)
                    optics[mask,2]=-1.
            # Reuse the film's bind-space dirt, paint chip, exhaust and
            # optical projections. The runtime keeps only four bytes.
            dirt=coverage[ids[take]]
            finish=np.column_stack([dirt[:,:2],.004+.996*dirt[:,2],optics[:,2]==-1.])
            np.round(np.clip(finish,0.,1.)*255.).astype('u1').tofile(weather)
            offset=fp.tell()
            points.tofile(fp)
            remap.astype('<u4').tofile(fp)
            pieces.append(dict(role=role,key=key,offset=offset,nv=len(points),ni=len(remap)))
            total+=len(remap)//3
    fp.close()
    weather.close()
    props['pieces']=pieces
    transform=TO_GAME@np.diag(np.asarray(car.body.scale))
    chassis={k:spec[k] for k in ('width','length','height','wheelbase','radius','track','rearTrack')}
    for k in ('eyes','dash'):chassis[k]=vals(transform@np.asarray(rig[k]))
    chassis['wheels']=props['wheels']
    chassis['lamps']=[vals(transform@np.asarray(p)) for p in rig['lamp_centers']]
    chassis['exhausts']=[vals(transform@np.asarray(p)) for p in rig['outlets']]
    manifest=dict(spec=chassis,**MARQUES[kind],front=[*car.F,*spec['scale']])
    (directory/'entry.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False))
    (directory/'source.json').write_text(json.dumps(props,indent=2,ensure_ascii=False))
    print(kind,'in',round(time.monotonic()-start,2),'seconds',len(pieces),'pieces',total,'triangles',pivots,flush=True)

if __name__=='__main__':
    try:
        args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
        for name in args or MODELS:run_car(name)
    except Exception:
        import traceback
        traceback.print_exc()
        sys.stderr.flush()
        os._exit(1)
    sys.stdout.flush()
    os._exit(0)
