"""Island watch. Two original 1976 uniforms and their issued equipment."""
from forge import *

def fold(x,k):
    return .012*np.sin(7*x+k)+.006*np.cos(11*x-.4*k)

def sleeve(b,x,y,rows,key,n=24,p=.88):
    """Stitched fabric with alternating compression and tension folds."""
    n=b.res(n,13,7)
    a=np.arange(n)*tau/n
    rings=[]
    for i,(drop,w,d,bias,*rest) in enumerate(rows):
        if b.lod==2 and i%2==1 and i+1<len(rows):continue
        if b.lod==1 and i>1 and i%4==1 and i+1<len(rows):continue
        f=1+.025*np.sin(a*6+i*.4)+.029*np.sin(a*4-i*.811)+.017*np.sin(a*9)
        h=-drop+fold(a,i)*.32
        if i and i<len(rows)-1:
            h+=np.sin(a*2+i*.9)*.009+np.cos(a+.13*i)*.013
        rings.append(np.column_stack([x+w*f*power(np.cos(a),p),h+y,bias+d*f*power(np.sin(a),p)]))
    # Cut the creases diagonally across the elbow, under the cuff,
    # behind the knee and where the wool bunches at the gaiter.
    vs=V(rings)[::-1]
    if b.lod==0:
        refined=np.empty((2*len(vs)-1,n,3))
        refined[::2]=vs
        refined[1::2]=(vs[:-1]+vs[1:])*.5
        vs=refined
    coord=vs[:,:,1]-y
    phase=.45*np.sin(a*4+coord*18)+np.sin(a*1.1+coord*6)*.8
    phase+=np.cos(a*2+coord*9)*.56
    tight=np.exp(-((coord+b.hinge)*8)**2)
    k=np.sin(141*coord+phase*2.7)+.63*np.cos(coord*84+a*2-phase)
    f=(np.maximum(-.6,k)-.03)*(.0029+.0036*tight)
    vs[:,:,0]+=np.cos(a)*f
    vs[:,:,2]+=np.sin(a)*f
    # Inset folded edges and darken compressed joins inside the webbing.
    gain=.987+np.minimum(k,.7)*.087-.133*tight
    gain-=.23*np.minimum(1,np.maximum(0,(coord-vs[-1,:,1]+.077)*12))
    gain=np.column_stack([gain,gain[:,0]])
    b.grid(vs,key,caps=True,shade=gain)

def pouch(b,x,y,z,w,h,d,paper='sage',snap='brass'):
    b.box((x,y,z),(w,h,d),paper,.012)
    b.box((x,y+h*.285,z-.008),(w+.005,h*.408,d+.008),'sage2' if paper!='dress' else 'flak',.007)
    if b.lod==0:
        b.box((x,y+h*.12,z-d*.5-.014),(.021,h*.44,.009),'strap',.003)
        b.plug((x,y+h*.05,z-d*.5-.02),Z,.0068,.004,snap,10)

def pelvis(b):
    b.at(0)
    b.profile([(-.092,0,.017,.127,.097),(-.057,0,.009,.169,.13),(.006,0,.005,.177,.138),
        (.072,0,0,.167,.114),(.103,0,0,.149,.107)],'dress',24,.77,.02)
    b.profile([(.047,0,0,.181,.137),(.054,0,0,.188,.143),(.116,0,0,.184,.146),(.124,0,0,.177,.133)],'leather',24,.79)
    if b.lod<2:
        b.box((0,.086,-.154),(.099,.054,.018),'brass',.006)
        b.box((0,.086,-.165),(.071,.034,.005),'strap')
        for s in (-1,1):
            pouch(b,s*.173,.027,-.06,.092,.183,.113,'dress')
            b.box((s*.076,.085,-.138),(.023,.084,.023),'sage2')
            if not b.lod:
                b.box((s*.186,.051,.056),(.062,.092,.075),'coal',.011)
                b.plug((s*.184,.112,.059),Y,.018,.033,'steel')
                b.rod((s*.197,.089,.056),(s*.157,.145,.058),.009,'strap')

