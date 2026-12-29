"""Original game street buildings. Blender coordinates, in metres.

Store Torv has high decorated store fronts. Nexø is lower, with balcony
flats and postwar retail, and the little eastern ports retain the yards,
carriage gates and irregular low studio windows. The fascia, displays and
trade signs are part of the one building mesh, including the distant bake.
"""
from math import cos, sin, pi

# Width, depth, eaves, ridge rise. Used by both Blender and the CPU baker.
BLOCKS={
    'apotek':     (12.,6.4,9.47,2.77),
    'boghandel':  (16.2,7.2,6.45,3.05),
    'radio':      (15.,7.,6.18,1.81),
    'vaerksted':  (11.6,6.6,3.98,2.07),
    'keramik':    (11.,6.4,3.47,2.84),
    'fisk':       (12.,6.4,3.52,2.75),
    'stadsgaard': (13.5,7.,6.08,2.96),
    'vognport':   (13.5,7.,3.34,2.67),
    'altan':      (11.,6.4,5.86,1.75),
}
WASHED={'house1','house2','house3','house4','house5','house6','stadsgaard','altan','vognport'}

IVORY='f8f2de'
OAK='70402f'
INK='1f3031'
PINE='225047'
IRON='313535'
GILT='e4b858'
CLAY='aa4829'
SEA='21466b'


def cornice(g,w,z,paint=IVORY):
    for dz,depth,height in ((-.109,.18,.097),(.024,.274,.161),(.127,.361,.057)):
        g.box(0,-depth*.417,z+dz,w+.069,depth,height,paint,'Plaster')


def balcony(g,x,z,w,paint,modern=False):
    with g.at(x,0,z):
        g.box(0,-.496,0,w,1.09,.139,'c0bdb4','Stonework')
        g.box(0,-.503,.076,w+.04,1.12,.043,'777775','Zinc')
        for side in (-1,1):
            xx=side*(w*.5-.064)
            g.box(xx,-.52,1.046,.059,1,.063,IRON,'Iron')
            g.box(xx,-.981,.567,.076,.076,.935,IRON,'Iron')
            g.rod((xx,-.036,-.616),(xx,-.864,-.087),.055,IRON,'Iron',n=5)
        if modern:
            g.box(0,-.984,.521,w-.133,.089,.696,paint)
            for i in range(13):
                g.box((i-6)*(w-.21)/12,-1.035,.52,.034,.027,.668,IVORY)
        else:
            for i in range(1,16):
                g.box((i-8)*(w-.147)/16,-.98,.561,.032,.037,.956,IRON,'Iron')
        for zz in (.187,.88,1.046):
            g.box(0,-.988,zz,w-.043,.06,.053,IRON,'Iron')


def carriage(g,x,width,paint):
    """Closed slatted coach doors, curved masonry lintel and strap hinges."""
    with g.at(x,-.034,0):
        r=width*.5
        g.box(0,-.042,1.206,width+.245,.148,2.522,INK,'Tarred')
        for i in range(14):
            x=(i-6.5)*width/14
            g.box(x,-.109,1.204,width/14-.013,.084,2.401,paint,'Timber')
        g.box(0,-.135,1.215,.063,.109,2.407,INK,'Timber')
        for s in (-1,1):
            for dz in (.371,1.872):
                g.box(s*r*.69,-.169,dz,r*.63,.061,.092,IRON,'Iron')
            g.box(s*(r+.069),-.127,1.161,.161,.161,2.489,IVORY,'Plaster')
            g.box(s*.157,-.165,1.172,.108,.103,.293,GILT,'Zinc')
            g.box(s*(r+.065),-.12,2.361,.243,.257,.117,IVORY,'Plaster')
        arch=[(r*cos(t*pi/16),2.404+.381*sin(t*pi/16)) for t in range(17)]
        g.poly_xz(arch,-.133,.008,'1b353b','Windows')
        for t,(a,b) in enumerate(zip(arch,arch[1:])):
            g.rod((a[0],-.15,a[1]),(b[0],-.15,b[1]),.086,IVORY,'Plaster',n=5)
            if t%2==0:
                g.rod((0,-.159,2.406),(a[0],-.158,a[1]),.022,IVORY,n=4)
        g.box(0,-.158,2.806,.211,.167,.247,IVORY,'Plaster')


