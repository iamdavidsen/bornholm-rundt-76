"""Form a continuous inclined section over each existing bank.

Adapted from the film's production/director/geology.py and quarry.py.  The
dipping coordinate admits overhangs as well as horizontal ledges.  Film-scale
joints, sheltered pockets, iron and turf are baked before simplification.
The race terrain and gravel surface are read-only.
"""
import json
from functools import lru_cache
import numpy as np
from scipy.ndimage import gaussian_filter as blur, gaussian_filter1d, binary_dilation, distance_transform_edt, map_coordinates

R = .46
B = np.sqrt(1 - R*R)


def smooth(a, b, x):
    x = np.clip((x-a)/(b-a), 0., 1.)
    return x*x*(3-2*x)


class Survey:
    def __init__(self, path):
        q = json.loads((path/'profile.json').read_text())
        self.x, self.z, self.pitch, self.cuts = q['x'], q['z'], q['step'], q['cuts']
        self.grid = np.fromfile(path/'bed.raw', '<i2').reshape(q['h'], q['w'], 2)
        self.cover = np.fromfile(path/'cover.raw','u1').reshape(q['h'], q['w'])
        self.wall = np.zeros_like(self.cover)

    def at(self, x, z, k=0):
        """Same diagonal as Island.value, including road junction masks."""
        u, v = (x-self.x)/self.pitch, (z-self.z)/self.pitch
        i, j = u.astype('i'), v.astype('i')
        u, v = u-i, v-j
        q = np.maximum(0, u+v-1)
        g = self.grid[:, :, k]
        return (g[j,i]*(1-u-v+q) + g[j,i+1]*(u-q) + g[j+1,i]*(v-q)
                + g[j+1,i+1]*q) * (1/16 if k else .005)


@lru_cache(None)
def salt():
    return np.random.default_rng(5508).uniform(-1., 1., (512,512)).astype('f')


def rand(i, j, seed):
    return salt()[(i+seed*743)&511, (j+seed*197)&511]


def field(x, y, seed):
    i, j = np.floor(x).astype('i'), np.floor(y).astype('i')
    a, b = smooth(0,1,x-i), smooth(0,1,y-j)
    p = rand(i,j,seed)*(1-a)+rand(i+1,j,seed)*a
    q = rand(i,j+1,seed)*(1-a)+rand(i+1,j+1,seed)*a
    return p+(q-p)*b


def joints(x, seed, width):
    rng = np.random.default_rng(seed)
    t = np.cumsum(rng.lognormal(-.09,.49,6000).clip(.34,2.4))*width
    t = t-t[3000]+.28*width
    i = np.searchsorted(t,x)
    a, b = x-t[i-1], t[i]-x
    return i, np.minimum(a,b), a/(a+b)-.5


def sections(survey, cut, step):
    path = np.asarray(cut['rows']).T
    s = np.linspace(path[0,0],path[0,-1],round(np.ptp(path[0])/step)+1)[:,None]
    x,z,dx,dz,foot,y = [np.interp(s,path[0],p) for p in path[1:]]
    sea = cut['rise'] < 0
    sign = -1 if sea else 1
    end = 42 if sea else 13.4 + 1.19*cut['rise']
    u = np.arange(.64,end,step)[None,:]
    d = np.arange(0.,60 if sea else 38,.16)[None,:]
    h = survey.at(x+dx*d,z+dz*d) - y
    crest = gaussian_filter1d(h[:,68:101].max(axis=1),1.32/step)[:,None]
    # Invert a monotone dipping profile to obtain displacement perpendicular
    # to the bank.  The falling back of a ridge never wraps onto the front.
    dip = np.maximum.accumulate(R*d+sign*B*h,axis=1)
    lift = -sign*B*d + R*h
    base = np.array([np.interp(u.ravel(),a,b) for a,b in zip(dip,lift)])
    ref = blur(base,(.43/step,.35/step))
    return s,u,x,z,dx,dz,foot,y,ref,crest


