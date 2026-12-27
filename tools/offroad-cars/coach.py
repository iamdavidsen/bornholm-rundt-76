"""Hand formed coachwork for two dirt-road entrants.
Input and output positions use game coordinates (x right, y up, z rearward).
Build with the project Python environment. No modification of movie assets.
"""
from pathlib import Path
import math, json, os, sys
from math import sin, cos, tan, atan2, pi, tau, sqrt
from collections import defaultdict
import numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE=Path(__file__).resolve().parent
WORK=HERE/'.work'
DONOR=HERE.parent/'vehicle'/'.work'
WORK.mkdir(exist_ok=True)
X,Y,Z=np.eye(3)
a=np.asarray
unit=lambda v:a(v)/np.maximum(1e-10,np.linalg.norm(v,axis=-1,keepdims=True))
def rot(x,angle):
    v=unit(x)
    w=np.roll(np.diag(np.roll(v,1)),1,axis=1)
    w=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]])
    return np.eye(3)+w*sin(angle)+(w@w)*(1-cos(angle))

def coords(name):
    if name=='dune':
        wb,R,t,b,h,w,l=2.18,.368,1.61,1.602,1.651,1.99,3.64
        f=[.660,.591,.689,.389,.353,.645,1.585,.013,1,1]
        lower,delta=1.038,.009
        team,nameplate,numbers,drivers='Sømark Racing','Klint Sandpil 1600',[61,62],['T. Malm','A. Iversen']
        paint,stripe,accent='#f56c19','#fff1c8','#192f46'
        lamps=[[-.406,.825,-1.426],[.406,.825,-1.426]]
        exhausts=[[.503,.622,1.786]]
        eyes=[-.332,1.348,.247]
        dash=[-.332,.974,-.247]
    else:
        wb,R,t,b,h,w,l=2.96,.406,1.708,1.700,1.936,2.21,5.26
        f=[.936,.842,.810,.550,.495,.742,1.867,.026,1,1]
        lower,delta=1.295,.015
        team,nameplate,numbers,drivers='Nexø Værk','Brok 4800 V8',[71,72],['J. Dal','S. Bak']
        paint,stripe,accent='#0e747b','#fff1cd','#f5b332'
        lamps=[[-.769,.909,-2.490],[.769,.909,-2.490],[-.562,.909,-2.490],[.562,.909,-2.490]]
        exhausts=[[-.779,.412,2.584],[.779,.412,2.584]]
        eyes=[-.369,1.634,-.009]
        dash=[-.369,1.253,-.505]
    wheels=[[s*t/2,R,-wb/2] for s in (-1,1)]+[[s*b/2,R,wb/2] for s in (-1,1)]
    spec=dict(width=w,length=l,height=h,wheelbase=wb,radius=R,track=t,rearTrack=b,wheels=wheels,
              lamps=lamps,exhausts=exhausts,eyes=eyes,dash=dash)
    screen=dict(f=f,sill=[round(lower+delta*(i/21)**2,6) for i in range(22)])
    return dict(spec=spec,team=team,model=nameplate,color=paint,stripe=stripe,accent=accent,numbers=numbers,drivers=drivers,screen=screen)

def basis(axis):
    third=unit(axis)
    first=unit(np.cross(Y if abs(third[1])<.9 else Z,third))
    return np.column_stack((first,np.cross(third,first),third))

# Panel maps share one 3072 x 2304 sheet, with gutters for mips.
ART={'left':(16,16,3040,550),'right':(16,598,3040,550),'hood':(16,1180,1300,1064),
     'rear':(1344,1180,1700,528),'round':(1344,1740,544,544),'brand':(1910,1740,1100,210),
     'pit':(1910,1982,840,264),'tag':(2770,1982,264,264)}
def field(key,u,v):
    x,y,w,h=ART[key]
    return np.stack(((x+w*a(u))/3072,(y+h*a(v))/2304),axis=-1)

