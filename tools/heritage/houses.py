"""Original island landmarks, proportioned for the compressed road network."""
from atelier import *

concrete = ('granite',0xb7b09e)
coping = ('granite',0xccc6b5)
ash = ('grain',0x544d46)
smut = ('granite',0x4c4843)
brass = ('metal',0xab8347)
slab = ('bond',0xafa38f)
sea = ('paint',0x1e4952)
enamel = ('paint',0x99271c)

def enamel_board(s,text,w,h,bg=sea,ink=cream):
    """Raised cream surround and punched bolt holes. Face local +Z."""
    s.box(0,0,0,w,h,.064,ink)
    s.box(0,0,.033,w-.052,h-.052,.012,bg,bottom=False)
    if s.near:
        s.label(text,0,0,.044,w-.24,h-.145,ink)
        for side in (-1,1):
            s.rod((side*(w/2-.066),0,.04),(side*(w/2-.066),0,.055),.016,zinc,6)

def vandtaarn(s):
    # Three inclined slip-formed struts meet at a seamark. The cistern is
    # triangular in plan, the timber cladding follows each long roof plane.
    h,apex,r = 13.28,24.76,6.63
    foot=r*apex/(apex-h)
    rng=s.rng
    edge=r*sqrt(3)
    for k in range(3):
        with s.at(yaw=k*tau/3):
            s.wall(0,-foot+.37,.73,1.31,3.8)
            s.box(0,-.24,-foot,1.21,.68,1.58,stone,bottom=False)
            s.box(0,.134,-foot,1.0,.102,1.41,concrete)
            def pillar(t,w,d):
                c=-foot*(1-t/apex)
                return [V((w*u,t,c+d*v)) for u,v in ((-1,1),(1,1),(1,-1),(-1,-1))]
            sections=[.065, .38, 2.92, 5.47, 8.12,10.64,13.01,h+.26,17.1,21.2,apex-.32] if s.near else [.04,h,apex-.27]
            for a,b in zip(sections,sections[1:]):
                def ring(t):
                    taper=min(1.,(apex-t)*.162)
                    return pillar(t,.16+.15*taper,.108+.298*taper)
                low,high=ring(a),ring(b)
                for i in range(4):
                    f=[low[i-1],low[i],high[i],high[i-1]]
                    n=(f[1]-f[0]).cross(f[2]-f[0]).normalized()
                    tint=rng.uniform(.92,1.035)
                    s.face(f,concrete,uv=[(.1,.77),(.1,.22),(.94,.22),(.94,.77)],t=tint)
                    if s.near and a<13:
                        q=n*.006
                        # Casting seams, timber shutter marks and tie holes.
                        if a>.1:
                            s.face([f[0]+q,f[1]+q,f[1].lerp(f[2],.009)+q,f[0].lerp(f[3],.009)+q],stone)
                        if b-a>1.8:
                            for offset in (.205,.785):
                                p=f[0].lerp(f[1],offset)
                                t=f[3].lerp(f[2],offset)
                                s.face([p+q,p.lerp(f[1],.012)+q,t.lerp(f[2],.012)+q,t+q],concrete,t=.62)
                                c=p.lerp(t,.86)
                                s.rod(c,c+n*.009,.019,smut,6,caps=True)
            # Sloping cedar. The UV direction climbs along the boards.
            az,ax=r/2,edge/2
            top=V((0,apex,0))
            left,right=V((-ax,h,az)),V((ax,h,az))
            bottom=V((0,h,-r))
            s.face([left,right,top],ash,[(0,1),(0,0),(1,.5)])
            s.beam(left,right,.24,.31,concrete)
            s.beam(left+V((0,.195,.024)),right+V((0,.195,.024)),.157,.19,pitch)
            if s.near:
                for i in range(49):
                    a,b=i/49,(i+1)/49
                    lo,hi=left.lerp(right,a),left.lerp(right,b)
                    inset=V((0,.031,.072))
                    p=lo+inset; q=hi+inset
                    u,v=p.lerp(top,.974),q.lerp(top,.974)
                    s.face([p,q,v,u],ash,[(0,a),(0,b),(.98,b),(.98,a)],t=rng.uniform(.71,1.3))
                    if i%2==0:
                        s.beam(p,p.lerp(top,.927),.043,.038,pitch,ends=False)
                s.beam(left+V((0,.103,.155)),right+V((0,.103,.155)),.047,.07,zinc)
                s.beam(left+V((0,.51,.02)),right+V((0,.51,.02)),.09,.064,iron)
                # Lower triangular plate with radial formwork ribs and
                # exposed service pipes to the hollow stair newel.
                s.beam((0,h-.23,.56),(0,h-.23,-r+.34),.35,.27,concrete)
                s.rod((0,h-.375,-r+.8),(0,h-.375,-1.05),.073,iron)
            if not k:s.face([left,right,bottom],concrete,facing=(0,-1,0))
    s.rod((0,apex-.4,0),(0,apex+.13,0),.21,zinc,6,.053)
    s.rod((0,apex,0),(0,apex+.53,0),.03,iron,5)
    s.rod((0,-.5,0),(0,.22,0),1.27,stone,18,1.21)
    s.rod((0,.12,0),(0,h+.1,0),.345,concrete,14)
    s.rod((0,h-.38,0),(0,h+.01,0),1.48,stone,16)
    s.wall(0,0,2.52,0,h)
    steps=76
    def helix(i,r,y=0):
        a=tau*i/17.6+.3
        return V((r*sin(a),.18+(h-.21)*i/steps+y,r*cos(a)))
    for i in range(steps):
        if not s.near and i%2:continue
        stride=1 if s.near else 2
        q=[helix(i-.5*stride,.29),helix(i-.5*stride,1.14),
           helix(i+.5*stride,1.14),helix(i+.5*stride,.29)]
        q=[V((v.x,helix(i,1).y,v.z)) for v in q]
        p=[v-V((0,.102*stride,0)) for v in q]
        s.face(q,coping,facing=(0,1,0))
        s.face(p,stone,facing=(0,-1,0))
        for j in (0,1,2):s.face([q[j],p[j],p[j+1],q[j+1]],concrete,facing=q[1] if j==1 else q[-1]-q[0] if j==2 else q[0]-q[-1])
        if i<steps-5:
            s.rod(helix(i,1.099),helix(i,1.099,.986),.018,iron,5,caps=False)
            s.rod(helix(i,1.099,.986),helix(i+stride,1.099,.986),.027,iron,5,caps=False)
            if s.near:
                s.rod(helix(i,1.099,.496),helix(i+1,1.099,.496),.011,zinc,4,caps=False)
    # The pump cabinet and pressure gauges stay beside the rear leg.
    with s.at(-1.06,-foot+.72,pi*.13):
        s.wall(0,0,1.39,.76,1.58)
        s.box(0,.682,0,1.37,1.73,.725,verdigris)
        s.box(0,1.57,0,1.47,.112,.82,iron)
        s.box(0,.718,.371,1.23,1.47,.056,sea)
        if s.near:
            for j in range(6):s.box(-.25,1.28-j*.055,.405,.42,.023,.023,black)
            s.box(.21,.815,.436,.06,.24,.068,zinc)
            s.box(0,.81,.41,.018,1.31,.026,black)
            with s.at(.226,.432,y=1.177):enamel_board(s,'VAND',.5,.23,cream,enamel)
    with s.at(-11.56,-10.34,pi+.227):
        s.wall(0,0,2.5,.14,1.65)
        for x in (-.96,.96):s.box(x,.674,0,.11,1.96,.104,oak)
        with s.at(0,.126,y=1.345):enamel_board(s,'SVANEKE VANDVÆRK',2.52,.514)
    # The pump cabinet and a low beacon punctuate the otherwise open plot.
    s.rod((-.964,1.596,-13.471),(-.964,1.707,-13.471),.083,iron,7)
    s.rod((-.964,1.687,-13.471),(-.964,1.868,-13.471),.095,lamp,9)
    s.rod((-.964,1.857,-13.471),(-.964,1.909,-13.471),.119,iron,9,.087)
    s.furniture('lamp',-13.943,-10.58,.142)
    s.tree(8,-12.941,-10.12,.91)
    s.tree(7,-10.68,-9.74,.61)
    s.tree(7,.25,-foot-.72,.74)

    for i in range(9):s.tree(7+i%3,-12.061+i*1.659,15.63+.529*sin(i*.641),.772+.112*cos(i*2.211))
    for i in range(8):s.tree(8+i%2,27.75+i*.341,4.717-1.784*i+.312*sin(i*.931),.823+.127*cos(i*1.229))
    s.tree(0,29.872,-13.14,.694)
    s.tree(2,-21.649,8.634,.721)
    s.tree(8,-20.56,6.724,1.127)

