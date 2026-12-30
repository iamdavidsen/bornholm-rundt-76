"""Island Guard launch detail. Run python tools/flotilla/watch.py.

The crew share the campaign's clothing swatches, lofting tools, boot lasts
and limb conventions. The flotation coats, headsets and working gloves are
specific to the deck team. No Blender scene or film export is needed.
"""
from pathlib import Path
import sys, gzip, json, struct
from math import sin, cos, pi
import numpy as np
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'tools/front'))
from forge import Bench, paint, V, X, Y, Z
from service import sleeve, pouch, boot, pelvis
from export import shape, pack

rig=shape('rifle',1.805,1.477,.943,.452,.435,.317,.271,.201,0,0,0,0,0)
# A full emission byte marks parts dyed to match the job. The deck
# material interprets this as a colour mask instead of emission.
paint('float','fffdf4',.72,.035,1,1)
paint('duck','dfdacf',.91,.013,1,1)
paint('shellac','fffef6',.345,.128,1,2)
paint('tape','e4e6d9',.35,.27,.078,2)
paint('cover','453e2c',.85,.022,0,1)
paint('zip','292a29',.61,.14,0,3)
paint('suede','806044',.83,.012,0,3)
paint('plate','38444a',.34,.53,0,2)
paint('lens','dd8739',.073,.68,0,12)
paint('rimlight','fff5cc',.23,.7,.13,4)
paint('amber','ffaf38',.34,.19,.72,2)
paint('wand','ff531d',.29,.061,.89,2)
paint('velcro','282b25',.95,.01,0,1)

def helmet(b):
    b.at(2)
    # A flame-resistant hood seals the open lower half of the head shell.
    b.profile([(-.156,0,.001,.076,.082),(-.118,0,-.013,.079,.094),
      (-.087,0,-.029,.087,.108),(-.036,0,-.021,.096,.117),
      (.021,0,-.004,.095,.123),(.076,0,0,.091,.113),(.127,0,.001,.066,.081)],
      'rubber',27,.89,.013)
    # Low-profile cranial with lip, padded nape and two inset crown ribs.
    b.profile([(-.046,0,.016,.105,.116,-.061),(-.03,0,.017,.108,.12,-.061),
       (.027,0,.006,.117,.141,-.043),(.083,0,.006,.114,.139,-.016),
       (.116,0,.009,.099,.12),(.146,0,.01,.068,.094),(.161,0,.011,.036,.049),
       (.164,0,.009,.013,.024)],'shellac',34,.94)
    b.profile([(-.054,0,.016,.108,.119,-.062),(-.049,0,.016,.109,.12,-.062),
       (-.041,0,.015,.11,.121,-.062)],'coal',30,.94)
    b.ell((0,-.064,.099),(.094,.045,.042),'cover',17,7,.76)
    # Continuous bronze polycarbonate shield with a low nose notch.
    def lens(u,v):
        a=u*1.193
        low=-.025+.024*np.exp(-30*u*u)+.014*u*u
        high=.071-.022*u*u
        r=.125+.005*sin(pi*v)
        return V((r*sin(a),low+(high-low)*v,-.01-(r+.017)*cos(a)))
    us=np.linspace(-1,1,b.res(32,16,8));vs=np.linspace(0,1,b.res(10,5,3))
    b.grid([[lens(u,v)for u in us]for v in vs],'lens',False)
    for v in (0.,1.):
        b.tube([lens(u,v)for u in us],.007,'rubber' if v==0 else 'coal',8)
    if b.lod<2:
        for u in (-1,1):b.tube([lens(u,v)for v in vs],.008,'rubber',8)
        b.tube([lens(u,.978)+V((0,0,-.003))for u in us],.0018,'steel',5)
        for side in (-1,1):
            rib=[(side*.026,y,z)for y,z in [(.071,-.135),(.103,-.126),(.132,-.099),
                (.154,-.062),(.164,-.009),(.162,.052),(.146,.104),(.11,.137),(.054,.15)]]
            b.tube(rib,.008,'tape',7)
        b.box((0,.091,-.137),(.076,.03,.01),'zip',.004)
        b.box((0,.09,-.144),(.055,.016,.005),'tape')
        b.box((0,.034,.15),(.114,.042,.012),'rubber',.003)
        b.label((0,.016,.157),(-.096,0,0),.035,15)
        # Cinched neck folds and microphone lead.
        b.tube([(-.086,-.043,-.063),(-.042,-.047,-.125),(0,-.031,-.148),
             (.042,-.047,-.125),(.086,-.043,-.063)],.005,'velcro',7)
        b.tube([(-.142,-.02,-.029),(-.133,-.061,-.076),(-.097,-.071,-.128),
             (-.043,-.068,-.153),(-.004,-.064,-.16)],.0045,'black',8)
        b.ell((.004,-.064,-.161),(.032,.016,.014),'coal',14,8,.73)
    for d in (-1,1):
        # Hearing protection with separate compression pad, cup and hinge.
        b.ell((d*.106,.001,.004),(.039,.086,.063),'coal',18,10,.84)
        b.ell((d*.132,.003,.001),(.028,.073,.054),'plate',18,9,.79)
        if b.lod==2:continue
        b.ell((d*.149,.004,.001),(.014,.055,.038),'shellac',16,8,.76)
        b.tube([(d*.151,-.017,-.052),(d*.161,.023,-.053),(d*.145,.072,-.021),
                (d*.12,.088,.004),(d*.097,.104,.019)],.006,'black',9)
        b.plug((d*.164,.003,.004),X,.025,.009,'black',16)
        b.plug((d*.169,.003,.004),X,.013,.004,'brass',13)
        b.plug((d*.169,.003,.004),X,.006,.007,'coal',10)
        b.rod((d*.104,.091,-.042),(d*.119,.058,-.064),.011,'rubber')
        if not b.lod:
            for k in (-1,1):
                b.plug((d*.147,.021+k*.041,.031),X,.0048,.006,'bolt',8)
            b.tube([(d*.15,.03,.05),(d*.139,.047,.086),(d*.09,.03,.117),
                (d*.05,-.054,.129)],.004,'zip',8)
            b.box((d*.048,.122,-.096),(.017,.018,.028),'tape',.003)
    if not b.lod:
        for i in range(-2,3):
            b.box((.013*i,-.023,.133),(.007,.032,.006),'black',.002)
        b.tube([(0,-.145,-.097),(.017,-.121,-.11),(.011,-.102,-.135),(.004,-.087,-.142)],.0024,'strap',5)