def torso(b,s):
    b.at(1)
    heavy=s['name']=='heavy'
    a=s['shoulder']-s['hip']
    h=s['height']-s['shoulder']
    b.profile([(.075,0,0,.153,.106),(.145,0,.001,.153,.128),(.207,0,.007,.176,.128),
        (.294,0,-.008,.182,.123),(a-.161,0,-.016,.208,.153),(a-.078,0,-.011,.227,.157),
        (a-.012,0,-.002,.225,.124),(a+.04,0,0,.152,.108),(a+.057,0,0,.086,.081)],
        'sage2' if heavy else 'sage',30,.8,.046)
    b.profile([(a-.045,0,-.016,.106,.102),(a+.054,0,-.018,.113,.11),(a+.113,0,-.023,.085,.092)],'rubber',21)
    # Padded ballistic vest below the collar.
    b.profile([(.134,0,-.005,.168,.141),(.171,0,-.014,.193,.151),(.3,0,-.009,.202,.148),
        (a-.124,0,-.016,.222,.153),(a-.054,0,-.009,.231,.136),(a-.018,0,-.005,.213,.118)],'dress',28,.72,.017)
    b.profile([(.199,0,-.016,.185,.145),(.245,0,-.018,.196,.153),(a-.139,0,-.027,.199,.151),
        (a-.075,0,-.029,.184,.147),(a-.045,0,-.022,.162,.125)],'flak',22,.58)
    b.box((0,a-.177,-.168),(.239,.17,.052),'armor' if heavy else 'denim',.021)
    b.box((0,a-.124,-.196),(.159,.019,.011),'stripe',.004)
    b.box((0,a-.147,-.197),(.067,.009,.01),'beacon',.002)
    b.box((0,a-.194,.175),(.32,.357,.143),'dress',.029)
    b.box((0,a-.171,.243),(.297,.288,.082),'olive' if not heavy else 'flak',.024)
    for d in (-1,1):
        if b.lod<2:
            pouch(b,d*.113,.212,-.167,.098,.155,.073,'sage')
            pouch(b,d*.034,.183,-.173,.052,.109,.065,'olive')
        # Broad load-bearing bands folded over the shoulder and back.
        rr=[]
        for yy,z,x in [(.22,.262,.111),(a-.061,.277,.118),(a+.015,.136,.129),
                 (a+.051,.016,.149),(a+.035,-.097,.16),(a-.072,-.157,.159),(.283,-.178,.121)]:
            rr.append([[d*x-.029,yy,z],[d*x+.029,yy,z]])
        # Both faces are closed by the webbing's narrow lips.
        b.grid(rr,'khaki',False)
        b.grid([list(reversed(r))for r in rr],'sage2',False)
        if b.lod<2:
            b.box((d*.148,a-.101,-.173),(.063,.053,.016),'black',.006)
            b.box((d*.148,a-.101,-.184),(.047,.031,.011),'brass',.004)
            b.box((d*.148,a-.101,-.193),(.034,.016,.006),'strap')
            b.box((d*.115,a-.185,.289),(.036,.349,.017),'strap')
            b.box((d*.114,a-.213,.298),(.044,.045,.009),'steel')
        if b.lod==0:
            # Raised binding and pale stitching follow the load straps.
            for side in (-1,1):
                edge=[(x+side*.025,yy+.002,z+(.003 if z>0 else -.003))for ((_,yy,z),(x,_,_)) in rr]
                edge=[(x-.029,y,z)for x,y,z in edge]
                b.tube(edge,.0023,'strap',5)
            b.box((d*.157,a-.017,-.134),(.064,.014,.026),'strap',.004)
            b.box((d*.149,a-.103,-.2),(.018,.006,.003),'brass')
            b.plug((d*.193,a-.15,.201),Y,.042,.267,'green')
            b.plug((d*.193,a-.005,.201),Y,.025,.048,'black')
            b.plug((d*.193,a+.023,.201),Y,.026,.008,'brass')
            b.plug((d*.193,a-.066,.201),Y,.044,.021,'stripe')
            for i in range(3):b.box((d*.064,a-.224+i*.018,-.196),(.077,.006,.007),'coal')
    if b.lod<2:
        b.box((0,a-.078,.292),(.166,.072,.022),'black',.011)
        b.box((0,a-.077,.307),(.124,.016,.013),'beacon')
        b.rod((-.18,a+.037,.206),(-.213,a+.37,.248),.0032,'black',7)
        b.ell((-.213,a+.37,.248),(.006,.011,.006),'coal',10,5)
        b.label((0,a-.257,.288),(-.164,0,0),.114,13)
        b.label((-.047,a-.212,-.201),(.086,0,0),.058,9)
        b.box((.13,a-.164,-.2),(.045,.054,.035),'black',.006)
        b.box((.131,a-.15,-.221),(.029,.01,.004),'beacon')
    if b.lod==0:
        # Field radio with a loose fabric-bound cable and a slotted
        # handset. Keep it attached to the vest through shoulder turns.
        b.tube([(-.145,a-.152,-.187),(-.176,a-.137,-.181),(-.195,a-.089,-.157),
                (-.19,a-.012,-.141),(-.168,a+.033,-.105),(-.131,a+.065,-.043),
                (-.132,a+.066,.018),(-.15,a+.033,.106),(-.172,a+.015,.197)],.0061,'rubber',9)
        b.box((-.146,a-.174,-.193),(.066,.09,.032),'mask',.009)
        for k in range(5):
            b.box((-.146,a-.149-k*.009,-.212),(.048,.004,.006),'black')
        b.box((-.146,a-.201,-.21),(.015,.005,.006),'stripe')
        b.plug((-.167,a-.126,-.192),Y,.009,.021,'blue',12)
        for d in (-1,1):
            b.plug((d*.095,a-.112,-.197),Z,.0046,.007,'brass',9)
            b.plug((d*.095,a-.233,-.197),Z,.0046,.007,'black',9)
    if heavy:
        b.profile([(a-.087,0,.061,.274,.184),(a+.042,0,.071,.268,.209),
          (a+.084,0,.094,.237,.16)],'flak',24,.71)
        for d in (-1,1):
            b.plug((d*.131,a-.163,.272),Y,.072,.371,'green')
            b.plug((d*.131,a-.033,.272),Y,.074,.032,'stripe')
            b.plug((d*.131,a+.012,.272),Y,.074,.029,'blue')
            if not b.lod:
                b.plug((d*.131,a+.043,.272),Y,.05,.034,'steel')
                b.plug((d*.131,a+.064,.272),Y,.045,.012,'black')

