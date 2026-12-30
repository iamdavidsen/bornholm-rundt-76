"""Small offline lofting bench for the hand-authored field characters.

Metres, Y up, face -Z. Pieces are in their parent joint frame. An elbow
and its upper arm share a bind origin, as do the thigh and shin.
"""
from math import sin, cos, pi, tau, sqrt
from collections import namedtuple
from pathlib import Path
import numpy as np

PAL={}
def paint(key,tint,rough=.65,metal=.04,glow=0,stamp=0):
    PAL[key]=(bytes.fromhex(tint),rough,metal,glow,stamp)
# pigment, roughness, metallic, emission, swatch
paint('sage','586850',.9,stamp=1)
paint('sage2','41533f',.92,stamp=1)
paint('olive','717658',.85,stamp=1)
paint('khaki','96916e',.88,stamp=1)
paint('strap','4c4835',.89,stamp=1)
paint('stitch','baad82',.92,stamp=0)
paint('dress','192d36',.86,stamp=1)
paint('denim','243943',.78,stamp=1)
paint('flak','214247',.44,.32,stamp=2)
paint('armor','395750',.5,.22,stamp=2)
paint('helm','3c584d',.41,.2,stamp=2)
paint('stripe','47ded1',.32,.22,.11,2)
paint('beacon','50ffff',.35,.17,.64,2)
paint('rim','dce7d2',.46,.22,stamp=2)
paint('coal','101719',.72,stamp=3)
paint('mask','242f2c',.68,stamp=3)
paint('leather','493b31',.53,stamp=3)
paint('boot','261f1b',.59,stamp=3)
paint('sole','131617',.74,stamp=3)
paint('rubber','20262a',.67,stamp=3)
paint('brass','cea663',.33,.79,stamp=4)
paint('steel','a4b8bd',.36,.74,stamp=4)
paint('bolt','ccdbd6',.23,.85,stamp=4)
paint('black','151c22',.37,.7,stamp=4)
paint('blue','354756',.31,.74,stamp=4)
paint('green','364f40',.48,.46,stamp=2)
paint('wood','ac673c',.39,.04,stamp=5)
paint('glass','aa5222',.073,.63,stamp=12)
paint('mirror','217778',.073,.63,stamp=12)
paint('sight','245556',.15,.5,stamp=6)
paint('ruby','e22038',.38,.13,.1,2)
paint('dermis','49243e',.55,.18,stamp=7)
paint('flex','28192c',.48,.24,stamp=7)
paint('edge','caa997',.25,.78,stamp=4)
paint('wine','371930',.32,.55,stamp=7)
paint('glaze','5f2e54',.24,.49,stamp=7)
paint('horn','302437',.17,.69,stamp=6)
paint('dark','190e23',.2,.43,stamp=6)
paint('iris','880e51',.16,.45,.12,6)
paint('jet','3b3546',.28,.77,stamp=4)
paint('bone','eee1c4',.36,.4,stamp=8)
paint('shell','cfbbb0',.29,.53,stamp=8)
paint('anvil','928783',.31,.61,stamp=8)
paint('pearl','f5edcb',.22,.55,stamp=8)
paint('pink','f82596',.3,.16,.51)
paint('hot','ff5eb9',.27,.14,.95)
paint('core','ffe3ee',.3,.2,1.0)
paint('scar','c12769',.37,.27,.15,7)
for n in range(9,16):paint('label'+str(n),'ffffff',.67,.04,0,n)
V=lambda xyz:np.asarray(xyz,dtype=np.float64)
X,Y,Z=np.eye(3)
def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1.e-10)
def power(x,p):
    return np.sign(x)*np.abs(x)**p