def jacket(b):
    b.at(1)
    # Base wool, raised collar and twin lobes of the flotation vest.
    b.profile([(.042,0,.003,.154,.118),(.116,0,-.001,.171,.122),
        (.166,0,.008,.176,.129),(.268,0,.003,.187,.134),
        (.387,0,-.005,.215,.149),(.468,0,.001,.228,.149),(.536,0,0,.219,.119),
        (.571,0,.001,.139,.108),(.59,0,0,.082,.084)],'duck',28,.81,.053)
    b.profile([(.485,0,0,.124,.121),(.546,0,.004,.116,.109),
        (.609,0,.005,.112,.105),(.622,0,.004,.103,.101)],'velcro',26,.88,.015)
    b.profile([(.531,0,0,.127,.126),(.565,0,0,.126,.118),(.57,0,0,.124,.113)],'float',28,.89)
    b.profile([(.141,0,0,.181,.14),(.19,0,-.009,.187,.151),(.243,0,-.009,.193,.153),
        (.31,0,0,.201,.157),(.416,0,-.007,.205,.157),(.484,0,.005,.21,.145),
        (.518,0,0,.198,.136)],'float',28,.74,.018)
    b.profile([(.158,0,-.007,.194,.151),(.204,0,-.01,.196,.163),
        (.209,0,-.01,.192,.161)],'zip',28,.71)
    b.profile([(.268,0,-.004,.201,.163),(.302,0,-.004,.205,.165)],'tape',27,.73)
    b.profile([(.311,0,-.004,.204,.163),(.32,0,-.004,.204,.164)],'tape',27,.73)
    if b.lod<2:
        b.box((.004,.369,-.168),(.022,.318,.017),'black',.004)
        b.box((.004,.373,-.179),(.006,.305,.008),'steel')
        b.box((.004,.439,-.184),(.017,.042,.009),'brass',.002)
        for side in (-1,1):
            # Collar binding and suspension webbing.
            for j in (0,1):
                x=side*(.139+.019*j)
                b.tube([(x,.152,-.128),(x,.213,-.154),(x,.346,-.151),(x,.456,-.143),
                     (x,.504,-.108),(x,.56,-.071),(x,.577,.027),(x,.54,.097),
                     (x,.466,.131),(x,.348,.142),(x,.21,.139)],.016,'cover' if j==0 else 'velcro',7)
            b.box((side*.145,.368,-.173),(.058,.136,.021),'tape',.004)
            b.box((side*.142,.271,-.171),(.063,.043,.027),'black',.004)
            b.box((side*.142,.271,-.187),(.045,.025,.008),'steel',.003)
            b.box((side*.143,.364,.152),(.05,.178,.017),'tape',.003)
            pouch(b,side*.075,.213,-.16,.093,.092,.043,'cover')
            if not b.lod:
                for k in range(6):
                    b.box((side*.132,.313+k*.021,-.186),(.004,.012,.003),'stitch')
        b.box((0,.393,.164),(.222,.114,.027),'dress',.006)
        b.label((0,.344,.179),(-.186,0,0),.094,10)
        b.box((0,.242,.16),(.236,.057,.027),'cover',.004)
        b.box((0,.249,.177),(.17,.032,.011),'black',.003)
        b.box((.077,.401,-.164),(.1,.067,.017),'dress',.005)
        b.label((.077,.375,-.174),(.078,0,0),.051,9)
        # Weatherproof radio, cable, membrane keys and shoulder mic.
        b.box((-.075,.368,-.186),(.075,.118,.053),'coal',.008)
        b.box((-.075,.388,-.215),(.061,.041,.013),'plate',.005)
        b.plug((-.089,.448,-.183),Y,.009,.062,'black',10)
        b.plug((-.05,.436,-.181),Y,.011,.021,'brass',9)
        b.tube([(-.079,.368,-.21),(-.127,.329,-.211),(-.191,.352,-.173),
             (-.174,.427,-.142),(-.118,.454,-.159)],.004,'zip',8)
        b.box((-.119,.474,-.156),(.057,.071,.032),'plate',.007)
        if not b.lod:
            for k in range(4):b.box((-.12,.458+.008*k,-.174),(.039,.004,.005),'black')
            for i in (-1,0,1):b.plug((-.075+i*.015,.343,-.214),Z,.004,.004,'amber' if i==0 else 'rubber',8)
            b.label((0,.227,.184),(-.134,0,0),.043,15)
    for d in (-1,1):
        b.box((d*.056,.18,-.171),(.063,.057,.023),'rubber',.004)
        b.box((d*.056,.181,-.185),(.041,.032,.013),'plate',.002)