def filter_cap(b,q,axis):
    """Press-formed filter with a dark recess and bright mounting lugs."""
    c=q+axis*.063
    x=unit(np.cross(axis,Y))
    y=np.cross(x,axis)
    b.ring(c,axis,.0356,.0032,'blue',24)
    b.plug(c+axis*.0009,axis,.029,.003,'coal',24)
    # Sockets are recessed behind the second ring. The five raised
    # ribs lie across the cap rather than sharing its curved normal.
    for i in range(-2,3):
        at=c+y*(i*.009)+axis*.0036
        span=np.sqrt(.026**2-(i*.009)**2)
        b.rod(at-x*span,at+x*span,.0021,'armor',6)
    for i in (-1,1):
        m=c+x*i*.0357+axis*.0027
        b.plug(m,axis,.0034,.004,'brass',7)
        b.plug(m+axis*.0022,axis,.0018,.001,'black',6)
    b.rod(c+y*.032+x*.006+axis*.003,c+y*.032-x*.006+axis*.003,.0019,'beacon',6)

def wrist(b,c):
    """Luminous field watch. Case, minute track, two hands and a crown."""
    o=V([-.069,-c*.636,0])
    b.plug(o,X,.037,.021,'brass',24)
    b.plug(o-X*.013,X,.031,.011,'black',24)
    b.plug(o-X*.018,X,.025,.004,'sight',24)
    if b.lod:return
    b.ring(o-X*.02,X,.027,.0026,'steel',27)
    b.plug(o+Y*.035,Y,.0075,.012,'black',10)
    dial=o-X*.021
    for i in range(12):
        t=i*tau/12
        h=sin(t)*Y+cos(t)*Z
        u=cos(t)*Y-sin(t)*Z
        r=.0021 if i%3==0 else .0012
        span=.006 if i%3==0 else .0033
        b.grid([[dial+h*d+k*u for k in (-r,r)]for d in (.024-span,.024)],'beacon' if i%3==0 else 'rim',False)
    b.rod(dial-X*.0008,dial-X*.0008+Y*.009-Z*.009,.0018,'rim',6)
    b.rod(dial-X*.0014,dial-X*.0014+Y*.015+Z*.009,.0014,'beacon',6)
    b.plug(dial-X*.0023,X,.0032,.0027,'brass',9)

