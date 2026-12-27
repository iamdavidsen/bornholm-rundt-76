"""Hand-shaped station lofts for the P12 prototype and 5X rally estate.
Metres, +Y front, +Z up. Film wheel, crew and mechanical assemblies fit
the new shells at physical attachment points, without scaling the cars.
"""
from math import *
from cars import Car,Batch,V,X,Y,Z,seq,profile,clamp,sstep,mix,wave,detail_uv,frame
from roster import ENTRIES

def top(p):
    return (.5+p.y/4.88,1-(2560+p.x*900)/3584)
def side(p,s):
    return (.5+s*p.y/4.88,1-((737 if s>0 else 1505)-745*p.z)/3584)

class Coach(Car):
    def __init__(self):
        self.spec=spec=ENTRIES[self.kind]
        super().__init__(int(self.kind=='estate'))
        self.ax=spec['wheelbase']/2
        self.track=spec['track']/2
        self.radius=spec['radius']
        self.rig.update(wheelbase=self.ax*2,lamp_centers=[],exhausts=[])
        self.F=tuple(spec['screen'])
        self.rollers=[]
        self.rolled=[]
        self.turned=[]
        self.windVerts=[]
        self.mat['stripe']=self.mat['paint'].copy()
        self.mat['stripe'].name=self.prefix+' • stripe'
        self.layout()
        self.prof=profile(self.stations)
        self.y0=self.stations[0][0]
        self.y1=self.stations[-1][0]

    def wheel(self,s,front):
        super().wheel(s,front)
        steering,spin,_=self.rig['wheels'][-1]
        width=self.spec['tyre'][int(not front)]
        hub=steering.location
        hub.x=s*self.spec['track' if front else 'rearTrack']/2
        spin.scale.x=width/((.123 if front else .139) if self.blue else (.133 if front else .151))
        # Face details turn with the rim. Different central nuts and
        # cooling hardware distinguish the sprint and gravel wheel sets.
        if s<0 or not front:return
        m=Batch(self)
        self.rim(m)
        m.finish('Wheel / motorsport hardware',spin)

    def shell(self):
        m=self.mesh
        for s in (-1,1):
            # Leave a genuine aperture under the screen and side glazing.
            for front in (False,True):
                e=self.F if front else self.R
                end=self.y1 if front else self.y0
                ym,ye,xe=e[:3]
                def rib(t):
                    y=mix(ye,end,t)
                    return mix(xe,self.wid(y)*.774,t)
                def center(q,t):
                    y=mix(mix(ym,ye,q*q),end,t)
                    return self.hood(s*q*rib(t),y)
                def fender(q,t):
                    y=mix(ye,end,t)
                    return self.hood(s*mix(rib(t),self.wid(y),q),y)
                vs=sorted(set(seq(42 if front or not self.blue else 10)+[.973,.989,.998]))
                flip=s*(1 if front else -1)<0
                m.surf(center,22,vs,'bodyprint',lambda u,v,p:top(p),flip)
                m.surf(fender,[sin(t*pi/2) for t in seq(17)],vs,'bodyprint',lambda u,v,p:top(p),flip)
            def shoulder(q,t):
                y=mix(self.R[1],self.F[1],t)
                return self.hood(s*mix(mix(self.R[2],self.F[2],t),self.wid(y),q),y)
            m.surf(shoulder,[sin(t*pi/2) for t in seq(17)],64,'bodyprint',lambda u,v,p:top(p),s<0)
            ys=set(seq(160,self.y0,self.y1)+[q[0] for q in self.stations])
            for axle in (-self.ax,self.ax):
                ys.update(axle+self.arch*cos(t) for t in seq(55,0,pi))
                for sign in (-1,1):
                    ys.update(axle+sign*(self.arch+d) for d in (.001,.005,.012,.017,.021,.022,.03,.044,.063,.082))
            def cheek(y,t):
                return self.side(s,y,mix(self.arch_floor(y),self.edge(y),t))
            m.surf(cheek,sorted(ys),[0,.012,.036,.078,.154,.229,.323,.41,.5,.61,.73,.815,.887,.932,.967,.989,1],
                'bodyprint',lambda y,t,p:side(p,s),s<0)
            for axle in (-self.ax,self.ax):self.archwork(s,axle)
            self.sidework(s)
        # Match the rolled side panel to the front and tail caps.
        for sign,y in ((1,self.y1),(-1,self.y0)):
            def face(q,t):
                high=self.topz(q*self.wid(y),y)
                low=self.floor(y)
                z=mix(low,high,t)
                x=q*mix(self.wid(y),self.side_x(y,mix(low,self.edge(y),t)),abs(q)**5)
                return self.end(sign,x,z)
            m.surf(face,[sin(t*pi/2) for t in seq(62,-1,1)],12,'bodyprint',
                   lambda q,t,p:top(V((p.x,y,p.z))),flip=sign>0)
        m.box((0,0,self.floor(0)+.017),(1.386,self.y1-self.y0-.13,.055),'well',.014)

    def archwork(self,s,axle):
        m=self.mesh
        arc=[(axle+self.arch*cos(t),self.radius+self.arch*sin(t)) for t in seq(53,0,pi)]
        for sign in (1,-1):
            line=[(axle+sign*(self.arch+u*.022),mix(self.radius,self.floor(axle+sign*(self.arch+.022)),u)) for u in seq(6)[1:]]
            arc=line[::-1]+arc if sign>0 else arc+line
        lip=[self.side(s,y,z,.001) for y,z in arc]
        # The P12 nose sits below tyre height. The liners must follow the
        # humps over the wheels or their inboard ends show through the tray.
        inset=.647 if not self.blue and axle>0 else .53
        liner=[]
        for pt in lip:
            roof=self.topz(inset,pt.y)
            liner.append(V((s*inset,pt.y,min(pt.z+.009,roof-.015))))
        m.grid([lip,[pt-X*s*.035 for pt in lip],liner],['paint','well'])
        m.poly(liner,'well')
        if self.blue:
            # Removable glass-fibre extension with a rubber edge and nuts.
            def bead(offset):
                return [self.side(s,y+(y-axle)/self.arch*offset,z+max(0.,z-self.radius)/self.arch*offset,.004) for y,z in arc]
            m.grid([bead(i) for i in (.001,.011,.022,.028)],['black','graphite','black'])
            m.pipe(lip,.007,'black',7)
            for t in seq(8,.092,pi-.092):
                p=self.side(s,axle+(self.arch+.019)*cos(t),self.radius+(self.arch+.019)*sin(t),.007)
                m.cylinder(p,s*X,.0058,.007,'steel',8,.001)
        else:
            m.pipe(lip,.0057,'paint',7)
            for t in seq(7,.122,pi-.122):
                p=self.side(s,axle+(self.arch+.016)*cos(t),self.radius+(self.arch+.016)*sin(t),.002)
                m.cylinder(p,s*X,.004,.004,'alloy',7)

    def greenhouse(self):
        m=self.mesh
        m.surf(self.roof,seq(38,-1,1),30,'bodyprint',lambda q,u,p:top(p),True)
        for front in (False,True):
            sig=1 if front else -1
            def pane(q,t):return self.wind(front,q,t)
            qs=seq(42,-1,1);vs=seq(16)
            start=len(m.v)
            m.surf(pane,qs,vs,'glass',flip=front)
            if front:
                self.windVerts=[(start+i+j*len(qs),t) for j,t in enumerate(vs) for i,q in enumerate(qs)]
            edge=[pane(q,0) for q in qs]+[pane(1,t) for t in vs[1:]]+[pane(q,1) for q in qs[-2::-1]]+[pane(-1,t) for t in vs[-2:0:-1]]
            m.pipe(edge,.015,'black',9,True)
            m.pipe([p+sig*Y*.009+Z*.009 for p in edge],.0042,'chrome' if self.blue else 'steel',7,True)
            for s in (-1,1):
                m.pipe([pane(s,t) for t in vs],.023 if front else .032,'paint',10)
                m.pipe([pane(s*.966,t)+sig*Y*.006+Z*.004 for t in vs],.0058,'chrome' if self.blue else 'black',7)
            if front:
                m.surf(lambda u,t:pane(mix(-.962,.962,u),mix(.841,.994,t))+Y*.0018+Z*.0018,40,4,
                       'ink',lambda u,t,p:detail_uv(2047-1023*u,138-137*t),True)
                for q in (-.635,.299):self.wiper(pane,q)
            elif self.blue:
                for t in seq(8,.143,.828):
                    m.pipe([pane(q,t)-Z*.001 for q in seq(17,-.92,.92)],.00093,'bronze',4)
        for s in (-1,1):
            def pane(u,t):return self.sideglass(s,u,t)
            def pane_frame(a,b):
                rim=[pane(u,.016) for u in seq(17,a,b)]+[pane(b,t) for t in seq(12,.016,.984)[1:]]+[pane(u,.984) for u in seq(17,b,a)[1:]]+[pane(a,t) for t in seq(12,.984,.016)[1:-1]]
                m.pipe(rim,.012,'black',8,True)
                m.pipe([p+X*s*.011 for p in rim],.0042,'chrome' if self.blue else 'alloy',6,True)
            windows=[(.006,.373),(.405,.679),(.715,.953)] if self.blue else [(.008,.786)]
            cur=0
            for a,b in windows:
                m.surf(pane,seq(4,cur,a),16,'paint',flip=s>0)
                m.surf(pane,seq(18 if self.blue else 30,a,b),16,'glass',flip=s>0)
                pane_frame(a,b)
                cur=b
            m.surf(pane,seq(8,cur,1),16,'paint',flip=s>0)
            m.pipe([pane(u,0) for u in seq(58)],.009,'chrome' if self.blue else 'gloss',8)
            self.sideglass_trim(s,pane)
            self.mirror(s)

    def mirror(self,s):
        m=self.mesh
        foot=self.hood(s*.816,.425 if self.blue else .336)
        H=foot+V((s*(.068 if self.blue else .115),-.046,.125))
        m.ell(foot,(.039,.069,.014),'black',16,8)
        m.pipe([foot,foot+V((s*.035,-.01,.058)),H-s*.036*X-Z*.028],[.022,.013,.021],'chrome' if not self.blue else 'graphite',10)
        if self.blue:
            # Use a compact rectangular casing that fits the estate's track.
            m.plate(H,X,Z,.171,.102,.093,.027,'gloss',.02)
            m.plate(H-Y*.049,X,Z,.158,.085,.011,.021,'mirror',.003)
        else:
            m.ell(H+Y*.018,(.086,.096,.065),'stripe',28,13)
            m.plate(H-Y*.078,X,Z,.147,.102,.018,.046,'chrome',.005)
            m.plate(H-Y*.089,X,Z,.136,.091,.005,.043,'mirror',.002)

    def interior(self):
        m=self.mesh
        estate=self.blue
        lift=.167 if estate else -.167
        shift=.071 if estate else .048
        self.dx=-.348
        self.dh=V((self.dx,-.39+shift,1.008+lift))
        self.wc=V((self.dx,.108+shift,.683+lift*.742))
        self.dash_y=.316+shift
        self.dash_z=.681+lift*.641
        self.rig.update(eyes=tuple(self.dh+Y*.093+Z*.018),dash=(self.dx,self.dash_y,self.dash_z))
        floor=.235 if estate else .151
        m.box((0,-.116,floor-.021),(1.392,2.035,.059),'shadow',.025)
        m.box((0,-.263,.29 if not estate else .346),(.214,1.77,.221),'hide',.05)
        yy=-1.795 if estate else -.791
        m.box((0,yy,.419),(1.374,.141,.472),'black',.033)
        m.box((0,.63+shift,.369),(1.359,.281,.306),'cloth',.019)
        for s in (-1,1):
            def lining(u,t):
                p=self.sideglass(s,u,0)
                return V((p.x-.006*s,p.y,mix(floor,p.z-.008,t)))
            m.surf(lining,40,4,'hide',flip=s<0)
            m.pipe([lining(u,1)-s*.016*X for u in seq(32)],.018,'hide',8)
            m.pipe([lining(u,1)-s*.033*X-.004*Z for u in seq(32)],.003,'alloy',6)
            m.plate((s*.667,-.091,self.dash_z-.122),s*Y,Z,.426,.027,.02,.012,'alloy',.006)
            m.plate((s*.653,-.059,self.dash_z-.121),s*Y,Z,.174,.017,.024,.008,'black',.004)
        m.surf(lambda q,u:self.roof(q,u)-Z*.014,seq(28,-1,1),16,'hide')
        # Upper roll cage follows the new roof and sill. The trunk brace
        # and diagonal tubes stay entirely below the P12's engine panel.
        tube='graphite' if estate else 'alloy'
        for s in (-1,1):
            f=self.wind(True,s*.944,.96)-Z*.023
            base=self.wind(True,s*.92,.012)-Y*.04
            rail=[self.roof(s*.943,u)-Z*.029 for u in seq(14)]
            m.pipe([V((s*.655,.556,floor)),base-Z*.045,base,base.lerp(f,.44),f]+rail+[rail[-1]-Z*.153,V((s*.575,yy,floor+.068))],.021,tube,10)
            m.rod((s*.634,.471,floor+.032),(s*.623,-.721,self.dash_z-.039),.019,tube)
            m.rod((s*.631,.478,self.dash_z-.042),(s*.61,-.718,floor+.061),.017,'graphite')
            if estate:
                m.rod(rail[7],(s*.592,-.764,.227),.025,'stripe')
                m.rod(rail[-1],(-s*.53,-1.092,.402),.019,'chrome')
                m.rod(rail[8],(-s*.565,-.763,.403),.019,'stripe')
        for front in (True,False):
            m.pipe([self.wind(front,q,.952)-Z*.024 for q in seq(24,-.955,.955)],.018,tube,9)
        m.rod((-.636,-.68,self.dash_z),(.636,-.68,self.dash_z),.018,tube)
        # Match the animated rear-camera calibration.
        tip=self.wind(True,0,.823)-Z*.064-Y*.079
        m.rod(self.wind(True,0,.904),tip,.009,'graphite',8)
        mx,mz,mo=frame((-.315,-.946,.024))
        m.plate(tip,mx,mz,.224,.069,.032,.019,'black',.009)
        m.plate(tip+mo*.017,mx,mz,.206,.055,.006,.014,'mirror',.002)
        self.rig['mirror']=tuple(tip)
        self.dashboard()
        self.seat(floor,lift,shift)
        self.pilot(lift,shift)

    def pin(self,x,y):
        m=self.mesh
        p=self.hood(x,y)
        n=(self.hood(x+.003,y)-self.hood(x-.003,y)).cross(self.hood(x,y+.003)-self.hood(x,y-.003)).normalized()
        m.cylinder(p,n,.027,.013,'chrome',22,.002)
        m.cylinder(p+n*.008,n,.012,.013,'black',14,.002)
        m.torus(p+n*.018,Y,.012,.002,'steel',16,5)
        m.rod(p+n*.016-X*.014,p+n*.012+X*.025,.0018,'alloy',7)
    def plate_number(self,z,y,w=.442):
        m=self.mesh
        p=V((0,y,z))
        m.plate(p,X,Z,w+.019,.119,.022,.013,'graphite',.006)
        m.plate(p-Y*.011,X,Z,w+.005,.105,.006,.01,'chrome',.002)
        m.texplate(p-Y*.015,X,Z,w,.098,(1025,161,2046,354),r=.007)
        for s in (-1,1):
            m.cylinder(p+s*X*(w*.449)-Y*.016,-Y,.0052,.004,'alloy',10,.0008)
    def pipe_tip(self,x,y,z,r):
        m=self.mesh
        p=V((x,y,z))
        a=len(m.faces)
        m.lathe(p,-Y,[(r*.74,-.354),(r*.74,-.114),(r,-.102),(r,-.005),(r*.961,0),(r*.879,.001),(r*.855,-.003),(r*.803,-.156)],
                ['steel','bronze','steel','chrome','alloy','steel','well'],32,True)
        m.torus(p+Y*.082,-Y,r,.0021,'bronze',25,5)
        self.turned.append((a,len(m.faces)))
        self.rig['exhausts'].append(tuple(p))
    def emblem(self,p,s=1):
        m=self.mesh
        m.plate(p,X,Z,.068,.047,.009,.012,'chrome',.003)
        m.plate(p+s*Y*.005,X,Z,.063,.041,.005,.009,'stripe',.001)
        for j in (-1,1):
            off=p+s*Y*.009
            m.rod(off+j*X*.021-Z*.011,off+Z*.012,.003,'ivory',7)
    def tow(self,p,s=1):
        m=self.mesh
        m.plate(p,X,Z,.091,.069,.029,.009,'graphite',.004)
        m.rod(p,p+s*Y*.035,.010,'red',10)
        m.torus(p+s*Y*.064,X,.029,.007,'red',20,8)
    def fluted(self,p,w,h,key,front=False):
        m=self.mesh
        n=Y if front else -Y
        m.plate(p,X,Z,w+.025,h+.023,.037,.016,'black',.005)
        m.plate(p+n*.018,X,Z,w+.014,h+.013,.009,.012,'chrome',.003)
        m.plate(p+n*.025,X,Z,w,h,.014,.009,key,.003)
        m.plate(p+n*.033,X,Z,w-.003,h-.004,.007,.008,'lampglass',.002)
        for x in seq(max(4,int(w*59)),-w*.46,w*.46):
            a=p+n*.036+x*X
            m.rod(a-Z*h*.42,a+Z*h*.42,.00146,'lampglass',5)
        for s in (-1,1):
            m.cylinder(p+n*.038+X*(w*.43*s),n,.0034,.004,'alloy',8)