# pelvis, chest, head, upper L, fore L, glove L, upper R, fore R,
# glove R, thigh L, shin L, boot L, thigh R, shin R, boot R, weapon,
# stabiliser L, stabiliser R, turbine, sensor.
class Bench:
    def __init__(self,lod):
        self.lod=lod
        self.n=0;self.plates=[];self.faces=[]
        self.bone=0;self.hinge=None
        self.offset=V((0,0,0))
    def at(self,index,y=0,flex=0):
        self.bone=index;self.offset=Y*y
        self.hinge=flex or None
    def res(self,hi,mid=None,low=None):
        return [hi,mid or max(6,round(hi*.52)),low or max(4,round(hi*.25))][self.lod]
    def grid(self,rings,key,loop=True,caps=False,shade=1.,invert=False,tex=None,normals=None,hard_caps=False):
        pos=V(rings)+self.offset
        m,n,_=pos.shape
        top=np.r_[1:m,m-1];bot=np.r_[0,0:m-1]
        l=np.r_[n-1 if loop else 0,0:n-1];r=np.r_[1:n,0 if loop else n-1]
        if normals is None:
            dy=unit(pos[top]-pos[bot])
            dx=unit(unit(pos[:,r]-pos)+unit(pos-pos[:,l]))
            normals=unit(np.cross(dy,dx))
        if invert:normals=-normals
        if loop:
            pos=np.concatenate([pos,pos[:,0:1]],axis=1)
            normals=np.concatenate([normals,normals[:,0:1]],axis=1)
            n+=1
        xyz=pos.reshape(-1,3)
        normal=normals.reshape(-1,3)
        c,rough,metal,glow,s=PAL[key]
        tile=np.array([s%4,s//4])
        if tex is None:
            a=np.linspace(0,1,n)
            b=np.linspace(1,0,m)
            tex=np.stack(np.meshgrid(a,b),axis=-1)
        uv=(tile+.012+tex.reshape(-1,2)*.976)/4
        pigment=np.frombuffer(c,dtype='uint8').astype('float64')
        tint=np.full((n*m,3),pigment)
        tint*=np.asarray(shade).reshape(-1,1)
        p=np.array([rough,metal,glow,self.bone])
        ink=np.broadcast_to(p,(m*n,4))
        blend=np.zeros((n*m,1))
        if self.hinge is not None:
            pivot=abs(self.hinge)
            blend[:,0]=np.clip(.5-(xyz[:,1]+pivot)/(.37*pivot),0,1)
        index=np.arange(n*m).reshape(m,n)
        a=index[:-1,:-1].ravel()+self.n
        tri=np.stack([a,a+n,a+1,a+n,a+n+1,a+1],axis=1).reshape(-1,3)
        points=np.column_stack([xyz,normal,uv,tint,ink,blend])
        if caps:
            stop=n-2 if loop else n-1
            for j in (0,-1):
                i=index[j,:stop+1]
                # Metal cylinders have a separate, planar end grain.
                # Sharing the side normals interpolates right through
                # zero across each disc and makes a false conical glint.
                if hard_caps and self.lod<2:
                    lid=points[i].copy()
                    span=lid[:,:3]-lid[:,:3].mean(axis=0)
                    axis=unit(np.cross(span,np.roll(span,-1,axis=0)).sum(axis=0))
                    lid[:,3:6]=axis*(-1 if (j==-1)!=invert else 1)
                    u=unit(span[0])
                    basis=np.array([u,np.cross(axis,u)]).T
                    coords=span@basis
                    lid[:,6:8]=(tile+.5+coords*(.483/np.abs(coords).max()))*.25
                    i=self.n+len(points)+np.arange(len(lid))
                    points=np.concatenate([points,lid])
                else:i=i+self.n
                fan=np.column_stack([np.full(stop-1,i[0]),i[1:stop],i[2:stop+1]])
                if j==-1:fan=fan[:,::-1]
                tri=np.concatenate([tri,fan])
        self.plates.append(points)
        self.faces.append(tri[:,::-1] if invert else tri)
        self.n+=len(points)
    def profile(self,rows,key,n=24,p=1,ripple=0,caps=True):
        """Bottom-up sections of (y, x, z, half width, half depth)."""
        n=self.res(n)
        t=np.arange(n)*tau/n; c=power(np.cos(t),p);s=power(np.sin(t),p)
        rings=[]
        for i,(y,x,z,w,d,*rest) in enumerate(rows):
            tilt=rest[0] if rest else 0
            k=1+ripple*(np.sin(5*t+i*.57)+.45*np.cos(11*t-i*.5))
            v=y+tilt*s
            rings.append(np.column_stack([x+c*w*k,v,z+s*d*k]))
        self.grid(rings,key,caps=caps)
    def ell(self,center,radii,key,n=18,m=10,p=1):
        cx,cy,cz=center;rx,ry,rz=radii
        a=np.linspace(-1.530,1.530,self.res(m,max(4,m//2+1),4))
        self.profile([(cy+ry*power(np.sin(t),p),cx,cz,rx*power(np.cos(t),p),rz*power(np.cos(t),p))for t in a],key,n,p)
    def tube(self,path,r,key,n=10,caps=True,hint=None):
        points=V(path)
        v=np.vstack([points[1:],points[-1]])-np.vstack([points[0],points[:-1]])
        axes=unit(v)
        d=hint if hint is not None else (X if abs(axes[0][0])<.9 else Z)
        a=np.arange(self.res(n))*tau/self.res(n)
        cs=np.cos(a)[:,None];sn=np.sin(a)[:,None]
        rings=[]
        for i,(c,t) in enumerate(zip(points,axes)):
            e=unit(d-t*np.dot(t,d));f=np.cross(e,t);d=e
            k=r if np.isscalar(r) else r[i]
            rings.append(c+k*(cs*e+sn*f))
        self.grid(rings,key,caps=caps,hard_caps=True)
    def rod(self,a,b,r,key,n=10):
        self.tube([a,b],r,key,n)
    def plug(self,c,axis,r,d,key,n=14):
        s,t=V(c),V(axis)*(.5*d)
        self.tube([s-t,s+t],r,key,n)
    def ring(self,c,axis,r,d,key,n=22):
        t=V(axis);count=self.res(n)
        s=unit(np.cross(t,X if abs(t[0])<.9 else Z));v=np.cross(s,t)
        angles=np.arange(count+1)[:,None]*tau/count
        self.tube(V(c)+r*(np.cos(angles)*s+np.sin(angles)*v),d,key,6,False,t)
    def box(self,c,d,key,b=0):
        mid=V(c);h=V(d)*.5
        b=min(b,h.min()*.9) if not self.lod else 0
        if b:
            x,y,z=mid;w,r,a=h
            p=np.array([(w,-a+b),(w,a-b),(w-b,a),(-w+b,a),(-w,a-b),(-w,-a+b),(-w+b,-a),(w-b,-a)])
            inner=p-np.sign(p)*b*.48
            self.grid([np.column_stack([x+q[:,0],np.full(8,yy),z+q[:,1]])for q,yy in ((inner,y-r),(p,y-r+b),(p,y+r-b),(inner,y+r))],key,caps=True,hard_caps=True)
            return
        for e,f in ((X,Y),(Y,Z),(Z,X)):
            g=np.cross(e,f)
            for i in (-1,1):
                self.grid([[mid+h*(i*g+f*u-i*e*v)for v in (-1,1)]for u in (-1,1)],key,False)
    def label(self,c,right,h,n):
        c=V(c);r=V(right)*.5
        self.grid([[c-r,c+r],[c-r+h*Y,c+r+h*Y]],'label'+str(n),False,
                  tex=V([[[1,1],[0,1]],[[1,0],[0,0]]]))
    def finish(self):
        points=np.concatenate(self.plates)
        idx=np.concatenate(self.faces)
        if len(points)>=65536:raise ValueError(len(points))
        return points,idx