def face(b,s):
    b.at(2)
    heavy=s['name']=='heavy'
    # Armoured cap, bound rim, rear retention cradle.
    b.profile([(-.051,0,.008,.091,.114),(-.014,0,.003,.106,.131),(.071,0,.001,.111,.135),
        (.127,0,.001,.099,.119),(.159,0,.003,.062,.081),(.168,0,0,.017,.021)],'coal',30,.89)
    b.profile([(.023,0,.003,.131,.148,-.039),(.051,0,.003,.13,.149,-.021),(.105,0,.006,.12,.143,-.006),
           (.143,0,.008,.101,.116),(.167,0,.012,.07,.081),(.179,0,.014,.026,.025)],'helm' if not heavy else 'flak',36,.94)
    b.profile([(.017,0,.003,.134,.15,-.039),(.025,0,.003,.135,.152,-.038),
             (.033,0,.003,.132,.149,-.039)],'black',35,.95)
    def lens(u,v):
        # Split-lip curved glass over the bridge of the respirator.
        a=1.26*u
        h=.008+abs(u)*.004+.028*np.exp(-30*u*u)
        r=.125+.0095*sin(pi*v)
        return V((r*sin(a),h*(1-v)+(.089-.018*u*u)*v,-.011-(r+.029)*cos(a)))
    us=np.linspace(-1,1,b.res(30,18,8));vs=np.linspace(0,1,b.res(9,5,3))
    b.grid([[lens(u,v)for u in us]for v in vs],'glass' if not heavy else 'mirror',False)
    for v in (0.,1.):
        b.tube([lens(u,v)for u in us],.007,'rubber' if v==0 else 'flak',8)
    if b.lod<2:
        b.tube([lens(u,.964)+V([0,0,-.004])for u in us],.002,'brass',6)
        for side in (-1,1):
            b.tube([lens(side*.982,v)+V([0,0,-.001])for v in vs],.008,'rubber',8)
            b.plug((side*.12,.063,-.069),X,.009,.012,'brass',10)
        b.tube([lens(u,.03)+V([0,0,-.003])for u in us],.0019,'steel',5)
        b.box((0,.11,-.134),(.077,.032,.031),'coal',.006)
        b.box((0,.112,-.153),(.044,.009,.009),'stripe',.002)
    b.profile([(-.117,0,-.069,.047,.05),(-.099,0,-.077,.074,.067),
        (-.046,0,-.096,.088,.081),(.001,0,-.118,.047,.054),(.028,0,-.125,.018,.033)],'mask',21,.79)
    b.plug((0,-.049,-.17),Z,.049,.044,'black',23)
    b.plug((0,-.049,-.195),Z,.035,.01,'blue',22)
    if not b.lod:
        b.ring((0,-.049,-.2),Z,.032,.003,'steel')
        for i in range(-2,3):b.box((0,-.049+i*.009,-.201),(.045,.004,.005),'black')
    for d in (-1,1):
        b.plug((d*.117,.013,0),X,.064,.034,'rubber',22)
        b.plug((d*.136,.014,0),X,.048,.015,'armor',20)
        b.plug((d*.144,.018,0),X,.022,.006,'brass')
        a=unit(V([d*.57,-.16,-.81]))
        q=V([d*.066,-.066,-.114])
        b.plug(q+a*.022,a,.04,.058,'sage2' if not heavy else 'blue',18)
        b.plug(q+a*.052,a,.042,.015,'black',18)
        if b.lod<2:
            b.plug(q+a*.06,a,.031,.006,'coal')
            b.plug(q+a*.042,a,.042,.007,'stripe')
            b.rod((d*.081,-.047,-.099),(d*.126,.016,-.047),.008,'rubber')
            b.box((d*.141,.078,.007),(.025,.034,.059),'black',.005)
            b.box((d*.149,.077,.016),(.012,.009,.029),'beacon')
        if not b.lod:
            filter_cap(b,q,a)
            b.ring((d*.143,.015,0),X,.043,.003,'black',20)
            b.plug((d*.149,.018,0),X,.016,.005,'green',14)
            for i in (-1,1):b.plug((d*.146,.014+i*.038,.002),X,.004,.005,'steel',8)
            b.tube([(d*.114,.048,-.034),(d*.116,.089,-.079),(d*.072,.123,-.104),(d*.035,.118,-.131)],.004,'blue',6)
            b.rod((d*.07,-.094,-.067),(d*.065,-.076,.038),.014,'leather')
    # A thin, bright crown chevron, visible over the shoulder.
    top=[(.112,-.112),(.145,-.079),(.168,-.041),(.181,.007),(.178,.049),(.155,.097),(.127,.122),(.077,.148),(.013,.154)]
    b.grid([[[x,y,z]for x in (-.018,.018)]for y,z in top],'stripe',False)
    if not b.lod:
        for d in (-1,1):
            b.tube([(d*.028,y-.002,z)for y,z in top],.0023,'flak',6)
            # Retaining buckles, moulding ribs and narrow seal under glass.
            b.tube([(d*.086,.109,-.096),(d*.101,.094,-.071),
                    (d*.111,.101,-.032),(d*.103,.134,.019),
                    (d*.096,.119,.087),(d*.105,.076,.107),
                    (d*.11,.025,.091)],.006,'armor',9)
            b.box((d*.117,.062,-.069),(.024,.037,.026),'flak',.005)
            b.plug((d*.13,.066,-.071),X,.007,.006,'brass',12)
            b.plug((d*.134,.066,-.071),X,.0035,.004,'black',7)
            b.rod((d*.026,.109,-.154),(d*.03,.111,-.155),.003,'steel',8)
        b.box((.0,.13,-.126),(.069,.009,.024),'flak',.003)
        b.tube([lens(u,.128)+V([.0,.0,-.002])for u in us],.0011,'brass',6)
    if heavy:
        b.box((0,.11,-.157),(.184,.046,.039),'blue',.005)
        for d in (-1,1):
            b.plug((d*.075,.11,-.181),Z,.018,.015,'black')
            b.plug((d*.075,.11,-.19),Z,.014,.005,'beacon')