def blade(g,x,z,kind,paint):
    """Read from along the road. Double-sided vitreous enamel trade signs."""
    with g.at(x,-.073,z):
        g.box(0,0,.273,.12,.19,.741,IRON,'Iron')
        g.rod((0,0,.532),(0,-1.423,.532),.04,IRON,'Iron',n=6)
        g.rod((0,-.049,.224),(0,-.741,.532),.03,IRON,'Iron',n=6)
        for t in (.551,1.1):
            g.rod((0,-t,.52),(0,-t,.246),.022,IRON,'Iron',n=5)
        with g.at(0,-.818,0,pi/2):
            if kind=='cross':
                for w,h in ((.346,1.083),(1.083,.346)):
                    g.box(0,0,0,w,.14,h,paint)
                    for j in (-1,1):g.box(0,.072*j,0,w-.076,.031,h-.076,'88d4a0','Lantern')
            elif kind=='fish':
                g.round(0,0,0,.449,.088,.205,paint,n=11,m=5)
                g.poly_xz([(.286,0),(.612,-.211),(.612,.211)],-.037,.037,paint)
                for j in (-1,1):
                    g.round(-.218,j*.08,.05,.043,.027,.043,IVORY,n=6,m=4)
                    for t in (-1,0,1):
                        g.rod((t*.088,j*.082,-.123),(.066+t*.088,j*.082,.096),.015,GILT,n=5)
            elif kind=='clock':
                g.rod((0,-.076,0),(0,.076,0),.439,paint,'Iron',n=24)
                for j in (-1,1):
                    g.rod((0,.078*j,0),(0,.097*j,0),.388,IVORY,n=24)
                    for t in range(12):
                        a=pi*t/6
                        g.box(.313*sin(a),.101*j,.313*cos(a),.046,.028,.052,IRON)
                    g.rod((0,.116*j,0),(.131,.116*j,.213),.019,IRON,n=6)
                    g.rod((0,.116*j,0),(-.157,.116*j,.088),.027,IRON,n=6)
            elif kind=='wheel':
                L.ring(g,(0,0,0),.318,.086,IRON,'Tarred',n=19,m=6,axis=(0,1,0))
                g.rod((0,-.056,0),(0,.056,0),.251,GILT,'Zinc',n=12)
                g.rod((0,-.084,0),(0,.084,0),.105,paint,'Iron',n=9)
            else:
                g.box(0,0,0,.949,.168,.629,paint)
                for j in (0,1):
                    with g.at(a=pi*j):
                        g.box(0,-.082,0,.87,.056,.55,IVORY)
                        g.label(kind,0,-.124,0,.758,.371,paint)