designs={'vandtaarn':vandtaarn}


def front(s,x,y,z,w,h,m,t=1.,cell=0):
    l,r=x-w/2,x+w/2; b,a=y-h/2,y+h/2
    s.face([(l,b,z),(r,b,z),(r,a,z),(l,a,z)],m,t=t,cell=cell)

def masonry(s,w,d,b,e,m):
    """Cycled quarried faces and vertical mortar value falloff."""
    n=round(w/5) if s.near else round(w/9)
    for j in range(4):
        a,breadth=(w,d) if j%2==0 else (d,w)
        count=max(1,round(a/(5.7 if m[0] in ('fieldstone','nexo') else 9.)))
        with s.at(yaw=j*pi/2):
            for i in range(count):
                x=(i/count-.5)*a
                width=a/count
                # Course UVs are deliberately smaller than the full atlas for plinths.
                rows=max(1,round((e-b)/5))
                for k in range(rows):
                    y=b+k*(e-b)/rows
                    h=(e-b)/rows
                    p=[(x,y,breadth/2),(x+width,y,breadth/2),
                       (x+width,y+h,breadth/2),(x,y+h,breadth/2)]
                    u,v=min(1.,width/5),min(1.,h/4.3)
                    v0=(1.-v)*((k+j)%2)
                    s.face(p,m,[(0,v0+v),(u,v0+v),(u,v0),(0,v0)],
                           tones=[.75,.75,.98,.98] if k==0 else [.98]*4)

def eaves(s,w,d,b,e,rise,m,roof=tile,piping=iron,over=.17,trim=None,seams=0,gables=True):
    """Two rakes meet at a covered ridge. Trim, downpipes and rolled flashings
    share the same profiles on the herring sheds and the bell roof."""
    a,b0=w/2,d/2
    trim=trim or m
    if gables:
        for j in (-1,1):
            s.face([(a*j,e,-b0),(a*j,e,b0),(a*j,e+rise,0)],m,facing=(j,0,0))
    k=rise/b0
    a+=over; b0+=over
    top=e+rise+.075
    y0=e-k*over+.075
    for side in (-1,1):
        z=b0*side
        length=sqrt(z*z+(top-y0)**2)
        n=max(1,round(w/14)); nx=min(1.,w/n/13.7); ny=min(1.,length/8.1)
        if roof[0]=='tile':nx=max(1,round(nx*64))/64;ny=max(1,round(ny*24))/24
        for i in range(n):
            x0,x1=-a+2*a*i/n,-a+2*a*(i+1)/n
            s.face([(x0,y0,z),(x1,y0,z),(x1,top,0),(x0,top,0)],
                   roof,[(0,ny),(nx,ny),(nx,0),(0,0)],facing=(0,1,0))
        s.box(0,y0-.064,z-side*.046,w+2*over,.143,.163,trim)
        if s.near:
            for j in (-1,1):
                s.beam((a*j,y0-.048,z),(a*j,top-.013,0),.161,.171,trim)
            s.rod((-a,y0-.03,z+.044*side),(a,y0-.03,z+.044*side),.068,piping,7)
            if piping:
                x=(a-over-.37)*side; z1=(d*.5+.086)*side
                s.rod((x,y0-.042,z),(x,y0-.39,z1),.064,piping,7,caps=False)
                s.rod((x,y0-.36,z1),(x,.39,z1),.062,piping,7,caps=False)
                s.rod((x,.39,z1),(x,.194,z1+side*.125),.063,piping,7)
                for i in range(1,round((e-b)*.7)):
                    y=b+i*1.35
                    s.rod((x,y,z1),(x,y+.063,z1),.073,iron,7,caps=False)
            if seams:
                count=max(1,round(w/seams))
                for i in range(1,count):
                    x=-a+i*2*a/count
                    s.beam((x,y0+.018,z),(x,top+.018,0),.038,.052,roof,t=1.29,ends=False)
    s.rod((-a-.075,top,0),(a+.075,top,0),.101 if roof==tile else .076,
          ('cap',0xb75732) if roof==tile else zinc,8 if s.near else 5)

def roundwall(s,x,z,r,b,e,m,r2=None,n=36,repeat=5,cap=True,tone=1.):
    """Curved lime nave, apse, roof skirts, or coping. Keep tangents around
    every corner and use more segments in the driver's near field."""
    n=n if s.near else max(10,round(n*.58))
    r2=r if r2 is None else r2
    n=max(repeat,round(n/repeat)*repeat)
    unit=n//repeat
    slope=(r-r2)/(e-b)
    def p(i,y,r):return V((x+sin(i*tau/n)*r,y,z+cos(i*tau/n)*r))
    def normal(i):return V((sin(i*tau/n),slope,cos(i*tau/n))).normalized()
    for i in range(n):
        u=(i%unit)/unit;u1=u+1/unit
        p0,p1=p(i,b,r),p(i+1,b,r)
        p2,p3=p(i+1,e,r2),p(i,e,r2)
        n0,n1=normal(i),normal(i+1)
        s.face([p0,p1,p2,p3],m,[(u,1),(u1,1),(u1,0),(u,0)],
               normals=[n0,n1,n1,n0],tones=[.85,.85,1.,1.],t=tone)
        if cap:s.face([p2,p3,(x,e,z)],m,facing=(0,1,0),t=tone)

def arch(s,width,straight,frame,depth,trim=stone,fill=rooms,door=False,dark=False):
    """Romanesque openings. The voussoirs stand ahead of the reveal, with a
    separate dark intrados, stone stops and a glazed or boarded centre."""
    r=width*.5
    k=straight
    f=frame
    def point(a,r,z):return V((r*cos(a),k+r*sin(a),z))
    base=.019
    n=12 if s.near else 6
    shade=fill if door else black if dark else rooms
    t=.81 if door else 1.
    cell=int(abs(s.m.translation.x*2.7+s.m.translation.z*4.6))%16 if not door else 0
    s.face([(-r,0,base),(r,0,base),*[point(i*pi/n,r,base) for i in range(n+1)]],
           shade,facing=(0,0,1),t=t,cell=cell)
    outer=r+f
    for i in range(n):
        a,b=i*pi/n,(i+1)*pi/n
        p0,p1,p2,p3=point(a,r,depth),point(a,outer,depth),point(b,outer,depth),point(b,r,depth)
        s.face([p0,p1,p2,p3],trim,t=1.11 if i%2 else .91)
        if s.near:
            s.face([point(a,r,base),p0,p3,point(b,r,base)],smut,t=.62)
            s.face([point(a,outer,-.06),point(b,outer,-.056),p2,p1],trim,t=.73)
    for j in (-1,1):
        s.box(j*(r+f*.5),k*.5,depth*.47-.032,f,k,depth+.07,trim)
        if s.near:
            s.box(j*(r+f*.5),k-.025,depth*.56,f+.055,.125,depth+.061,trim)
            s.box(j*(r-.006),k*.5,depth*.53,.018,k,depth*.9,smut)
    s.box(0,.02,depth*.52,width+2*f+.12,.132,depth+.16,trim)
    if not s.near:return
    if door:
        count=max(6,round(width/.136))
        for i in range(1,count):
            x=-r+i*width/count
            h=k+sqrt(max(0.,r*r-x*x))
            s.box(x,h*.5,.035,.013,h,.026,black)
        s.box(0,k*.46,.058,.056,k*.92,.038,iron)
        for j in (-1,1):
            for y in (.22*k,.86*k):
                s.box(j*r*.514,y,.066,r*.944,.082,.043,iron)
                for u in (.33,.79):
                    x=j*r*u
                    s.rod((x,y,.081),(x,y,.108),.022,brass,6)
            s.rod((j*.111,k*.54,.044),(j*.111,k*.54,.149),.049,brass)
    elif not dark:
        s.box(0,(k+r)*.5,.049,.043,k+r,.05,iron)
        for i in range(1,max(2,round(k/.44))+1):
            s.box(0,k*i/max(2,round(k/.44)),.048,width,.037,.04,iron)
        if width>1.3:
            for j in (-1,1):
                s.box(j*r*.55,(k+r*.824)*.5,.046,.038,k+r*.824,.047,zinc)
    else:
        for i in range(6):
            s.box(0,k*(.1+.154*i),.063,width,.058,.121,ash)