def hand(b,d):
    # Palm plane YZ with thumb forward. The lower-arm basis rotates
    # the whole assembly on a gesture, retaining a natural wrist.
    b.ell((0,-.045,.001),(.031,.063,.052),'suede',18,8,.78)
    b.ell((d*.019,-.041,.001),(.022,.048,.048),'leather',16,8,.84)
    b.box((d*.033,-.054,.001),(.015,.048,.077),'rubber',.007)
    b.plug((0,-.004,0),Y,.051,.041,'leather',19)
    if b.lod==2:
        b.ell((-.012*d,-.113,0),(.029,.053,.041),'suede',12,7,.8)
        return
    for i in range(4):
        z=-.034+i*.022
        y=-.157+(.003,.0,.008,.021)[i]
        inset=-(i*.003+.026)*d
        b.tube([(0,-.074,z),(.004*d,-.09,z),(-.002*d,(y-.103)*.5,z-.002),
            (inset*.53,y+.008,z-.004),(inset,y+.003,z-.006),(inset*1.14,y+.005,z-.005)],
            [.013,.012,.011,.0108,.0103,.0075],'suede',9)
        b.ell((d*.022,-.079,z),(.012,.017,.011),'rubber',9,5,.82)
        if not b.lod:
            b.rod((d*.012,-.093,z),(d*.008,-.108,z),.0042,'leather',6)
    b.tube([(-.009*d,-.014,-.025),(-.023*d,-.037,-.046),
       (-.041*d,-.058,-.053),(-.049*d,-.077,-.054),(-.055*d,-.085,-.05)],
       [.02,.019,.016,.014,.009],'suede',10)
    if not b.lod:
        b.box((d*.041,-.044,.0),(.005,.011,.057),'stitch',.002)
        b.rod((d*.037,-.061,-.032),(d*.037,-.061,.032),.0025,'tape',6)