def display(g,x,w,paint,trade):
    """Glazed oak or enamel mullions, shelves and stock silhouettes."""
    with g.at(x,-.041,0):
        g.box(0,-.058,1.441,w,.167,2.299,paint,'Timber')
        L.aperture(g,0,-.123,1.505,w-.223,1.939,paint,frame=paint,lights=(2,1))
        g.box(0,-.186,.524,w+.032,.263,.102,paint)
        g.box(0,-.198,.584,w+.036,.272,.052,IVORY)
        for s in (-1,1):
            g.box(s*(w-.142)*.5,-.203,1.536,.151,.239,2.134,paint)
            g.box(s*(w-.147)*.5,-.206,2.571,.213,.27,.11,IVORY)
            g.box(s*(w-.46)*.5,-.224,2.219,.048,.111,.522,paint)
        g.box(0,-.218,2.134,w-.122,.138,.091,paint)
        g.box(0,-.226,2.403,w-.396,.049,.043,'f8dfaf','Lantern')
        for side in (-1,1):
            g.box(side*w*.262,-.197,2.305,.047,.089,.369,paint)
        for i in range(2):
            z=.697+i*.606
            g.box(0,-.232,z,w-.19,.186,.042,OAK,'Timber')
            count={'books':11,'radio':3,'jars':8,'clay':5,'nets':3}[trade]
            for j in range(count):
                xx=(j-(count-1)*.5)*(w-.387)/count
                if trade=='books':
                    c=g.r.choice(('daa54c','497570','9f4432','b49976','456070'))
                    h=g.r.uniform(.299,.436)
                    g.box(xx,-.228,z+h*.5+.021,(w-.521)/count,.093,h,c)
                    g.box(xx,-.279,z+h*.642,.089,.028,.04,IVORY)
                elif trade=='radio':
                    a=(w-.767)/count
                    g.box(xx,-.224,z+.238,a,.116,.451,'905234','Timber')
                    g.box(xx-a*.051,-.288,z+.256,a*.686,.045,.311,'8a999b','Windows')
                    for k in (0,1):
                        g.box(xx+a*.387,-.293,z+.161+k*.174,.086,.084,.085,IVORY)
                elif trade in ('jars','clay'):
                    c=g.r.choice((IVORY,'9a582b','396050','628898') if trade=='clay' else
                                 ('793e27','315850','7a3d24',IVORY))
                    a=.086 if trade=='jars' else .156
                    h=g.r.uniform(.17,.387)
                    g.cyl(xx,-.268,z+.023,z+h,a*.72,c,'Black glaze',n=7,r1=a)
                    g.cyl(xx,-.268,z+h,z+h+.092,a,c,'Black glaze',n=7,r1=.061)
                    if trade=='jars':
                        g.box(xx,-.347,z+h*.618,.116,.047,.089,IVORY)
                        g.cyl(xx,-.268,z+h+.092,z+h+.147,.061,GILT,'Zinc',n=8)
                    else:g.cyl(xx,-.268,z+h+.089,z+h+.137,.071,c,'Black glaze',n=7)
                else:
                    g.box(xx,-.244,z+.143,.749,.162,.245,'9a623e','Timber')
                    g.box(xx,-.278,z+.234,.761,.164,.03,IVORY)
                    g.box(xx,-.337,z+.164,.169,.028,.077,SEA)


def upper(g,w,level,count,modern=False,court=False):
    z=4.731+level*2.995
    for j in range(count):
        x=(j-(count-1)*.5)*(w-.304)/count
        L.aperture(g,x,-.036,z,1.54 if modern else 1.116,1.397 if modern else 1.57,
                   IVORY,frame=INK if modern else IVORY,lights=(2,1) if modern else (2,3),
                   top=not modern,box=court and j in (0,count-1))
        if modern and j%2==0:balcony(g,x,z-.836,2.24,SEA if j==0 else PINE,True)
        if court and j==count//2:
            balcony(g,x,z-.896,2.26,INK)


def pharmacy(g,w):
    for level in range(2):upper(g,w,level,5,court=level==0)
    for z in (3.664,6.312):cornice(g,w,z)
    for s in (-1,1):
        for j in range(13):
            g.box(s*(w*.5-.182),-.058,.621+.674*j,.369,.171,.562,IVORY,'Plaster')
        display(g,3.216*s,3.968,PINE,'jars')
        L.lantern(g,s*1.126,-.118,2.383)
    L.entry(g,0,-.107,w=1.583,h=2.237,finish=PINE,dual=True)
    L.sign(g,0,-.168,3.049,w-.834,.761,'L Ø V E N S    A P O T E K',PINE,'f7dc96')
    blade(g,-5.373,2.943,'cross',PINE)


