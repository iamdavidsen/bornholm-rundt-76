"""Bastion 5X. Long-wheelbase turbo estate prepared for gravel and night stages."""
from coach import *

class Estate(Coach):
    kind='estate'
    def layout(self):
        self.sill=.197
        self.height=1.472
        self.arch=.401
        self.R=(-2.139,-2.097,.741,-1.906,-1.877,.659,1.412,.041)
        self.stations=[
            (-2.252,.808,.858,.863,.041),(-2.187,.849,.881,.886,.041),
            (-1.953,.868,.885,.899,.044),(-1.738,.898,.891,.909,.045),
            (-1.532,.922,.892,.916,.044),(-1.333,.924,.893,.916,.044),
            (-1.087,.907,.89,.906,.044),(-.869,.873,.884,.899,.047),
            (-.496,.866,.881,.894,.046),(-.032,.864,.875,.888,.046),
            (.352,.866,.87,.883,.046),(.736,.878,.863,.877,.046),
            (1.019,.904,.852,.882,.042),(1.331,.925,.834,.873,.041),
            (1.514,.924,.817,.861,.041),(1.763,.897,.798,.845,.043),
            (1.973,.862,.791,.823,.043),(2.14,.842,.773,.798,.043),
            (2.189,.814,.759,.771,.043)]
    def floor(self,y):
        return self.sill+.047*sstep(1.59,2.1,abs(y))
    def ybend(self,x,y):
        return y-.058*(abs(x)/self.wid(y))**3*sstep(1.85,2.189,y)+.041*(abs(x)/self.wid(y))**3*sstep(-1.81,-2.252,y)
    def side_x(self,y,z):
        w,h,c,d=self.prof(y)
        t=clamp((c-d-z)/(c-d-self.floor(y)))
        lip=sstep(self.arch+.174,self.arch+.009,hypot(abs(abs(y)-self.ax),max(0.,z-self.radius)))
        crease=.011*sstep(.074,.116,t)*sstep(.228,.173,t)
        return w-.013*sstep(.022,.089,t)+crease-.039*t**4+.0377*lip*sstep(0,.106,t)
    def rim(self,m):
        # A snow-white dish, fan slots and six black wheel studs.
        m.lathe(X*.113,X,[(.106,-.011),(.112,.001),(.131,.002),(.149,-.009),(.153,-.014)],'ivory',40)
        for i in range(12):
            a=tau*(i+.083)/12
            u=Y*cos(a)+Z*sin(a)
            v=Z*cos(a)-Y*sin(a)
            m.plate(u*.124+X*.115,v,u,.037,.01,.004,.004,'graphite',.001,2)
        m.torus(X*.107,X,.157,.0043,'red',40,6)
        for i in range(5):
            d=Y*cos(i*tau/5)+Z*sin(i*tau/5)
            m.cylinder(d*.049+X*.111,X,.0065,.012,'black',6)
        m.cylinder(X*.138,X,.017,.007,'stripe',12,.001)
    def sidework(self,s):
        m=self.mesh
        # Fitted alloy sill, protective strip and long rear door.
        m.plate((s*.832,0,.208),Y,Z,1.956,.081,.088,.016,'graphite',.006)
        m.plate((s*.874,0,.208),Y,Z,1.889,.025,.014,.006,'alloy',.002)
        for y in seq(10,-.876,.876):
            m.cylinder((s*.882,y,.21),s*X,.0047,.008,'black',7)
        for y in (.644,-.328,-1.052):
            stop=.68 if y<-.92 else .231
            line=[self.side(s,y,t,.004) for t in seq(20,self.edge(y),stop)]
            if y<-.92:
                for t in seq(14)[1:]:line.append(self.side(s,mix(-1.052,-.932,t),mix(.68,.236,t),.005))
            m.pipe(line,.0031,'gloss',6)
            m.pipe([self.hood(s*mix(.758,self.wid(y),q),y)+Z*.001 for q in seq(18)],.0025,'gloss',6)
        m.pipe([self.side(s,y,.234,.004) for y in seq(48,-.935,.646)],.0032,'gloss',6)
        for y in (-.173,-.923):
            p=self.side(s,y,.719,.009)
            m.plate(p,s*Y,Z,.15,.035,.021,.014,'black',.004)
            m.plate(p+s*X*.012+Z*.009,s*Y,Z,.138,.018,.019,.008,'chrome',.006)
            q=p+Y*.099
            m.cylinder(q,s*X,.012,.018,'chrome',18,.003)
            m.cylinder(q+s*X*.011,s*X,.006,.003,'black',8)
        m.pipe([self.side(s,y,.79,.002) for y in seq(78,-2.233,2.161)],.0064,'alloy',6)
        for a,b in [(1.835,2.166),(-2.184,-1.857),(-.947,.951)]:
            m.pipe([self.side(s,y,.332,.003) for y in seq(18,a,b)],.009,'gloss',6)
        # Hanging skirts with hardware and orange tyre clearance marks.
        for axle in (-self.ax,self.ax):
            y=axle-.454
            p=V((s*.776,y,.218))
            m.plate(p,X,Z-Y*.165,.274,.287,.019,.017,'stripe',.005)
            m.plate(p-Y*.01+Z*.109,X,Z,.271,.028,.024,.004,'steel',.003)
            for x in (-.091,0,.091):m.cylinder(p+X*x-Y*.027+Z*.109,-Y,.0064,.01,'chrome',7)
            m.plate(p-Z*.102+Y*.006,X,Z,.239,.027,.014,.007,'blue',.005)
            m.rod((s*.884,y,.161),(s*.822,y-.123,.28),.003,'alloy',7)
        filler=self.side(s,-1.912,.645,.009)
        m.cylinder(filler,s*X,.075,.024,'graphite',32,.007)
        m.cylinder(filler+s*X*.013,s*X,.062,.015,'chrome',30,.004)
        m.plate(filler+s*X*.027,Y,Z,.087,.028,.016,.006,'black',.003)
        m.plate(self.side(s,1.945,.632,.011),Y,Z,.096,.033,.021,.01,'amber',.006)
    def sideglass_trim(self,s,pane):
        m=self.mesh
        for u in (.106,.385,.699):
            m.pipe([pane(u,t)+X*s*.009 for t in seq(17)],.008 if u<.3 else .014,'gloss',8)
            m.pipe([pane(u,t)+X*s*.019 for t in seq(17)],.0046,'chrome',6)
        m.pipe([pane(u,.976)+X*s*.014 for u in seq(45)],.009,'alloy',7)
        # Rear cargo window carries a narrow identifying strip and crossed brace.
        for t in (.29,.71):
            m.rod(pane(.728,t)-X*s*.038,pane(.94,1.-t)-X*s*.048,.013,'stripe',9)
        for j in range(3):
            u=.948+.014*j
            m.pipe([pane(u,t)+s*X*.009 for t in seq(12,.246,.714)],.006,'graphite',6)
        # Printed names appear behind the door glass.
        q=pane(.542,.257)
        m.plate(q-X*s*.01,Y,Z,.596,.059,.006,.006,'black',.001)
        m.texplate(q-X*s*.005,s*Y,Z,.573,.052,(4,4,1015,124),mat='pilotprint',r=.002)
    def hood_details(self):
        m=self.mesh
        for s in (-1,1):
            # Stiffened bonnet seam, service pins and pressed vents.
            m.pipe([self.hood(s*.646,y)+Z*.002 for y in seq(35,.781,2.177)],.0033,'gloss',6)
            self.pin(s*.603,1.913)
            self.pin(s*.624,.939)
            for j in range(8):
                x=.395+.026*j
                m.pipe([self.hood(s*x,y)+Z*.004 for y in seq(4,.934,1.061)],.0072,'gloss',7)
                m.pipe([self.hood(s*x+.009,y)+Z*.004 for y in seq(4,.934,1.061)],.0024,'alloy',6)
            # Rain gutters and narrow load rails follow the roof.
            pts=[self.roof(s*.961,t)+Z*.017 for t in seq(44)]
            m.pipe(pts,.011,'chrome',8)
            rail=[]
            for t in seq(30,.079,.949):
                a=self.roof(s*.801,t)
                rail.append(a+Z*.071)
            m.pipe(rail,.014,'graphite',10)
            for k,t in enumerate((.11,.506,.909)):
                a=self.roof(s*.801,t)
                m.plate(a+Z*.037,Y,Z,.135,.064,.043,.012,'black',.005)
                m.cylinder(a+s*X*.023+Z*.049,s*X,.006,.009,'chrome',8)
            for y in (1.207,1.543):
                a=self.hood(s*.262,y)+Z*.012
                m.rod(a-X*.029,a+X*.029,.004,'steel',7)
        for t in (.238,.705):
            a,b=[self.roof(s*.808,t)+Z*.077 for s in (-1,1)]
            m.plate((a+b)*.5,X,Y,abs(b.x-a.x)+.105,.056,.031,.011,'alloy',.006)
            for s in (-1,1):
                m.plate((a+b)*.5+X*(s*.573),X,Y,.063,.071,.044,.008,'graphite',.006)
        # Narrow roof air inlet for the two seats.
        p=self.roof(0,.102)
        m.plate(p+Z*.035,X,Y,.385,.283,.06,.025,'paint',.018)
        m.plate(p+Y*.141+Z*.035,X,Z,.325,.043,.008,.013,'graphite',.003)
        for j in range(4):m.rod(p+X*(j*.066-.099)+Y*.145+Z*.017,p+X*(j*.066-.099)+Y*.145+Z*.054,.003,'alloy',6)
        # Short aerial flexed back by the slipstream.
        p=self.roof(.718,.814)
        m.cylinder(p+Z*.015,Z,.023,.034,'chrome',17,.003)
        m.rod(p+Z*.028,p+Z*.144-Y*.386,.003,'black',7)
        m.ell(p+Z*.144-Y*.386,(.006,.008,.006),'black',9,5)
    def interior(self):
        super().interior()
        m=self.mesh
        # Toolbox, horizontally lashed spare and a fire bottle.
        m.plate((0,-1.353,.349),X,Y,1.392,1.224,.134,.053,'graphite',.028)
        p=V((.207,-1.376,.543))
        m.lathe(p,Z,[(.162,-.114),(.287,-.109),(.337,-.07),(.337,.071),(.307,.106),(.267,.115),(.177,.116),(.164,.095)],'tyre',42,True)
        m.cylinder(p+Z*.101,Z,.17,.029,'ivory',30,.006)
        m.cylinder(p+Z*.115,Z,.12,.028,'alloy',26,.004)
        for angle in (0,pi/2):
            u=X*cos(angle)+Y*sin(angle)
            m.plate(p+Z*.145,u,Z,.781,.013,.047,.005,'belt',.002)
        m.cylinder((-.43,-1.379,.564),Y,.086,.519,'red',24,.023)
        for y in (-1.526,-1.205):m.torus((-.43,y,.564),Y,.086,.008,'chrome',18,6)
        # Co-driver's spring-loaded pace note holder, gooseneck lamp and clock.
        q=V((.328,self.dash_y-.066,self.dash_z-.075))
        m.plate(q+Y*.018,X,Z,.245,.137,.049,.008,'graphite',.002)
        m.plate(q-Y*.006,X,Z,.225,.124,.006,.003,'ivory',.002)
        m.texplate(q-Y*.0094,X,Z,.222,.122,(1029,6,2042,570),mat='instruments',r=.001)
        for i in range(6):
            m.torus(q-Y*.009+Z*.064+X*(.023*i-.057),X,.008,.0012,'steel',10,4)
        center=q+X*.18-Y*.009+Z*.018
        m.cylinder(center+Y*.011,-Y,.044,.058,'black',32,.006)
        m.disc(center-Y*.019,-Y,.038,(544,524),239,'instruments',28)
        m.torus(center-Y*.019,-Y,.039,.0026,'chrome',32,6)
        m.rod(center-Y*.021,center-Y*.021+X*.026+Z*.011,.001,'red',6)
        m.cylinder(center+Z*.043,Z,.008,.012,'graphite',12)
        base=q+X*.139+Y*.034+Z*.078
        m.pipe([base,base-Y*.063,base-Y*.095-X*.037,base-Y*.097-X*.091+Z*.019],.0035,'black',9)
        m.plate(base-Y*.097-X*.108+Z*.019,X,Z,.046,.017,.024,.004,'graphite',.003)

    def bumper(self,s):
        m=self.mesh
        y=-2.328 if s<0 else 2.268
        p=V((0,y,.371))
        # Black moulded protection with a narrow polished rail.
        m.plate(p,X,Z,1.796,.118,.141,.032,'black',.024,6)
        m.plate(p+s*Y*.066,X,Z,1.739,.021,.014,.006,'alloy',.002)
        for sign in (-1,1):
            m.plate(p+sign*X*.86-s*Y*.119,Y,Z,.385,.121,.092,.03,'black',.019)
            m.plate(p+sign*X*.523+s*Y*.023,X,Z,.074,.189,.088,.015,'graphite',.008)
            m.plate(p+sign*X*.523+s*Y*.066,X,Z,.053,.132,.011,.013,'black',.004)
        self.tow(p+X*.276-Z*.112+s*Y*(.01 if s>0 else -.023),s)
        for sign in (-1,1):
            m.rod(p+X*sign*.561-Z*.098,p+X*sign*.352-Z*.127-s*Y*.28,.016,'alloy',9)

    def front(self):
        m=self.mesh
        self.bumper(1)
        self.grille(1,0,.607,.921,.247,.021,.037,True,'chrome',.009)
        # Diagonal mounting rail around the twin sealed-beam modules.
        for s in (-1,1):
            self.fluted(self.end(1,s*.63,.612,.018),.28,.173,'beam',True)
            self.fluted(self.end(1,s*.804,.621,.029),.053,.14,'amber',True)
            self.rig['lamp_centers'].append(tuple(self.end(1,s*.63,.612,.065)))
        # A separate pair of driving and pencil spots with brackets and
        # pressure rods. Offset heights keep the radiator emblem visible.
        for s in (-1,1):
            for x,z,r in ((.346,.521,.092),(.127,.528,.094)):
                p=V((s*x,2.335,z))
                m.cylinder(p-Y*.058,Y,r*1.155,.109,'black',30,.027)
                self.headlight(s*x,z,r,.165,.062)
                m.rod(p-Y*.027-Z*.083,p-Y*.012-Z*.161,.012,'alloy',8)
                m.rod(p-Y*.037+Z*.069,p-Y*.132+Z*.132,.003,'steel',6)
                m.rod(p-Y*.041-Z*.063,p-Y*.011-Z*.138,.006,'black',7)
        self.emblem(self.end(1,0,.702,.074))
        m.plate((0,2.195,.214),X,Z,.754,.091,.058,.017,'alloy',.006)
        for x in seq(14,-.329,.329):
            m.plate((x,2.224,.218),X,Z,.033,.026,.008,.006,'graphite',.002)
        m.plate((0,2.221,.747),X,Z,.974,.019,.016,.006,'chrome',.002)

    def back(self):
        m=self.mesh
        self.bumper(-1)
        # Rubber-mounted vertical two-chamber lenses with bright separators.
        for s in (-1,1):
            x=s*.792
            m.plate((x,-2.229,.633),X,Z,.164,.361,.085,.027,'graphite',.011)
            m.plate((x,-2.268,.634),X,Z,.159,.354,.015,.022,'chrome',.005)
            for z,h,mat in ((.508,.064,'ruby'),(.584,.044,'reflector'),(.671,.093,'brake'),(.762,.055,'amber')):
                p=V((x,-2.276,z))
                self.fluted(p,.118,h,mat)
            m.rod(self.end(-1,s*.671,.443,.008),self.end(-1,s*.671,.832,.008),.0032,'gloss',6)
            m.rod(self.end(-1,s*.664,.436,.008),self.end(-1,s*.606,.42,.008),.0032,'gloss',6)
            # Polished glass hatch hinges and rally straps.
            p=self.wind(False,s*.625,.998)
            m.plate(p+Z*.018,X,Y,.087,.091,.027,.009,'graphite',.005)
            m.cylinder(p-Y*.032+Z*.024,X,.017,.089,'chrome',14)
            upper=self.end(-1,s*.523,.796,.012)
            lower=self.end(-1,s*.523,.642,.012)
            m.plate((upper+lower)*.5,X,Z,.027,.182,.008,.005,'black',.002)
            for q in (upper,lower):
                m.plate(q-Y*.006,X,Z,.037,.039,.006,.003,'chrome',.002)
                m.cylinder(q-Y*.012,-Y,.007,.008,'black',8)
            m.pipe([self.hood(s*.679,y)+Z*.003 for y in seq(14,-2.24,-2.125)],.003,'gloss',6)
        self.pipe_tip(-.535,-2.395,.233,.047)
        self.pipe_tip(-.402,-2.395,.233,.047)
        self.plate_number(.595,-2.294)
        self.emblem(self.end(-1,0,.771,.029),-1)
        m.plate((0,-2.276,.707),X,Z,.343,.049,.043,.01,'chrome',.006)
        m.plate((0,-2.293,.699),X,Z,.293,.027,.015,.008,'black',.002)
        for s in (-1,1):
            m.plate((s*.371,-2.254,.552),X,Z,.214,.045,.028,.004,'chrome',.003)
        m.texplate((.371,-2.269,.552),X,Z,.207,.04,(1179,4,1684,124),mat='pilotprint',r=.003)
        m.texplate((-.371,-2.269,.552),X,Z,.207,.04,(1026,380,2046,573),r=.003)
        m.rod((-.655,-2.269,.433),(.655,-2.269,.433),.0031,'gloss',6)
        # Rear wiper parks diagonally under an extension to the roof.
        p=self.wind(False,-.568,.061)-Y*.023
        q=self.wind(False,.113,.227)-Y*.022
        m.cylinder(p,-Y,.022,.035,'black',16,.004)
        m.rod(p,q,.009,'graphite',9)
        m.pipe([self.wind(False,t,.227)-Y*.015 for t in seq(18,-.204,.442)],.009,'black',8)
        m.plate((0,-1.979,1.425),X,Y,1.385,.121,.028,.012,'stripe',.005)
        m.plate((0,-2.034,1.438),X,Z,1.382,.025,.018,.006,'black',.004)