def fracture(s, z, d, quarry, sea):
    """Three regional joint sets and a younger generation of spalls.

    Tilt and spacing live in metres so two sides of the quarry can expose
    matching fractures without repeating an individual block or texture.
    """
    p = s-.052*d
    swell = field(p/14.,z/11.,17)
    slope = field(p/6.,z/9.,18)
    grain = field(p/.92,z/.79,24)
    chip = field(p/.39,z/.32,21)
    arris = field(p/.197,z/.154,23)
    wave = .24*field(p/2.98,z/4.91,8)+.094*grain+.029*chip
    rake = field(s/22.,0.,114)
    a,da,ta = joints(p-(.088+.249*rake)*z+.16*swell+.23*slope+.85*wave,811,3.67 if quarry else 4.27)
    b,db,tb = joints(s+.11*d+.56*z-.29*swell+.29*slope-.53*wave,331,3.19)
    c,dc,tc = joints(z-.146*s+.041*d+.46*swell+.2*slope+.58*wave,126,1.68 if quarry else 1.39)
    f,df,tf = joints(.67*z+.27*s+.36*slope-.57*wave,768,.974)
    panel = rand(a,0,85)
    severe = smooth(-.58,.42,field(p/9.81,z/5.26,106))
    secondary = smooth(-.26,.61,field(p/7.56,z/5.93,19)-.174*panel)
    sheets = smooth(-.42,.59,.79*field(p/5.1,z/4.93,97)+.23*panel)
    shards = smooth(-.42,.34,field(p/4.9,z/4.1,7)+.23*chip)
    mass = .61*swell+.19*slope+.39*abs(field(p/3.15,z/2.71,1))
    planes = (.25+.75*severe)*(.81*panel+1.09*ta*rand(a,0,44))
    planes += secondary*(.58*rand(b,0,3)+.62*tb*rand(b,0,7))
    planes += sheets*(.26*rand(a,c,32)+.386*tc)
    planes += shards*(.19*rand(b,f,22)+.12*tf)
    A = (.31+.69*severe)*(.75+.17*panel)*(.31*smooth(.41,.037,da)+.69*smooth(.143,0.,da))
    J = (.16+.83*secondary)*(.31*smooth(.34,.021,db)+.69*smooth(.121,0.,db))
    C = (.14+.72*sheets)*(.59*smooth(.18,.026,dc)+.41*smooth(.109,.012,dc))
    F = shards*smooth(.136,.008,df)
    indent = .57*A+.39*J+.27*C+.19*F
    etch = (.14*abs(grain)+.08*chip+.038*arris)*(.67+A+J+C+.84*shards+.52*secondary)
    relief = mass+planes-indent+etch
    lip = .89*panel+.96*swell+.23*grain+.43*(etch-indent+planes)
    pitch = .124+.18*rand(a,0,47)+.087*rake
    oxide = .33+.38*slope+.29*panel+.29*J+.25*rand(b,0,18)
    cavity = .98*A+.72*J+.88*C+.71*F
    tone = .51+.23*panel+.16*rand(a,c,51)*sheets+.14*grain+.21*swell
    cover = .405+.44*field(p/4.79,z/5.18,127)+.17*chip+.22*J+.25*C
    if sea:
        cover += .13
    return relief,lip,pitch,swell,rake,tone,cavity,oxide,cover


def normals_and_shade(pos, side, step):
    """Horizon occlusion across the actual overhanging surface, not a DEM."""
    def norm(a):
        return np.maximum(.00001,np.sqrt((a*a).sum(-1)))
    def unit(a):
        return a/norm(a)[...,None]
    normal = -side*unit(np.cross(*np.gradient(pos,axis=(0,1))))
    normal = unit(blur(normal,(.045/step,.045/step,0)))
    ao = np.zeros_like(pos[...,0])
    for di,dj in [(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)]:
        horizon = np.zeros_like(ao)
        for radius in (2,4,8,15,27):
            offset = np.roll(pos,(di*radius,dj*radius),axis=(0,1))-pos
            length = norm(offset)
            q = (normal*offset).sum(-1)/length
            horizon = np.maximum(horizon,q*smooth(5.5,.87,length))
        ao += .125*horizon
    return normal, ao