def boot(b,d):
    # Scuffed leather over a curved toe and the back of the heel.
    n=b.res(24,13,7)
    a=np.arange(n)*tau/n
    c=power(np.cos(a),.73);s=power(np.sin(a),.73)
    def last(rows,dye):
        bands=[]
        for y,z,w,h in rows:
            shape=w*(1-.09*s-.12*np.exp(-((s-.33)*3.1)**2))
            bands.append(np.column_stack([c*shape+np.minimum(s,0)*d*.008,
                  y+.018*np.maximum(0,-s)**5,z+h*s]))
        b.grid(bands,dye,caps=True)
    last([(-.103,-.057,.058,.143),(-.09,-.056,.063,.149),(-.075,-.056,.065,.15)],'sole')
    last([(-.078,-.056,.063,.149),(-.068,-.055,.066,.148),(-.065,-.055,.062,.148)],'leather')
    last([(-.071,-.055,.06,.148),(-.049,-.054,.064,.147),(-.032,-.054,.061,.14),(-.015,-.042,.059,.123),
        (.012,-.013,.057,.091),(.048,.004,.056,.073),(.076,.002,.059,.072),(.103,.004,.067,.078)],'boot')
    if b.lod<2:
        b.box((0,.026,-.077),(.073,.112,.027),'strap',.006)
        for i in range(5):
            h=-.01+i*.017;z=-.114+min(i,3)*.008
            b.rod((-.035,h,z),(.035,h+.012,z),.0035,'leather',6)
            b.rod((.035,h,z),(-.035,h+.012,z),.0035,'olive',6)
        b.plug((0,.094,.005),Y,.077,.036,'strap')
        b.box((d*.066,.094,.005),(.024,.043,.053),'leather',.006)
        b.box((d*.079,.093,.003),(.009,.025,.039),'brass',.003)
        if not b.lod:
            b.tube([(-.062,-.046,-.104),(-.047,-.021,-.131),(-.014,-.011,-.14),
                    (.031,-.018,-.133),(.062,-.046,-.107)],.003,'leather',7)
            for i in range(8):
                z=-.165+i*.032
                b.box((0,-.097+.009*(i==0),z),(.094,.015,.013),'coal')