def books(g,w):
    upper(g,w,0,7)
    cornice(g,w,3.509)
    for s in (-1,1):
        for j in (2.862,6.126):display(g,j*s,2.939,'6c3031','books')
        L.lantern(g,s*1.097,-.061,2.273)
    L.entry(g,0,-.07,w=1.502,h=2.207,finish=OAK,dual=True)
    L.sign(g,0,-.154,2.982,w-.35,.704,'H A V N E N S    B O G H A N D E L','632b2a','f5daa3')
    blade(g,7.685,2.931,'clock','603729')


def radio(g,w):
    upper(g,w,0,5,True)
    for k in (-4.221,-.286,4.969):display(g,k,3.582,INK,'radio')
    L.entry(g,-6.663,-.094,w=1.018,h=2.121,finish='b4402d',step=False)
    L.entry(g,2.332,-.094,w=1.147,h=2.238,finish='83452d',step=False)
    g.box(0,-.502,2.659,w+.033,1.138,.118,'c8c0b4','Stonework')
    g.box(0,-1.004,2.684,w+.041,.156,.174,'b13f28')
    L.sign(g,-1.273,-.194,3.072,11.816,.647,'Ø S T E R S Ø     R A D I O','f0dfc7','b32d22',False)
    blade(g,6.894,3.176,'TV','aa3229')


def workshop(g,w):
    for x in (-3.283,.54):
        g.box(x,-.069,1.399,3.603,.173,2.912,INK,'Tarred')
        for k in range(7):
            c='567c82' if k!=4 else 'bed3cf'
            g.box(x,-.163,.23+.392*k,3.427,.093,.37,c)
        for j in range(5):g.box(x+(j-2)*.667,-.232,1.797,.564,.058,.245,'223336','Windows')
    L.entry(g,3.265,-.123,finish='ba3425',step=False)
    L.aperture(g,4.679,-.12,1.564,1.108,1.286,INK,lights=(2,2))
    L.sign(g,-.118,-.184,3.295,10.328,.71,'A U T O    &    M O T O R','29505a','f4da98')
    blade(g,5.366,2.816,'wheel',CLAY)
    for j in range(3):
        L.ring(g,(-5.091,-.593,.121+j*.236),.268,.111,'332f30','Tarred',n=15,m=6)


def studio(g,w):
    for s in (-1,1):
        g.box(s*(w*.5-.078),-.044,1.679,.144,.158,3.22,OAK,'Tarred')
    g.box(0,-.059,3.216,w,.141,.174,OAK,'Tarred')
    for x in (-3.682,-.041):
        display(g,x,3.302,'754b36','clay')
    L.sign(g,-1.894,-.133,2.878,6.731,.477,'L E R    •    K E R A M I K','71402f','fee1ae')
    for x in (1.734,3.637):
        g.box(x,-.057,1.737,.124,.141,3.116,OAK,'Tarred')
    L.entry(g,2.697,-.093,finish='5f3326',trim=IVORY)
    L.aperture(g,4.532,-.095,1.568,1.116,1.317,IVORY,lights=(2,3))
    L.flowers(g,5.056,-.389,1.56,4)
    blade(g,3.703,2.423,'LER','654632')


def fish(g,w):
    for s in (-1,1):
        display(g,3.343*s,4.041,SEA,'nets')
        L.awning(g,3.343*s,-.297,2.656,4.125,.392,1.059,SEA)
    L.entry(g,0,-.07,w=1.623,h=2.091,finish=SEA,dual=True)
    L.sign(g,0,-.153,2.997,9.237,.548,'F R I S K    F I S K',SEA,IVORY)
    blade(g,-5.669,2.68,'fish',SEA)


def townhouse(g,w):
    cornice(g,w,3.102)
    for j in range(5):
        x=(j-2)*2.504
        if j==1:
            L.entry(g,x,-.063,w=1.43,h=2.261,finish=INK,dual=True)
            L.lantern(g,x+.994,-.082,2.37)
        else:
            L.aperture(g,x,-.028,1.682,1.196,1.589,IVORY,top=True,box=j==4)
        L.aperture(g,x,-.03,4.523,1.196,1.49,IVORY,top=True)
    balcony(g,0,3.637,2.369,INK)
    for side in (-1,1):
        for j in range(10):
            b=.429 if j%2 else .282
            g.box(side*(w*.5-b*.5),-.048,.546+j*.539,b,.136,.508,IVORY,'Plaster')


