"""Two 1976 homologation specials. Metres, X right, Y forward, Z up.
Use the film's screen, driver, spring-mounted body and instrumentation.
The coachwork, front and rear clips and running gear are drawn here.
"""
from math import sin,cos,pi,tau,sqrt,hypot,copysign
from cars import Car,Batch,empty,profile,detail_uv,seq,clamp,sstep,wave,mix,rounded,X,Y,Z,V,ZERO
from entries import MODELS,MARQUES

class Street(Car):
    def __init__(self,kind):
        self.kind=kind
        self.small=small=kind=='sprint'
        self.spec=spec=MODELS[kind]
        super().__init__(int(small))
        self.prefix=MARQUES[kind]['model']
        self.root.name=self.prefix+' / chassis'
        self.body.name=self.prefix+' / sprung mass'
        self.sx,self.sy=spec['scale']
        self.body.scale=(self.sx,self.sy,1.)
        self.ax=spec['wheelbase']*.5/self.sy
        self.rig['wheelbase']=spec['wheelbase']
        self.height=spec['height']
        self.radius=spec['radius']
        self.arch=(self.radius+(.059 if small else .062))/self.sy
        self.sill=.152 if small else .143
        self.driver_lift=.098 if small else .065
        self.sxw=.727 if small else .814
        self.mirrory=.444 if small else .292
        self.rolled=[];self.turned=[]
        self.rig['outlets']=[]
        self.mat['stripe']=self.mat['paint'].copy()
        self.mat['stripe'].name='Grid · stripe'
        if small:
            # Compact transaxle, steep A-pillar and a near-vertical rear door.
            self.F=(.912,.791,.733,.486,.434,.638,1.357,.037)
            self.R=(-1.637,-1.559,.735,-1.305,-1.276,.634,1.344,.042)
            self.stations=[
                (-1.768,.769,.812,.817,.052),(-1.723,.815,.834,.841,.048),
                (-1.60,.839,.853,.864,.046),(-1.339,.86,.848,.867,.047),
                (-1.117,.865,.838,.86,.046),(-.855,.844,.828,.847,.045),
                (-.545,.825,.815,.834,.043),(.019,.819,.797,.818,.046),
                (.638,.825,.784,.814,.049),(.89,.849,.781,.819,.057),
                (1.157,.867,.764,.811,.072),(1.386,.861,.733,.774,.064),
                (1.627,.846,.703,.744,.065),(1.808,.811,.667,.692,.055),
                (1.861,.762,.62,.65,.051)]
        else:
            # Rear-set fastback and a long ram-air bonnet. The falling belt
            # sweeps over the back axle before a short, level tail panel.
            self.F=(.687,.514,.748,-.008,-.075,.597,1.263,.043)
            self.R=(-1.849,-1.641,.746,-1.038,-.988,.590,1.254,.051)
            self.stations=[
                (-2.356,.85,.798,.829,.039),(-2.312,.898,.825,.864,.055),
                (-2.101,.926,.849,.901,.063),(-1.73,.956,.859,.928,.065),
                (-1.45,.969,.846,.943,.062),(-1.148,.954,.824,.919,.077),
                (-.93,.917,.803,.866,.068),(-.678,.876,.797,.829,.053),
                (-.207,.862,.795,.817,.053),(.466,.864,.796,.824,.053),
                (.81,.893,.797,.851,.075),(1.18,.927,.806,.88,.076),
                (1.429,.935,.802,.883,.065),(1.81,.917,.788,.862,.072),
                (2.125,.896,.763,.822,.065),(2.338,.861,.724,.789,.051),
                (2.379,.815,.703,.755,.046)]
        self.y0=self.stations[0][0];self.y1=self.stations[-1][0]
        self.prof=profile(self.stations)

    def top_uv(self,p):
        return (.5+p[1]*self.sy/self.spec['span'],1-(2560+p[0]*self.sx*858)/3584)
    def side_uv(self,p,sign):
        return (.5+sign*p[1]*self.sy/self.spec['span'],1-((755 if sign>0 else 1523)-p[2]*775)/3584)
    def floor(self,y):
        return self.sill+(.041 if self.small else .052)*sstep(self.ax+.19,max(abs(self.y0),self.y1),abs(y))
    def ybend(self,x,y):
        t=abs(x)/self.wid(y)
        if self.small:
            return y+t**3.8*(.048*sstep(-1.53,self.y0,y)-.075*sstep(1.604,self.y1,y))
        # Slight beak and a squared, inset tail
        return y+.061*t**4.35*sstep(-1.988,self.y0,y)-(.05*t+.062*t**7)*sstep(2.04,self.y1,y)
    def topz(self,x,y):
        width,h,c,drop=self.prof(y)
        q=clamp(abs(x)/width)
        e=.889 if self.small else .866
        z=h+(c-h)*sstep(.29,e,q)-drop*(1.-sqrt(max(0,1.-clamp((q-e)/(1-e))**2)))
        if self.small:
            return z+.006*sin(pi*q)+.015*sstep(.97,1.19,y)*sstep(1.788,1.545,y)*sstep(.521,.433,abs(x))
        power=sstep(.744,1.012,y)*sstep(2.313,2.117,y)
        z+=power*(.051*sstep(.422,.179,abs(x))+.014*sstep(.373,.334,abs(x)))
        z+=.009*sstep(.65,.716,q)*sstep(.84,.78,q)
        return z
    def arch_floor(self,y):
        d=abs(abs(y)-self.ax)-self.arch
        if d<0:return self.radius+self.sy*sqrt(max(0.,-d*(2*self.arch+d)))
        return mix(self.radius,self.floor(y),clamp(d/.022))
    def side_x(self,y,z):
        w=self.wid(y)
        drop=self.edge(y)-z;t=clamp(drop/(self.edge(y)-self.floor(y)))
        rr=hypot((abs(y)-self.ax)*self.sy,max(z-self.radius,0.))-self.arch*self.sy
        flare=sstep(.156,.021,rr)
        lip=sstep(.037,.013,rr)
        if self.small:
            arch=.0705*flare+.009*lip
            shift=.003*sin(pi*t)-.021*sstep(.022,.067,drop)-.037*t**3
        else:
            arch=(.0396 if y<0 else .036)*flare+.011*lip
            shift=.003*sin(pi*t)-.018*sstep(.02,.104,drop)-.055*t**3
            shift-=.034*wave(t)**2*sstep(.68,-.688,y)*sstep(-1.04,-.932,y)
            shift+=.008*sstep(.114,.129,drop)*sstep(.175,.133,drop)
        return w+shift+arch*sstep(.004,.075,drop)
    def batch(self):
        class Trim(Batch):
            def pipe(b,pts,r,mat,n=8,closed=False,smooth=True):
                if not self.small and mat=='ivory' and r==.0025 and len(pts)==8 and tuple(pts[0])==(.012,-.014,.012):
                    # Raised metal B inside the horn ring.
                    pts=[(-.009,.0125),(.006,.0125),(.011,.0095),(.011,.004),(.006,.0005),(.012,-.002),(.012,-.009),(.007,-.0125),
                         (-.009,-.0125)]
                    super().pipe([(x,-.014,z) for x,z in pts],.0023,mat,7)
                    super().pipe([(x,-.014,.0005) for x in (-.009,.006)],.0021,mat,7)
                    super().pipe([(-.009,-.014,z) for z in (-.013,.013)],.0024,mat,7)
                    return
                super().pipe(pts,r,mat,n,closed,smooth)
        return Trim(self)

    def interior(self):
        # The hatchback's parcel tray ends inside the tail seal.
        box=self.mesh.box
        def lining(p,size,*args,**kwargs):
            if self.small and size==(1.461,.847,.069):
                p=(0,-1.238,.727);size=(1.422,.622,.058)
            box(p,size,*args,**kwargs)
        self.mesh.box=lining
        super().interior()
        self.mesh.box=box

    def rolled_edge(self,fn,*args,**kwargs):
        start=len(self.mesh.faces)
        fn(*args,**kwargs)
        self.turned.append((start,len(self.mesh.faces)))
    def cabinet(self,s):
        m=self.mesh
        ay=.595 if self.small else .40;by=-.582 if self.small else -.721
        d=.18
        # Hemmed door returns, key cylinder and flush release with hinge lip.
        edge=[(ay,self.edge(ay)),(ay+.011,.529),(ay,.313),(ay-.014,d+.043),(ay-.027,d+.014),(ay-.055,d),
              (by+.094,d),(by+.038,d+.018),(by+.012,d+.042),(by,.345),(by,.564),(by,self.edge(by))]
        m.pipe([self.side(s,y,z,.0025) for y,z in edge],.0032,'well',6)
        for y in (ay,by):
            end=mix(self.F[2],self.R[2],(self.F[1]-y)/(self.F[1]-self.R[1]))
            m.pipe([self.hood(s*mix(self.wid(y),end,u*u),y)+Z*.0018 for u in seq(14)],.0026,'black',6)
        p=self.side(s,by+.143,.608 if self.small else .568,.005)
        m.plate(p,Y*s,Z,.153,.045,.013,.017,'black',.004)
        m.plate(p+s*.011*X+Z*.01,Y*s,Z,.146,.019,.023,.009,'chrome',.005)
        m.cylinder(p+Y*.114,s*X,.013,.01,'chrome',16,.002)
        m.plate(p+Y*.114+s*X*.005,s*Y,Z,.002,.013,.002,.001,'black')
        distance=self.ax-self.arch-.051
        for z,w,h,mat in [(self.sill-.018,.05,.062,'graphite' if self.small else 'paint'),(self.sill-.049,.061,.014,'steel')]:
            m.plate((s*(.79 if self.small else .833),0,z),s*Y,Z,distance*2+.044,h,w,.006,mat,.004)
        if not self.small:
            # Short stamped vents let the rear brakes draw air from the flank.
            for j in range(3):
                y=-.771-j*.057
                m.pipe([self.side(s,y-t*.049,.39+.204*t,.004) for t in seq(9)],.012,'black',9)
                m.pipe([self.side(s,y+.014-t*.049,.389+.204*t,.008) for t in seq(9)],.005,'chrome',6)
        # Recessed circular safety filler opposite the exhaust.
        if s==(1 if self.small else -1):
            y=-1.584 if self.small else -1.931
            p=self.side(s,y,.658 if self.small else .708,.002)
            for r,dist,mat in [(.068,.008,'black'),(.055,.014,'chrome'),(.044,.018,'graphite')]:
                m.cylinder(p+s*X*dist,s*X,r,.012,mat,28,.002)
            m.plate(p+s*X*.034,s*Y,Z,.016,.073,.014,.006,'alloy',.002)

    def shell(self):
        M=self.mesh; B=self.blue
        # The deck is split at the canopy's four edges so the cabin is truly open inside.
        for s in (-1,1):
            for front in (False,True):
                e=self.F if front else self.R; end=self.y1 if front else self.y0
                ym,ye,xe=e[:3]; k=.876 if B else .79
                def center(t,v):
                    y=mix(mix(ym,ye,t*t),end,v)
                    return self.hood(s*t*mix(xe,k*self.wid(y),v),y)
                def outer(t,v):
                    y=mix(ye,end,v); ix=mix(xe,k*self.wid(y),v)
                    return self.hood(s*mix(ix,self.wid(y),t),y)
                vs=sorted(set(seq(48)+[.935,.965,.977,.986,.991,.996,.999]))
                flip=s*(1 if front else -1)<0
                M.surf(center,22,vs,'bodyprint',lambda u,v,p:self.top_uv(p),flip)
                M.surf(outer,[sin(i*pi/38) for i in range(20)],vs,'bodyprint',lambda u,v,p:self.top_uv(p),flip)
            def shoulder(t,v):
                y=mix(self.R[1],self.F[1],v);ix=mix(self.R[2],self.F[2],v)
                return self.hood(s*mix(ix,self.wid(y),t),y)
            M.surf(shoulder,[sin(i*pi/38) for i in range(20)],52,'bodyprint',lambda u,v,p:self.top_uv(p),s<0)
            # Side panels use extra samples at both wheel openings.
            ys=set(seq(170,self.y0,self.y1)+[a[0] for a in self.stations])
            for axle in (-self.ax,self.ax):
                ys.update(axle+self.arch*cos(t) for t in seq(48,0,pi))
                for q in (-1,1):
                    ys.update(axle+q*(self.arch+d) for d in (.001,.005,.012,.017,.021,.022,.03,.044,.063,.082))
            ys=sorted(ys)
            def panel(y,v):
                low=self.arch_floor(y);high=self.edge(y)
                return self.side(s,y,mix(low,high,v))
            M.surf(panel,ys,[0,.019,.041,.08,.125,.18,.228,.3,.405,.511,.62,.739,.81,.865,.909,.94,.959,.975,.989,1.],
                   'bodyprint',lambda y,v,p:self.side_uv(p,s),s<0)
            # Black wheel tubs, rolled lips, flush fasteners and side sills
            for axle in (-self.ax,self.ax):
                arc=[(axle+self.arch*cos(t),self.radius+self.arch*self.sy*sin(t)) for t in seq(54,0,pi)]
                for coef in (1,-1):
                    ext=[(axle+coef*(self.arch+u*.022),mix(self.radius,self.floor(axle+coef*(self.arch+.022)),u)) for u in seq(8)[1:]]
                    if coef>0:arc=ext[::-1]+arc
                    else:arc+=ext
                lip=[self.side(s,y,z,.001) for y,z in arc]
                # A rolled edge, then the return to a closed dark wheel tub.
                self.rolled_edge(M.pipe,lip,.0074 if B else .0057,'graphite' if B else 'paint',8)
                M.grid([lip,[pt-X*s*.035 for pt in lip],[V((s*.537,pt.y,pt.z+.008)) for pt in lip]],['paint','well'])
                M.poly([V((s*.54,pt.y,pt.z+.009)) for pt in lip],'well')
                if self.small:
                    # Exposed, removable composite arches on the autocross car.
                    def flare(t,d):
                        a=self.arch+d
                        return self.side(s,axle+a*cos(t),self.radius+a*self.sy*sin(t),.004)
                    M.surf(flare,seq(44,0,pi),[0,.01,.024,.044],'graphite',flip=s<0)
                    self.rolled_edge(M.pipe,[flare(t,.045) for t in seq(48,0,pi)],.0037,'steel',6)
                    for t in seq(8,.049,pi-.049):
                        p=flare(t,.025)
                        M.cylinder(p+.0025*s*X,s*X,.0075,.007,'alloy',9,.001)
                        M.cylinder(p+.0065*s*X,s*X,.0031,.002,'well',6)
                    M.plate((s*.756,axle-self.arch-.036,.186),X,Z,.272,.219,.021,.015,'black',.004)
                    M.plate((s*.756,axle-self.arch-.05,.205),X,Z,.267,.015,.011,.005,'alloy',.002)
                else:
                    self.rolled_edge(M.pipe,[self.side(s,y+(y-axle)*.027/self.arch,
                        z+max(0.,z-self.radius)*.027/self.arch,.004) for y,z in arc],.0042,'chrome',7)
            self.cabinet(s)
        M.box((0,(self.y1+self.y0)*.5,.148),(1.323,self.y1-self.y0-.192,.072),'well',.026)
        M.box((0,0,.135),(1.485,(self.ax-self.arch)*2-.08,.043),'shadow',.019)
        for s in (-1,1):
            y=self.y1 if s>0 else self.y0
            def fascia(q,v):
                high=self.topz(q*self.wid(y),y);low=self.floor(y)
                z=mix(low,high,v)
                x=q*mix(self.wid(y),self.side_x(y,mix(low,self.edge(y),v)),abs(q)**5)
                return self.end(s,x,z)
            def endtex(q,v,p):
                return self.top_uv((p.x,y,p.z))
            qs=[sin(pi*t/2) for t in seq(80,-1,1)]
            M.surf(fascia,qs,14,'bodyprint',endtex,flip=s>0)
            M.box((0,y-s*.235,self.floor(y)+.003),(1.398,.31,.043),'well',.015)

    def greenhouse(self):
        B=self.blue;M=self.mesh
        M.surf(self.roof,seq(38,-1,1),19,'bodyprint',lambda q,u,p:self.top_uv(p),True)
        for front in (False,True):
            sig=1 if front else -1
            def screen(q,v):return self.wind(front,q,v)
            qs=seq(42,-1,1);vs=seq(16)
            # The shifted U band marks this as the front pane in extract.py.
            M.surf(screen,qs,vs,'glass',lambda q,v,p:(1.5+.5*q,1-v) if front else (0,0),flip=front)
            rim=[screen(q,0) for q in qs]+[screen(1,v) for v in vs[1:]]+[screen(q,1) for q in qs[-2::-1]]+[screen(-1,v) for v in vs[-2:0:-1]]
            M.pipe(rim,.018,'black',9,True)
            M.pipe([p+sig*Y*.012+Z*.01 for p in rim],.0055,'chrome',7,True)
            for s in (-1,1):
                M.pipe([screen(s,v) for v in vs],.028 if front else .038,'paint',10)
                M.pipe([screen(s*.965,v)+sig*Y*.006+Z*.003 for v in vs],.0068,'chrome',7)
            if front:
                # Deep-tinted period windscreen sunstrip
                M.surf(lambda u,v:screen(mix(-.962,.962,u),mix(.841,.994,v))+Y*.0018+Z*.0018,40,4,
                       'ink',lambda u,v,p:detail_uv(2047-1023*u,138-137*v),True)
                for q in (-.635,.299):
                    # Twin blade wipers with articulated steel arms
                    self.wiper(screen,q)
            else:
                for v in seq(8,.137,.855):
                    M.pipe([screen(q,v)-Z*.001 for q in seq(18,-.935,.935)],.00085,'bronze',4)
        for s in (-1,1):
            def side(u,v):return self.sideglass(s,u,v)
            edge=.899 if B else .757
            mid=.543 if B else .572
            M.surf(side,seq(36,0,edge),16,'glass',flip=s>0)
            M.surf(side,seq(13,edge,1),16,'paint',flip=s>0)
            for left,right in ((.006,mid-.014),(mid+.012,edge)):
                rim=[side(u,.01) for u in seq(16,left,right)]+[side(right,v) for v in seq(12,.01,.99)[1:]]+[side(u,.99) for u in seq(16,right,left)[1:]]+[side(left,v) for v in seq(12,.99,.01)[1:-1]]
                self.rolled_edge(M.pipe,rim,.014,'black',8,True)
                M.pipe([p+s*X*.012+Z*.003 for p in rim],.0047,'chrome',6,True)
            M.surf(side,seq(3,mid-.015,mid+.014),12,'gloss',flip=s>0)
            M.pipe([side(.115,v) for v in seq(12)],.009,'alloy',8)
            M.pipe([side(u,0) for u in seq(45)],.009,'chrome',8)
            M.pipe([self.roof(s,t)+s*X*.009 for t in seq(33)],.009,'paint',8)
            if B:
                # A tipped-out rear quarterlight and its pivot/latch.
                for v in (.25,.74):
                    M.cylinder(side(mid+.041,v)+X*s*.003,s*X,.012,.014,'chrome',12,.002)
                M.cylinder(side(edge-.057,.482),s*X,.019,.018,'graphite',16,.004)
            else:
                # Cast trailing pillar vents. The top rail catches a bright
                # key light looking back down the long, low waistline.
                for j in range(4):
                    v=.229+.127*j
                    M.pipe([side(u,v)+s*.002*X for u in seq(10,.819,.946)],.017,'gloss',8)
                    M.pipe([side(u,v+.031)+s*.009*X for u in seq(10,.817,.948)],.0078,'chrome',7)
            foot=self.hood(s*self.sxw,self.mirrory)
            H=foot+V((s*.115,-.046,.125))
            M.ell(foot,(.036,.068,.015),'black',20,8)
            M.pipe([foot,foot+V((s*.035,-.01,.058)),H-s*.036*X-Z*.028],[.022,.013,.021],'chrome' if not B else 'graphite',10)
            if B:
                M.plate(H,X,Z,.183,.105,.093,.027,'gloss',.02)
                M.plate(H-Y*.049,X,Z,.158,.085,.011,.021,'mirror',.003)
            else:
                M.ell(H+Y*.018,(.086,.096,.065),'paint',32,14)
                M.plate(H-Y*.078,X,Z,.147,.102,.018,.046,'chrome',.005)
                M.plate(H-Y*.089,X,Z,.136,.091,.005,.043,'mirror',.002)
        if B:
            # Painted hatch skin with a short, folded return above the glass.
            M.pipe([self.wind(False,q,.946)-Y*.011 for q in seq(34,-1,1)],.014,'black',9)
            def foil(q,v):
                p=self.wind(False,q,.994)
                return p+V((q*.014,v*-.127,.003+.033*v*v))
            def bottom(q,v):return foil(q,v)-Z*(.021-.012*v)
            M.surf(foil,seq(36,-1,1),6,'paint',flip=True)
            M.surf(bottom,seq(36,-1,1),6,'graphite')
            M.grid([[fn(q,1.) for q in seq(36,-1,1)] for fn in (foil,bottom)],'graphite')
            for s in (-1,1):
                M.grid([[fn(s,t) for t in seq(6)] for fn in (foil,bottom)],'paint')
            # Rear wash/wipe with its own pivot and a bent steel arm.
            rim=self.wind(False,.147,.027)-Y*.025
            p=self.wind(False,-.18,.208)-Y*.022
            M.cylinder(rim,-Y,.019,.044,'black',16,.003)
            M.rod(rim,p,.007,'graphite',9)
            blade=[self.wind(False,-.64+.73*t,.51-.47*t)-Y*.014 for t in seq(16)]
            M.pipe(blade,.008,'black',7)
            M.pipe([p-Y*.008+Z*.003 for p in blade],.003,'steel',6)

    def wheel(self,s,front):
        B=self.blue;R=self.radius
        h=self.spec['tyres'][0 if front else 1]
        loc=V((s*.5*self.spec['track' if front else 'rearTrack'],self.ax*self.sy*(1 if front else -1),R))
        label=self.prefix+(' • front' if front else ' • rear')+(' right' if s>0 else ' left')
        steer=empty(label+' • steer',self.root,loc);spin=empty(label+' • rotation',steer)
        self.rig['wheels'].append((steer,spin,R))
        M=Batch(self);N=s*X;U=s*Y
        # Bias-ply shoulder with multiple bead ridges. Fine radial grooves break speculars.
        r0=.165 if B else .202
        n=64
        M.lathe(ZERO,N,[(r0,-h*.926),(r0+.016,-h*.986),(R*.774,-h),(R*.868,-h*.99),(R*.937,-h*.943),(R*.968,-h*.9),(R*.99,-h*.83),(R,-h*.708)],'tyre',n)
        tread=[(R,-h*.708)]
        for t in ((-.402,.402) if B else (-.56,-.155,.155,.56)):
            d=t*h;tread.extend([(R,d-.0051),(R-.0052,d-.0038),(R-.0052,d+.0038),(R,d+.0051)])
        tread.extend([(R,h*.708),(R*.99,h*.83),(R*.968,h*.90),(R*.944,h*.933)])
        M.lathe(ZERO,N,tread,'tread',n)
        # Lettering uses a separate UV projection to avoid the tread seam.
        def sideuv(p):return detail_uv(512+512*p.dot(U)/R,512-512*p.z/R)
        M.lathe(ZERO,N,[(R*.944,h*.933),(R*.905,h*.966),(R*.856,h*.992),(R*.80,h),(R*.716,h*.986),(r0+.017,h*.955),(r0+.012,h*.925),(r0,h*.909)],'sidewall',n,uv=sideuv)
        for rad,dist,width in [(R*.907,h*.963,.0016),(R*.736,h*.984,.00148),(r0+.014,h*.942,.0024)]:
            M.torus(N*dist,N,rad,width,'tyre',52,5)
        # Machined drop centre rim and barrel
        face=h*.92
        M.lathe(ZERO,N,[(r0,-h*.94),(r0+.009,-h*.931),(r0+.009,-h*.882),(r0-.005,-h*.821),(r0-.005,face-.036),(r0+.009,face-.026),(r0+.009,face-.006),(r0+.005,face+.002),(r0-.001,face+.005),(r0-.007,face+.003),(r0-.012,face-.003),(r0-.022,face-.026),(r0-.022,-h*.866),(r0,-h*.94)],'alloy',n)
        M.torus(N*(face+.001),N,r0-.0005,.0039,'chrome',n,7)
        M.torus(N*(face-.022),N,r0-.018,.00265,'chrome',n,6)
        M.lathe(ZERO,N,[(r0-.023,face-.047),(r0-.02,face-.029),(r0-.028,face-.029),(r0-.033,face-.033),(r0-.035,face-.048)],'ivory' if B else 'gold',n)
        # Six rounded cast windows on the city wheel. Five long, scalloped
        # spokes on the American car reveal the vented iron behind them.
        for k in range(6 if B else 5):
            a=tau*k/(6 if B else 5)
            A=U*cos(a)+Z*sin(a); D=-U*sin(a)+Z*cos(a)
            if B:
                prof=[(.032,.023,.023),(.058,.034,.017),(.074,.023,.017),(.103,.018,.02),(.126,.025,.038),(r0-.014,.041,.045)]
            else:
                prof=[(.043,.027,.02),(.065,.033,.016),(.081,.036,.023),(.113,.023,.03),(.145,.019,.062),(.161,.024,.062),(r0-.015,.042,.044)]
            rings=[]
            for rr,w,dep in prof:
                cen=A*rr
                rings.append([cen+D*x+N*(face-dep+y) for x,y in rounded(w*2,.031,.006,2)])
            M.grid(rings,'ivory' if B else 'gold',True,caps=True)
            if not B:
                M.pipe([A*rr+N*(face-dep+.015) for rr,w,dep in prof[1:]],.0048,'chrome',8)
                for side in (-1,1):
                    M.pipe([A*rr+N*(face-dep+.013)+D*(w*.82*side) for rr,w,dep in prof[1:]],.0023,'steel',6)
        M.torus(N*(face-.0035),N,r0-.01,.0034,'graphite' if B else 'bronze',56,6)
        M.lathe(ZERO,N,[(.036,.013),(.072,.037),(.075,face-.046),(.069,face-.019),(.06,face-.011),(.047,face-.01),(.043,face-.014),(.031,face-.014)],'ivory' if B else 'gold',36,True)
        M.cylinder(N*(face-.003),N,.032,.039,'steel',28,.005)
        M.cylinder(N*(face+.009),N,.027,.023,'chrome',6,.003)
        M.cylinder(N*(face+.019),N,.019,.01,'blue' if B else 'red',24,.002)
        M.cylinder(N*(face+.0238),N,.009,.003,'chrome',8)
        for k in range(4 if B else 5):
            a=tau*k/(4 if B else 5)
            D=U*cos(a)+Z*sin(a)
            M.cylinder(N*(face-.01)+D*.049,N,.009,.008,'black',12)
            M.cylinder(N*(face-.006)+D*.049,N,.0068,.012,'chrome',6,.001)
        for k in range(24):
            D=U*cos(tau*k/24)+Z*sin(tau*k/24)
            M.cylinder(N*(face-.027)+D*(r0-.026),N,.0035,.006,'steel',6)
        M.rod(ZERO+Z*(r0-.022)+N*(face-.04),Z*(r0-.034)+N*(face-.009),.0042,'black',7)
        # Brake disc rotates with the hub. Caliper stays fixed to the upright.
        M.lathe(ZERO,N,[(.074,.003),(.129,.003),(.132,.01),(.132,.028),(.127,.031),(.069,.031),(.061,.007)],'steel',48)
        for k in range(20):
            a=tau*(k+.5)/20
            for rr,t in ((.108,a),(.121,a+.067)):
                M.cylinder(N*.0314+(U*cos(t)+Z*sin(t))*rr,N,.004,.0015,'well',7)
        M.finish(label+'  /  magnesium and rubber',spin)
        M=Batch(self)
        M.plate(N*.017-Y*.114,Z,-U,.123,.062,.083,.024,'red' if B else 'graphite',.012)
        M.plate(N*.057-Y*.114,Z,-U,.088,.026,.008,.011,'chrome',.002)
        M.cylinder(-N*.124,N,.039,.334,'shadow',16)
        M.finish(label+'  /  upright',steer)

    def hood_details(self):
        m=self.mesh
        # Pressed parting joints and nickel-plated pin locks.
        front=self.y1-.067
        for sign in (-1,1):
            m.pipe([self.hood(sign*mix(.611,.663,t),mix(self.F[1]+.015,front,t))+Z*.001 for t in seq(48)],.0032,'well',7)
            x=sign*(.558 if self.small else .592)
            y=front-(.165 if self.small else .207)
            p=self.hood(x,y)
            axis=(Z+.085*Y+sign*.042*X).normalized()
            m.cylinder(p,axis,.035,.01,'chrome',20,.002)
            m.cylinder(p+Z*.009,axis,.009,.023,'graphite',12,.003)
            m.rod(p+Z*.019-X*.014,p+Z*.019+X*.014,.0021,'chrome',6)
            m.torus(p+X*sign*.013+Z*.031,Y,.012,.0017,'steel',16,5)
            m.pipe([self.hood(x+sign*.127*t,y+.066*t)+Z*(.003+.012*t*t) for t in seq(12)],.0018,'steel',6)
        m.pipe([self.hood(x,front)+Z*.002 for x in seq(42,-.663,.663)],.0027,'well',6)
        if self.small:
            # Off-centre slotted intake above the transverse motor.
            for j in range(6):
                y=1.006+j*.034
                path=[self.hood(x,y)+Z*.003 for x in seq(15,.131,.48)]
                m.pipe(path,.009,'graphite',6)
                m.pipe([p-.006*Y+.004*Z for p in path],.0035,'chrome',6)
        else:
            # Open ram-air mouth with a drawn-out rolled crown and an
            # exposed multiplate screen under the leading lip.
            def bulge(u,v):
                x=u*mix(.213,.308,v); y=mix(.878,1.768,v)
                h=(.12-.017*u*u)*sstep(0,.61,v)*(1-.239*v)+.002
                return self.hood(x,y)+Z*h
            m.surf(bulge,seq(28,-1,1),20,'graphite')
            for s in (-1,1):
                m.grid([[bulge(s,v) for v in seq(22)],[self.hood(p.x+s*.065,p.y)-Z*.001 for p in [bulge(s,v) for v in seq(22)]]],'gloss',flip=s<0)
                for j in range(4):
                    y=1.+j*.102
                    m.pipe([self.hood(s*mix(.435,.54,u),y-.03*u)+Z*.003 for u in seq(9)],.012,'black',7)
            m.grid([[self.hood(.308*u,1.768) for u in seq(26,-1,1)],[bulge(u,1) for u in seq(26,-1,1)]],'well',flip=True)
            m.pipe([bulge(u,1) for u in seq(28,-1,1)],.006,'chrome',8)
            for x in seq(18,-.294,.294):
                m.rod(self.hood(x,1.768)+Y*.004,bulge(x/.308,1)+Y*.004,.0021,'steel',6)

    def tray(self,side,x,z,w,h,depth,mat,bevel=.004,r=.011):
        p=self.end(side,x,z,depth)
        self.mesh.plate(p,-side*X,Z,w,h,.014,r,mat,bevel,3)
        return p

    def headlight(self,*args):
        # Both cars have the film's black sealed-beam bowls, recessed
        # rather than painted to continue the fastback fender line.
        previous=self.blue
        self.blue=True
        super().headlight(*args)
        self.blue=previous

    def front(self):
        m=self.mesh
        if self.small:
            self.grille(1,0,.490,1.479,.266,.048,.045,False,'graphite',.013)
            for z in seq(7,.399,.584):
                m.pipe([self.end(1,x,z,.043) for x in seq(24,-.416,.416)],.005,'steel',6)
            for s in (-1,1):
                self.headlight(s*.576,.492,.103,.059,.028)
                self.tray(1,s*.579,.319,.205,.066,.119,'black')
                self.tray(1,s*.579,.319,.175,.044,.132,'amber')
                for t in range(6):
                    x=s*(.521+t*.024)
                    m.rod(self.end(1,x,.305,.144),self.end(1,x,.333,.144),.0014,'ruby',5)
            self.splitter(1,1.636,.309,.205,'graphite',.106,.084)
            self.splitter(1,1.61,.145,.16,'black',.073,.028)
            self.grille(1,0,.218,.647,.083,.013,.043,True,'steel',.006)
            p=self.end(1,0,.496,.065)
            m.plate(p,-X,Z,.187,.113,.034,.036,'chrome',.006)
            m.plate(p+Y*.018,-X,Z,.164,.094,.014,.025,'paint',.005)
            for j in range(3):
                m.rod(p+Y*.032-X*(j*.041-.019)-Z*.028,p+Y*.032-X*(j*.041-.064)+Z*.028,.007,'ivory',7)
        else:
            self.grille(1,0,.554,1.627,.255,.014,.039,False,'chrome',.008)
            for k in range(21):
                x=(k-10)*.038
                m.rod(self.end(1,x,.449,.047),self.end(1,x,.66,.047),.0032,'graphite',5)
            for z in seq(5,.468,.637):
                m.pipe([self.end(1,x,z,.042) for x in seq(24,-.391,.391)],.0038,'steel',6)
            for s in (-1,1):
                for x in (.484,.689):
                    self.headlight(x*s,.557,.083,.047,.028)
                self.tray(1,s*.568,.280,.221,.053,.051,'black')
                self.tray(1,s*.568,.280,.205,.038,.061,'amber')
                p=self.side(s,2.081,.51,.008)
                m.plate(p,s*Y,Z,.145,.039,.011,.008,'chrome',.004)
                m.plate(p+s*X*.009,s*Y,Z,.119,.024,.012,.005,'amber',.003)
            self.splitter(1,1.732,.385,.218,'chrome',.115,.069)
            self.splitter(1,1.752,.139,.186,'graphite',.115,.032)
            self.grille(1,0,.249,.781,.101,.017,.041,True,'graphite',.009)
            p=self.end(1,0,.563,.072)
            m.plate(p,-X,Z,.203,.072,.036,.014,'ruby',.007)
            m.texplate(p+Y*.019,-X,Z,.194,.065,(1036,28,1938,332),'instruments',.006)
        # Exposed red towing eye below the bumper.
        p=self.end(1,-.392,.228,.078)
        m.rod(p-Y*.15,p,.009,'steel',8)
        m.torus(p,X,.031,.006,'red',18,7)

    def exhaust(self,x,z,extension,r):
        m=self.mesh
        p=self.end(-1,x,z,extension)
        # Rolled tube with a closed dark interior and a blue-steel collar.
        self.rolled_edge(m.lathe,p,-Y,[(r,-.387),(r,-.105),(r*1.025,-.092),(r*1.023,-.01),(r,-.001),
                              (r*.961,.0004),(r*.903,-.002),(r*.886,-.016),(r*.871,-.17)],
                      ['steel','bronze','alloy','chrome','chrome','steel','graphite','well'],32)
        m.cylinder(p+Y*.166,-Y,r*.878,.009,'well',20)
        m.torus(p+Y*.081,-Y,r*1.025,.0026,'steel',26,6)
        self.rig['outlets'].append(tuple(p))

    def back(self):
        m=self.mesh
        if self.small:
            # Three-piece vertical lamps straddling a pressed tailgate.
            for s in (-1,1):
                p=self.end(-1,s*.651,.569,.041)
                m.plate(p,X,Z,.149,.384,.063,.029,'black',.01)
                m.plate(p-Y*.031,X,Z,.139,.369,.014,.024,'chrome',.003)
                for off,mat,h in ((.112,'amber',.108),(-.012,'brake',.129),(-.122,'ruby',.071)):
                    c=p-Y*.049+Z*off
                    m.plate(c,X,Z,.121,h,.024,.015,mat,.006)
                    for j in range(1,4):
                        m.rod(c-Y*.012-X*.052+Z*((j/4-.5)*h),c-Y*.012+X*.052+Z*((j/4-.5)*h),.00115,'graphite',5)
                for z in (-.166,.164):
                    m.cylinder(p-Y*.047+Z*z,-Y,.0041,.008,'alloy',7)
            seam=[self.end(-1,x,z,.002) for x,z in [(-.535,.823),(-.531,.52),(-.524,.413),(-.498,.398),(-.465,.387),(.465,.387),(.498,.398),(.524,.413),(.531,.52),(.535,.823)]]
            m.pipe(seam,.0035,'black',7)
            self.tray(-1,0,.548,.563,.168,.017,'graphite',.006,.017)
            self.tray(-1,0,.681,.391,.056,.016,'black')
            m.cylinder(self.end(-1,0,.672,.032),-Y,.017,.019,'chrome',12)
            self.splitter(-1,1.624,.322,.224,'graphite',.102,.104)
            self.splitter(-1,1.593,.314,.204,'black',.11,.032)
            self.exhaust(-.467,.193,.111,.044)
            self.plate(.548,.055)
            p=self.end(-1,.376,.735,.012)
            m.texplate(p,X,Z,.255,.055,(1024,383,2047,573),'ink',.004)
        else:
            self.grille(-1,0,.607,1.681,.27,.028,.041,False,'chrome',.009)
            for s in (-1,1):
                # Full-width dark inset with banks of three short amber/red fins.
                p=self.end(-1,s*.538,.608,.056)
                m.plate(p,X,Z,.482,.207,.061,.019,'gloss',.008)
                for j in range(3):
                    x=(.386+.143*j)*s
                    p=self.end(-1,x,.609,.078)
                    m.plate(p,X,Z,.133,.182,.047,.021,'chrome',.009)
                    m.plate(p-Y*.021,X,Z,.121,.168,.027,.019,'black',.005)
                    m.plate(p-Y*.036,X,Z,.103,.146,.017,.012,'brake' if j<2 else 'ruby',.005)
                    for t in range(1,5):
                        m.rod(p-Y*.045+Z*(t*.028-.07)-X*.046,p-Y*.045+Z*(t*.028-.07)+X*.046,.0014,'ruby',5)
                self.exhaust(s*.55,.223,.126,.058)
            self.plate(.588,.076)
            self.splitter(-1,1.762,.409,.203,'chrome',.123,.084)
            self.splitter(-1,1.74,.407,.22,'graphite',.127,.034)
            # Concave folded boot lip with a deep, satin return.
            def lip(u,v):
                p=self.hood(.807*u,mix(-2.163,self.y0,v))
                p.z+=.115*v*v*(1-.37*u*u)-.0018
                return p
            m.surf(lip,seq(42,-1,1),9,'bodyprint',lambda u,v,p:self.top_uv(p),flip=True)
            m.grid([[lip(u,1.) for u in seq(42,-1,1)],[self.hood(.807*u,self.y0) for u in seq(42,-1,1)]],'graphite')
            for s in (-1,1):
                m.grid([[lip(s,t) for t in seq(12)],[self.hood(.807*s,mix(-2.163,self.y0,t)) for t in seq(12)]],'paint')
            m.pipe([lip(u,1.) for u in seq(43,-1,1)],.006,'chrome',7)
            # A pressed-aluminium rear spoiler applique follows the deck crown.
            def applique(u,v):
                p=lip(u,1)
                p.y-=.004
                p.z=mix(self.hood(.807*u,self.y0).z,p.z,v)
                return p
            m.surf(applique,seq(36,-1.,1.),5,'instruments',
                   lambda u,v,p:detail_uv(1035+1000*(u+1)*.5,474-107*v))
            m.pipe([applique(u,.031) for u in seq(48,-1.,1.)],.0032,'steel',6)
            for s in (-1,1):
                for i in range(3):
                    p=applique(s*(.384+.279*i),.57)
                    m.cylinder(p,-Y,.007,.007,'alloy',10,.001)
                    m.cylinder(p-Y*.004,-Y,.0025,.001,'well',6)
            m.texplate(self.end(-1,0,.777,.006),X,Z,.331,.056,(1024,383,2047,573),'ink',.007)
        p=self.end(-1,.361,.233,.082)
        m.torus(p,X,.031,.006,'red',19,6)
        m.rod(p,p+Y*.144,.007,'steel',7)
    def plate(self,z,d):
        m=self.mesh
        p=self.end(-1,0,z,d)
        m.plate(p,X,Z,.481,.105,.032,.011,'chrome',.004)
        m.texplate(p-Y*.017,X,Z,.471,.095,(1024,160,2047,355),'ink',.008)
        for side in (-1,1):
            m.cylinder(p-Y*.018+X*(side*.213),-Y,.0052,.004,'alloy',9,.001)
