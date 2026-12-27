"""Nattergal P12. Low endurance body with separately lofted wings and ram ducts."""
from coach import *

class Arrow(Coach):
    kind='arrow'
    def layout(self):
        self.sill=.106
        self.arch=.358
        self.height=1.049
        self.R=(-.874,-.802,.651,-.602,-.556,.507,1.017,.041)
        # Axial position, half breadth, centre deck, fender crest, return.
        self.stations=[
            (-2.116,.925,.617,.718,.034),(-2.039,.943,.641,.726,.039),
            (-1.763,.969,.664,.758,.042),(-1.345,.997,.671,.787,.051),
            (-1.126,.997,.676,.788,.052),(-.926,.984,.669,.759,.044),
            (-.731,.959,.642,.678,.041),(-.452,.935,.626,.635,.038),
            (-.032,.918,.603,.605,.038),(.318,.936,.604,.624,.038),
            (.592,.966,.599,.686,.042),(.813,.981,.585,.757,.045),
            (1.053,.989,.558,.798,.053),(1.281,.994,.521,.796,.054),
            (1.552,.986,.473,.733,.049),(1.752,.963,.409,.613,.051),
            (1.942,.948,.362,.524,.043),(2.112,.917,.319,.456,.038),
            (2.183,.873,.285,.412,.035)]
    def floor(self,y):
        return self.sill+.043*sstep(1.59,2.1,-y)+.009*sstep(1.9,2.2,y)
    def ybend(self,x,y):
        t=abs(x)/self.wid(y)
        return y-.117*t**3*sstep(1.57,2.183,y)+.036*t**3*sstep(1.69,2.12,-y)
    def topz(self,x,y):
        w,h,c,d=self.prof(y)
        t=abs(x)/w
        center=sstep(.412,.823,t)
        z=mix(h,c,center)
        z-=d*(1.-sqrt(max(0.,1.-clamp((t-.823)/.177)**2)))
        # Concave radiator tray between the two tall front blisters.
        z-=.049*sstep(.966,1.375,y)*sstep(2.07,1.602,y)*sstep(.541,.262,t)
        return z
    def side_x(self,y,z):
        w,hh,c,d=self.prof(y)
        t=clamp((c-d-z)/(c-d-self.floor(y)))
        lip=sstep(self.arch+.086,self.arch+.009,hypot(abs(abs(y)-self.ax),max(0.,z-self.radius)))
        cut=sstep(-.92,-.72,y)*sstep(-.08,-.43,y)*sstep(.164,.209,z)*sstep(.563,.495,z)
        return w-.009*t-.023*t**3+.0156*lip*sstep(0,.162,t)-cut*.086
    def rim(self,m):
        # Canted magnesium turbine blades funnel air to the rotor.
        for j in range(14):
            a=tau*j/14
            u=Y*cos(a)+Z*sin(a)
            v=Z*cos(a)-Y*sin(a)
            A=u*.086+v*.028+X*.115
            B=u*.164-v*.019+X*.104
            m.plate((A+B)*.5,B-A,v+X*.21,.092,.012,.014,.003,'bronze',.002,2)
        m.torus(X*.113,X,.157,.004,'gold',38,6)
        m.cylinder(X*.149,X,.026,.008,'red',6,.001)
        m.cylinder(X*.155,X,.013,.008,'black',12,.001)
    def sidework(self,s):
        m=self.mesh
        # Ground fence with an aluminium wear strip and recessed fasteners.
        m.plate((s*.892,0,.108),Y,Z,1.681,.081,.132,.013,'paint',.006)
        m.plate((s*.953,0,.083),Y,Z,1.686,.031,.067,.007,'graphite',.004)
        m.plate((s*.986,0,.084),Y,Z,1.621,.012,.006,.003,'chrome',.002)
        for y in seq(11,-.771,.771):
            m.cylinder((s*.961,y,.116),s*X,.0047,.008,'alloy',7)
        door=[(.606,self.edge(.606)),(.611,.458),(.602,.318),(.567,.211),(.471,.188),(.134,.188),(-.245,.19),(-.311,.219),(-.335,.289),(-.349,.391),(-.381,self.edge(-.381))]
        m.pipe([self.side(s,y,z,.004) for y,z in door],.0032,'gloss',6)
        for y in (.607,-.381):
            m.pipe([self.hood(s*mix(.707,self.wid(y),q),y)+Z*.001 for q in seq(18)],.0029,'gloss',6)
        m.plate(self.side(s,-.274,.501,.005),s*Y,Z,.113,.034,.019,.009,'graphite',.004)
        m.plate(self.side(s,-.274,.504,.014),s*Y,Z,.108,.011,.015,.004,'chrome',.002)
        # Deep wedge airbox, with the duct standing proud of its sill.
        rim=[(-.784,.194),(-.754,.548),(-.695,.585),(-.438,.511),(-.402,.474),(-.494,.251),(-.524,.222)]
        outer=[V((s*(.997-.073*(y+.784)/.382),y,z)) for y,z in rim]
        dark=[V((s*.893,y*.93-.044,.379+(z-.379)*.89)) for y,z in rim]
        m.grid([outer,dark],'graphite',True)
        m.poly(dark,'well')
        m.pipe(outer,.012,'stripe',9,True)
        for i in range(6):
            y=-.745+.044*i
            m.rod((s*.928,y,.23),(s*.918,y+.039,.508-.011*i),.004,'steel',5)
        for z in (.224,.399,.554):
            m.plate((s*.964,-.658,z),Y,Z,.211,.009,.038,.003,'black',.002)
        for y in (-1.891,1.785):
            m.plate(self.side(s,y,.305,.005),Y,Z,.11,.015,.008,.005,'amber' if y>0 else 'ruby',.002)
    def sideglass_trim(self,s,pane):
        m=self.mesh
        # Sliding Lexan vent in each door and aft quarter extractors.
        rim=[pane(u,t)+X*s*.008 for u,t in ((.283,.174),(.606,.174),(.606,.605),(.283,.605))]
        m.pipe(rim,.0049,'alloy',7,True)
        m.rod(rim[1]+Z*.019,rim[2]-Z*.017,.007,'black',6)
        m.plate(pane(.571,.402)+s*X*.012,Y,Z,.034,.022,.009,.003,'chrome',.002)
        for i in range(4):
            t=.227+.142*i
            m.pipe([pane(u,t)+s*X*.006 for u in seq(7,.833,.949)],.009,'gloss',7)
            m.pipe([pane(u,t+.021)+s*X*.011 for u in seq(7,.833,.949)],.0046,'stripe',6)
    def hood_details(self):
        m=self.mesh
        for s in (-1,1):
            # Paired louvres over the front tyres, cut to the fender curvature.
            for j in range(6):
                y=1.172+j*.063
                def fin(q,t):
                    xx=.73+q*.17
                    yy=y+t*.048
                    return self.hood(s*xx,yy)+Z*(.002+.016*(1.-t)**1.64)
                m.surf(lambda q,t:self.hood(s*(.73+.17*q),y+t*.046)+Z*.002,7,3,'gloss',flip=s<0)
                m.surf(fin,8,4,'paint',flip=s<0)
                m.pipe([fin(q,0) for q in seq(7)],.002,'stripe',6)
            for x,y in ((.569,1.83),(.874,.683),(.859,-1.837)):
                self.pin(s*x,y)
            # Twin rows of velocity stacks, their air filters and hood latches.
            for j in range(6):
                p=V((s*.218,-.969-j*.122,.664))
                m.lathe(p,Z,[(.048,-.025),(.032,.015),(.041,.045),(.049,.053),(.046,.059),(.036,.054),(.029,.032)],'alloy',20,True)
                m.cylinder(p+Z*.046,Z,.035,.01,'well',18)
                m.torus(p+Z*.054,Z,.045,.0022,'bronze',20,5)
            m.rod((s*.397,-.921,.682),(s*.397,-1.658,.679),.011,'steel',9)
            # Fuel cap with a half-turn lock and recessed filler seal.
            p=self.hood(s*.782,-.911)
            for d,r,h,k in ((0,.074,.023,'black'),(.012,.065,.016,'chrome'),(.023,.055,.014,'graphite')):
                m.cylinder(p+Z*d,Z,r,h,k,28,.002)
            m.plate(p+Z*.033,X,Y,.094,.024,.014,.006,'alloy',.002)
            # Long hood shut line and thin strap.
            m.pipe([self.hood(s*.561,y)+Z*.001 for y in seq(39,.966,2.185)],.003,'gloss',6)
        m.plate((0,-1.291,.669),X,Y,.764,.711,.024,.044,'well',.009)
        # Raised induction scoop and cast alloy edge.
        for j in range(5):
            y=1.619+j*.064
            def vane(q,t):return self.hood(q*.265,y+t*.043)+Z*(.002+.024*(1-t))
            m.surf(vane,seq(12,-1,1),3,'graphite')
            m.pipe([vane(u,0) for u in seq(16,-1,1)],.0038,'alloy',6)
        # Headlight-to-headlight safety wire.
        for s in (-1,1):
            m.rod(self.hood(s*.566,1.83)+Z*.015,self.hood(s*.412,1.964)+Z*.014,.0015,'steel',5)

    def interior(self):
        super().interior()
        # Twin ignition cut-offs and the driver's engine limits plate.
        m=self.mesh
        q=V((.349,self.dash_y-.071,self.dash_z-.075))
        m.plate(q+Y*.017,X,Z,.291,.122,.056,.008,'graphite',.006)
        m.texplate(q-Y*.012,X,Z,.207,.101,(1029,6,2042,570),mat='instruments',r=.002)
        for i in (-1,1):
            p=q+X*(i*.123)-Y*.015
            for h in (-.041,.041):m.cylinder(p+Z*h,-Y,.004,.009,'alloy',8)
            m.cylinder(p,-Y,.017,.012,'black',14,.002)
            m.cylinder(p-Y*.011,-Y,.015,.006,'alloy',14,.001)
            m.rod(p-Y*.013,p-Y*.029+Z*.014,.0038,'alloy',9)
            m.ell(p-Y*.032+Z*.016,(.006,.008,.009),'red',10,5)

    def front(self):
        m=self.mesh
        # A low, compound-radius lip rises into the front wheel pods.
        def lip(q,t):
            x=.99*q
            return V((x,mix(1.746,2.283-.208*q**4,t),.095+.027*q**2+.012*t))
        m.surf(lip,seq(70,-1,1),10,'graphite')
        m.pipe([lip(q,1) for q in seq(65,-1,1)],.009,'stripe',9)
        for s in (-1,1):
            m.plate((s*.986,1.899,.165),Y,Z,.381,.137,.018,.023,'graphite',.005)
            m.rod((s*.51,2.205,.265),(s*.598,2.238,.11),.005,'alloy',7)
            # The sculpted black lamp pod turns out with the two fluted lenses.
            p=self.end(1,s*.699,.306,.018)
            m.plate(p,X-s*.161*Y,Z-.088*Y,.377,.188,.105,.044,'graphite',.014)
            for x in (.619,.78):
                start=len(m.mi)
                self.headlight(s*x,.303,.066,.079+.112*(x-.62),.146)
                for i in range(start,len(m.mi)):
                    if m.mats[m.mi[i]]=='paint':m.mi[i]=m.mats.index('gloss')
            self.fluted(self.end(1,s*.762,.171,.035),.149,.033,'amber',True)
            m.plate(self.end(1,s*.477,.198,.021),X,Z,.087,.098,.021,.013,'well',.004)
            for sign in (-1,1):
                m.rod(self.end(1,s*.455,.164+.023*(sign+1),.038),self.end(1,s*.50,.164+.023*(sign+1),.038),.0022,'steel',5)
        self.grille(1,0,.202,.739,.136,.025,.023,True,'gloss',.008)
        self.emblem(self.end(1,0,.291,.01),1)
        self.tow(self.end(1,-.402,.19,.012),1)

    def back(self):
        m=self.mesh
        # A deep transverse vent and two cooling tunnels behind the gearbox.
        self.grille(-1,0,.408,1.085,.319,.019,.036,True,'graphite',.009)
        for s in (-1,1):
            self.grille(-1,s*.735,.361,.283,.125,.02,.025,True,'graphite',.008)
            m.plate(self.end(-1,s*.732,.548,.027),X,Z,.323,.156,.036,.034,'gloss',.011)
            for x,key in ((.64,'amber'),(.787,'brake')):
                p=self.end(-1,s*x,.554,.061)
                m.lathe(p,-Y,[(.069,-.019),(.067,.008),(.061,.014),(.058,.016),(.054,.017)],'chrome',28,True)
                m.cylinder(p-Y*.021,-Y,.055,.013,key,32,.005)
                m.cylinder(p-Y*.029,-Y,.032,.006,key,28,.002)
                m.torus(p-Y*.027,-Y,.043,.0018,'lampglass',32,6)
                m.lathe(p,-Y,[(.055,.019),(.054,.029),(.043,.034),(.014,.036),(.003,.036)],'lampglass',24,True)
            self.pipe_tip(s*.355,-2.253,.397,.077)
            for part in range(3):
                x=s*(.476+.191*part)
                profile=((-1.696,.084),(-2.208,.103),(-2.244,.118),(-2.24,.174),(-2.082,.175),(-1.711,.118))
                m.grid([[V((x+d,y,z)) for y,z in profile] for d in (-.003,.003)],'graphite',True,caps=True)
            # Twin pylons are tied to the engine subframe.
            for x in (.421,.449):
                m.poly([V((x*s,y,z)) for y,z in ((-1.703,.643),(-1.951,.634),(-2.199,1.005),(-2.082,1.005))],'graphite')
            for k,(y,z) in enumerate(((-1.844,.69),(-2.118,.942))):
                m.rod((s*.413,y,z),(s*.461,y,z),.014,'alloy',8)
            m.rod((s*.442,-2.056,.88),(s*.177,-1.838,.636),.008,'steel',7)
            m.rod((s*.398,-2.18,.21),(s*.727,-1.647,.11),.015,'steel',8)
        # The floor rises into the tail with a rolled metal edge. Seal the
        # volume behind it so the sky never shows through the venturi.
        def floor(x,t):return V((x,-1.689-.556*t,.099+.071*t*t))
        m.surf(floor,seq(20,-.892,.892),16,'graphite',flip=True)
        m.surf(lambda x,t:floor(x,t)-Z*.009,seq(20,-.892,.892),16,'well')
        m.plate((0,-2.17,.179),X,Z,1.746,.078,.147,.009,'graphite',.005)
        m.rod(floor(-.892,1),floor(.892,1),.005,'alloy',7)
        for s in (-1,1):
            m.plate((s*.895,-2.085,.137),Y,Z,.323,.119,.012,.017,'graphite',.004)
        self.plate_number(.457,-2.182,.427)
        self.tow(self.end(-1,.11,.235,.058),-1)
        m.texplate((0,-2.133,.597),X,Z,.327,.049,(1170,5,1686,122),mat='pilotprint',r=.004)
        # Slotted inverted foil, full-length black endplates with hot rivets.
        for trailing in (False,True):
            def airfoil(x,t):
                if not trailing:
                    y,z=-1.935-.253*t,.934+.013*t+.011*t*t-.041*wave(t)
                else:
                    y,z=-2.161-.106*t,.968+.061*t-.018*wave(t)
                return V((x,y-.009*(x/.9)**2,z+.006*(x/.9)**2))
            m.surf(airfoil,seq(39,-.936,.936),14,'stripe' if trailing else 'paint',flip=True)
            m.surf(lambda x,t:airfoil(x,t)-Z*(.007+.017*wave(t)),seq(39,-.936,.936),14,'graphite')
            for t in (0,1):
                m.pipe([airfoil(x,t)-Z*.0035 for x in seq(29,-.936,.936)],.006,'graphite',8)
        for s in (-1,1):
            m.plate((s*.936,-2.09,.951),Y,Z,.381,.211,.015,.029,'stripe',.005)
            m.plate((s*.945,-2.111,.968),Y,Z,.278,.097,.004,.028,'graphite',.001)
            m.texplate((s*.949,-2.111,.972),s*Y,Z,.235,.061,(1171,4,1684,124),mat='pilotprint',r=.004)
            for y in (-2.228,-2.116,-1.941):
                m.cylinder((s*.948,y,.934),s*X,.006,.008,'alloy',8,.001)
        # Plate lettering faces the trailing camera from the rear flange.
        m.plate((0,-2.269,1.028),X,Z,1.86,.051,.023,.004,'stripe',.003)
        m.texplate((0,-2.282,1.029),X,Z,.447,.045,(1026,380,2046,573),r=.003)