def growth(pos, normal, cover, clearance, exposure, s, h, sea, seed):
    """Pin each stem to an exposed vertex. Positive size means grass, negative shrub."""
    rng = np.random.default_rng(5707+seed*722)
    pins = np.zeros_like(cover)
    up = normal[...,1]
    viable = (up>.28)&(clearance>2.91)&(exposure>.11)&(pos[...,1]>1.91)
    score = cover*.49+up*.36+rng.random(cover.shape)*.24
    crown = np.where(viable,h,-40).max(axis=1)
    for band in ('toe','rim','shelf'):
        if sea and band!='rim': continue
        if band=='toe':
            possible = viable&(h<1.38)&(h>-.39)
        elif band=='rim':
            possible = viable&(h>crown[:,None]-1.77)&(up>.39)
        else:
            possible = viable&(h>1.47)&(h<crown[:,None]-1.58)&(up>.43)
        rank = np.where(possible,score,-100)
        spread = 4.3 if band=='rim' else 5.2 if band=='toe' else 9.91
        t = s.min()
        while t<s.max():
            t += rng.uniform(.26,1.74)*spread
            bush = rng.random() < (.75 if band=='rim' else .32)
            for k in range(rng.integers(3,10)):
                i = int(np.searchsorted(s.ravel(),t+rng.uniform(-2.51,2.51)))
                if i<1 or i>=len(s)-1: continue
                j = np.argmax(rank[i])
                if not possible[i,j] or pins[i,j]: continue
                if bush and k<3:
                    pins[i,j] = -rng.uniform(.57,2.21 if band=='rim' else 1.32 if band=='toe' else .91)
                else:
                    pins[i,j] = rng.uniform(.22,.74)
                cover[i,j] = .99
    return pins