class Coach:
    def __init__(self,name):
        self.name=name
        self.dune=name=='dune'
        self.base=20 if self.dune else 22
        self.coach=coords(name)
        self.spec=self.coach['spec']
        self.d=WORK/name
        self.d.mkdir(exist_ok=True)
        self.pieces=defaultdict(list)
        self.pivots={}
        self.mirrors=[]
        self.role='exterior'
        self.uid=0
        self.widthRatio=1.215 if self.dune else 1.038
    def add(self,key,pos,normal,idx,uv=None,role=None,flip=False):
        role=role or self.role
        pos=a(pos).reshape(-1,3)
        normal=a(normal).reshape(-1,3)
        idx=a(idx).reshape(-1,3)
        if flip:idx=idx[:,::-1];normal=-normal
        if callable(uv):uv=uv(pos[:,0],pos[:,1],pos[:,2])
        if uv is None:uv=np.full((len(pos),2),.5)
        uv=a(uv).reshape(-1,2)
        assert np.isfinite(pos).all() and np.isfinite(normal).all()
        self.uid+=1
        verts=np.column_stack([pos,normal,uv,np.full(len(pos),self.uid)])
        self.pieces[role,key].append((verts,idx))
    def grid(self,key,pos,direction=None,uv=None,role=None,normals=None,reverse=False):
        pos=np.asarray(pos,dtype=float)
        m,n,_=pos.shape
        normal=normals if normals is not None else unit(np.cross(np.gradient(pos,axis=1),np.gradient(pos,axis=0)))
        flip=(np.sum(a(normal)*direction)<0) if direction is not None else False
        q=np.arange(m*n).reshape(m,n)[:-1,:-1].reshape(-1,1)
        idx=np.concatenate((q+[0,1,n+1],q+[0,n+1,n]))
        self.add(key,pos,normal,idx,uv,role,bool(flip)^reverse)
    def box(self,key,at,size,r=0,rotation=None,role=None,uv=None,sub=1):
        # Extruded radii stay in object space. Flat crown normals remain
        # shared where the faces blend into the rolled edges.
        h=a(size)*.5
        r=min(r,h.min()*.96)
        small=h-r
        R=rotation if rotation is not None else np.eye(3)
        allp=[];alln=[];ids=[];offset=0
        for axis in range(3):
            u,v=(axis+1)%3,(axis+2)%3
            def span(i):
                if not r:return [-h[i],h[i]]
                t=np.linspace(small[i],h[i],sub+1)
                return np.r_[-t[::-1],t]
            xx,yy=np.meshgrid(span(u),span(v))
            m,n=xx.shape
            for sign in (-1,1):
                p=np.zeros((m,n,3));p[:,:,axis]=sign*h[axis]
                p[:,:,u]=sign*xx;p[:,:,v]=yy
                if r:
                    near=np.clip(p,-small,small)
                    normal=unit(p-near)
                    p=near+normal*r
                else:
                    normal=np.zeros_like(p)
                    normal[:,:,axis]=sign
                allp.append((p.reshape(-1,3)@R.T)+at)
                alln.append(normal.reshape(-1,3)@R.T)
                q=np.arange(m*n).reshape(m,n)[:-1,:-1].reshape(-1,1)+offset
                ids.extend([q+[0,1,n+1],q+[0,n+1,n]])
                offset+=m*n
        p=np.concatenate(allp);n=np.concatenate(alln);i=np.concatenate(ids)
        if r:
            _,j,rev=np.unique(np.round(p,7),axis=0,return_index=True,return_inverse=True)
            p=p[j];n=n[j];i=rev.reshape(-1)[i]
        self.add(key,p,n,i,uv,role)
    def lathe(self,key,at,axis,profile,segments=16,role=None,uv=None,reverse=False):
        frame=basis(axis)
        theta=np.arange(segments)*tau/segments
        circle=np.stack([np.cos(theta),np.sin(theta)],-1)
        radial,axial=a(profile).T
        nr=np.gradient(axial);na=-np.gradient(radial)
        pts=np.zeros((len(profile),segments,3));n=pts.copy()
        pts[:,:,:2]=circle[None,:,:]*radial[:,None,None]
        pts[:,:,2]=axial[:,None]
        n[:,:,:2]=circle[None,:,:]*nr[:,None,None];n[:,:,2]=na[:,None]
        m,s,_=pts.shape
        q=np.arange((m-1)*s).reshape(m-1,s)
        a0=q.reshape(-1);a1=np.roll(q,-1,1).reshape(-1)
        idx=np.vstack([np.column_stack([a0,a1,a1+s]),np.column_stack([a0,a1+s,a0+s])])
        if uv is True:uv=.5+.498*pts[:,:,:2]/max(radial)
        self.add(key,pts@frame.T+at,unit(n)@frame.T,idx,uv,role,reverse)
    def rod(self,key,p,q,r,segments=10,role=None,caps=False):
        v=a(q)-p;h=np.linalg.norm(v)
        if h<1e-7:return
        profile=[(r,0),(r,h)]
        if caps:
            e=min(.16*r,.24*h,.0027)
            profile=[(.0001,0),(r-e,0),(r,e),(r,h-e),(r-e,h),(.0001,h)]
        self.lathe(key,p,v,profile,segments,role)
    def tube(self,key,path,r,n=10,role=None,loop=False):
        path=a(path,dtype=float)
        if loop:path=np.concatenate([path,path[:1]])
        tangent=unit(np.gradient(path,axis=0))
        if loop:tangent[-1]=tangent[0]=unit(path[1]-path[-2])
        u=basis(tangent[0])[:,0]
        theta=np.arange(n+1)*tau/n
        normals=[]
        for t in tangent:
            u=unit(u-u.dot(t)*t)
            v=np.cross(t,u)
            normals.append(np.cos(theta[:,None])*u+np.sin(theta[:,None])*v)
        nn=a(normals)
        self.grid(key,path[:,None,:]+r*nn,role=role,normals=nn)
    def face(self,key,corners,normal,uv=None,role=None):
        p,q,r,s=corners
        self.grid(key,[[p,q],[s,r]],normal,uv,role)
    def badge(self,name,pos,w,h,u=X,v=Y,normal=Z,key='badge',role=None):
        u=a(u)*w*.5;v=a(v)*h*.5
        coords=a(pos)+a([[-u-v,u-v],[-u+v,u+v]])
        uv=np.array([[[0,1],[1,1]],[[0,0],[1,0]]],float)
        if name:uv=field(name,uv[:,:,0],uv[:,:,1])
        self.grid(key,coords,normal,uv,role)
    def collect(self):
        chunks=[];parts=[];weather=[];offset=0
        for (role,key),elements in self.pieces.items():
            n=0;verts=[];idx=[]
            for v,i in elements:
                verts.append(v);idx.append(i+n);n+=len(v)
            v=np.concatenate(verts).astype('<f4')
            i=np.concatenate(idx).astype('<u4')
            assert i.max()<len(v)
            parts.append(dict(role=role,key=key,offset=offset,nv=n,ni=i.size))
            chunks.extend([v.tobytes(),i.tobytes()])
            offset+=v.nbytes+i.nbytes
            x,y,z=v[:,:3].T
            wheel=role=='wheel'
            mask=np.full((n,4),0,dtype=np.uint8)
            dirt=np.clip((1.025-y)*1.02,0,1)
            mask[:,0]=np.uint8(70 if wheel else 126*dirt+13)
            mask[:,1]=np.uint8(15 if wheel else 28*dirt+15)
            mask[:,2]=np.uint8(22 if wheel else 1)
            if role=='glass' and key=='glass':mask[:,3]=np.uint8((np.abs(x)<(.715 if self.dune else .818))&(z<-.305)&(y>.99))
            if key in ['brake','beam','amber','ruby','reflector']:mask[:,3]=np.uint8(z<0)
            weather.append(mask)
        meta=dict(body=self.name,base=self.base,pivots=self.pivots,mirrors=self.mirrors,wheels=self.spec['wheels'],
                  widthRatio=self.widthRatio,coach=self.coach,wheelbase=self.spec['wheelbase'],pieces=parts)
        (self.d/'source.json').write_text(json.dumps(meta,default=lambda v:v.tolist()))
        (self.d/'source.bin').write_bytes(b''.join(chunks))
        np.concatenate(weather).tofile(self.d/'finish.bin')
        print(self.name, sum(p['nv'] for p in parts),'authored vertices', sum(p['ni']//3 for p in parts),'faces')


    def interior(self):
        # Original movie rig with the Varde's separate controls, buckets,
        # fingers and six-point harness. The bodywork is formed around it.
        meta=json.loads((DONOR/'rally/source.json').read_text())
        data=(DONOR/'rally/source.bin').read_bytes()
        scale=a([1.,1.,1.]) if self.dune else a([1.112,1.,1.])
        shift=a([0,.217,.078]) if self.dune else a([0,.503,-.176])
        for role,settings in meta['pivots'].items():
            pivot={k:(a(p)*scale+shift).tolist() if k!='axis' else unit(a(p)*scale).tolist() for k,p in settings.items()}
            self.pivots[role]=pivot
        self.pivots['wheel']['at']=self.spec['wheels'][1]
        for piece in meta['pieces']:
            role,key=piece['role'],piece['key']
            if role not in ['helmet','steering','sleeveL','sleeveR','tach','speedo','dashboard','cabin','lining']:continue
            if role=='lining' and key!='glove':continue
            if key=='mirrorfilm' or key=='shadow':continue
            nv=piece['nv'];offset=piece['offset']
            vert=np.ndarray((nv,9),'<f4',buffer=data,offset=offset)
            tri=np.ndarray((piece['ni']//3,3),'<u4',buffer=data,offset=offset+36*nv)
            pos=vert[:,:3]*scale+shift
            for group in np.unique(vert[:,8]):
                if role=='cabin' and group<13000:continue
                selected=np.where(vert[:,8]==group)[0]
                keep=vert[tri[:,0],8]==group
                local=tri[keep]
                if not len(local):continue
                ids,idx=np.unique(local.reshape(-1),return_inverse=True)
                uv=vert[ids,6:8]
                if role=='dashboard' and key=='ink':
                    uv=field('brand',(pos[ids,0]-pos[ids,0].min())/(np.ptp(pos[ids,0])+.000001),
                             (pos[ids,1].max()-pos[ids,1])/(np.ptp(pos[ids,1])+.000001))
                self.add('badge' if (role=='dashboard' and key=='ink') else key,pos[ids],unit(vert[ids,3:6]/scale),idx,uv,role)
        # transmission tunnel, steering column, carpet, switch panel and
        # hand-built ventilator boxes on either side of the binnacle.
        self.box('hide',shift+[0,.314,.03],[.188,.286,1.116],.048,role='cabin')
        self.box('shadow',shift+[0,.164,-.092],[1.312*scale[0],.06,1.339],.011,role='cabin')
        self.box('cloth',shift+[0,.438,-.622],[1.262*scale[0],.549,.054],.025,role='cabin')
        self.rod('black',self.pivots['steering']['at'],shift+[-.343,.709,-.551],.054,20,'cabin')
        for side in (-1,1):
            p=shift+[.562*scale[0]*side,.753,-.336]
            self.box('instrumenttrim',p,[.110,.064,.023],.007,role='dashboard')
            self.box('black',p+.011*Z,[.100,.055,.008],.003,role='dashboard')
            for i in range(-2,3):self.box('paneltrim',p+Z*.018+Y*.009*i,[.092,.002,.006],role='dashboard')
        for s in (-1,1):
            self.rod('cage',shift+[s*.589,.189,-.062],shift+[s*.589,.189,.451],.026,10,'cabin')
            self.rod('cage',shift+[s*.096,.192,-.062],shift+[s*.096,.192,.451],.026,10,'cabin')
        # chubby chromed shifter with a ribbed leather boot
        p=shift+[.062,.45,.153]
        self.lathe('hide',p,Y,[(.063,0),(.059,.017),(.046,.015),(.049,.028),(.031,.029),(.037,.045),(.015,.056)],20,'dashboard')
        self.rod('chrome',p+Y*.047,p+Y*.147,.009,14,'dashboard')
        self.lathe('gloss',p,Y,[(.003,.133),(.022,.137),(.033,.162),(.031,.183),(.023,.191),(.001,.193)],20,'dashboard')
        self.lathe('gearlabel',p,Y,[(.022,.193),(.001,.193)],18,'dashboard',True)
    def screenAt(self,q,p):
        data=self.coach['screen'];f=data['f']
        lo=np.interp(abs(q)*21,np.arange(22),data['sill'])
        s=sin(pi*p);q2=q*q
        v=f[0]+(f[1]-f[0])*q2
        w=f[3]+(f[4]-f[3])*q2
        return a([q*(f[2]+(f[5]-f[2])*p+.011*s),lo+(f[6]-f[7]*q2-lo)*p+.012*s,-(v+(w-v)*p+.021*s*(1-.36*q2))])
    def windshield(self):
        at=self.screenAt
        u=np.linspace(-1,1,43);v=np.linspace(0,1,13)
        self.grid('glass',[[at(q,p) for q in u] for p in v],-Z,[[(.5+.5*q,1-p) for q in u] for p in v],'glass')
        edges=[[at(q,p) for q in u] for p in (0,1)]+[[at(q,p) for p in v] for q in (-1,1)]
        for j,path in enumerate(edges):
            line=a(path)
            self.tube('black',line,.017,10)
            shift=[-Y,Y,-X,X][j]
            self.tube('chrome' if self.dune else 'alloy',line+shift*.012-Z*.011,.006,8)
            self.tube('paint' if self.dune else 'stripe',line+shift*.019+Z*.006,.022,12)
        k=at(0,1)-at(0,0)
        orth=unit([0,k[2],-k[1]])
        for i,pivot in enumerate([-.635,.299]):
            side='LR'[i]
            def blade(r):return at(pivot-.189+r,.085+(.078/.678)*(r-.031))
            pin=at(pivot,0)+[0,.022,-.018]
            self.rod('graphite',pin-.042*orth,pin+orth*.015,.019,12,'detail',True)
            path=a([blade(r) for r in np.linspace(.031,.709,15)])
            # Left and right assemblies have the same topology. During export
            # their actual meshopt permutation becomes the wiper span table.
            self.tube('black',path+.006*orth,.006,6,'blade'+side)
            self.tube('steel',path+.013*orth,.004,6,'blade'+side)
            self.tube('graphite',[blade(r)+h*orth for r,h in zip([.096,.239,.370,.491,.638],[.013,.023,.029,.023,.013])],.006,6,'blade'+side)
            self.rod('graphite',pin,blade(.370)+.028*orth,.008,8,'link'+side)
            self.rod('chrome',pin+.013*orth,pin+.019*orth,.011,9,'detail',True)
        # A rounded mirror shell, static fallback and a separate camera insert.
        def mirror(center,w,h,ang):
            R=rot(Y,ang)
            right=R@X;normal=R@Z
            self.box('gloss',center-.021*normal,[w+.023,h+.024,.041],.014,R)
            self.box('chrome',center-.004*normal,[w+.013,h+.012,.007],.003,R,'detail')
            self.badge(None,center,w,h,right,Y,normal,'mirrorfilm','cabin')
            self.mirrors.append(dict(center=(center+.0014*normal).tolist(),right=right.tolist(),up=[0,1,0],
                                     size=[w,h],radius=.008))
        center=at(0,1)+[0,-.091,.055]
        mirror(center,.234,.063,-.228)
        self.rod('graphite',center+.021*Y-.017*Z,at(0,1)+[0,.01,.004],.012,10)
        for side in (-1,1):
            end=at(side,.21)
            mirrorAt=a([side*(.871 if self.dune else 1.004),end[1],end[2]+.038])
            mirror(mirrorAt,.167 if self.dune else .193,.096 if self.dune else .136,side*-.157)
            self.rod('chrome',end+Y*.022,mirrorAt-Z*.026,.013,10)
            self.rod('chrome',end-Y*.092,mirrorAt-Z*.026,.008,9)
            self.box('black',end-Y*.042,[.036,.143,.051],.011)
    def wheels(self):
        origin=a(self.spec['wheels'][1])
        self.role='wheel'
        radius=self.spec['radius'];h=.151 if self.dune else .161
        def tire(key,profile,n=60,uv=None):
            self.lathe(key,origin,X,[(r*radius,d*h) for r,d in profile],n,uv=uv)
        # Crown and rolled bead shoulders, tyre mould markings and steel belts.
        tire('tyre',[(.484,-.904),(.641,-.976),(.777,-1),(.872,-.954),(.925,-.884),(.955,-.718),(.963,-.56),(.966,0),(.963,.56),(.955,.718),(.925,.884),(.873,.964)])
        tire('sidewall',[(.873,.964),(.841,.980),(.788,.997),(.711,1),(.66,.993),(.53,.959)],uv=lambda x,y,z:np.stack([.25-.25*(z-origin[2])/radius,.25-.25*(y-origin[1])/radius],-1))
        tire('black',[(.562,.966),(.513,.943),(.483,.878)])
        for k,r in enumerate([.842,.847,.666,.637,.627]):
            d=.977 if r>=.8 else .99
            tire('tread',[(r+.005,d-.008),(r,d+.012),(r-.004,d-.005)],48)
        # Individual staggered chevrons. On the pickup the outer blocks are
        # deliberately squared-off. The buggy gets a narrower raked paddle.
        for j in range(38 if self.dune else 44):
            step=tau/(38 if self.dune else 44)
            for s in (-1,1):
                alpha=(j+.26*s)*step
                centre=origin+a([s*h*.384,radius*.973*cos(alpha),radius*.973*sin(alpha)])
                R=rot(X,alpha)@rot(Y,s*(.168 if self.dune else .111))
                self.box('tread',centre,[.755*h,.053*radius,.086*radius],.003,R)
                tip=origin+a([s*h*.819,radius*.934*cos(alpha-.021),radius*.934*sin(alpha-.021)])
                self.box('tread',tip,[.284*h,.061*radius,.089*radius],.002,rot(X,alpha-.021)@rot(Z,-s*.44))
        # Two different spun rims. The heavy steel truck centre has eight
        # pierced slots and a separate locking hub. The dune car uses bronze
        # competition spokes and a machined lip with threaded bead screws.
        tire('alloy',[(.516,-.937),(.531,-.973),(.564,-.979),(.565,-.888),(.527,-.873),(.526,.899),(.564,.905),(.565,.996),(.536,1.004),(.511,.977)])
        tire('wheelpaint',[(.519,.978),(.497,.882),(.486,.686),(.476,.598),(.457,.535)])
        tire('graphite',[(.469,-.695),(.476,-.662),(.472,.34),(.456,.383),(.006,.387)],40)
        tire('steel',[(.399,.392),(.41,.421),(.378,.447),(.281,.447),(.278,.461),(.188,.462),(.142,.501)],48)
        count=6 if self.dune else 8
        if not self.dune:tire('wheelpaint',[(.472,.549),(.390,.760),(.32,.844),(.189,.795)],48)
        for j in range(count):
            angle=tau*j/count
            c=cos(angle);s=sin(angle);R=rot(X,angle)
            if self.dune:
                self.box('wheelpaint',origin+R@[h*.708,radius*.324,0],[.052,radius*.344,.067],.011,R@rot(Z,.11))
                self.box('bronze',origin+R@[h*.851,radius*.328,0],[.014,radius*.257,.016],.005,R@rot(Z,.11))
            else:
                self.box('black',origin+R@[h*.739,radius*.386,0],[.016,.043,.059],.007,R@rot(Z,.291))
            b=angle+pi/count
            p=origin+a([.807*h,.157*radius*cos(b),.157*radius*sin(b)])
            self.rod('chrome',p,p+X*.028,.011,6,caps=True)
        for j in range(18):
            p=origin+a([1.000*h,.541*radius*cos(tau*j/18),.541*radius*sin(tau*j/18)])
            self.rod('steel',p,p+X*.004,.0043,6)
        tire('wheelpaint',[(.228,.511),(.232,.74),(.187,.838),(.111,.864),(.103,.972)],36)
        tire('chrome',[(.108,.88),(.103,.979),(.091,1.001),(.008,1.006)],36)
        tire('red' if not self.dune else 'black',[(.071,1.006),(.065,1.019),(.001,1.020)],28)
        self.role='exterior'
    def spare(self,center,normal,scale=1):
        # High-profile spare tied to the chassis, independent of drive wheels.
        m=basis(normal)[:,[2,0,1]]
        origin=a(self.spec['wheels'][1])
        for (role,key),elements in list(self.pieces.items()):
            if role!='wheel':continue
            for v,i in elements:
                pos=(v[:,:3]-origin)*scale
                self.add(key,pos@m.T+center,v[:,3:6]@m.T,i,v[:,6:8],'detail' if key in ['tread','chrome'] else 'exterior')
    def bolts(self,start,end,n,axis,r=.005,col='alloy'):
        for p in np.linspace(start,end,n):
            self.rod(col,p-.003*axis,p+.003*axis,r,6,'stud')
            self.lathe(col,p,axis,[(r,.003),(.0001,.003)],6,'stud')
    def lamp(self,at,r,key='beam',front=True):
        at=a(at);axis=-Z if front else Z
        def lens(k,profile,role='exterior'):
            self.lathe(k,at,axis,[(r*v,r*h) for v,h in profile],36 if r>.068 else 20,role,True)
        lens('graphite',[(.001,-.863),(.62,-.726),(.93,-.53),(1,-.402),(1,-.072)])
        lens('chrome',[(1,-.176),(1.016,-.11),(1.006,-.062),(.975,-.028),(.90,-.027),(.868,-.12)])
        lens('black',[(.912,-.088),(.908,-.034),(.847,-.063)])
        lens(key,[(.857,-.074),(.734,-.051),(.437,-.026),(.001,-.012)])
        lens('lampglass',[(.874,-.06),(.76,-.028),(.52,-.003),(.23,.009),(.001,.011)],'glass')
    def plate(self,z,y,w=.44,front=False):
        axis=-Z if front else Z
        p=a([0,y,z])
        self.box('black',p-.010*axis,[w+.019,.124,.023],.009)
        self.box('alloy',p+.001*axis,[w+.006,.113,.005],.002,role='detail')
        self.badge(None,p+.004*axis,w,.106,-X if front else X,Y,axis,'reg')
        for s in (-1,1):self.rod('alloy',p+s*X*w*.469,p+s*X*w*.469+axis*.009,.005,7,'detail',True)
    def frame(self):
        # Protected transmission, separate axles, differentials and struts.
        wb=self.spec['wheelbase']/2
        y=self.spec['radius']
        for sign in (-1,1):
            self.box('graphite',[sign*.395,y-.024,0],[.081,.102,2*wb+.773],.017)
        self.box('steel',[0,y-.039,0],[.68,.041,2*wb+.266],.014)
        for end in (-1,1):
            z=end*wb
            self.rod('graphite',[-.718,y,z],[.718,y,z],.05,16)
            self.lathe('steel',[0,y,z],X,[(.064,-.238),(.091,-.141),(.11,-.065),(.108,.065),(.082,.146),(.064,.248)],18)
            for side in (-1,1):
                self.box('black',[side*.669,y,z],[.056,.181,.118],.018)
                for dy in (-.051,.055):
                    for inboard in (-1,1):
                        self.rod('steel',[side*.313,y+dy+.048,z+.207*inboard],[side*.681,y+dy,z],.019,9)
                q=a([side*.631,y-.015,z-.082*end])
                p=a([side*.496,y+.39,z-.1*end])
                ax=unit(p-q);L=np.linalg.norm(p-q)
                self.rod('chrome',q,p,.021,12)
                self.rod('red',p,p-.225*ax,.033,14)
                self.rod('black',q,q+.043*ax,.037,10)
                R=basis(ax);coils=[]
                for t in np.linspace(0,1,68):
                    coils.append(q+R@[.044*cos(tau*7*t),.044*sin(tau*7*t),.067+t*(L-.083)])
                self.tube('accent',coils,.0074,6,'detail')
                for t in (.05,L-.037):self.rod('steel',q+ax*t,q+ax*(t+.018),.056,14)


    def sideart(self,sign):
        dune=self.dune
        return lambda x,y,z:field('left' if sign<0 else 'right',.5-z*sign/(3.54 if dune else 5.12),
                                    ((1.058 if dune else 1.302)-y)/(.668 if dune else .845))
    def fiberglass(self):
        # The Sandpil has a shallow centre bathtub and two rolled fibreglass
        # clamshells. The front and rear wings curl over the exposed wheels.
        self.box('graphite',[0,.379,.021],[1.257,.137,1.389],.054,sub=2)
        stations=[(-1.572,.433,.601,.552),(-1.548,.475,.661,.571),(-1.512,.518,.688,.591),
                  (-1.428,.556,.718,.587),(-1.284,.582,.748,.610),(-1.127,.613,.812,.654),
                  (-.927,.645,.934,.744),(-.794,.662,.989,.822),(-.709,.690,1.026,.941),(-.632,.703,1.041,.991),
                  (-.587,.701,1.041,1.012)]
        rows=[]
        for z,w,top,e in stations:
            row=[]
            for q in np.linspace(-1,1,33):
                y=top+(e-top)*abs(q)**3.6
                row.append([w*q,y,z+.046*q*q])
            rows.append(row)
        self.grid('bodyprint',rows,Y,lambda x,y,z:field('hood',.5+x/1.53,(z+1.654)/1.15))
        bonnet=rows
        self.grid('paint',[rows[0],[[p[0],.462,-1.544+.046*(p[0]/.43)**2] for p in rows[0]]],-Z)
        self.box('black',[0,.451,-1.087],[.797,.171,.921],.048)
        self.box('graphite',[0,.774,-.565],[1.226,.459,.113],.035)
        for side in (-1,1):
            # Complete the rolled side of the bonnet between the screen,
            # the nose and the wing. A narrow bright piping follows the seam.
            edge=a(bonnet)[:, -1 if side>0 else 0,:]
            shoulder=edge.copy();shoulder[:,0]*=1.008;shoulder[:,1]-=.028
            inner=shoulder.copy();inner[:,0]*=.829;inner[:,1]=.473
            self.grid('paint',[edge,shoulder,inner],X*side)
            self.tube('black',edge,.004,8)
            self.box('black',[side*.627,.976,-.602],[.142,.110,.184],.021)
            self.box('paint',[side*.658,1.019,-.622],[.127,.063,.133],.023,rot(X,-.23))
            # Lower body and moulded door tackle, warm lower paint.
            x=side
            zlist=[-.72,-.675,-.588,-.547,-.495,-.411,-.29,-.15,.049,.245,.37,.449,.491,.553,.633,.698,.78]
            crown=[1,1.027,1.024,.960,.879,.816,.773,.758,.757,.770,.817,.902,.958,.993,1.018,1.020,.955]
            rows=[]
            for z,h in zip(zlist,crown):
                w=.712+.022*abs(z/.78)**1.85
                cross=[(.588,.386),(.641,.394),(.674,.417),(.696,.461),(.718,.546),
                       (w+.017,.58), (w+.021,h-.09),(w+.013,h-.029),(w,h),(.654,h+.005),(.632,h-.014),(.627,h-.055)]
                rows.append([[x1*side,y,z] for x1,y in cross])
            self.grid('bodyprint',rows,side*X,self.sideart(side))
            self.tube('alloy',a(rows)[:,8,:]+Y*.002,.007,8)
            self.tube('black',a(rows)[:,10,:],.013,8)
            self.tube('alloy',[[x*.604,.367,-.679],[x*.692,.347,-.568],[x*.769,.346,-.535],[x*.799,.348,-.452],
                               [x*.799,.348,.444],[x*.766,.349,.517],[x*.598,.373,.626]],.030,12)
            for s in (-1,1):
                self.box('graphite',[x*.691,.363,s*.396],[.17,.064,.067],.009)
            # Eyebrow fenders with an innermost aluminium return and a
            # constant-radius black rub strip, not a cut-out VFX shadow.
            for end in (-1,1):
                ring=[]
                R=.574 if end>0 else .553
                for t in np.linspace(-1.055 if end<0 else -1.346,1.413 if end<0 else 1.28,27):
                    z=1.09*end+sin(t)*R
                    w=(.974 if end>0 else .927)-.039*abs(t)**3
                    h=.397+cos(t)*R+.012
                    row=[(.463,-.095),(.522,-.053),(.621,-.018),(w-.165,.008),(w-.092,.014),
                         (w-.042,.012),(w-.016,-.001),(w,-.026),(w+.004,-.046),(w-.001,-.059),(w-.018,-.064)]
                    ring.append([[s*side,h+dy*cos(t),z+dy*sin(t)] for s,dy in row])
                self.grid('paint',ring,Y)
                # The shell curls under at each end, with a riveted black
                # perimeter cord and a curved underside connecting the ribs.
                for corner in [0,-1]:
                    rim=a(ring)[corner]
                    self.tube('gloss',rim,.006,8)
                    self.grid('paint',[rim,rim+[0,-.015,0]],Z*(1 if corner==-1 else -1))
                self.tube('graphite',a(ring)[:,0,:],.016,8)
                self.tube('gloss',a(ring)[:,-1,:],.008,8)
                for k in (3,9,15,21):
                    pt=a(ring[k][-3])
                    self.rod('chrome',pt,pt+X*side*.006,.006,8,'detail',True)
                inner=a(ring)[:,1,:].copy()
                inner[:,1]-=.028
                self.grid('well',[inner,inner+[0,-.191,0]],side*X)
                self.tube('graphite',inner,.018,8)
            # Upper lip, indicator bulbs, headlamps and race bonnet catches.
            self.rod('alloy',[side*.411,.667,-1.307],[side*.406,.794,-1.361],.026,10)
            self.lamp([side*.406,.825,-1.426],.126)
            self.lamp([side*.764,.838,-1.505],.043,'amber')
            self.rod('black',[side*.764,.832,-1.475],[side*.764,.766,-1.421],.014,9)
            for k in (-1.223,-.799):
                p=a([side*(.427 if k< -1 else .462),.71 if k< -1 else .961,k])
                self.rod('chrome',p-.01*Y,p+.017*Y,.021,10,'detail',True)
            # Tubular side rails, triangulated rear cage and harness bar.
            x=side*.631
            self.tube('graphite',[[x,.423,.542],[x,.926,.535],[x,1.548,.486],[x*.99,1.598,.482],
                        [x*.965,1.622,.477],[x*.795,1.625,.466],[0,1.625,.466]],.026,14)
            self.tube('alloy',[[x,.409,-.501],[x*1.061,1.038,-.569],[x*.978,1.522,-.315],[x*.969,1.574,-.277],
                       [x*.969,1.593,-.199],[x*.975,1.596,.449]],.023,12)
            self.rod('graphite',[x,1.561,.497],[side*.516,.668,1.586],.023,12)
            self.rod('graphite',[x,.579,.513],[-x,1.558,.482],.018,12)
            self.rod('black',[x,1.354,.503],[x,1.566,.488],.033,14)
            self.rod('black',[x*.973,1.597,-.115],[x*.973,1.597,.358],.031,12)
            self.rod('steel',[x,.762,.525],[x,.407,-.466],.015,10)
            # Open rear mudguards and their upper brace.
            self.rod('alloy',[side*.39,.456,1.107],[side*.68,.885,1.114],.021,12)
        self.rod('graphite',[-.647,1.084,.522],[.647,1.084,.522],.021,12)
        self.rod('graphite',[-.617,1.536,-.322],[.618,1.536,-.322],.019,10)
        self.box('hide',[0,.695,.577],[1.221,.564,.049],.022)
        self.box('steel',[0,.864,.657],[1.122,.132,.095],.025)
        # Nickel nose loop and vent slats, recovery shackles.
        self.tube('chrome',[[-.405,.353,-1.37],[-.614,.476,-1.657],[-.626,.503,-1.693],[-.601,.535,-1.739],
                [-.546,.548,-1.779],[0,.562,-1.789],[.546,.548,-1.779],[.601,.535,-1.739],[.626,.503,-1.693],[.614,.476,-1.657],[.405,.353,-1.37]],.031,14)
        for s in (-1,1):
            self.rod('graphite',[s*.446,.412,-1.21],[s*.269,.558,-1.792],.022,10)
            self.tube('red',[[s*.34,.486,-1.653],[s*.34,.421,-1.718],[s*.34,.393,-1.7],[s*.34,.398,-1.647],[s*.34,.422,-1.626],[s*.34,.498,-1.622]],.013,8)
        self.box('black',[0,.565,-1.559],[.542,.099,.037],.016)
        for dy in (-.023,0,.023):
            self.box('alloy',[0,.563+dy,-1.583],[.509,.007,.012],.002)
        self.plate(-1.818,.652,.343,True)
        self.box('alloy',[0,.609,-1.778],[.285,.085,.027],.007)
        self.motor()
    def motor(self):
        # Rear-mounted boxer. Fan shroud, finned castings, pulleys, fan
        # belt, ignition leads, twin velocity stacks, manifolds and silencer.
        self.box('steel',[0,.542,1.179],[.531,.377,.744],.069,sub=2)
        self.box('graphite',[0,.691,1.326],[.639,.285,.315],.063,sub=2)
        self.lathe('steel',[0,.676,1.512],Z,[(.109,-.13),(.136,-.057),(.132,.039),(.102,.057),(.008,.066)],32)
        self.lathe('black',[0,.676,1.576],Z,[(.088,-.015),(.09,.004),(.033,.016),(.001,.017)],24)
        self.lathe('alloy',[0,.676,1.584],Z,[(.090,-.004),(.094,.013),(.084,.014),(.082,.002)],28)
        for side in (-1,1):
            self.box('steel',[side*.327,.586,1.277],[.227,.195,.44],.032)
            for z in np.linspace(1.094,1.461,9):
                self.box('alloy',[side*.332,.583,z],[.242,.212,.013],.004,role='detail')
            self.rod('alloy',[side*.314,.62,1.268],[side*.377,.977,1.167],.049,14)
            self.lathe('chrome',[side*.391,.969,1.17],Y,[(.055,-.106),(.063,-.043),(.074,-.023),(.086,-.013),(.085,.021),(.056,.026),(.013,.027)],20)
            self.rod('gloss',[side*.391,.996,1.17],[side*.391,1.002,1.17],.073,18,'detail',True)
            self.tube('steel',[[side*.411,.544,1.087],[side*.477,.478,1.121],[side*.487,.424,1.316],
                           [side*.384,.369,1.515],[side*.202,.404,1.574]],.028,10)
            self.tube('red',[[side*.217,.512,1.477],[side*.174,.616,1.521],[side*.243,.721,1.515],[side*.254,.768,1.414]],.007,8,'detail')
            # Tail lamps mounted on independent wing returns
            self.box('graphite',[side*.697,.726,1.545],[.392,.158,.095],.038)
            self.lamp([side*.654,.733,1.613],.077,'brake',False)
            self.lamp([side*.803,.723,1.604],.047,'amber',False)
            self.rod('steel',[side*.507,.421,1.313],[side*.687,.695,1.54],.017,10)
            self.rod('alloy',[side*.405,.68,1.238],[side*.512,.531,1.75],.024,14)
            self.box('black',[side*.737,.551,1.537],[.316,.206,.014],.003)
            self.bolts([side*.618,.624,1.545],[side*.839,.624,1.545],4,Z)
        self.box('paint',[0,.834,1.413],[.567,.099,.256],.037)
        self.rod('alloy',[-.369,.484,1.593],[.352,.484,1.593],.082,24,caps=True)
        for x in (-.274,.229):
            self.rod('graphite',[x,.484,1.593],[x+.024,.484,1.593],.084,20)
        self.tube('steel',[[.305,.48,1.598],[.449,.488,1.613],[.505,.521,1.628],[.503,.622,1.735]],.049,14)
        self.lathe('chrome',[.503,.622,1.786],Z,[(.048,-.067),(.057,-.043),(.061,-.008),(.059,.004),(.05,.006),(.049,-.015)],24)
        self.lathe('black',[.503,.622,1.786],Z,[(.051,.004),(.048,-.024),(.001,-.027)],24)
        self.tube('chrome',[[-.31,.409,1.35],[-.511,.423,1.615],[-.481,.46,1.731],[-.405,.473,1.781],
                [.316,.473,1.781],[.395,.459,1.735],[.424,.42,1.571],[.321,.415,1.335]],.026,12)
        self.plate(1.747,.557)
        self.box('graphite',[0,.565,1.676],[.229,.112,.116],.012)
        # Angled spare above the transaxle, centre spider, straps, buckle,
        # and a perforated team strip behind the seat.
        center=a([0,1.111,1.028]);axis=unit([0,.647,.763])
        self.spare(center,axis,.988)
        self.rod('black',center-axis*.232,center+axis*.174,.053,16)
        self.rod('chrome',center+axis*.154,center+axis*.193,.029,12,caps=True)
        n=a([0,axis[2],-axis[1]])
        for i in range(3):
            angle=tau*i/3-.5*pi
            b=cos(angle)*X+sin(angle)*n
            p=center+axis*.17
            self.rod('alloy',p,p+b*.098,.012,8)
            R=np.column_stack([np.cross(b,axis),b,axis])
            self.box('belt',p+b*.217-.012*axis,[.041,.285,.011],.003,R)
            self.box('alloy',p+b*.232-.003*axis,[.055,.052,.016],.005,R,'detail')
            self.box('black',p+b*.232+.006*axis,[.033,.031,.004],rotation=R,role='detail')
            self.box('belt',center+b*.346,[.041,.008,.328],.003,R)
        self.box('black',[0,1.540,.481],[1.147,.098,.033],.014)
        self.badge('brand',[0,1.540,.499],.423,.072)
        self.badge('round',[.453,1.540,.499],.09,.09)
        self.badge('round',[-.453,1.540,.499],.09,.09)
        self.rod('black',[-.566,.968,.709],[-.637,1.488,.788],.004,7,'detail')


    def truck(self):
        # Brok 4800. Separate cab and box over a ladder frame, broad flanks
        # and a wrap-around raised shoulder interrupted by the door seals.
        self.box('graphite',[0,.531,-.714],[1.235,.197,3.407],.028)
        self.box('steel',[0,.539,1.391],[1.311,.121,2.284],.021)
        self.box('hide',[0,.611,-.277],[1.69,.097,1.389],.026)
        self.box('black',[0,.838,-1.553],[1.294,.554,1.617],.056)
        for side in (-1,1):
            # Each physical panel includes a continuous wheel opening.
            # The top curve is rolled into the horizontal wing return.
            for lo,hi,arch in [(-2.437,-.927,-1.48),(-.923,.307,None),(.316,.476,None),(.507,2.462,1.48)]:
                h=1.299 if lo<.5 else 1.242
                zs=([lo,lo+.018,lo+.067,arch-.534]+[arch+.514*sin(t) for t in np.linspace(-1.555,1.555,41)]
                       +[arch+.534,hi-.021,hi]) if arch else list(np.linspace(lo,hi,11))
                zs=sorted(set(z for z in zs if lo<=z<=hi))
                rows=[]
                for z in zs:
                    dz=z-(arch or 3.)
                    base=(.512+.472*sqrt(max(0,1-(dz/.514)**2))) if abs(dz)<=.514 else .494
                    end=.033*max(0.,(abs(z)-2.36)/.12)**2
                    upper=h-.083*max(0,-z-.941)/1.491
                    knee=upper-.151
                    cross=[(.853,base),(.903,base+.008),(.939,base+.022),(.95,base+.042),
                           (.959,base+(knee-base)*.397),(.967,base+(knee-base)*.751),
                           (.967,knee-.011),(.963,knee),(.962,knee+.013),(.952,upper-.060),
                           (.939,upper-.025),(.925,upper-.010),(.895,upper),(.859,upper+.005),(.806,upper+.002)]
                    rows.append([[side*(w-end),y,z] for w,y in cross])
                self.grid('bodyprint',rows,side*X,self.sideart(side))
                self.tube('alloy',a(rows)[:,6,:]+X*(side*.002),.0072,8)
                if not arch:
                    self.tube('gloss',a(rows)[0,1:13],.005,8)
                    self.tube('black',a(rows)[-1,1:13],.005,8)
                # Raised arch moulding and a black rubber mud flap. The upper
                # edge uses a denser mesh to keep the circular highlight.
                if arch:
                    arc=[]
                    for t in np.linspace(-pi/2,pi/2,41):
                        row=[]
                        for w,d in [(.941,.053),(.972,.056),(.991,.042),(1.001,.028),(1.003,.008),
                                    (.997,-.007),(.971,-.019),(.951,-.024),(.889,-.024),(.646,-.003)]:
                            row.append([w*side,.486+(.473+d)*cos(t),arch+(.518+d)*sin(t)])
                        arc.append(row)
                    self.grid('paint',arc,side*X)
                    self.tube('alloy',a(arc)[:,5,:],.009,9)
                    self.tube('black',a(arc)[:,7,:],.013,8)
                    for i in [3,9,15,21,27,33,38]:
                        q=a(arc[i][3])
                        self.rod('chrome',q-X*side*.004,q+X*side*.006,.006,6,'detail',True)
                    self.box('black',[side*.824,.447,arch+.506],[.343,.426,.022],.008)
                    self.box('steel',[side*.824,.293,arch+.522],[.31,.025,.012],.005)
                    self.bolts([side*.698,.293,arch+.529],[side*.951,.293,arch+.529],4,Z)
                    self.badge('brand',[side*.824,.357,arch+.518],.249,.055,X,Y,Z,role='detail')
            # Step, grip treads, chrome door release, key, hinges and belt rail.
            self.box('gloss',[side*.992,.441,-.282],[.185,.071,1.196],.022)
            self.box('alloy',[side*1.08,.46,-.282],[.026,.028,1.16],.008)
            for x in [.952,.984,1.016,1.048]:
                self.box('graphite',[side*x,.48,-.28],[.014,.013,1.113],.004,role='detail')
            for z in [-.727,.141]:
                self.box('steel',[side*.841,.425,z],[.329,.042,.076],.009)
            self.box('gloss',[side*.966,1.167,.166],[.013,.064,.175],.005)
            self.box('chrome',[side*.984,1.188,.164],[.031,.031,.175],.009)
            self.rod('chrome',[side*.967,1.099,.203],[side*.979,1.099,.203],.018,12,'detail',True)
            for y in (.669,1.029):
                self.box('graphite',[side*.967,y,-.879],[.013,.051,.07],.006)
                self.rod('alloy',[side*.976,y-.031,-.889],[side*.976,y+.031,-.889],.012,8)
            # Inner door pads and crank windows.
            self.box('hide',[side*.823,.964,-.266],[.054,.592,1.206],.021,role='cabin')
            self.box('black',[side*.788,1.036,-.207],[.069,.074,.432],.017,role='cabin')
            self.rod('chrome',[side*.793,.993,-.652],[side*.762,.938,-.719],.009,9,'cabin')
            self.rod('black',[side*.793,.941,-.72],[side*.744,.941,-.72],.018,10,'cabin')
            self.box('alloy',[side*.792,1.199,-.073],[.03,.024,.227],.008,role='cabin')
            # Window openings with front quarterlights. These are independent
            # from the wet front screen, side frames have their own gaskets.
            q0=self.screenAt(side,0);q1=self.screenAt(side,1)
            lo=a([side*.858,1.286,-.780]);hi=a([side*.762,1.835,-.431])
            back=a([side*.864,1.288,.265]);top=a([side*.769,1.831,.258])
            self.grid('paint',[np.linspace(q0,lo,4),np.linspace(q1,hi,4)],side*X)
            self.face('glass',[lo,back,top,hi],side*X,role='glass')
            for l,r in [(lo,hi),(hi,top),(back,top),(lo,back)]:
                self.rod('black',l,r,.024,12)
                self.rod('chrome',l+side*X*.021,r+side*X*.021,.009,9)
            self.rod('alloy',lo*.702+back*.298,hi*.962+top*.038,.016,9)
            self.rod('black',lo*.664+back*.336,hi*.912+top*.088,.013,9)
            pillar=a([side*.906,1.279,.456])
            cap=a([side*.788,1.838,.413])
            self.face('stripe',[back,pillar,cap,top],side*X)
            self.rod('stripe',pillar,cap,.023,12)
            self.rod('black',back-X*side*.04,top-X*side*.04,.026,10,'cabin')
            for j in range(3):
                p=a([side*(.856-.011*j),1.445+.051*j,.356])
                self.box('black',p,[.011,.020,.116],.005,rot(Z,side*.18),'detail')
            self.box('hide',[side*.859,1.224,-.181],[.127,.078,1.128],.028,role='cabin')
            self.box('stripe',[side*.871,1.276,-.203],[.064,.026,1.331],.009)
        # Convex crown of the roof and eaves. Cab rear has a sliding
        # three-piece backlight with real vertical stampings in the tin.
        rows=[]
        for z,wide,y in [(-.548,.747,1.869),(-.542,.782,1.897),(-.504,.799,1.921),
                       (-.405,.821,1.930),(-.219,.824,1.933),(.083,.824,1.936),(.318,.819,1.933),
                       (.395,.804,1.921),(.432,.797,1.892),(.451,.782,1.851)]:
            row=[]
            for q in np.linspace(-1,1,29):
                row.append([q*wide,y-.028*q*q-.023*q**10,z+.043*(1 if z<0 else -1)*q*q])
            rows.append(row)
        self.grid('stripe',rows,Y)
        for s in (-1,1):self.tube('chrome',a(rows)[:,0 if s<0 else -1],.012,9)
        self.box('hide',[0,1.844,-.061],[1.497,.038,.897],.017,role='cabin')
        self.box('paint',[0,.958,.430],[1.744,.719,.087],.023)
        self.box('stripe',[0,1.318,.437],[1.687,.104,.063],.021)
        self.box('stripe',[0,1.799,.396],[1.554,.162,.067],.023)
        for side in (-1,1):
            self.face('stripe',[[side*.657,1.297,.448],[side*.91,1.297,.452],[side*.789,1.834,.417],[side*.66,1.829,.417]],Z)
            self.rod('black',[side*.66,1.356,.448],[side*.66,1.749,.412],.018,10)
            self.rod('graphite',[side*.232,1.356,.448],[side*.232,1.749,.412],.013,9)
            self.rod('steel',[side*.231,1.356,.451],[side*.231,1.748,.417],.006,9)
        self.face('glass',[[-.657,1.347,.448],[.657,1.347,.448],[.657,1.747,.417],[-.657,1.747,.417]],Z,role='glass')
        for y,z in [(1.357,.451),(1.744,.422)]:self.rod('black',[-.66,y,z],[.66,y,z],.017,9)
        self.badge('brand',[0,1.793,.432],.546,.089)
        self.frontClip()
        self.utility()
    def frontClip(self):
        # Domed bonnet with twin raised swages and four brushed vents.
        rows=[]
        for z,w,h in [(-2.467,.818,1.119),(-2.463,.827,1.161),(-2.447,.829,1.203),
                      (-2.415,.832,1.219),(-2.306,.832,1.232),(-2.106,.833,1.246),
                      (-1.897,.834,1.257),(-1.364,.833,1.287),(-1.082,.836,1.302),
                      (-.946,.834,1.304),(-.894,.839,1.307),(-.847,.839,1.304)]:
            row=[]
            for q in np.linspace(-1,1,59):
                rise=.014*math.exp(-((abs(q)-.486)/.059)**2)-.018*q**8
                row.append([w*q,h+rise,z+.032*q*q])
            rows.append(row)
        self.grid('bodyprint',rows,Y,lambda x,y,z:field('hood',.5+x/1.76,(z+2.493)/1.73))
        for side in (-1,1):
            self.tube('black',a(rows)[:,0 if side<0 else -1,:],.007,9)
            for j in range(7):
                x=side*(.53+j*.032)
                self.box('black',[x,1.298-.011*(x/.8)**8,-1.058],[.014,.013,.189],.005,rot(X,-.048),'detail')
            self.rod('alloy',[side*.699,1.219,-2.208],[side*.699,1.255,-2.208],.023,12,'detail',True)
            self.rod('black',[side*.667,1.258,-2.208],[side*.735,1.258,-2.208],.005,8,'detail')
            self.rod('black',[side*.746,1.291,-.943],[side*.753,1.72,-.962],.003,7,'detail')
        self.box('paint',[0,1.133,-2.433],[1.822,.140,.038],.017)
        self.box('chrome',[0,1.179,-2.464],[1.787,.011,.029],.005)
        self.box('graphite',[0,1.103,-.806],[1.517,.334,.177],.027)
        self.box('gloss',[0,.898,-2.406],[1.859,.481,.127],.047,sub=2)
        self.box('chrome',[0,.911,-2.445],[1.807,.412,.066],.021,sub=2)
        self.box('black',[0,.911,-2.48],[1.765,.356,.023],.011)
        for y in np.linspace(.777,1.057,8):
            self.box('alloy',[0,y,-2.499],[.821,.014,.026],.005)
        for x in np.linspace(-.391,.391,13):
            self.box('graphite',[x,.912,-2.495],[.012,.312,.019],.003,role='detail')
        self.box('black',[0,.912,-2.517],[.345,.088,.023],.01)
        self.badge('brand',[0,.912,-2.530],.334,.068,-X,Y,-Z)
        for point in self.spec['lamps']:
            self.lamp(a(point)-.014*Z,.097)
        for side in (-1,1):
            self.box('graphite',[side*.684,.697,-2.448],[.316,.088,.064],.023)
            self.box('chrome',[side*.684,.697,-2.483],[.244,.065,.016],.007)
            self.box('amber',[side*.684,.697,-2.492],[.228,.054,.013],.005,uv=lambda x,y,z:np.stack([.5+(x-side*.684)/.241,.5+(y-.697)/.055],-1))
            self.box('chrome',[side*.967,.963,-2.283],[.023,.064,.138],.008,role='detail')
            self.box('amber',[side*.981,.963,-2.283],[.016,.052,.122],.007)
        self.box('chrome',[0,.59,-2.516],[1.986,.148,.194],.042,sub=3)
        self.box('steel',[0,.432,-2.309],[1.506,.071,.478],.019,rot(X,.451))
        for s in (-1,1):
            self.box('black',[s*.567,.601,-2.56],[.092,.217,.14],.023)
            self.rod('red',[s*.315,.478,-2.449],[s*.315,.405,-2.513],.019,12)
            self.tube('red',[[s*.315,.456,-2.517],[s*.315,.371,-2.552],[s*.315,.35,-2.502],
                             [s*.315,.365,-2.466],[s*.315,.445,-2.477]],.018,10)
        self.plate(-2.62,.591,.439,True)
    def utility(self):
        # Working bed with pressed ribs, separate arch tubs, raised stakes,
        # towing hardware and a slotted steel tailgate.
        self.box('paint',[0,.693,1.491],[1.741,.155,1.939],.018)
        self.box('paint',[0,.993,.565],[1.731,.475,.073],.019)
        for x in np.linspace(-.756,.756,16):
            self.box('paint',[x,.787,1.498],[.05,.041,1.814],.015)
        for x in np.linspace(-.766,.766,10):
            self.box('paint',[x,.988,.61],[.074,.34,.037],.016)
        for s in (-1,1):
            self.box('paint',[s*.847,.978,1.479],[.087,.508,1.927],.019)
            self.box('chrome',[s*.856,1.247,1.49],[.089,.021,1.928],.007)
            self.box('paint',[s*.711,.871,1.477],[.255,.367,.976],.082,sub=3)
            for z in [1.328,1.447,1.566]:
                self.box('paint',[s*.636,1.038,z],[.085,.057,.032],.012,role='detail')
            for z in [.738,1.311,1.823,2.282]:
                self.box('steel',[s*.936,1.199,z],[.033,.046,.138],.008)
                self.rod('chrome',[s*.962,1.227,z-.048],[s*.962,1.227,z+.048],.011,9)
                self.rod('alloy',[s*.951,1.187,z],[s*.973,1.227,z],.013,9)
                self.box('graphite',[s*.86,1.255,z],[.044,.009,.08],.004,role='detail')
            self.tube('graphite',[[s*.832,.797,.766],[s*.832,1.25,.766],[s*.676,1.710,.715],
                       [s*.608,1.763,.710],[s*.536,1.771,.71],[0,1.771,.71]],.037,14)
            self.rod('graphite',[s*.627,1.742,.710],[s*.773,1.151,1.496],.029,12)
            self.rod('steel',[s*.675,1.679,.714],[s*.711,1.551,.898],.013,9)
            self.rod('black',[s*.576,1.766,.711],[s*.366,1.766,.711],.046,12)
            self.rod('alloy',[s*.741,1.382,.762],[s*.771,1.32,.877],.017,12)
            self.box('black',[s*.794,1.161,1.466],[.101,.154,.143],.014)
        self.rod('graphite',[-.768,1.308,.728],[.768,1.308,.728],.029,12)
        # Steel tool chest and a guarded pair of red fuel cans.
        self.box('steel',[-.329,1.002,.835],[.747,.393,.372],.027)
        self.box('graphite',[-.329,1.173,.835],[.761,.046,.382],.012)
        self.box('alloy',[-.329,1.219,.835],[.763,.062,.386],.017)
        for x in np.linspace(-.639,-.022,10):self.box('steel',[x,1.251,.833],[.019,.008,.291],.003,role='detail')
        for x in (-.58,-.103):
            self.box('black',[x,1.16,1.032],[.074,.129,.024],.008)
            self.box('chrome',[x,1.154,1.048],[.047,.082,.018],.006)
            self.rod('black',[x-.018,1.175,1.063],[x+.018,1.175,1.063],.007,7,'detail')
        self.badge('tag',[-.336,1.035,1.022],.165,.165)
        for x in (.249,.466):
            self.box('red',[x,1.008,.829],[.193,.403,.329],.039,sub=2)
            self.box('black',[x,1.199,.866],[.136,.055,.195],.014)
            for s in (-1,1):
                self.rod('red',[x+s*.069,.855,.993],[x-s*.069,1.158,.993],.011,9)
                self.rod('red',[x+s*.061,1.182,.869],[x+s*.061,1.251,.850],.009,8)
                self.rod('red',[x+s*.061,1.25,.85],[x+s*.061,1.25,.718],.009,8)
            self.rod('steel',[x,1.199,.92],[x,1.248,.92],.038,10,'detail',True)
        self.rod('graphite',[.116,1.042,1.014],[.584,1.042,1.014],.014,9)
        for x in (.134,.575):
            self.rod('black',[x,.829,1.014],[x,1.213,1.014],.012,8)
        center=a([0,.963,1.645])
        self.spare(center,Y,.991)
        for t in (-1,1):
            s=unit([1,0,t])
            q=np.cross(Y,s)
            R=np.column_stack([s,Y,q])
            p=center+Y*(.174+.004*t)
            self.box('belt',p,[.847,.009,.046],.003,R)
            self.box('chrome',p+s*.209+.009*Y,[.089,.018,.062],.005,R,'detail')
            self.box('black',p+s*.209+.019*Y,[.059,.004,.046],rotation=R,role='detail')
            for h in (-1,1):
                self.box('belt',center+s*h*.438,[.012,.353,.045],.004,R)
                self.rod('graphite',center+s*h*.439-Y*.13,center+s*h*.546-Y*.18,.011,7,'detail')
        # Rear gate return, plate lamps and exposed hinges.
        self.box('graphite',[0,.911,2.427],[1.877,.648,.11],.024)
        self.box('paint',[0,.984,2.473],[1.502,.507,.105],.025)
        self.box('bodyprint',[0,.987,2.532],[1.442,.402,.052],.017,
                 uv=lambda x,y,z:field('rear',.5+x/1.448,.5-(y-.987)/.407))
        self.box('chrome',[0,1.242,2.484],[1.649,.025,.103],.009)
        self.box('gloss',[0,1.189,2.559],[.265,.061,.022],.009)
        self.box('chrome',[0,1.186,2.576],[.215,.024,.027],.008)
        for s in (-1,1):
            self.box('paint',[s*.837,.961,2.456],[.175,.552,.117],.023)
            self.box('chrome',[s*.837,.959,2.514],[.145,.407,.031],.008)
            self.box('black',[s*.837,.959,2.528],[.132,.394,.021],.008)
            for y,h,key in [(1.09,.106,'amber'),(.948,.156,'brake'),(.814,.08,'ruby')]:
                self.box(key,[s*.837,y,2.549],[.118,h,.034],.013,uv=lambda x,v,z:np.stack([.5+(x-s*.837)/.12,.5+(v-y)/h],-1))
            for y in (.883,.91,.937,.964,.991,1.018):
                self.box('ruby',[s*.837,y,2.569],[.112,.004,.007],.001,role='detail')
            self.box('chrome',[s*.55,.733,2.514],[.099,.111,.023],.006)
            self.rod('alloy',[s*.483,.737,2.535],[s*.633,.737,2.535],.027,12)
            for z in (.699,.766):self.rod('steel',[s*.55,z,2.516],[s*.55,z,2.533],.009,6,'detail',True)
            self.box('graphite',[s*.332,.571,2.495],[.155,.069,.131],.011)
            self.box('black',[s*.318,.598,2.601],[.084,.097,.038],.005)
            p=a(self.spec['exhausts'][0 if s<0 else 1])
            self.rod('steel',p-Z*.741,p-Z*.051,.048,16)
            self.lathe('chrome',p,Z,[(.048,-.153),(.063,-.118),(.066,-.013),(.062,.001),(.055,.002),(.053,-.013)],24)
            self.lathe('black',p,Z,[(.054,.001),(.052,-.026),(.001,-.034)],24)
        self.box('chrome',[0,.572,2.532],[1.972,.174,.165],.038,sub=3)
        self.plate(2.626,.566)
        self.box('black',[0,.426,2.493],[.142,.092,.218],.014)
        self.rod('alloy',[0,.392,2.573],[0,.476,2.573],.04,14,caps=True)
        for x in (-.704,.704):
            self.box('black',[x,.659,2.532],[.379,.025,.159],.008)
            for z in (2.483,2.517,2.557,2.591):self.box('graphite',[x,.676,z],[.321,.011,.016],.004,role='detail')


if __name__=='__main__':
    for name in sys.argv[1:] or ['dune','pickup']:
        if name not in ('dune','pickup'):raise ValueError(name)
        car=Coach(name)
        car.interior()
        car.windshield()
        car.wheels()
        car.frame()
        if car.dune:car.fiberglass()
        else:car.truck()
        car.collect()