def fixed_window(s,x,y,z,w,h,trim=pearl,cell=0,cross=True):
    s.box(x,y,z+.016,w+.146,h+.147,.104,trim,bottom=False)
    front(s,x,y,z+.079,w,h,rooms,cell=cell)
    if s.near:
        s.box(x,y-h/2-.078,z+.076,w+.246,.092,.225,trim)
        if cross:s.box(x,y,z+.102,.063,h,.069,trim)
        for i in ([-.167,.167] if h>1.11 else [0.]):
            s.box(x,y+i*h,z+.092,w,.03,.046,trim)
        if w>1.3:
            for a in (-1,1):s.box(x+a*w*.25,y,z+.087,.034,h,.054,trim)

def hatch(s,x,z,w,h,stain=oxblood,trim=pitch,glazed=False):
    s.box(x,h/2,z+.02,w+.21,h+.186,.145,trim)
    front(s,x,h/2,z+.101,w,h,stain)
    if s.near:
        for j in range(1,9):
            u=x-w/2+j*w/9
            s.box(u,h/2,z+.107,.012,h,.016,stain,t=.375)
        if glazed:fixed_window(s,x,h*.718,z+.101,w*.751,h*.381,trim,2)
        else:
            for y in (h*.215,h*.79):s.box(x,y,z+.133,w,.112,.053,stain,t=1.18)
            s.beam((x-w*.44,h*.235,z+.133),(x+w*.44,h*.77,z+.133),.065,.104,stain,front=(0,0,1))
        s.box(x+w*.356,1.02,z+.156,.048,.193,.085,iron)
        s.rod((x+w*.356,1.02,z+.2),(x+w*.221,1.02,z+.2),.019,brass,6)
    s.box(x,.085,z+.185,w+.316,.162,.42,stone)

def boundary(s,x,z,w,yaw=0,height=.935):
    """Low granite enclosure. Individual coping stones follow the corners."""
    with s.at(x,z,yaw):
        s.wall(0,0,w,.585,height)
        n=max(1,round(w/4.65))
        l=w/n
        for i in range(n):
            s.box(-w/2+l*(i+.5),height*.5-.19,0,l,height+.217,.58,flint,t=.88,ends=i==0 or i==n-1,bottom=False)
        if s.near:
            n=max(1,round(w/1.49))
            for i in range(n):
                y=s.rng.uniform(-.037,.041)
                s.box(-w/2+w/n*(i+.5),height+y-.006,0,w/n-.013,.231+y,.691,
                      stone,t=s.rng.uniform(.91,1.142),bottom=False)
        else:s.box(0,height-.014,0,w,.19,.68,stone,bottom=False)

def gate(s,x,z,w,yaw=0):
    with s.at(x,z,yaw):
        for j in (-1,1):
            u=j*w*.5
            s.wall(u,0,.62,.62,1.62)
            s.box(u,.72,0,.619,1.812,.621,chalk,bottom=False)
            s.box(u,1.645,0,.73,.147,.74,stone)
            s.rod((u,1.721,0),(u,1.921,0),.36,stone,4,.059,smooth=False)
        for i in range(1,15 if s.near else 7):
            u=w*(i/(15 if s.near else 7)-.5)
            h=1.08+abs(u)*.215
            s.rod((u,.09,0),(u,h,0),.022,iron,5,caps=False)
            if s.near:s.rod((u,h-.04,0),(u,h+.108,0),.043,iron,4,.002)
        for y in (.235,.898):s.box(0,y,0,w,.056,.069,iron)
        s.wall(0,0,w,.091,1.365)

def stele(s,x,z,h,index):
    materials=[('granite',0x91877c),('granite',0x665f58),('granite',0xaea494),smut]
    m=materials[index%len(materials)]
    w=h*s.rng.uniform(.52,.92)
    s.box(x,.122,z,w+.14,.237,.341,m,bottom=False)
    s.box(x,h*.5+.1,z,w,h-.18,.192,m,bottom=False)
    if index%7==1:
        s.box(x,h+.173,z,w*.14,h*.47,.103,iron)
        s.box(x,h+.216,z,w*.64,.075,.103,iron)
    elif index%3:s.box(x,h,z,w+.036,.132,.231,m)
    if s.near:
        front(s,x,h*.73,z+.099,w*.47,.032,cream,t=.52)
        front(s,x,h*.62,z+.099,w*.33,.019,cream,t=.44)

def graves(s,x,z,n,step=1.67):
    """Rhythm of clipped borders and headstones. Maintain clear sight of the nave."""
    for side in (-1,1):
        s.box(x+(n-1)*step/2,.132,z+side*.917,step*n,.351,.268,('leaf',0x465428),bottom=False)
    if not s.near:return
    for i in range(n):
        u=x+i*step
        stele(s,u,z-.533,s.rng.uniform(.63,.98),int(s.rng.random()*45))
        s.box(u,.093,z+.112,step*.68,.113,.84,('soil',0x6f5842),bottom=False)
        if i%3:s.tree(7+(i%3),u+.429,z+.277,.278)


