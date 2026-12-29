"""Original metre-scale road scenery. Author in the game's Y-up basis.

Each set of buildings uses one indexed batch per distance. Geometry, portals,
obstructions and pick-up points are authored in a single coordinate frame.
"""
from pathlib import Path
from math import sin, cos, pi, tau, sqrt
from contextlib import contextmanager
from functools import lru_cache
import random, json, os, struct
import numpy as np
import bpy
from mathutils import Vector as V, Matrix
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).parent
WORK = HERE/'.work'
REGIONS = json.loads((WORK/'regions.json').read_text())
FONT = bpy.data.fonts.load(os.environ.get(
    'BORN_ROADS_FONT','/usr/share/fonts/julietaula-montserrat-fonts/Montserrat-Bold.otf'))
Y = V((0, 1, 0))

# Material island, tint in sRGB. Colour multipliers are converted to linear
# alongside the vertex occlusion before meshopt quantisation.
lime = ('wash', 0xfffef8)
chalk = ('bond', 0xfffdf4)
tile = ('tile', 0xfff9f0)
pitch = ('grain', 0x34302b)
brick = ('brick', 0xfff8e9)
flint = ('fieldstone', 0xfff7f0)
stone = ('granite', 0x857a71)
zinc = ('metal', 0x766e60)
verdigris = ('copper', 0x668177)
lead = ('pitch', 0x656663)
iron = ('iron', 0x403f38)
gold = ('metal', 0xd4a155)
oak = ('grain', 0x9e7551)
oxblood = ('grain', 0x963c2b)
sky = ('glass', 0x43505c)
lamp = ('lamp', 0xffd697)
pearl = ('grain', 0xfff8e6)
cream = ('paint', 0xffefd0)
black = ('pitch', 0x191b1a)
rooms = ('interior', 0xffffff)

@lru_cache(maxsize=1024)
def linear(k):
    def f(i):
        s = ((k >> i) & 255) / 255.
        return s / 12.92 if s < .04045 else ((s + .055) / 1.055) ** 2.4
    return tuple(map(f,(16,8,0)))

