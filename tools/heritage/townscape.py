"""Close street architecture in metres. Bake once per façade, instance by plot.

Use a 1:1 ground plan with the film houses. Lettering over the counters is
drawn from the district's sign inventory by src/render/frontages.ts at run time.
The outer stonework, shutters and display goods are genuine relief, not decals.
"""
from houses import (pi, eaves, masonry, front, fixed_window, hatch, arch, striped, clock,
                    limestone, iron, chalk, flint, red, honey, cream, lime, brass, tile,
                    ash, lamp, pearl, stone, zinc, pitch, brick, lead, oak, oxblood,
                    verdigris, gold, sky, black, rooms, sea, enamel)

smoked = ('tile',0x6e8588)
slate = ('pitch',0x343b3c)
slip = ('grain',0x263936)
mail = ('grain',0x3f515d)
pine = ('grain',0x3e5449)
tar = ('grain',0x282625)
sand = ('bond',0xe8c384)
cinnamon = ('wash',0xda7e53)
fern = ('wash',0x96a799)
ivory = ('bond',0xfff0cf)
beeswax = ('wash',0xf3b22c)
salt = ('paint',0xeee9d9)
pale = ('granite',0xd6c6a9)
bottle = ('glass',0x536e37)
mahogany = ('grain',0x672c24)
butter = ('paint',0xf3d07a)

def faceplate(s,x,y,z,w,h,m):
    """Raised painted panel, sealed margin and light from the shop below."""
    if s.near:
        s.box(x,y,z-.045,w+.139,h+.129,.18,m)
        for k in (-1,1):
            s.box(x,y+(h+.064)*.5*k,z+.021,w+.219,.064,.175,m,t=1.19)
        s.box(x,y-h*.5-.071,z+.076,w*.73,.028,.052,lamp)
    else:
        front(s,x,y,z+.035,w+.139,h+.12,m)

def light(s,x,y,z):
    if not s.near:
        front(s,x,y,z+.221,.185,.266,lamp)
        return
    s.box(x,y,z+.039,.105,.375,.094,iron)
    s.rod((x,y-.144,z+.021),(x,y-.144,z+.313),.027,iron,5)
    s.rod((x,y-.126,z+.295),(x,y+.129,z+.295),.107,lamp,4,r2=.131)
    s.rod((x,y+.123,z+.295),(x,y+.241,z+.295),.185,slate,6,r2=.04)
    for k in (-1,1):
        s.rod((x+k*.075,y-.122,z+.37),(x+k*.088,y+.134,z+.387),.012,iron,4,caps=False)
    s.rod((x,y-.149,z+.295),(x,y-.108,z+.295),.127,iron,6)

def frame(s,w,d,e,h,plaster,roof=tile,surround=pearl,stacks=2,found=stone):
    masonry(s,w,d,-.76,e,plaster)
    masonry(s,w+.141,d+.136,-.77,.326,found)
    eaves(s,w,d,0,e,h,plaster,roof,zinc,.136,surround)
    if s.near:
        for i in (-1,1):
            s.box(0,e-.207,i*(d*.5+.036),w+.095,.174,.198,surround,bottom=False)
            s.box(0,e-.321,i*(d*.5+.031),w+.058,.045,.147,surround,bottom=False)
            s.box(0,.348,i*(d*.5+.037),w+.129,.067,.153,found,t=1.09)
    for i in range(stacks):
        x=[-.279,.279][i]*w
        z=-.43
        s.box(x,e+h+.09,z,.77,1.881,.733,brick if plaster!=lime else chalk)
        s.box(x,e+h+1.031,z,.946,.184,.907,surround)
        if s.near:
            s.box(x,e+h+1.174,z,.782,.116,.777,surround)
            s.box(x,e+h+1.241,z,.462,.035,.464,black)
            s.box(x,e+h-.095,z,.906,.233,.808,zinc)

def pane(s,x,y,z,w,h,sash=pearl,cell=0,shutters=None):
    if not s.near:
        front(s,x,y,z+.034,w+.147,h+.151,sash)
        front(s,x,y,z+.092,w,h,rooms,cell=cell)
    else:
        fixed_window(s,x,y,z,w,h,sash,cell)
        if shutters:
            for k in (-1,1):
                u=x+k*(w*.75+.073)
                s.box(u,y,z+.049,w*.451,h+.032,.078,shutters)
                s.box(u,y,z+.082,w*.322,h-.132,.015,shutters,t=.68)
                for q in range(9):
                    s.box(u,y+(.411-q*.102)*h,z+.099,w*.327,.048,.036,shutters,t=1.18)

def back(s,w,d,e,rise,upper=1,sash=pearl):
    for k in (-1,1):
        with s.at(k*w/2,0,k*pi/2):
            for i in range(1+upper):
                for j in (-1,1):pane(s,j*d*.244,1.668+i*(e/(1+upper)),.025,.982,1.228,sash,i*4+j+1)
            pane(s,0,e+rise*.307,.029,.828,.851,sash,7)
    with s.at(z=-d/2,yaw=pi):
        n=5 if w>11 else 4
        for i in range(1+upper):
            for j in range(n):
                x=(j-(n-1)*.5)*w/n
                if i==0 and j==1:
                    if s.near:hatch(s,x,.035,1.,2.05,pine,pearl,True)
                    else:front(s,x,1.04,.089,1.141,2.081,pine)
                else:pane(s,x,1.633+i*(e/(1+upper)),.028,.938,1.282,sash,i*n+j+3)