def nyker(s):
    # Smallest of the island's circular churches. The choir is on the east
    # axis. Its red-tile porch peels away south-west toward the road.
    slate=('shake',0x5c5b55)
    nave=6.91
    s.wall(0,0,nave*2,0,8.17)
    roundwall(s,0,0,nave+.155,-.34,.545,flint,n=54,repeat=9,cap=False)
    roundwall(s,0,0,nave,.515,8.116,lime,n=54,repeat=6,cap=False)
    roundwall(s,0,0,nave+.069,7.877,8.15,chalk,n=54,repeat=6,cap=False)
    roundwall(s,0,0,nave+.231,8.09,8.295,pitch,n=54,repeat=6,cap=False)
    # Course seams and slight scallop in the skirt of the black oak roof.
    if s.near:
        radius=nave+.34
        cuts=[(8.264,radius),(8.683,6.826),(11.9,4.52),(15.55,1.975),(18.207,.117)]
        for i,((a,r),(b,r2)) in enumerate(zip(cuts,cuts[1:])):
            n=60 if i<3 else 30
            cycles=(4,4,3,2)[i]
            for j in range(n):
                u=(j*cycles/n)%1; v=u+cycles/n
                h0,h1=j*tau/n,(j+1)*tau/n
                p0=(r*sin(h0),a,r*cos(h0)); p1=(r*sin(h1),a,r*cos(h1))
                p2=(r2*sin(h1),b,r2*cos(h1));p3=(r2*sin(h0),b,r2*cos(h0))
                normals=[V((sin(q),.708,cos(q))).normalized() for q in (h0,h1,h1,h0)]
                f=(b-a)/7.73
                s.face([p0,p1,p2,p3],slate,[(u,f),(v,f),(v,0),(u,0)],
                       normals=normals,t=1.026 if not j%5 else .966)
                if i==0:s.beam(p0,p1,.083,.162,pitch,ends=False)
                if j%(5 if n==60 else 5)==0:
                    s.beam(p0,p3,.044,.043,iron,ends=False)
    else:
        roundwall(s,0,0,nave+.34,8.264,18.214,slate,.112,n=44,repeat=4)
    s.rod((0,18.037,0),(0,18.49,0),.222,zinc,8,.052)
    s.rod((0,18.43,0),(0,19.389,0),.034,iron,6)
    s.rod((0,18.72,0),(0,18.88,0),.109,brass,8,.063)
    s.box(-.183,19.096,0,.406,.133,.035,brass)
    s.face([(-.396,18.958,0),(-.08,19.096,0),(-.396,19.235,0)],gold)
    # Cylindrical masonry with small shadowed openings and a later west door.
    for i,angle in enumerate([.118,1.031,2.284,3.141,4.064,4.87]):
        with s.at(yaw=angle):
            with s.at(z=nave+.017,y=1.492):
                arch(s,.91,1.56,.199,.202,chalk)
    for i in range(10):
        if i==2:continue
        with s.at(yaw=(i+.28)*tau/10):
            front(s,0,6.52,nave+.025,.296,.592,black)
            if s.near:
                for a in (-1,1):
                    s.box(.178*a,6.52,nave+.039,.063,.713,.136,lime)
                s.box(0,6.226,nave+.053,.438,.073,.173,lime)
    # The medieval south flank has a small infilled round arch as well as a
    # low red-brown strip of sheltered timber wrapping the nave.
    with s.at(yaw=3.515):
        with s.at(z=nave+.018,y=.2): arch(s,1.46,1.876,.254,.225,stone,oak,True)
        s.box(0,.097,nave+.498,2.215,.216,.74,stone)
    for a0,a1 in ((2.163,3.212),(3.846,4.659)):
        n=8
        for i in range(n):
            def xyz(q):
                a=a0+(a1-a0)*q/n
                return ((nave+.152)*sin(a),4.209,(nave+.152)*cos(a))
            s.beam(xyz(i),xyz(i+1),.207,.351,oxblood,ends=False)
    with s.at(8.415,0):
        s.wall(.16,0,6.72,7.035,5.67)
        masonry(s,6.7,7.07,-.224,5.461,lime)
        masonry(s,6.795,7.16,-.271,.462,flint)
        eaves(s,6.7,7.07,0,5.46,3.48,lime,slate,iron,.18,pitch)
        for a in (-1,1):
            with s.at(1.37,a*3.553,pi if a<0 else 0,y=1.592):
                arch(s,.774,1.352,.166,.183,chalk)
        s.wall(3.62,0,6.484,0,4.425)
        roundwall(s,3.62,0,3.21,-.19,4.412,lime,n=32,repeat=4)
        roundwall(s,3.62,0,3.26,-.28,.422,flint,n=32,repeat=4,cap=False)
        roundwall(s,3.62,0,3.37,4.412,6.343,slate,.07,n=32,repeat=4)
        for a in (.681,1.57,2.461):
            with s.at(3.62,0,a):
                with s.at(z=3.243,y=1.459):arch(s,.494,1.023,.139,.161,chalk)
    with s.at(yaw=-.397):
        with s.at(z=8.852):
            # South porch and iron cross. Roof axis points toward the nave.
            with s.at(yaw=pi/2):
                s.wall(0,0,6.214,5.618,4.15)
                masonry(s,6.21,5.63,-.25,4.082,chalk)
                masonry(s,6.364,5.76,-.22,.317,flint)
                eaves(s,6.21,5.63,0,4.082,2.68,chalk,tile,iron,.179,lime)
            with s.at(z=3.13,y=.219):arch(s,1.56,1.811,.283,.239,lime,oak,True)
            s.box(0,.112,3.629,2.445,.222,.69,stone)
            s.box(0,4.494,3.172,.092,.936,.12,iron)
            s.box(0,4.635,3.172,.643,.091,.119,iron)
            s.box(0,2.985,3.196,.924,.236,.127,stone)
            for a in (-1,1):
                with s.at(a*2.83,.646,a*pi/2,y=1.674):arch(s,.725,1.075,.193,.162,lime)
    # Detached bell tower, timber upper chamber and tall terracotta roof.
    with s.at(-13.111,-16.152):
        s.wall(0,0,6.25,6.12,8.13)
        masonry(s,6.25,6.12,-.33,5.496,lime)
        masonry(s,6.36,6.22,-.21,.647,flint)
        masonry(s,6.49,6.31,5.496,8.314,oak)
        eaves(s,6.57,6.42,5.19,8.274,3.383,chalk,tile,iron,.248,oxblood)
        with s.at(z=3.069,y=.122):arch(s,1.47,2.26,.2,.17,lime,oak,True)
        for j in range(4):
            with s.at(yaw=j*pi/2):
                z=3.165 if j%2==0 else 3.26
                front(s,0,6.92,z+.008,6.318,2.784,chalk)
                for k in range(-4,5):s.box(k*.782,6.915,z+.034,.134,2.884,.147,pitch)
                for y in (5.537,8.203):s.box(0,y,z+.024,6.488,.191,.184,pitch)
                for k in (-1,1):
                    front(s,k*1.15,6.904,z+.113,.596,1.598,black)
                    if s.near:
                        for i in range(6):
                            s.box(k*1.15,6.248+.234*i,z+.124,.594,.133,.121,ash)
                if j%2:
                    for m in (-1,0,1):
                        s.box(m*.871,9.169,z+.067,.114,1.814,.117,pitch)
                        s.beam((m*.871-.33,8.53,z+.061),(m*.871+.33,9.094,z+.061),.096,.088,pitch)
    # South gate and fieldstone enclosure. Compressed northward to leave
    # the wide lay-by between this boundary and the metalled road.
    boundary(s,-12.1,17.4,15.2)
    boundary(s,11.02,17.4,24.76)
    gate(s,-2.931,17.4,3.195)
    boundary(s,-19.81,-2.5,40.31,pi/2)
    boundary(s,23.41,-2.5,40.31,pi/2)
    boundary(s,1.8,-22.537,43.406)
    for j in range(4):
        graves(s,-5.875,-19.93+2.717*j,13)
    for i in range(4):
        graves(s,4.248,8.053+i*2.397,11)
    for k in range(5):graves(s,-17.91,-4.12+k*3.024,4)
    for x,z,index,scale in [(-17.281,12.41,4,.63),(19.93,6.61,4,.47),(19.916,-18.942,5,.754),
                             (-17.72,-9.736,5,.704),(-10.31,10.832,4,.535),
                             (16.71,-18.72,2,.75),(16.21,-14.141,8,.79),(-8.98,14.95,9,.83)]:
        s.tree(index,x,z,scale)
    with s.at(1.31,18.121,y=1.081):
        s.wall(0,0,1.617,.136,1.247,y=-1.081)
        for x in (-.61,.61):s.box(x,-.516,0,.076,1.451,.08,iron)
        with s.at(z=.119):enamel_board(s,'NY KIRKE',1.734,.447)
    s.furniture('lamp',2.898,18.235)
    s.furniture('bench',8.63,18.619)
    s.furniture('lamp',-17.434,18.62)
    s.furniture('mast',21.732,18.61,.67)
    # A low hedge gives the gravel parking bay a road edge.
    for i in range(10):s.tree(7+i%3,-11.24+i*2.16,28.613+.146*cos(i*.761),.713+.107*sin(i*1.232))
    s.tree(7,-3.76,-12.47,.513)
    s.tree(8,3.892,-9.769,.68)
    s.tree(7,11.418,-5.911,.927)
    s.tree(8,15.526,5.723,.648)

designs['nyker']=nyker


tar = ('grain',0x353330)
soot = ('granite',0x53504a)
paper = ('granite',0x565652)
rust = ('metal',0x945b39)

def flue(s,x,z,e,width,depth,top,plume=0):
    """A pair of lime-washed herring kilns. Flared masonry at the eaves,
    soot on the undersides of the crowns, open black flue at the top."""
    with s.at(x,z):
        for j in (-1,1):
            v=depth*.25*j
            with s.at(0,v):
                m=chalk if j>0 else lime
                w=width*.5
                d=depth*.246
                def ring(y,a,b):
                    return [V((u*a,y,k*b)) for u,k in ((-1,1),(1,1),(1,-1),(-1,-1))]
                lower=ring(e-.35,w,d)
                spread=ring(e+.482,w-.046,d-.025)
                narrow=ring(top-1.383,.452,.412)
                throat=ring(top-.108,.45,.409)
                for k in range(4):
                    for a,b,brightness in [(lower,spread,.82),(spread,narrow,1.),(narrow,throat,.933)]:
                        s.face([a[k-1],a[k],b[k],b[k-1]],m,t=brightness,tones=[.92,.92,1.,1.])
                s.box(0,top-.073,0,1.067,.142,1.004,m)
                s.box(0,top+.018,0,.952,.069,.858,soot)
                if s.near:
                    for side in (-1,1):
                        s.box(0,top+.085,side*.387,.914,.121,.113,m)
                        s.box(.399*side,top+.089,0,.114,.122,.739,m)
                    s.box(0,top+.056,0,.69,.021,.661,black)
                    for y in (top-.269,top-1.316):
                        s.box(0,y,0,.944,.041,.866,zinc)
                    if j==1:
                        for i in range(4):
                            y=top-.439-i*.232
                            s.rod((-.493,y,.302),(-.493,y,-.302),.018,iron,5)
                if plume and j==1:s.smoke(0,top+.181,0,plume)

def boards(s,x,y,z,w,h,m):
    """Tarred timber battens, overlapping cut ends and a single sill beam."""
    if not s.near:return
    n=max(1,round(w/.292))
    for j in range(n):
        u=(j+.5)*w/n+x-w/2
        # The battens terminate under openings; stock geometry keeps the
        # front and the narrow return, without hidden caps or back faces.
        front(s,u,y,z+.041,.055,h,m,t=s.rng.uniform(.81,1.42))
        for side in (-1,1):
            a=u+side*.0275
            s.face([(a,y-h/2,z),(a,y-h/2,z+.041),(a,y+h/2,z+.041),(a,y+h/2,z)],
                   m,facing=(side,0,0),t=.76)
    s.box(x,y-h/2+.065,z+.026,w,.13,.11,m,t=.66)