def gloves(b,d):
    # The left palm cups the forward stock, the right holds the grip.
    if d<0:
        b.ell((-.015,-.012,.013),(.049,.033,.074),'boot',18,7,.72)
        b.ell((.014,-.006,.014),(.03,.028,.066),'black',12,6,.83)
        if b.lod<2:
            for i in range(4):
                z=.028-i*.023
                tip=(.02-i*.005,.072-i*.004,z+.008)
                b.tube([(-.018,-.015,z),(.031,-.01,z-.004),(.048,.014,z),(.047,.046,z),tip],
                       [.014,.014,.013,.011,.01],'leather',8)
                b.plug((.052,.014,z),X,.009,.012,'mask',8)
            b.tube([(-.026,.004,.046),(-.044,.023,.039),(-.051,.053,.012),(-.047,.062,-.017)],
                   [.024,.021,.018,.016],'boot',8)
            b.box((-.056,-.004,.008),(.017,.036,.089),'mask',.009)
        return
    b.ell((0,-.003,.009),(.046,.053,.069),'boot',16,8,.8)
    b.box((d*.04,.005,0),(.018,.064,.083),'mask',.009)
    if b.lod<2:
        for i in range(4):
            y=.032-i*.021
            end=-.11 if i==0 else -.066+i*.004
            b.tube([(.031,y,-.021),(.025,y,-.052),(.008,y+(.014 if i==0 else 0),end),
                    (-.014 if i==0 else -.036,y+.004,end+.017)],.011,'leather',8)
            b.ell((d*.04,y,-.028),(.011,.013,.014),'black',9,5)
        b.tube([(0,.026,.018),(-d*.046,.041,.01),(-d*.052,.013,-.024)],.016,'boot',8)
        b.box((d*.047,.018,.011),(.009,.014,.042),'strap')