def pediment(s,x,y,z,w,h,m,roof,profile):
    """Stone tympanum with the ridge and two valleys meeting the main roof."""
    b=w*.5
    with s.at(x,z,y=y):
        s.face([(-b,0,0),(b,0,0),(0,h,0)],m)
        if s.near:s.box(0,.018,.022,w+.229,.166,.341,profile)
        for k in (-1,1):
            s.face([(k*b,0,0),(k*b,0,-.196),(0,h,-2.36),(0,h,0)],roof,facing=(0,1,0))
            if s.near:
                s.beam((k*(b+.088),0,.019),(0,h+.062,.019),.293,.169,profile,front=(0,0,1))
                s.beam((k*(b+.151),.103,.016),(0,h+.196,.016),.345,.052,roof,front=(0,0,1))

def tinghus(s):
    """The white court at the end of the square in Rønne, dark tiled roof."""
    w,d,e,rise=15.,7.,6.771,2.627
    frame(s,w,d,e,rise,lime,smoked,chalk,2,lead)
    back(s,w,d,e,rise,1,mail)
    with s.at(z=d*.5):
        s.box(0,3.319,.072,w,.178,.246,ivory)
        s.box(0,e-.156,.059,w+.11,.207,.293,ivory)
        for i in range(-3,4):
            x=i*w/7
            for j in (0,1):
                if not i and not j:continue
                y=1.754+j*3.114
                pane(s,x,y,.048,1.146,1.744,mail,i+3+j*7)
                if s.near:
                    s.box(x,y+.981,.079,1.437,.113,.211,ivory)
                    s.box(x,y-.977,.084,1.471,.118,.254,ivory)
        for k in (-1,1):
            for x in (3.174,w*.5-.212):
                s.box(k*x,e*.502,.053,.374,e-.441,.174,ivory)
                if s.near:
                    for y in (.491,3.13,3.508,e-.413):
                        s.box(k*x,y,.105,.453,.126,.235,chalk)
            light(s,k*1.254,2.229,.045)
            if s.near:
                s.box(k*1.017,1.282,.096,.264,2.39,.242,limestone)
                s.box(k*1.017,2.479,.106,.347,.117,.287,pale)
        # Rønne's arms in low relief, kept legible as a gilt shield at speed.
        if s.near:
            hatch(s,0,.066,1.527,2.443,pine,limestone,True)
            s.box(0,2.621,.103,2.622,.178,.302,pale)
            s.box(0,2.977,.086,1.841,.366,.138,limestone)
            s.label('RETFÆRD OG BORGERVEL',0,2.979,.166,1.672,.16,black)
            s.face([(-.185,2.635,.271),(.185,2.635,.271),(.144,2.409,.271),(0,2.315,.271),(-.144,2.409,.271)],gold)
            for i in range(3):s.box(0,.042+i*.07,.527-i*.124,2.539-i*.148,.091,.423,pale)
        else:front(s,0,1.248,.166,1.722,2.501,pine)
        pediment(s,0,e-.064,.213,6.816,1.951,lime,smoked,chalk)
        if s.near:clock(s,0,e+.637,.229,.512)
        else:s.rod((0,e+.637,.229),(0,e+.637,.299),.512,iron,10)

def torvebank(s):
    """A red three-floor bank with sandstone surrounds and copper roof."""
    w,d,e,rise=15.,7.,9.588,2.065
    frame(s,w,d,e,rise,brick,slate,pale,2,flint)
    back(s,w,d,e,rise,2,pearl)
    with s.at(z=d*.5):
        for j in range(-2,3):
            x=j*w/5
            if s.near:
                with s.at(x,.071,y=.129 if j==0 else .474):
                    arch(s,1.836,2.03 if j==0 else 1.682,.209,.182,pale,mahogany,j==0)
            else:front(s,x,1.718,.108,1.891,2.785,rooms if j else mahogany,cell=j+2)
            for i in range(2):
                y=5.353+2.503*i
                pane(s,x,y,.057,1.492,1.658,pearl,j+2+5*i)
                if s.near:
                    s.box(x,y-.997,.094,1.963,.127,.244,pale)
                    s.box(x,y+.981,.073,1.874,.109,.182,pale)
            if s.near:
                s.box(x,6.581,.046,1.728,.156,.132,brick,t=.61)
                s.box(x,9.127,.041,1.568,.284,.111,brick,t=.74)
        for j in range(6):
            x=(j-2.5)*w*.193
            s.box(x,e*.507,.059,.298,e-.457,.162,brick,t=.894)
            if s.near:s.box(x,e-.532,.1,.414,.173,.198,pale)
        s.box(0,3.721,.157,w+.086,.534,.186,limestone)
        s.box(0,4.049,.13,w+.224,.128,.296,pale)
        if s.near:
            s.label('BORNHOLMS  •  DISKONTOBANK',0,3.723,.263,11.31,.362,slip)
            for k in (-1,1):light(s,k*1.382,2.187,.176)
        s.box(0,e-.186,.121,w+.222,.175,.332,limestone)
        s.box(0,e-.011,.144,w+.337,.237,.389,verdigris)
        for k in (-1,1):
            pediment(s,k*5.981,e+.063,.289,3.336,1.357,brick,verdigris,pale)
            pane(s,k*5.981,e+.511,.282,.502,.521,pearl,13)