def surface(survey, cut, step):
    s,u,x,z,dx,dz,foot,y0,base,crest = sections(survey,cut,step)
    sea = cut['rise']<0
    quarry = cut['quarry']
    side = cut['side']
    sign = -1 if sea else 1
    d = R*u-sign*B*base
    h = sign*B*u+R*base
    at = s if quarry else s-374.
    F,lip,pitch,swell,rake,tone,cavity,oxide,cover = fracture(
        at+(8.3 if side==1 else 0.), y0+sign*.854*u-39.,d,quarry,sea)
    # Intersect the actual surveyed section with a receding face, a ragged
    # scree toe and a gently dipping cap. Edges all return beneath the turf.
    def face(offset,lean):
        return sign*(-offset+(R-B*lean)*u)/(B+R*lean)
    def roof(level,slope):
        return (level-sign*(B-R*slope)*u)/(R+B*slope)
    if sea:
        brink = 5.38+1.24*swell+.62*rake
        cliff = face(brink+1.12,.47+.14*rake)+1.08*F
        roof_pitch = .21+pitch
        cap = roof(-.65+roof_pitch*brink+.57*lip,roof_pitch)
        bank = np.maximum(base+.83+.49*F,np.minimum(cliff,cap))
        v = np.minimum(np.minimum(bank,base+2.55+.58*F),roof(-.39,0))
        margin = smooth(2.6,6.1,u)*smooth(36.,21.,d)*smooth(335.,310.,s)
        cover += .53*smooth(4.7,.64,-h+swell)
    else:
        lean = np.clip(2.59/np.maximum(crest,5.),.18,.384)+.067*rake
        plane = face(foot,lean)+F
        if quarry:
            # One locally interrupted blast terrace below the cap at Vang.
            level = crest*(.54+.12*swell)
            plane -= 1.18*smooth(-.04,.46,h-level)*smooth(-.23,.67,rake+.45)
        apron = face(foot-1.30+.47*swell,1.47+.21*rake)+.32*F
        cap = roof(crest+.69-pitch*12.01+lip,pitch)
        body = np.minimum(cap,np.maximum(plane,apron))
        # Fill thin gaps where the old slope rises through the new face.
        steep = smooth(.19,.68,np.gradient(h,axis=1)/step)
        skin = base+.22+.53*steep+.46*F
        v = np.minimum(np.maximum(body,skin),base+2.88+.67*F)
        # Keep the fracture toes near the fixed off-road obstruction line.
        apron_limit = face(foot-1.64,.0)
        v = np.minimum(v,apron_limit)
        margin = smooth(1.02,2.44,u)*smooth(20.,13.,d+.38*F)
        margin *= smooth(1.19,5.08,crest)
        cover += .42*smooth(9.71,15.2,d)+.29*smooth(3.01,.36,h)
    D = R*u-sign*B*v
    X,Z = x+D*dx,z+D*dz
    terrain = survey.at(X,Z)
    edge = survey.at(X,Z,1)
    high = y0+sign*B*u+R*v
    # A lip in the original ground is occasionally steeper than a vertical
    # section allows. Envelope its exterior before rolling the shell under.
    high = np.maximum(high,terrain+np.maximum(.13,.41+.37*F))
    fade = smooth(0,12,np.minimum(s-s.min(),s.max()-s))
    if cut['transverse']:
        # Keep the new longitudinal face anchored in the far ridge.
        margin *= smooth(1269.,1261.,s)*smooth(1241.,1250.,s)
    margin *= fade*smooth(u.max(),u.max()-2.5,u)*smooth(2.57,3.85,edge)
    Y = terrain+(high-terrain)*margin-1.26*(1-margin)
    exposure = Y-terrain
    pos = np.stack([X,Y,Z],axis=2).astype('f')
    ix,iz = np.rint((X-survey.x)/survey.pitch).astype('i'),np.rint((Z-survey.z)/survey.pitch).astype('i')
    above = exposure > .93
    survey.wall[iz[above],ix[above]] = 1
    normal, ao = normals_and_shade(pos,side,step)
    cover += .21*ao
    cavity += .9*ao+.32*smooth(1.17,.03,exposure)
    pore = np.clip((.89-ao)*1.1,.14,1.)
    tone *= .65+.35*pore
    pins = growth(pos,normal,cover,edge,exposure,s,Y-y0,sea,cut['id'])
    # Patchy soil trapped around the roots. Keep each patch continuous
    # across neighbouring triangles and darken it underneath the plant.
    distance = distance_transform_edt(pins==0)*step
    soil = smooth(1.11,.04,distance)
    cover += (1-cover)*soil
    cavity += .31*soil
    flags = np.stack([tone,cavity,oxide,cover],axis=2).clip(0,1).astype('f')
    live = binary_dilation((exposure>-.06)&(Y>-.42),iterations=max(3,round(.81/step)))
    return pos,normal,flags,pins,live