def shed(s,w,d,e,rise,m,roof=paper,strip=tar,slats=False):
    s.wall(0,0,w,d,e+rise*.6)
    masonry(s,w,d,-.27,e,m)
    masonry(s,w+.106,d+.095,-.23,.292,flint)
    eaves(s,w,d,0,e,rise,m,roof,zinc,.166,strip,seams=0 if roof==tile else 1.12)
    if slats:
        for i in range(4):
            with s.at(yaw=i*pi/2):
                a,b=(w,d) if not i%2 else (d,w)
                boards(s,0,(e+.29)*.5,b/2,a,e-.29,m)
    if s.near:
        for i in (-1,1):
            with s.at(i*w/2,0,i*pi/2):
                for v in (-1,1):
                    s.box(v*(d/2-.052),e*.5,.014,.101,e,.163,strip)
                s.box(0,e-.031,.025,d,.157,.15,strip)
                s.box(0,e+rise*.424,.047,.116,rise*.915,.167,strip)

def rack(s,x,z,yaw=0):
    with s.at(x,z,yaw):
        s.wall(0,0,3.8,1.438,1.6)
        for u in (-1.703,1.703):
            for a in (-1,1):
                s.beam((u,-.12,a*.69),(u,1.617,a*.186),.081,.089,oak)
            s.box(u,1.557,0,.116,.113,1.134,oak)
        for k in (-1,0,1):
            v=k*.43
            s.rod((-1.87,1.664,v),(1.87,1.664,v),.036,rust,5)
            if not s.near:continue
            for i in range(22):
                # Hanging herring. Tail, silvery belly and smoked flank.
                if s.rng.random()<.092:continue
                with s.at((i-10.5)*.147,v,s.rng.uniform(.19,1.244)):
                    b=1.664; h=s.rng.uniform(.271,.416)
                    head=(0,b,0);tail=(0,b-h*.826,0)
                    for a in (-1,1):
                        mid=(0,b-h*.46,a*.026)
                        for j in (-1,1):
                            lip=(j*.042,b-h*.386,0)
                            s.face([head,lip,mid],brass,t=1.12 if j>0 else .701,facing=(0,0,a))
                            s.face([mid,lip,tail],zinc if j<0 else brass,facing=(0,0,a))
                    s.face([tail,(-.045,b-h,0),(.045,b-h,0)],brass)

def hasle(s):
    # Three parallel curing yards. Their east ends face the road, and the
    # shared gravel lane runs between the drying sheds and the Baltic.
    with s.at(.53,-22.67,.019):
        with s.at(-6.601,0):
            shed(s,13.3,6.972,2.733,1.63,tar,paper,tar,True)
            for i in (-1,1):
                with s.at(z=i*3.54,yaw=0 if i>0 else pi):
                    hatch(s,-4.759,0,1.633,2.223,ash,tar)
                    fixed_window(s,-1.89,1.474,0,1.052,.851,pearl,6)
                    fixed_window(s,4.76,1.527,0,1.057,.86,pearl,0)
        with s.at(6.676,0):
            shed(s,13.258,7.143,2.857,1.64,chalk,paper,pearl)
            with s.at(6.642,0,pi/2):
                hatch(s,.01,0,1.601,2.246,oxblood,pearl)
                for x in (-2.133,2.156):fixed_window(s,x,1.374,0,1.17,1.052,oxblood,10)
                with s.at(z=.159,y=3.202):enamel_board(s,'SILDERØGERI',2.716,.421,enamel)
            for j in (-1,1):
                with s.at(z=j*3.589,yaw=0 if j>0 else pi):
                    for i,x in enumerate((-5.29,-3.16,1.996,4.35)):
                        fixed_window(s,x,1.511,0,1.183,.835,oxblood,3+i)
                    hatch(s,-.465,0,1.281,2.08,oxblood,tar)
        flue(s,-1.139,0,2.79,4.023,6.994,10.692,.79)
        s.prop('garn',-6.731,4.46,.029,.872)
        s.prop('sildekasser',9.711,4.288,.097,1.03)
        s.prop('jolle',-14.882,.239,1.605,.846)
    # Peter Nielsen-style curing range: western pair and the later eastern
    # addition at the street end, separated by the red tiled workroom.
    with s.at(0,0,.004):
        with s.at(-9.45,0):
            shed(s,9.362,5.651,2.611,1.148,tar,paper,tar,True)
            with s.at(-4.72,0,-pi/2):hatch(s,0,.061,2.48,2.11,tar,ash)
            for j in (-1,1):
                with s.at(z=j*2.886,yaw=0 if j>0 else pi):
                    for u in (-2.926,2.901):hatch(s,u,0,1.783,2.105,oxblood,tar)
                    fixed_window(s,0,1.479,0,2.04,1.084,pearl,3)
        with s.at(.684,0):
            shed(s,10.91,6.232,2.788,1.724,oxblood,tile,tar)
            for j in (-1,1):
                with s.at(z=j*3.137,yaw=0 if j>0 else pi):
                    hatch(s,1.697,0,1.337,2.033,tar,pearl)
                    for i,x in enumerate((-4.196,-2.337,-.414,3.818)):
                        fixed_window(s,x,1.496,0,.943,.826,pearl,6+i)
        with s.at(12.558,0):
            shed(s,12.827,6.391,2.823,1.543,tar,paper,tar,True)
            with s.at(6.49,0,pi/2):
                hatch(s,0,0,1.616,2.209,oxblood,pearl,True)
                for j in (-1,1):fixed_window(s,j*1.996,1.393,0,1.173,1.049,pearl,5)
                with s.at(z=.187,y=2.752):enamel_board(s,'HASLE RØGERI',4.523,.614,enamel)
                s.box(0,3.462,.155,.442,.442,.124,pearl)
                s.rod((0,3.462,.22),(0,3.462,.263),.168,lamp,12)
            for j in (-1,1):
                with s.at(z=j*3.254,yaw=0 if j>0 else pi):
                    hatch(s,1.31,0,1.456,2.164,oxblood,pearl)
                    for i,x in enumerate((-5.05,-2.853,-.834,3.566,5.141)):
                        fixed_window(s,x,1.519,0,1.109,.828,pearl,7+i)
        flue(s,-4.434,0,2.73,3.892,6.198,10.361)
        flue(s,16.854,0,2.835,3.99,6.326,11.233,1.11)
        s.rod((.165,4.121,0),(.165,5.946,0),.161,rust,8,.139)
        s.rod((.165,5.905,0),(.165,6.032,0),.194,iron,8)
        rack(s,4.689,-5.671,.044)
        rack(s,-.346,-5.862,.104)
        s.prop('sildekasser',7.981,-4.898,-.333,.948)
        s.prop('sildekasser',8.55,-6.02,-.26,.793)
        s.prop('garn',-8.006,4.083,.014,.814)
        s.prop('varevogn',13.702,5.314,-1.49,.977)
    with s.at(0,21.881,-.029):
        with s.at(-14.451,-.129,pi/2):
            shed(s,11.824,7.178,2.714,1.624,tar,paper,tar,True)
            with s.at(z=3.64):
                hatch(s,-3.73,0,1.497,2.177,ash,tar)
                for i,u in enumerate((-.942,1.241,3.654)):fixed_window(s,u,1.358,0,1.223,.935,pearl,10+i)
        with s.at(4.09,0):
            shed(s,29.845,7.024,2.916,1.796,lime,paper,tar)
            with s.at(14.989,0,pi/2):
                hatch(s,0,0,1.58,2.292,sea,pearl,True)
                for a in (-1,1):fixed_window(s,a*2.143,1.578,0,1.172,.994,sea,11)
                with s.at(z=.176,y=3.142):enamel_board(s,'RØGEDE SILD',3.832,.564)
            for j in (-1,1):
                with s.at(z=3.528*j,yaw=0 if j>0 else pi):
                    for i,u in enumerate((-13.207,-10.761,-8.178,-3.534,-1.316,1.117,5.884,8.448,10.929,13.247)):
                        fixed_window(s,u,1.527,0,1.161,1.183,sea,(3*i+4)%16)
                    for u in (-5.893,3.46):hatch(s,u,0,1.501,2.219,sea,tar,True)
        flue(s,7.81,0,2.924,4.637,7.018,11.006,.6)
        with s.at(-3.393,5.606,pi/2):
            shed(s,4.133,5.839,2.332,1.35,tar,paper,tar)
            with s.at(-2.086,0,-pi/2):hatch(s,0,0,2.39,2.063,oxblood,tar)
        s.prop('sildekasser',-4.01,-4.157,.041,.946)
        s.prop('lastvogn',-14.331,-7.589,1.523,.959)
        s.prop('sildekasser',14.473,4.439,-.375,1.)
        s.prop('garn',-9.001,4.965,-.12,.668)
    s.furniture('lamp',15.11,-25.529)
    s.furniture('mast',20.827,-4.718,.81)
    s.furniture('lamp',18.382,-4.729)
    s.furniture('bench',16.798,-4.155,pi)
    s.furniture('bench',11.146,-4.151,pi)
    s.furniture('lamp',19.944,25.486)
    s.furniture('bench',4.28,17.503,pi)
    s.furniture('bench',7.5,17.503,pi)
    with s.at(4.09,-18.513):
        firewood(s)
    with s.at(-6.026,17.777,pi):
        firewood(s)
    with s.at(-14.86,3.412):
        firewood(s)
    s.tree(0,-11.81,-29.112,.776)
    s.tree(7,11.526,-29.199,.862)
    s.tree(8,13.01,-28.71,.66)
    s.tree(9,-10.92,-18.132,.834)
    s.tree(8,18.869,25.702,.927)
    s.tree(7,17.55,26.195,.91)
    s.tree(4,-20.264,37.438,.911)
    s.tree(9,-18.151,37.839,.867)
    s.tree(1,-13.21,39.698,.69)
    s.tree(9,-12.07,39.948,.828)
    s.tree(8,-10.628,40.342,.782)
    for i in range(6):
        s.tree(7+i%3,14.31+i*1.132,-29.764+.342*sin(i),.663+.164*cos(i*2.208))
    for i in range(4):s.tree(7+i%3,-16.852,5.994+i*1.114,.827+.153*sin(i*1.713))
    for i in range(5):s.tree(7+i%3,21.874+i*.872,-21.542-.146*i,.746+.142*sin(i*1.713))