def limbs(b,s,d):
    heavy=s['name']=='heavy'
    j=0 if d<0 else 3
    a=s['thigh'];c=s['shin']
    b.at(9+j,flex=a)
    clothes='dress' if heavy else 'sage2'
    sleeve(b,0,0,[(0,.073,.103,0),(.058,.093,.119,-.018),(.104,.086,.102,-.017),(.142,.095,.113,-.019),
        (.174,.083,.101,-.008),(.226,.092,.102,-.014),(a*.65,.084,.093,-.012),
        (a-.105,.093,.096,-.003),(a-.07,.082,.084,.001),(a-.032,.086,.092,-.002),(a,.09,.093,0),
        (a+.051,.091,.089,.009),(a+.089,.073,.081,.017),(a+c*.33,.084,.093,.019),
        (a+c*.47,.081,.086,.013),(a+c*.53,.073,.082,.024),(a+c*.58,.078,.09,.014),
        (a+c*.64,.068,.073,.015),(a+c*.71,.075,.083,.004),(a+c*.81,.066,.07,0)],clothes)
    b.at(9+j)
    if b.lod<2:pouch(b,d*.085,-a*.5,-.009,.068,.174,.144,'sage')
    b.at(16 if d<0 else 17)
    if b.lod<2:b.ell((0,-.009,-.041),(.069,.086,.055),'strap',14,7,.82)
    b.ell((0,-.018,-.073),(.077,.097,.032),'coal',17,9,.79)
    b.ell((0,-.018,-.091),(.066,.083,.029),'flak',18,9,.71)
    if not b.lod:
        for i in(-1,1):
            b.plug((i*.065,-.028,-.095),Z,.008,.012,'brass',10)
            b.box((0,-.026+i*.019,-.119),(.09,.006,.003),'armor')
    if b.lod<2:
        b.box((0,-.066,-.117),(.073,.008,.005),'sage2')
        b.at(10+j,y=-a)
        b.plug((0,-.124,.01),Y,.09,.035,'strap',16)
        b.box((d*.082,-.124,.006),(.016,.039,.037),'brass')
    b.at(11+j);boot(b,d)
    a=s['upper'];c=s['lower'];b.at(3+j,flex=a)
    sleeve(b,0,0,[(-.051,.051,.056,.011),(-.013,.09,.098,.007),(.034,.1,.102,-.002),(.071,.092,.088,-.005),
        (.116,.081,.084,.004),(.146,.09,.084,-.006),(a*.58,.073,.082,-.004),(a-.094,.081,.084,0),
        (a-.056,.072,.076,.011),(a-.021,.063,.071,.016),(a,.068,.073,.019),
        (a+.032,.076,.073,.017),(a+.067,.073,.07,.009),(a+.101,.077,.081,.003),
        (a+c*.49,.067,.069,0),(a+c*.58,.069,.061,0),(a+c*.7,.056,.063,.006),
        (a+c*.77,.063,.068,.004),(a+c*.86,.047,.051,0)],'denim' if heavy else 'sage',20)
    b.at(3+j)
    b.plug((0,-.136,0),Y,.097,.046,'stripe',22)
    b.plug((0,-.153,0),Y,.098,.008,'dress',22)
    if b.lod<2:
        b.box((d*.089,-.077,.002),(.037,.099,.108),'flak',.013)
        b.label((d*.109,-.121,.002),(0,0,d*.085),.085,10 if not heavy else 11)
    if heavy:
        rings=[(-.046,.044,.095,.131),(-.022,.045,.099,.149),(.042,.04,.091,.132),
               (.077,.024,.078,.115),(.091,.018,.051,.097)]
        b.profile([(y,x*d,0,w,t)for y,x,w,t in rings],'armor',20,.68)
        b.profile([(-.051,d*.044,0,.097,.132),(-.044,d*.044,0,.099,.134),
                     (-.029,d*.045,0,.1,.146)],'flak',20,.68)
        b.box((d*.132,.009,0),(.024,.024,.171),'stripe',.005)
        if b.lod<2:
            b.box((d*.112,.037,-.077),(.039,.032,.066),'black',.006)
            b.box((d*.132,.04,-.075),(.007,.009,.051),'beacon',.002)
            for i in(-1,1):
                b.plug((d*.058,.013,.145*i),Z,.013,.016,'steel',13)
                b.plug((d*.058,.013,.151*i),Z,.007,.01,'black',12)
    b.at(4+j,-a)
    b.ell((0,-.023,.043),(.06,.069,.032),'strap',16,8)
    b.ell((0,-.026,.063),(.047,.052,.017),'leather',15,8)
    b.plug((0,-c*.852,0),Y,.061,.071,'boot',18)
    b.plug((0,-c*.773,0),Y,.071,.034,'strap',18)
    b.plug((0,-c*.807,0),Y,.065,.011,'leather',18)
    if b.lod<2:
        b.box((d*.061,-c*.68,0),(.028,.079,.075),'sage2',.009)
        b.box((d*.069,-c*.68,0),(.016,.064,.061),'strap',.006)
        if d<0:
            wrist(b,c)
    if not b.lod:
        # Piped cuffs and cuff closures are rigid on the lower sleeve.
        b.ring((0,-c*.786,0),Y,.066,.0025,'khaki',19)
        b.box((d*.059,-c*.79,0),(.016,.029,.052),'strap',.005)
        b.plug((d*.07,-c*.786,.014),X,.007,.005,'brass',10)
    b.at(5+j);gloves(b,d)