def uv_bounds(kind, cell):
    x,y,w,h,*_ = REGIONS[kind]
    x += 8; y += 8; w -= 16; h -= 16
    if kind == 'interior':
        x += (cell % 4) * 100 + 1
        y += ((cell // 4) % 4) * 100 + 1
        w = h = 98
    return x/4096, y/2048, w/4096, h/2048

def face_uv(points):
    # First two points determine the grain direction. A piece can use a
    # subregion of a sheet; never sample across a material seam.
    if len(points) == 4:
        return [(0,1),(1,1),(1,0),(0,0)]
    a = (points[1] - points[0]).normalized()
    b = (points[2] - points[0]).cross(a).cross(a).normalized()
    uv = [(p.dot(a),p.dot(b)) for p in points]
    u0 = min(p[0] for p in uv); u1 = max(p[0] for p in uv)
    v0 = min(p[1] for p in uv); v1 = max(p[1] for p in uv)
    return [((x-u0)/max(.0001,u1-u0),(y-v0)/max(.0001,v1-v0)) for x,y in uv]

class Set:
    """One local scene, with deterministic UVs, AO and optional animation anchors."""
    def __init__(self, name, near):
        self.name = name
        self.near = near
        self.rng = random.Random(73351)
        self.m = Matrix.Identity(4)
        self.v, self.tris, self.ix = [],[],{}
        self.work = {'walls':[], 'smoke':[], 'furniture':[], 'props':[], 'trees':[]}

    @contextmanager
    def at(self,x=0,z=0,yaw=0,y=0):
        old = self.m
        self.m = old @ Matrix.Translation((x,y,z)) @ Matrix.Rotation(yaw,4,'Y')
        try: yield self
        finally: self.m = old

    def anchor(self,x,z,yaw=0,y=0):
        p = self.m @ V((x,y,z))
        angle = self.m.to_euler('YXZ').y
        return [round(v,4) for v in (p.x,p.z,yaw+angle,p.y)]

    def wall(self,x,z,w,d,h,yaw=0,y=0):
        self.work['walls'].append(self.anchor(x,z,yaw,y)+[w,d,h])

    def prop(self,name,x,z,yaw=0,s=1,y=0):
        self.work['props'].append([name,*self.anchor(x,z,yaw,y),s])

    def tree(self,index,x,z,scale):
        self.work['trees'].append([index,*self.anchor(x,z)[:2],scale])

    def smoke(self,x,y,z,t):
        self.work['smoke'].append(self.anchor(x,z,0,y)+[t])

    def furniture(self,kind,x,z,yaw=0):
        self.work['furniture'].append([kind,*self.anchor(x,z,yaw)[:3]])

    def face(self,points,material,uv=None,facing=None,normals=None,tones=None,t=1.,cell=0):
        p = [V(v) for v in points]
        n = (p[1]-p[0]).cross(p[2]-p[0]).normalized()
        if n.length_squared < .99: return
        reverse = facing is not None and n.dot(V(facing))<0
        if reverse: n.negate()
        if normals is None: normals=[n]*len(p)
        if uv is None: uv=face_uv(p)
        kind,color = material
        rgb = linear(color)
        u0,v0,w,h = uv_bounds(kind,cell)
        normal_matrix = self.m.to_3x3()
        ids = []
        for i,(pnt,norm,tex) in enumerate(zip(p,normals,uv)):
            v = self.m @ pnt
            N = normal_matrix @ norm
            light = t*(tones[i] if tones is not None else 1.)
            key = (*v,*N,u0+w*tex[0],v0+h*tex[1],*(r*light for r in rgb))
            idx = self.ix.get(key)
            if idx is None:
                idx = len(self.v); self.v.append(key); self.ix[key]=idx
            ids.append(idx)
        if reverse: ids.reverse()
        for i in range(1,len(ids)-1):
            self.tris.append((ids[0],ids[i],ids[i+1]))

    def block(self,p,a,b,c,material,t=1.,ends=True,bottom=True):
        # Half vectors follow a right-handed local frame.
        p,a,b,c = V(p),V(a),V(b),V(c)
        f = self.face
        for sign in (-1,1):
            q = p+sign*c
            f((q-a-b,q+a-b,q+a+b,q-a+b),material,facing=c*sign,t=t)
            if ends:
                q = p+sign*a
                f((q+c-b,q-c-b,q-c+b,q+c+b),material,facing=sign*a,t=t)
            if sign>0 or bottom:
                q = p+sign*b
                f((q-a+c,q+a+c,q+a-c,q-a-c),material,facing=sign*b,t=t)

    def box(self,x,y,z,w,h,d,m,t=1.,ends=True,bottom=True):
        self.block((x,y,z),(w/2,0,0),(0,h/2,0),(0,0,d/2),m,t,ends,bottom)

    def beam(self,a,b,w,h,m,t=1.,ends=True,front=None):
        a,b = V(a),V(b)
        x = (b-a)*.5
        if x.length < .0005:return
        if front is None:
            v = V((0,0,1)) if abs(x.y) > x.length*.999 else x.cross(Y)
        else:v = V(front)
        up = v.cross(x).normalized()
        self.block((a+b)*.5,x,up*(h*.5),x.cross(up).normalized()*(w*.5),m,t,ends)

    def rod(self,a,b,r,m,n=8,r2=None,t=1.,caps=True,smooth=True):
        a,b = V(a),V(b)
        axis = b-a
        r2 = r if r2 is None else r2
        if axis.length<.0005:return
        u = axis.orthogonal().normalized()
        v = axis.normalized().cross(u)
        N = [u*cos(i*tau/n)+v*sin(i*tau/n) for i in range(n)]
        lo = [a+r*s for s in N]; hi = [b+r2*s for s in N]
        for j in range(n):
            i = j-1
            g = [N[i],N[j],N[j],N[i]] if smooth and r==r2 else None
            self.face([lo[i],lo[j],hi[j],hi[i]],m,facing=N[i],normals=g,t=t)
        if caps:
            self.face(lo,m,facing=-axis,t=t)
            self.face(hi,m,facing=axis,t=t)

    def label(self,text,x,y,z,width,height,material):
        """Real vector enamel lettering, using the same type as the harbour signs."""
        if not self.near:return
        curve = bpy.data.curves.new('House typography','FONT')
        obj = bpy.data.objects.new('Lettering',curve)
        curve.body=text;curve.font=FONT
        curve.resolution_u=3
        mesh = obj.to_mesh()
        mesh.calc_loop_triangles()
        p = [v.co for v in mesh.vertices]
        x0,x1=min(v.x for v in p),max(v.x for v in p)
        y0,y1=min(v.y for v in p),max(v.y for v in p)
        s=min(width/(x1-x0),height/(y1-y0))
        v = [(x+(q.x-(x0+x1)/2)*s,y+(q.y-(y0+y1)/2)*s,z) for q in p]
        for f in mesh.loop_triangles:
            self.face([v[i] for i in f.vertices],material,[(.5,.5)]*3,facing=(0,0,1))
        obj.to_mesh_clear()
        bpy.data.objects.remove(obj);bpy.data.curves.remove(curve)

    def save(self):
        # A soft hemisphere keeps the lime bright at grazing angles. Bake
        # only local contact and rain-shadow, leaving sun and sky to the game.
        verts = np.array(self.v,dtype='<f4')
        tris = np.array(self.tris,dtype='<u4')
        finite=np.isfinite(verts).all()
        assert finite and verts[:,6:8].min()>=0 and verts[:,6:8].max()<=1
        samples = int(os.environ.get('CAVITY_RAYS','56'))
        if samples>0:
            bvh = BVHTree.FromPolygons(verts[:,:3].tolist(),self.tris,all_triangles=True)
            cone=[]
            for j in range(samples):
                h = 1.-(j+.5)/samples; r=sqrt(1.-h*h)
                cone.append(V((r*cos(j*2.399963),r*sin(j*2.399963),h)))
            def shade(x,y,z,a,b,c):
                n=V((a,b,c)).normalized()
                p=V((x,y,z))+n*.019
                q=n.to_track_quat('Z','Y')
                occ=0.
                for ray in cone:
                    distance=bvh.ray_cast(p,q @ ray,2.4)[3]
                    if distance is not None:
                        occ+=(.98-distance*.34)*(.54+ray.z*.92)
                foot=.33*max(0.,1.-max(0.,y)*1.61)
                return max(.23,(1.-.91*occ/samples)*(1.-foot))
            cache={}
            for i,data in enumerate(self.v):
                key=tuple(round(q,3) for q in data[:6])
                if key not in cache:cache[key]=shade(*data[:6])
                verts[i,8:11]*=cache[key]
        verts[:,8:] = np.clip(verts[:,8:],0,1)
        path=WORK/(self.name+('.near' if self.near else '.far'))
        path.write_bytes(struct.pack('<II',len(verts),tris.size)+verts.tobytes()+tris.tobytes()+bytes([4])*len(tris))
        print(path.name,len(verts),'vertices',len(tris),'triangles',flush=True)
        return {'min':np.round(verts[:,:3].min(axis=0).astype(float),3).tolist(),
                'max':np.round(verts[:,:3].max(axis=0).astype(float),3).tolist()}
