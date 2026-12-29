"""Make one compressed, game-only set of articulated Third Light props.

From the video workspace, run watchtower/blender -P game/tools/defence/export.py
with the archive present. The browser only needs the result in public/defence/.
The hull, turret, elevation pivots, tyres, dishes and canisters remain separate.
"""
from pathlib import Path
import gzip
import json
import struct
import sys
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode=True
TOOLS=Path(__file__).resolve().parents[1]
ROOT=TOOLS.parents[1]
sys.path[:0]=[str(ROOT/'watchtower/edit'),str(TOOLS/'vehicle'),str(TOOLS/'defence')]
import board  # set up the archived Third Light stage
import army
from heavy import escort
from occlusion import trace,hemisphere

OUTPUT=TOOLS.parent/'public/defence'
OUTPUT.mkdir(exist_ok=True,parents=True)
PARTS={}
PALETTE={}
A=np.asarray([[1,0,0],[0,0,1],[0,-1,0]],np.float32)
block=bytearray()
Q=5000

def grab(seq,field,d=1,t='i4'):
    arr=np.empty(len(seq)*d,t)
    seq.foreach_get(field,arr)
    return arr.reshape(-1,d) if d>1 else arr

def slot(m):
    m=m.original
    if m not in PALETTE:
        key=next(k for k,v in army.MAT.items() if v==m)
        bs=m.node_tree.nodes['Principled BSDF']
        rgb=list(m.diffuse_color[:3])
        if key=='glass':rgb=[.038,.077,.087]
        role=1 if key=='paint' else 2 if key=='shade' else 0
        PALETTE[m]=[len(PALETTE),[round(v,5) for v in rgb]+[round(bs.inputs[k].default_value,3)
            for k in ('Roughness','Metallic','Emission Strength')]+[role]]
    return PALETTE[m][0]

def extract(o):
    deps=bpy.context.evaluated_depsgraph_get()
    obj=o.evaluated_get(deps)
    me=obj.to_mesh()
    me.calc_loop_triangles()
    pa=grab(me.vertices,'co',3,'f4')
    ids=grab(me.loops,'vertex_index')
    tri=grab(me.loop_triangles,'loops',3)
    normal=grab(me.corner_normals,'vector',3,'f4')
    if o.type=='FONT':
        transform=np.asarray(o.matrix_local)
        pa=pa@transform[:3,:3].T+transform[:3,3]
        normal=normal@transform[:3,:3].T
    table=np.array([slot(m) for m in me.materials],np.uint8)
    mat=table[grab(me.loop_triangles,'material_index')].repeat(3)
    points=pa[ids]@A.T
    normal=normal@A.T
    # Merge corners only if material, normal and sub-millimetre position agree.
    corners=np.column_stack(((points[tri].reshape(-1,3)*Q).round(),
        (normal[tri].reshape(-1,3)*127).round(),mat)).astype('i4')
    rows,idx=np.unique(corners,axis=0,return_inverse=True)
    obj.to_mesh_clear()
    return rows,idx.reshape(-1,3)

def write(name,items,far=False):
    indices=[];fields=[];total=0
    for o in items:
        if o.type not in ('MESH','FONT'):continue
        rows,idx=extract(o)
        indices.append(idx+total)
        fields.append(rows)
        total+=len(rows)
    info=np.concatenate(fields,axis=0)
    faces=np.concatenate(indices,axis=0)
    assert np.max(abs(info[:,:3]))<=32767
    if not far:
        # Bake local occlusion in each moving part's own rest space. In
        # particular, shadows from a fixed wheel arch never turn with a tyre.
        local=info.astype('f4')
        local[:,:3]/=Q;local[:,3:6]/=127
        local[:,6]=.275
        tree=BVHTree.FromPolygons(local[:,:3].tolist(),faces.tolist(),all_triangles=True)
        ao=trace(local,tree,hemisphere(40))
    else:ao=np.ones(len(info))
    data=np.zeros((len(info),12),'u1')
    data[:,:6]=info[:,:3].astype('<i2').view('u1').reshape(-1,6)
    data[:,6:9]=info[:,3:6].astype('i1').view('u1')
    data[:,9]=info[:,6]
    data[:,10]=np.rint(255*ao).astype('u1')
    PARTS[name]=[len(block),len(info),faces.size]
    block.extend(data.tobytes())
    block.extend(faces.astype('<u2' if len(info)<65536 else '<u4').tobytes())
    block.extend(b'\0'*(-len(block)%4))
    print('%-16s %6d verts, %6d triangles' % (name,len(info),len(faces)),flush=True)

# A single moving shoe is shared by both continuous tracks. The complete
# bogie and steel belt are taken from the film's static distance model.
b=army.G()
b.box((0,0,0),(.569,.123,.117),'road')
b.rod((-.303,0,0),(.303,0,0),.044,'dark',10)
b.box((0,0,-.055),(.314,.108,.03),'tread')
shoe=b.emit('Shoe')
write('shoe',[shoe])
# Six visible fasteners ride each outer road wheel. Spinning one shared
# asset instead of baking the ring into the hull keeps the hubs in motion.
b=army.G()
for i in range(6):
    a=i*np.pi/3
    c,s=np.cos(a)*.177,np.sin(a)*.177
    b.rod((-.013,c,s),(.015,c,s),.025,'dark',6)
    b.rod((.011,c,s),(.026,c,s),.018,'steel',6)
b.box((.055,.046,0),(.013,.072,.022),'chalk')
write('hub',[b.emit('Bogie bolts')])
b=army.G()
for s in (-1,1):
    x=s*1.094
    b.box((x,-3.775,1.16),(.279,.129,.19),'dark')
    b.box((x,-3.851,1.16),(.216,.034,.104),'tail')
    b.box((x,-3.872,1.162),(.23,.015,.013),'gun')
    b.box((x,-3.88,1.16),(.018,.012,.122),'gun')
    b.box((s*1.377,2.658,1.557),(.078,.106,.043),'amber')
markers=b.emit('Recessed marker lamps')
for far in (True,False):
    tank=army.tracked(far)
    escortRing,escortBarrel=escort(far)
    truck=army.support('sam',far)
    bpy.context.view_layer.update()
    if far:belts=[o for o in tank.children if o.name.startswith('Cleats')]
    def save(name,items):write(name+('Lo' if far else ''),items,far)
    save('heavy',escortRing.children)
    save('bore',escortBarrel.children)
    save('hull',[o for o in tank.children if o.name.startswith('Glacis')]+belts+[markers])
    for role,model in [('az',tank),('el',tank),('array',tank),('sam',truck)]:
        save(role,army.part(model,role).children)
    save('cab',[o for o in truck.children if o.type in ('MESH','FONT') and not o.get('wheel')])
    save('tyre',[next(o for o in truck.children if o.get('wheel'))])
record=dict(quant=Q,parts=PARTS,palette=[m[1] for m in PALETTE.values()])
header=json.dumps(record,separators=(',',':'),ensure_ascii=True).encode()
header+=b' '*(-len(header)%4)
packet=struct.pack('<I',len(header))+header+block
out=OUTPUT/'patrol.bin.gz'
out.write_bytes(gzip.compress(packet,compresslevel=9,mtime=0))
print(out,out.stat().st_size)