def gun(b,s):
    heavy=s['name']=='heavy'
    b.at(15)
    f=s['forward'];w=1.19 if heavy else 1
    # Lower break-action bridge, forward cooling channel and oil stock.
    b.plug((0,0,.235),Z,.018,.46,'blue')
    b.plug((0,0,.045),Z,.027,.088,'black',18)
    b.plug((0,0,.001),Z,.026,.008,'steel')
    b.plug((0,0,-.004),Z,.018,.007,'coal')
    b.box((0,.011,f-.271),(.082,.107,.319),'blue',.009)
    b.box((0,-.025,f-.439),(.067,.043,.249),'wood',.009)
    b.box((0,-.058,f-.242),(.064,.163,.087),'black',.009)
    b.box((0,-.011,f-.064),(.068,.086,.201),'wood',.016)
    b.box((0,-.04,f+.026),(.073,.139,.032),'rubber',.008)
    b.box((0,-.081,f-.157),(.042,.132,.046),'wood',.008)
    b.box((0,.071,f-.238),(.035,.043,.129),'black')
    b.plug((0,.088,f-.251),Z,.026,.192,'black',18)
    b.plug((0,.088,f-.331),Z,.038,.054,'blue',17)
    b.plug((0,.088,f-.359),Z,.026,.006,'sight',16)
    if b.lod<2:
        b.plug((0,.088,f-.154),Z,.03,.021,'rubber')
        for q in (.193,.284):b.plug((0,.088,f-q),Z,.029,.017,'steel')
        b.plug((0,.116,f-.253),Y,.015,.025,'black',10)
        b.box((0,.031,f-.503),(.043,.061,.195),'blue',.006)
        b.rod((0,.072,f-.589),(0,.028,f-.584),.006,'blue',7)
        b.plug((0,.072,f-.588),Z,.015,.013,'black',10)
        b.plug((0,.072,f-.596),Z,.005,.004,'stripe',9)
        for d in (-1,1):
            b.box((d*.041,.018,f-.248),(.011,.032,.124),'black')
            b.box((d*.046,.008,f-.33),(.009,.01,.042),'stripe')
            if not b.lod:
                for i in range(7):
                    b.box((d*.024,.037,f-.552+i*.018),(.012,.024,.009),'black')
                for i in range(4):b.plug((d*.044,-.026,f-.148-i*.063),X,.005,.007,'steel',8)
                for i in range(3):b.box((d*.034,-.095,f-.266+i*.022),(.004,.08,.007),'blue')
                b.label((d*.047,.006,f-.241),(0,0,d*.091),.024,14)
    if not b.lod:
        # Copper inlays on the original Guard optic and grooved timber.
        b.ring((0,.088,f-.36),Z,.032,.0021,'brass',19)
        b.ring((0,0,.044),Z,.027,.0017,'steel',16)
        for d in (-1,1):
            for i in range(6):
                b.rod((d*.033,-.015,f-.471+i*.017),(d*.033,-.04,f-.46+i*.017),.0014,'leather',5)
            b.plug((d*.036,.087,f-.326),X,.008,.01,'brass',10)
            b.plug((d*.042,.087,f-.326),X,.005,.006,'black',8)
            b.rod((d*.037,.038,f-.383),(d*.037,.038,f-.207),.0025,'steel',6)
            b.box((d*.044,.032,f-.234),(.009,.007,.074),'khaki')
    if heavy:
        b.plug((0,.006,.173),Z,.074,.306,'green',22)
        for q in (.023,.146,.299):b.plug((0,.006,q),Z,.079,.023,'black')
        b.plug((0,.006,.081),Z,.074,.036,'stripe',20)
        b.plug((0,.006,.006),Z,.061,.034,'blue',20)
        b.plug((0,.006,-.013),Z,.049,.008,'coal',18)
        b.plug((0,-.092,f-.286),X,.108,.174,'green',24)
        if b.lod<2:
            for d in (-1,1):
                b.plug((d*.091,-.092,f-.286),X,.089,.014,'blue',16)
                b.plug((d*.1,-.092,f-.286),X,.053,.011,'green',16)
            b.label((0,-.156,f-.389),(.046,0,0),.057,15)

def service(b,s):
    pelvis(b);torso(b,s);face(b,s)
    for d in (-1,1):limbs(b,s,d)
    gun(b,s)