def mantle(survey, x0, z0, nx, nz, step, seed):
    """The exposed headland behind the cut, including Vang's worked benches.
    Slab strikes cross the road-independent DEM. Keep folds solidly seated
    underneath the fine ledges, and out of level or cultivated ground."""
    n = 96
    x,z = np.meshgrid(x0+np.arange(nx*n+1)*step, z0+np.arange(nz*n+1)*step)
    grid = ((z-survey.z)/survey.pitch,(x-survey.x)/survey.pitch)
    def lookup(a):
        return map_coordinates(a,grid,order=1,mode='nearest')
    h = survey.at(x,z)
    clear = survey.at(x,z,1)
    rock = (survey.cover==5)|(survey.cover==8)
    bare = lookup(blur(rock.astype('f'),.89))
    open_ground = lookup(distance_transform_edt(survey.grid[:,:,1]>4)*survey.pitch)
    formed = lookup(distance_transform_edt(survey.wall==0)*survey.pitch)
    inland = smooth(3.6,12.1,open_ground)
    cliff = smooth(.19,.89,np.hypot(*np.gradient(blur(h,.96/step),step)))
    ledge = smooth(2.2,12.,h)
    # Large joint rakes seen across the saddle from the car. Secondary
    # faults intersect the coast obliquely to form stepped glacial spurs.
    e = x*.682+z*.731
    f = -x*.731+z*.682
    swell = field(e/15.31,f/10.2,332)
    rake = field(e/6.78,f/4.29,317)
    rough = field(e/2.54,f/1.82,309)
    chip = field(e/1.17,f/.97,344)
    a,da,ta = joints(e+.18*h+.78*rake+.19*rough,327,6.79)
    b,db,tb = joints(f-.35*h+.38*swell+.34*rough,426,4.52)
    c,dc,tc = joints(h+.174*f+.64*swell+.26*rough,391,3.75)
    stress = smooth(-.45,.57,field(e/11.73,f/8.11,243))
    secondary = smooth(-.21,.68,field(e/13.36,f/7.19,253))
    joint = (.18+.63*stress)*smooth(.76,.011,da)+.52*smooth(.52,.01,db)*secondary
    joint += .68*smooth(.48,.02,dc)*cliff
    block = rand(a,0,391)
    slab = (.32+.81*stress)*(.79*block+.91*ta*rand(a,0,18))
    slab += secondary*(.58*rand(a,b,13)+.29*tb)
    slab += cliff*(.67*rand(a,c,27)-2.07*tc)
    relief = .87*swell+.68*rake+.31*rough+.17*chip+slab-.8*joint
    apron = smooth(.71,4.8,formed)
    # Exposed shelves taper unevenly into the banks of the gravel ramp.
    # Vary their reach, keeping at least three metres of shoulder clear.
    reach = np.maximum(3.12,3.54+.81*rake+.54*rough+.28*chip)
    erode = np.minimum.reduce([smooth(reach,reach+1.67,clear), smooth(.27,.69,bare),
            smooth(-2.,-.05,h),smooth(0.,13.,np.minimum(x-x.min(),x.max()-x)),
            smooth(0.,17.,np.minimum(z-z.min(),z.max()-z))])
    # The shoulder and the backs of detailed shells have a shallow return.
    # Steep, isolated ridges can carry a broken crown several metres high.
    relief = np.maximum(.25,1.14+.62*cliff+.84*relief)
    rise = (.19+.81*apron)*(.19+.81*inland**1.63)*(.15+.94*cliff+.19*ledge)*relief
    # Ease transitions near the run-up and the transitional headlands.
    backdrop = smooth(9.,19.,open_ground)
    rise += (.69-.42*backdrop)*(blur(rise,.91/step)-rise)
    rise = np.minimum(rise,.43+inland*(1.17+2.96*backdrop))
    verge = smooth(10.,4.7,open_ground)*apron
    rise += verge*(.084+.139*rough+.16*chip+.137*slab-.129*joint)
    Y = h+erode*rise-1.6*(1-erode)
    pos = np.stack([x,Y,z],axis=2).astype('f')
    normal,ao = normals_and_shade(pos,-1,step)
    scar = smooth(.16,.88,lookup(blur((survey.cover==8).astype('f'),1.73)))
    tone = .52+.21*block+.19*rake+.11*rough+.06*chip
    oxide = .42+.21*swell+.26*block+.14*rough
    cavity = .73*joint+.71*ao+.12*smooth(.28,-.04,Y-h)
    growth = .82+.39*field(e/14.,f/9.,387)+.18*rough-.27*cliff-.14*scar
    rng = np.random.default_rng(seed)
    viable = (growth>.61)&(normal[...,1]>.32)&(Y-h>.19)&(formed>1.9)&(Y>1.49)
    sprout = viable&(rng.random(h.shape)<.015)
    size = rng.uniform(.72,2.86,h.shape)
    # Small drifts of fescue run along the rim of the quarry. A few woody
    # plants break the silhouette where wind-blown soil can collect.
    pocket = smooth(-.12,.51,field(e/4.83,f/3.67,135)+.39*rough)
    turf = (verge*pocket>rng.random(h.shape)*2.1)&(normal[...,1]>.41)&(Y-h>.09)&(Y>2)
    pins = np.where(turf,rng.uniform(.24,.81,h.shape),0.)
    pins = np.where(sprout | (turf&(rng.random(h.shape)<.096)), -np.minimum(size,2.86-verge*1.14),pins)
    growth += .44*smooth(1.81,.17,distance_transform_edt(pins==0)*step)
    flags = np.stack([tone,cavity,oxide,growth],axis=2).clip(0,1).astype('f')
    live = binary_dilation((Y-h>-.08)&(Y>-.44),iterations=2)
    return pos,normal,flags,pins,live