designs['hasle']=hasle


limestone=('granite',0xb7af96)
greensand=('granite',0x96917d)
eaves_lead=('granite',0x646665)
smoke=('granite',0x45473f)
honey=('wash',0xf3b24e)
red=('bond',0xb54830)
blue=('grain',0x25505d)

def clock(s,x,y,z,r):
    s.rod((x,y,z),(x,y,z+.08),r,iron,32 if s.near else 14)
    s.rod((x,y,z+.07),(x,y,z+.092),r*.92,brass,24 if s.near else 12)
    s.rod((x,y,z+.089),(x,y,z+.105),r*.845,black,24 if s.near else 12)
    if s.near:
        for i in range(12):
            def tick(t):return (x+t*r*sin(i*pi/6),y+t*r*cos(i*pi/6),z+.11)
            s.beam(tick(.621),tick(.761),.022,.03,gold,front=(0,0,1))
        s.beam((x,y,z+.124),(x+r*.571,y+r*.24,z+.124),.029,.042,gold,front=(0,0,1))
        s.beam((x,y,z+.138),(x-r*.296,y+r*.25,z+.138),.019,.067,gold,front=(0,0,1))
        s.rod((x,y,z+.134),(x,y,z+.181),r*.098,gold,8)

def stepped(s,x,z,e,w,d,h):
    """The west tower has two north-south ridges behind comb-shaped gables."""
    t=6
    half=w/2
    for side in (-1,1):
        for i in range(t):
            width=w-i*(w/(t+.23))
            v=e+h*(i+.5)/t
            s.box(x,v,z+side*d/2,width,h/t+.016,.427,flint,t=1.032)
            if s.near:
                for j in (-1,1):
                    l=w/(2*t)+.101 if i<t-1 else width*.514
                    u=x+(width/2-l/2+.033)*j
                    s.box(u,v+h/(2*t),z+side*d/2,l,.134,.563,limestone)
        with s.at(x,z+side*(d/2+.227),pi if side<0 else 0):
            with s.at(y=e+.27):arch(s,.62,.778,.138,.136,greensand,dark=True)
    for j in (-1,1):
        s.face([(x+j*half,e+.138,z+d/2),(x+j*half,e+.138,z-d/2),
                (x,e+h-.264,z-d/2),(x,e+h-.264,z+d/2)],verdigris,facing=(0,1,0))
        if s.near:
            for i in range(14):
                v=z+d*((i+.5)/14-.5)
                s.beam((x+j*half,e+.17,v),(x,e+h-.238,v),.033,.048,verdigris,t=1.322,ends=False)
    s.rod((x,e+h-.231,z-d/2),(x,e+h-.231,z+d/2),.093,verdigris,6)
    for i in (-1,1):
        s.rod((x,e+h,z+i*d/2),(x,e+h+.772,z+i*d/2),.029,iron,5)
        s.box(x,e+h+.536,z+i*d/2,.346,.044,.049,iron)

def porch_slab(s,w,d,e):
    # Larger cut stones at the corners, changing length on alternate courses.
    if not s.near:return
    count=round(e/.58)
    for a in (-1,1):
        for b in (-1,1):
            for i in range(count):
                x=.641 if i%2 else .375
                z=1.018-x
                s.box(a*(w/2-x/2+.035),(i+.5)*e/count,b*(d/2-z/2+.035),
                      x,e/count-.029,z,greensand,t=s.rng.uniform(.81,1.176),bottom=False)

def striped(s,x,y,z,w,cloth):
    n=2*round(w/.568)+1
    for i in range(n):
        m=cloth if i%2==0 else cream
        u=x-w/2+w*i/n
        q=u+w/n
        s.face([(u,y-.542,z+1.23),(q,y-.542,z+1.23),(q,y,z),(u,y,z)],m)
        if s.near:
            # Stitched scalloped valance.
            p=y-.536
            s.face([(u,p,z+1.23),(u,p-.176,z+1.247),((u+q)/2,p-.232,z+1.245),
                    (q,p-.176,z+1.248),(q,p,z+1.23)],m)
    for j in (-1,1):
        u=x+j*w*.49
        s.rod((u,y-1.11,z),(u,y-.529,z+1.215),.026,iron,6)

def shop(s,w,d,e,wall,trim,title,cloth):
    s.wall(0,0,w,d,e+1.27)
    masonry(s,w,d,-.39,e,wall)
    masonry(s,w+.128,d+.122,-.382,.391,flint)
    eaves(s,w,d,0,e,3.396,wall,tile,zinc,.162,pearl)
    for z in (-d*.5,d*.5):
        with s.at(z=z,yaw=pi if z<0 else 0):
            s.box(0,e-.175,.056,w+.081,.196,.231,pearl)
            s.box(0,3.592,.051,w,.142,.181,pearl)
            for i in range(5):
                x=(i-2)*w/5
                fixed_window(s,x,e-1.459,.034,1.081,1.479,pearl,i*3+1)
                if z<0:fixed_window(s,x,1.531,.028,1.123,1.543,pearl,(5-i)*2)
            for j in (-1,1):s.box(j*(w/2-.224),e*.513,.062,.27,e*.957,.175,pearl)
    with s.at(z=d*.5+.027):
        hatch(s,0,.014,1.253,2.553,trim,pearl,True)
        s.box(0,.086,.173,2.303,.193,.624,stone)
        for j in (-1,1):
            x=j*w*.267
            width=w*.377
            s.box(x,1.454,.088,width,2.068,.174,trim)
            for k in (-1,1):
                u=x+k*width*.242
                front(s,u,1.454,.186,width*.461,1.827,rooms,cell=(j+1)*4+(k+1)+3)
                s.box(u,2.013,.216,width*.467,.055,.036,pearl)
            s.box(x,.381,.13,width+.196,.121,.385,pearl)
            if s.near:
                s.box(x,1.439,.219,.047,1.793,.046,pearl)
            striped(s,x,2.772,.156,width+.124,cloth)
            if s.near:window_display(s,x,width,title,j)
        with s.at(z=.119,y=3.176):enamel_board(s,title,min(7.122,w*.646),.593,trim)
        for j in (-1,1):
            s.box(j*.896,2.119,.174,.164,.331,.174,lamp)
            s.box(j*.896,2.314,.174,.239,.062,.231,iron)
    for j in (-1,1):
        x=j*w*.301
        s.box(x,e+3.611,-.273,.702,2.21,.873,brick)
        s.box(x,e+4.577,-.273,.884,.164,1.069,brick)
        s.box(x,e+4.734,-.273,.731,.131,.932,stone)
    for j in (-1,1):
        with s.at(j*w*.5,0,j*pi/2):
            fixed_window(s,0,e+1.097,.03,.741,1.202,pearl,13)
            for k in (-1,1):
                fixed_window(s,k*1.656,e-1.519,.03,.958,1.471,pearl,8)
                fixed_window(s,k*1.656,1.732,.03,.958,1.401,pearl,1)