def limbs(b,d):
    j=0 if d<0 else 3
    a,c=rig['thigh'],rig['shin']
    b.at(9+j,flex=a)
    sleeve(b,0,0,[(0,.072,.089,0),(.063,.086,.099,-.003),(.105,.092,.112,-.013),
      (.16,.092,.104,-.019),(.224,.083,.101,-.016),(.276,.09,.097,-.015),
      (.323,.079,.095,-.014),(.374,.083,.092,-.002),(.403,.078,.084,-.006),
      (a,.086,.089,0),(a+.043,.079,.086,.008),(a+.075,.068,.084,.013),
      (a+.105,.082,.092,.016),(a+.144,.079,.086,.009),(a+.174,.069,.081,.014),
      (a+.207,.073,.082,.012),(a+.232,.076,.084,.006),(a+.254,.067,.079,0),
      (a+.29,.072,.083,.001),(a+.322,.068,.082,.003),(a+.364,.059,.069,.002)],'cover')
    b.at(9+j)
    if b.lod<2:
        pouch(b,d*.085,-a*.5,.014,.063,.144,.123,'cover')
        b.rod((d*.118,-a*.55,-.034),(d*.118,-a*.55,.062),.004,'zip',6)
        b.plug((0,-a*.77,-.009),Y,.092,.032,'leather',18)
    b.at(16 if d<0 else 17)
    b.ell((0,-.006,-.043),(.073,.094,.051),'velcro',14,7,.79)
    b.ell((0,-.012,-.083),(.068,.082,.032),'mask',18,8,.76)
    if not b.lod:
        for i in(-1,1):
            b.plug((i*.057,-.028,-.101),Z,.0068,.012,'brass',10)
            b.box((0,-.017+i*.018,-.114),(.074,.006,.003),'black')
    b.at(10+j,-a)
    b.plug((0,-.267,.006),Y,.081,.039,'velcro',18)
    b.plug((0,-.268,.006),Y,.082,.019,'tape',18)
    b.at(11+j);boot(b,d)
    a,c=rig['upper'],rig['lower']
    b.at(3+j,flex=a)
    sleeve(b,0,0,[(-.054,.047,.054,.003),(-.021,.072,.077,.003),(.014,.085,.098,-.001),
      (.051,.081,.09,.004),(.094,.074,.077,-.002),(.133,.07,.072,-.001),
      (.183,.07,.073,.001),(.228,.069,.076,.009),(.266,.071,.074,.009),(.294,.063,.066,.007),
      (a,.067,.069,0),(a+.045,.069,.07,-.002),(a+.09,.061,.067,-.004),
      (a+.122,.066,.063,-.003),(a+.147,.061,.067,.003),(a+.181,.055,.062,0),
      (a+.219,.054,.059,.001),(a+.247,.048,.052,0),(a+.265,.045,.045,0)],'duck',21)
    b.at(3+j)
    b.plug((0,-.139,0),Y,.088,.035,'tape',19)
    b.plug((0,-.167,0),Y,.087,.009,'tape',19)
    if b.lod<2:
        b.box((d*.078,-.07,0),(.032,.077,.086),'velcro',.01)
        b.label((d*.095,-.101,0),(0,0,d*.074),.06,9 if d<0 else 10)
    b.at(4+j,-a)
    b.ell((0,-.006,.037),(.065,.086,.043),'velcro',16,8,.79)
    b.plug((0,-c*.815,0),Y,.067,.042,'leather',18)
    b.plug((0,-c*.91,0),Y,.062,.025,'rubber',18)
    if b.lod<2:
        b.box((d*.065,-c*.815,0),(.013,.029,.057),'velcro',.005)
        if d<0:
            b.plug((-.066,-c*.67,0),X,.035,.021,'steel',18)
            b.plug((-.079,-c*.67,0),X,.03,.008,'black',18)
            b.box((-.085,-c*.67,.01),(.005,.004,.021),'tape')
            b.box((-.085,-c*.71,-.003),(.005,.019,.003),'tape')
    b.at(5+j);hand(b,d)
    # Signal batons use their own grip frames, independent of the
    # wrist roll. They are stowed in the other crew members' rigs.
    b.at(18 if d<0 else 19)
    b.plug((0,-.013,0),Y,.018,.159,'rubber',12)
    b.plug((0,.062,0),Y,.027,.049,'plate',14)
    b.plug((0,.079,0),Y,.028,.012,'tape',14)
    b.profile([(.086,0,0,.022,.022),(.356,0,0,.021,.021),
        (.372,0,0,.014,.014),(.374,0,0,.005,.005)],'wand',14)
    if b.lod<2:
        b.plug((0,-.074,0),Y,.022,.014,'brass',11)
        b.plug((0,.105,0),Y,.023,.008,'amber',12)
        b.plug((0,.327,0),Y,.022,.009,'amber',12)

def build():
    sizes=[];payload=[]
    for level in range(3):
        b=Bench(level)
        pelvis(b);jacket(b);helmet(b)
        for side in (-1,1):limbs(b,side)
        points,indices=b.finish()
        sizes.append([len(points),indices.size])
        payload.append(pack(points,indices))
    header=json.dumps([[rig,sizes]],separators=(',',':')).encode('ascii')
    raw=b'B76F'+struct.pack('<I',len(header))+header+b''.join(payload)
    data=gzip.compress(raw,compresslevel=9,mtime=0)
    target=root/'public/flotilla/watch.bin.gz'
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_bytes(data)
    print('flight deck',[(v,n//3)for v,n in sizes],len(data),'bytes')

if __name__=='__main__':build()