def gates(g,w):
    L.angle_posts(g,w-.107,3.34,7,'322528')
    carriage(g,-4.819,3.168,PINE)
    for j in (2,3,5,6):
        x=(j-3)*(w-.107)/7
        L.aperture(g,x,-.106,1.62,1.071,1.286,IVORY,lights=(2,3),box=j==6)
    L.entry(g,(w-.107)/7,-.125,finish=PINE)
    L.lantern(g,2.822,-.137,2.194)
    L.flowers(g,-2.962,-.397,1.656,3)


def flats(g,w):
    for j in range(4):
        x=(j-1.5)*2.532
        if j==1:
            L.entry(g,x,-.06,w=1.277,finish=OAK,trim=INK)
            g.box(x,-.482,2.746,2.343,1.012,.116,'c5b194','Stonework')
        else:L.aperture(g,x,-.038,1.726,1.736,1.314,IVORY,frame=INK,lights=(2,1))
        L.aperture(g,x,-.039,4.403,1.734,1.386,IVORY,frame=INK,lights=(2,1))
        if j in (0,2):balcony(g,x,3.571,2.312,'834b37' if j==0 else '64857b',True)


def street_model(name):
    # Import the film's kit only in Blender. The atlas pass imports BLOCKS.
    global L
    import landmarks as L
    front,pigment,trim,bays,stacks,dormers={
        'apotek':     (pharmacy, 'f2eadc',IVORY,5,(-3.3,3.3),()),
        'boghandel':  (books,    'b05a41',IVORY,6,(-4.9,),(-5.,0.,5.)),
        'radio':      (radio,    'dcab66',INK,5,(4.71,),()),
        'vaerksted':  (workshop, 'ebe4cc',INK,4,(3.58,),()),
        'keramik':    (studio,   'efb23f',OAK,5,(1.67,),(-2.39,)),
        'fisk':       (fish,     'f4ede0',IVORY,5,(-3.7,),()),
        'stadsgaard': (townhouse,'f8eed8',IVORY,5,(-3.8,3.8),(-2.53,2.53)),
        'vognport':   (gates,    'e7af45',INK,6,(-2.13,),(1.92,)),
        'altan':      (flats,    'e1b06b',INK,4,(-3.75,),()),
    }[name]
    g=L.Kit(name,674+sum((j+3)*ord(c) for j,c in enumerate(name)))
    w,d,e,r=BLOCKS[name]
    g.box(0,0,-.357,w+.109,d+.119,1.388,'393735',L.K_PLINTH)
    L.pitched(g,w,d,e,r,pigment,L.K_RENDER,base=.295,trim=trim)
    with g.at(0,-d*.5):
        if name in ('apotek','stadsgaard','boghandel','fisk'):cornice(g,w,e-.264)
        front(g,w)
    upper_count=2 if e>8 else 1 if e>5 else 0
    for k in (-1,0,1):
        length=d if k else w
        count=2 if k else bays
        with g.at(k*w*.5,0 if k else d*.5,0,k*pi*.5 if k else pi):
            for j in range(count):
                x=(j-(count-1)*.5)*(length-.284)/count
                for level in range(upper_count+1):
                    if j==1 and k==level==0:
                        L.entry(g,x,-.038,finish=trim)
                    else:
                        L.aperture(g,x,-.024,1.548+2.945*level,1.133,1.298,
                                   IVORY,frame=trim,lights=(2,2))
            if k and r>2.6:L.aperture(g,0,-.027,e+.731,.884,1.149,IVORY,frame=trim)
    for x in stacks:L.stack(g,x,e+r,colour=IVORY,slope=2*r/d)
    for x in dormers:L.dormer(g,x,-d*.5+.68,e+r*.68/(d*.5),IVORY,trim,slope=2*r/d)
    return g.finish()