def write_tiles(out,pos,normal,flags,pins,live,rows,cols,kind,side):
    data = np.concatenate((pos,normal,flags,pins[...,None]),axis=2).astype('<f4')
    for lo,hi in zip(rows[:-1],rows[1:]):
        for left,right in zip(cols[:-1],cols[1:]):
            region = np.s_[lo:hi+1,left:right+1]
            active = live[region]
            if not active.any(): continue
            ids = np.arange(active.size,dtype='<u4').reshape(active.shape)
            q = ids[:-1,:-1].ravel()
            # Follow the shorter diagonal across offset or chipped panels.
            a = pos[region]
            width = active.shape[1]
            turn = ((a[1:,1:]-a[:-1,:-1])**2).sum(-1)<((a[:-1,1:]-a[1:,:-1])**2).sum(-1)
            quad = np.where(turn.ravel()[:,None],[0,width,width+1,0,width+1,1],[0,width,1,1,width,width+1])
            tri = (q[:,None]+quad).reshape(-1,3)
            tri = tri[active.ravel()[tri].any(axis=1)]
            if side>0: tri = tri[:,::-1]
            np.asarray([*active.shape,tri.size,kind],'<u4').tofile(out)
            chunk = data[region].copy()
            if hi<live.shape[0]-1: chunk[-1,:,-1] = 0
            if right<live.shape[1]-1: chunk[:,-1,-1] = 0
            chunk.tofile(out)
            tri.astype('<u4').tofile(out)


def bake(directory):
    survey = Survey(directory)
    with (directory/'strata.raw').open('wb') as out:
        for cut in survey.cuts:
            sea = cut['rise']<0
            step = .188 if sea else .112
            pos,normal,flags,pins,live = surface(survey,cut,step)
            rows,cols = live.shape
            tiles = np.linspace(0,rows-1,round(rows*step/40)+1).astype(int)
            print('face',cut['id'],'surveyed samples',live.size,'plants',np.count_nonzero(pins),flush=True)
            write_tiles(out,pos,normal,flags,pins,live,tiles,[0,cols-1],int(sea),cut['side'])
        # Wide mantle cells need far fewer draw calls than fine road strips.
        def span(q):
            return np.append(np.arange(0,q,2),q)*96
        for x,z,w,h,seed in [(1100,1310,9,12,71),(1660,870,3,5,217)]:
            pos,normal,flags,pins,live = mantle(survey,x,z,w,h,.625,seed)
            print('headland',x,z,'active area',round(live.sum()*.625**2),'m²; plants',np.count_nonzero(pins),flush=True)
            write_tiles(out,pos,normal,flags,pins,live,span(h),span(w),2,-1)