def cafe(s,x,z):
    cloth=('cloth',0xe8c59d)
    with s.at(x,z):
        s.wall(0,0,1.918,0,2.462)
        s.rod((0,-.106,0),(0,2.954,0),.044,oak,7)
        s.rod((0,.749,0),(0,.822,0),.719,pearl,12)
        for i in range(10):
            a,b=i*tau/10,(i+1)*tau/10
            p,q=(1.68*sin(a),2.153,1.68*cos(a)),(1.68*sin(b),2.153,1.68*cos(b))
            s.face([p,q,(0,2.887,0)],cloth if i%2 else pearl,facing=(0,1,0))
            if s.near:
                s.beam(p,q,.037,.196,cloth,ends=False)
                s.rod(p,(0,2.887,0),.021,oak,4,caps=False)
        if s.near:
            for j in range(3):
                with s.at(yaw=j*tau/3+.21):
                    s.box(0,.461,.972,.504,.077,.493,oak)
                    s.box(0,.752,1.182,.513,.331,.067,oak)
                    for a in (-1,1):
                        for b in (-1,1):s.box(.208*a,.242,.972+.217*b,.053,.492,.053,iron)

def aakirke(s):
    # The silhouette belongs to Aa Kirke's west block, two combs at each
    # end and both ridges across the nave. The choir runs due east.
    with s.at(-15.377,0):
        w,d=11.762,12.598
        s.wall(0,0,w,d,17.598)
        masonry(s,w,d,-.366,17.624,flint)
        masonry(s,w+.286,d+.296,-.393,.845,flint)
        porch_slab(s,w,d,17.572)
        for y in (.976,10.437,16.765,17.354):
            s.box(0,y,0,w+.235,.181,d+.268,greensand)
        for j in (-1,1):
            stepped(s,2.933*j,0,17.546,5.864,d-.384,4.729)
            with s.at(z=j*(d*.5+.022),yaw=pi if j<0 else 0):
                for i in (-1,1):
                    with s.at(i*2.868,0,y=13.11):
                        with s.at(x=-.65):arch(s,.929,1.787,.177,.198,limestone,dark=True)
                        with s.at(x=.65):arch(s,.929,1.787,.177,.198,limestone,dark=True)
                    with s.at(i*2.832,0,y=8.316):arch(s,.427,1.071,.144,.139,greensand,dark=True)
                    with s.at(i*2.245,0,y=3.241):arch(s,.831,1.617,.173,.162,greensand)
        with s.at(-w*.5-.029,0,-pi/2):
            for i in (-1,0,1):
                with s.at(i*3.393,0,y=13.372):arch(s,1.161,1.646,.217,.216,limestone,dark=True)
            with s.at(y=.263):arch(s,2.287,2.71,.41,.429,limestone,oak,True)
            s.box(0,.121,.645,3.684,.275,1.127,stone)
            for j in (-1,1):
                with s.at(x=j*1.524,y=7.064):arch(s,.61,1.121,.158,.17,limestone,dark=True)
        with s.at(w*.5+.022,0,pi/2):
            for j in (-1,1):
                with s.at(j*3.341,0,y=13.312): arch(s,1.146,1.498,.241,.179,limestone,dark=True)
    with s.at(.161,0):
        w,d=19.369,11.551
        s.wall(0,0,w,d,8.371)
        masonry(s,w,d,-.38,6.724,flint)
        masonry(s,w+.137,d+.139,-.381,.581,flint)
        eaves(s,w,d,0,6.697,5.519,flint,eaves_lead,iron,.149,limestone,.764)
        for j in (-1,1):
            with s.at(z=j*(d*.5+.011),yaw=pi if j<0 else 0):
                for x in (-7.068,-2.262,2.265,7.011):
                    if j>0 and x<0:continue
                    with s.at(x=x,y=1.674):arch(s,1.558,2.597,.283,.264,limestone)
                s.box(0,6.207,.042,w,.236,.191,greensand)
                s.box(0,.682,.044,w,.158,.19,greensand)
    with s.at(13.974,0):
        s.wall(0,0,8.319,9.276,7.441)
        masonry(s,8.35,9.295,-.331,6.542,flint)
        eaves(s,8.35,9.295,0,6.534,3.979,flint,eaves_lead,zinc,.133,limestone,.786)
        for a in (-1,1):
            with s.at(0,a*4.667,pi if a<0 else 0):
                for i in (-1,1):
                    with s.at(x=i*1.889,y=1.862):arch(s,1.219,2.233,.258,.238,limestone)
                s.box(0,.676,0,8.578,.237,.242,greensand)
    with s.at(17.382,0):
        s.wall(0,0,8.475,0,6.171)
        roundwall(s,0,0,4.265,-.352,6.194,flint,n=42,repeat=6)
        roundwall(s,0,0,4.391,.22,.715,greensand,n=42,repeat=6,cap=False)
        roundwall(s,0,0,4.474,5.938,6.172,limestone,n=42,repeat=6,cap=False)
        roundwall(s,0,0,4.381,6.146,8.729,eaves_lead,.216,n=36,repeat=6)
        for yaw in (.533,1.571,2.607):
            with s.at(yaw=yaw):
                with s.at(z=4.273,y=1.902):arch(s,.864,1.684,.24,.214,limestone)
        if s.near:
            for i in range(18):
                with s.at(yaw=i*pi/18):
                    s.beam((0,6.148,4.402),(0,8.736,.214),.047,.042,zinc,ends=False)
    with s.at(-4.113,9.067):
        with s.at(yaw=pi/2):
            s.wall(0,0,6.926,8.677,5.393)
            masonry(s,6.93,8.685,-.363,3.971,flint)
            eaves(s,6.93,8.685,0,3.965,3.529,flint,eaves_lead,zinc,.133,limestone,.63)
        with s.at(z=3.49,y=.283):arch(s,1.97,2.278,.372,.352,limestone,oak,True)
        s.box(0,.12,3.949,3.07,.244,1.104,stone)
        clock(s,0,4.952,3.52,.864)
        s.box(0,7.753,3.515,.088,1.08,.111,iron)
        s.box(0,7.886,3.515,.61,.087,.11,iron)
        for j in (-1,1):
            with s.at(j*4.365,0,j*pi/2,y=1.29):arch(s,.967,1.35,.138,.169,limestone)
    # A quiet garden wall beside the lively commercial square, with high
    # iron gates and two stony banks of headstones. Keep clear of the street.
    boundary(s,-26.48,-4.151,24.126,pi/2,.756)
    boundary(s,-.607,-16.241,52.208,0,.736)
    boundary(s,25.541,-9.244,13.859,pi/2,.811)
    boundary(s,25.541,11.482,18.752,pi/2,.811)
    gate(s,25.541,-.102,4.493,-pi/2)
    boundary(s,-.44,20.785,52.452,0,.687)
    boundary(s,-26.48,14.216,13.523,pi/2,.756)
    graves(s,-20.56,12.105,7,1.54)
    graves(s,-20.56,15.062,7,1.54)
    for k in range(3):graves(s,2.196,9.666+3.128*k,11,1.49)
    for x,z,i,scale in [(-23.115,-11.425,1,.974),(-18.343,10.33,2,.872),(-23.991,16.602,1,.67),
                         (19.338,-11.024,2,.557),(23.535,13.445,0,.91),(22.812,18.785,7,.85),
                         (17.866,18.693,9,.817),(21.426,-11.424,7,.738),
                         (-13.413,-14.53,7,.97),(-14.626,-14.1,8,.787)]:
        s.tree(i,x,z,scale)
    s.furniture('lamp',26.298,3.053)
    s.furniture('lamp',26.29,-3.171)
    s.furniture('bench',26.608,-6.563,pi/2)
    s.furniture('bench',26.351,6.617,pi/2)
    # A shortened Torvet in 1976. No later bronze geese or 2020 boulders.
    # A second lane runs behind the church, making the square a small loop.
    with s.at(41.123,23.384,pi+.035):
        shop(s,14.761,8.446,6.811,honey,blue,'TORVEBAGERIET',('cloth',0xb84625))
        decorative_gable(s,6.811,4.223,honey,blue)
    with s.at(54.857,24.083,pi+.071):
        shop(s,12.367,8.208,6.396,red,sea,'KØBMAND',('cloth',0x186159))
        with s.at(-3.442,4.821):
            provisions(s)
    with s.at(64.112,6.951,-pi/2-.044):
        shop(s,16.128,8.453,6.612,brick,oxblood,'MANUFAKTUR',('cloth',0xeeb641))
    s.prop('inn',64.717,-9.973,-pi/2+.049,.964)
    cafe(s,36.559,15.436)
    cafe(s,41.573,15.154)
    s.tree(0,32.451,13.418,.698)
    s.tree(2,56.503,-12.941,.74)
    s.tree(8,32.103,12.681,.741)
    s.tree(8,32.418,13.116,.921)
    s.tree(7,32.291,14.358,.806)
    s.furniture('lamp',46.223,15.352)
    s.furniture('lamp',58.241,-8.224)
    s.furniture('lamp',58.429,7.67)
    s.furniture('mast',34.284,13.712,.63)
    s.furniture('bench',55.488,-11.839,-pi/2)
    s.prop('varevogn',53.539,15.857,1.61,.932)
    # A pair of clipped beds along the shopfront.
    for i in (-1,1):
        with s.at(57.382,3.341+i*4.882,pi/2):
            s.wall(0,0,2.8,.689,.63)
            s.box(0,.279,0,2.828,.617,.705,pearl)
            s.box(0,.593,0,2.916,.126,.762,sea)
            for j in range(3):s.tree(7+j,j*.886-.881,0,.861)
    # Facades follow the back lane and the west side of Storegade. Keep
    # daylight between the entrances at each end of the market.
    for name,x,z,angle,k in [
      ('bakery',-44.402,-24.647,1.548,.952),('house3',-44.226,-11.28,1.607,.935),
      ('house5',-44.557,4.278,1.613,.947),('house4',-45.24,17.41,1.571,.92),
      ('house2',-34.45,37.22,3.183,.892),('inn',-21.658,37.691,3.126,.942),
      ('house1',-7.547,37.736,3.127,.916),('house2',2.899,38.472,3.192,.95),
      ('house5',14.455,38.113,3.193,.927)]:
        s.prop(name,x,z,angle,k)
    for i,(x,z) in enumerate([(-38.46,10.769),(-34.315,32.625),(-16.121,32.241),
                             (8.786,32.492),(22.262,32.164),(52.717,-18.517),
                             (13.248,-19.279),(3.069,-18.746),(-27.284,-18.451)]):
        s.tree(i%4,x,z,.551+.081*cos(i*2.311))
        s.tree(7+i%3,x-.813,z+.177,.728)
        s.tree(7+(i+1)%3,x+.746,z+.199,.576)
    s.furniture('bench',-31.476,32.615,pi)
    s.furniture('bench',7.243,-17.076,pi)
    s.furniture('lamp',-27.014,-10.623)
    s.furniture('lamp',-13.179,21.648)
    s.furniture('lamp',6.024,21.722)
    s.furniture('lamp',7.193,-19.413)
    s.furniture('mast',-12.216,32.415,.915)
    s.furniture('bollard',53.529,-20.224)
    s.furniture('bollard',51.253,-20.352)
    s.furniture('bollard',48.838,-20.461)
    # Storegade corner nameplate toward the road.
    with s.at(25.611,-16.302,pi,y=1.123):
        s.wall(0,0,2.114,.119,1.305,y=-1.123)
        for x in (-.87,.87):
            s.box(x,-.61,0,.076,1.682,.09,iron)
        with s.at(z=.12):enamel_board(s,'TORVET',2.185,.472)

designs['aakirke']=aakirke


def firewood(s):
    """Split alder stacked beside the curing rooms."""
    s.wall(0,0,2.437,.951,1.306)
    s.box(0,.596,0,2.437,1.181,.836,ash,bottom=False)
    s.box(0,1.287,0,2.565,.095,1.126,tar)
    if not s.near:return
    for j in (-1,1):
        s.box(j*1.216,.622,.434,.084,1.267,.101,oak)
    for i in range(5):
        for j in range(10):
            x=-1.047+.231*j+.061*(i%2)
            y=.197+i*.224
            r=.102+s.rng.random()*.032
            d=.452+.071*s.rng.random()
            p=[(x+r*cos(a*tau/6),y+r*sin(a*tau/6),d) for a in range(6)]
            s.face(p,('grain',0xd7b482),t=.64+s.rng.random()*.361)
    for j in (-1,1):
        s.beam((1.229*j,.062,-.391),(1.229*j,1.274,.4),.072,.061,oak)

def decorative_gable(s,e,d,m,trim):
    """A cross gable above the bakehouse sign with a little casement and finial."""
    with s.at(0,d-.944,pi/2):
        s.box(0,e+.149,0,2.17,1.178,3.719,m)
        eaves(s,2.17,3.719,e-.61,e+.695,1.958,m,tile,zinc,.083,pearl)
    fixed_window(s,0,e+1.013,d+.156,.901,1.152,trim,5)
    s.rod((0,e+2.661,d+.117),(0,e+3.263,d+.117),.036,zinc,6,.019)
    s.rod((0,e+2.819,d+.117),(0,e+2.991,d+.117),.109,gold,6,.073)
    for a in (-1,1):s.box(a*1.741,e+.206,d+.147,.21,.902,.181,pearl)

def window_display(s,x,width,title,side):
    """Small-scale goods on the broad shop sills behind the mullions."""
    with s.at(x,.222):
        s.box(0,.618,0,width*.942,.073,.245,oak)
        for k in (-1,1):
            u=k*width*.237
            w=width*.425
            if title=='MANUFAKTUR':
                palette=[0xcc9037,0xb04025,0xd7c188,0xc0ad9a,0x597671,0x5c513b]
                for i in range(6):
                    a=u+w*(i-2.5)/6
                    h=.636+.248*sin(i*.713+k)
                    s.box(a,.658+h*.5,0,w/6-.017,h,.075,('cloth',palette[(i+k)%6]))
                    front(s,a,.659+h*.786,.043,w/6-.021,.042,cream)
            elif title=='KØBMAND':
                for i in range(6):
                    a=u+w*(i-2.5)/6
                    m=[oxblood,honey,blue,sea][(i+side*k)%4]
                    h=.37 if i%2 else .451
                    s.box(a,.661+h*.5,0,w/6-.033,h,.123,m)
                    front(s,a,.924,.071,w/6-.079,.107,cream)
                    front(s,a,.917,.076,w/6-.152,.022,m)
            else:
                for i in range(6):
                    a=u+w*(i-2.5)/6
                    h=.327+s.rng.random()*.151
                    s.rod((a,.679,0),(a+.081,.642+h,0),.089,('grain',0xc78939),6,.064)
                    for j in range(3):
                        front(s,a+.021+.014*j,.758+j*.061,.081,.094,.018,cream)
            front(s,u,1.821,.015,w,.057,('glass',0x9ca5a0))
        front(s,side*(width*.415),1.109,.032,.346,.334,cream)
        front(s,side*(width*.415),1.125,.042,.201,.068,oxblood)

def provisions(s):
    """The greengrocer's slatted apple boxes."""
    s.wall(0,0,3.217,.934,1.014)
    s.box(0,.35,0,3.187,.654,.894,ash)
    s.box(0,.696,0,3.321,.109,.985,oak)
    if not s.near:return
    for x in (-1.051,0,1.051):
        s.box(x,.841,0,1.013,.191,.829,oak)
        for j in (-1,1):
            for i in (0,1):
                s.box(x,.818+i*.136,j*.409,1.013,.092,.063,('grain',0xc5925a),t=1.097)
        for i in range(6):
            for j in range(3):
                u=x+.154*(i-2.5)
                v=(j-1)*.177
                r=.084+.015*s.rng.random()
                fruit=('leaf',s.rng.choice([0xd7a03a,0xc14922,0x9b3725,0xab9d35]))
                s.rod((u,.933,v),(u,.974+r,v),r,fruit,5,.051)
