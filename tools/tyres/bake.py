"""Rebuild the linear masks in public/fx. Run with NumPy, SciPy and Pillow."""
from fx_sheet import save
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import map_coordinates, gaussian_filter

rng = np.random.default_rng(7633)
n = 128
v, u = (np.indices((n, n)) + .5) / n
x, y = 2*u - 1, 2*v - 1
r = np.hypot(x, y)


def clip(a):
    return np.clip(a, 0, 1)


def noise(freq, *args):
    a = rng.standard_normal((freq,) * len(args))
    return map_coordinates(a, np.array(np.broadcast_arrays(*args)) * freq, mode='grid-wrap')


sheet = Image.new("RGBA", (4*n, 8*n))


def tile(i, shade, alpha):
    rgb = shade if isinstance(shade, tuple) else (shade,) * 3
    data = np.dstack(np.broadcast_arrays(*rgb, alpha))
    sheet.paste(Image.fromarray(np.uint8(255 * clip(data))), ((i % 4)*n, (i // 4)*n))


def plume(i, smoke=False):
    # Integrate a turbulent density volume orthographically. Varying the sun
    # transmittance through it retains little backlit curls even in oblique views.
    z = np.linspace(-.75, .75, 18)[:, None, None]
    wx = x + noise(3, u, v)*(.143 if smoke else .092)
    wy = y + noise(3, u, v)*.092
    if smoke:
        # Stretch a thin rolling density sheet through the volume. The
        # edge curls are distinct from the soft, billowing quarry plume.
        swirl = np.sin(4.5*wy + 1.1*x + noise(3, u, v)*.42)
        wx += .105*swirl + .066*noise(6, u, v)
        wy += .081*np.cos(wx*5.2 + 1.71*swirl) + .038*noise(11, u, v)
    volume = .85 - np.sqrt(wx*wx + wy*wy + z*z)
    a, b = .5 + wx*.5, .5 + wy*.5
    for j, k in enumerate([4, 8, 16, 32, 64]):
        volume += noise(k, a, b, z*.55) * .162 * .64**j
    if smoke:
        pocket = np.exp(-((volume-.26)*7)**2)*.24
        density = clip(volume*1.36 - .14 + pocket)**1.34
    else:
        density = clip(volume * 1.48 - .17)**1.35
    sun = np.exp(-.068 * np.cumsum(density, axis=1))
    optical = density.sum(axis=0)
    lit = (.08 + (density * sun).sum(axis=0)) / (optical + .08)
    alpha = (1 - np.exp(-.185 * optical)) * clip((.98-r)*4.6)**1.55
    satellite = noise(32, a, b)*.063 + noise(64, a, b)*.038
    tile(i, .43 + lit*.53 + satellite, alpha * (1 + satellite))


for i in range(6):
    plume(i)
for i in [6, 7]:
    # Shallow, denser spray thrown directly from the contact patch.
    t = noise(6, u, v)*.28 + noise(16, u, v)*.23 + noise(32, u, v)*.15 + noise(76, u, v)*.13
    tile(i, .89 + t*.14, clip(.94-r+t*.46) * clip((1-r)*3.25))
for i in [8, 9, 10]:
    # Turbulent flame tongues. Local U runs from the pipe mouth to the tip.
    warp = noise(4, u, v)*.095 + noise(10, u, v)*.062
    breakup = warp + noise(24, u, v)*.047 + noise(54, u, v)*.033
    core = np.abs(y + warp*u*1.7)
    width = .30 + .46*np.sin(np.pi * u**.83)
    heat = clip(1.09 - u**1.5 - core / width + breakup*(.63+u))
    envelope = clip((1-np.abs(y))*6)*clip((.945-u)*9)*clip(u*27)
    blue = clip((.22-u)*6)*heat
    tile(i, (1-.7*blue, .047+.95*heat**2, .009+.45*heat**4+blue),
         envelope * (clip(heat*2.35) + .17*np.exp(-y*y*4-u*2)))
tile(11, 1, np.exp(-5.4*r*r) * clip(6*(1-r)))
streak = np.exp(-(y/(.11+.30*u))**2)*u**1.37
tip = np.exp(-((u-.83)/.066)**2-(y/.55)**2)
tile(12, (1, .10+.90*u, .04+.96*tip), (streak+tip*.61)*clip((.96-u)*11))

for i, shape in [(13, [(11,63),(35,21),(76,17),(119,76),(77,104),(26,88)]),
                 (14, [(9,83),(35,32),(74,20),(116,31),(117,67),(68,95),(20,95)])]:
    rock = Image.new("L", (n, n))
    ImageDraw.Draw(rock).polygon(shape, 255)
    light = np.where(v+.24*u > .62, .32, .78) + noise(7, u, v)*.13
    tile(i, light, gaussian_filter(np.asarray(rock)/255., 1.45))
heat = clip(1-r+noise(7,u,v)*.078+noise(16,u,v)*.048)
tile(15, (1, .11+.84*heat**1.8, .024+.64*heat**3), clip(1.84*heat)*clip((1-r)*4.6))
# A torn blade or ear, tumbling in the turbulent air behind the car.
for i in range(16, 20):
    curve = y - rng.uniform(-.27, .32)*(x*x-.47)
    blade = (.08 + .14*u) * (1.-.83*np.abs(x)**3)
    coverage = clip((blade-np.abs(curve))*49)*clip((.94-np.abs(x))*17)
    rib = .22*np.exp(-(curve/.031)**2) + .27*(curve>0)
    if i == 19:
        curve -= .026
        for sign in (-1, 1):
            spike = np.abs(np.sin(20*x - 12*curve*sign))
            leaves = clip((.35-spike)*11)*clip((.39-np.abs(curve))*8)
            coverage = np.maximum(coverage, leaves*clip((.74-np.abs(x))*16))
    tile(i, .47 + rib + .061*noise(16, u, v), coverage)

# Clusters of sand grains for short throwing arcs. Coverage varies with
# incidence so no two sections of the rooster tail look like solid stones.
for i in range(20, 24):
    grains = np.zeros_like(u)
    for _ in range(87 if i < 22 else 26):
        cx, cy = clip(.5 + rng.normal(size=2)*[.245, .145])
        w = rng.uniform(.004, .022 if i < 22 else .037)
        d = ((u-cx)/w)**2 + ((v-cy)/(w*.73))**2
        grains = np.maximum(grains,np.exp(-d*.81)*rng.uniform(.52, 1.))
    tile(i, .72 + .26*noise(40,u,v), grains*clip((.95-r)*5.5))
for i in range(24,28):
    plume(i, True)

# Combed grains at the base of the fan. Long axis matches the ejection
# direction. Larger dunes are intentionally irregular around the edges.
for i in range(28,32):
    streaks = noise(34, u*.15, v*1.46) + .53*noise(62, u*.31, v*1.71)
    sheet_noise = noise(13, u*.46, v) + .56*noise(7,u,v)
    taper = clip((1.-r)*2.94)
    fill = clip(.617-r*.39+.155*sheet_noise+.183*streaks)*taper
    tile(i, .79 + .129*sheet_noise - .13*y, fill)
save(sheet, 'wake.webp', method=6, quality=93)

# A second atlas loads only when after-rain is selected. Fire, flying
# blades and stones share UV addresses with clear-weather particles.
dry_rng = rng
rng = np.random.default_rng(10807)
for i in range(8):
    # The airborne fraction shears along the direction of travel.
    streaks = noise(32, u*.178, v) + .47*noise(58, u*.425, v)
    shear = y + .148*noise(4, u, v) + .143*np.sin(4*x + i) + .052*streaks
    core = 1 - np.hypot(x, shear*1.35)
    fray = noise(7, u*.65, v) + .48*noise(17, u*.73, v)
    border = clip((.98-r)*4.0)
    trans = clip(.79*core+.132*fray+.076*streaks)
    tile(i, .875 + .045*fray + .058*streaks, trans*border**1.45)
for i in range(20, 24):
    drops = np.zeros_like(u)
    for _ in range(126 if i < 22 else 62):
        cx, cy = .5 + rng.normal(size=2)*[.266, .192]
        size = rng.uniform(.0028, .011)
        length = size*(3.25 if i<22 else 1.9)
        skew = rng.normal()*.096 + (cy-.5)*.49
        d = ((u-cx)/length)**2 + ((v-cy-skew*(u-cx))/size)**2
        drops = np.maximum(drops,np.exp(-d)*rng.uniform(.37, 1.))
    tile(i, 1, drops*clip((.976-r)*5.5))
for i in range(24, 32):
    # Water flung from successive tread blocks. Wheel is at the left
    # edge, fine filaments diverge towards the right in local UV.
    tall = i<28
    width = (.072 if tall else .155) + u*(1.027 if tall else .871)
    fan = (y + .046*noise(3,u,v)*u)/width
    comb = noise(49, u*.073, fan*.52) + .52*noise(62, u*.137, fan*1.156)
    tear = noise(17, u*.42, fan*.36) + .55*noise(67,u*.66,v)
    breakup = np.sin(u*19.7 + 7.84*fan + .4*i)*.076
    mist = clip(.72-u*.75 + comb*.22 + breakup + .19*tear)
    filaments = clip(comb-.49+tear*.3)*clip(.49+u)
    flick = clip(noise(106,u*.47,fan*.97)-1.04)
    density = clip(mist*.73 + .33*filaments + .35*flick)
    edge = clip((.98-np.abs(fan))*1.65) * clip((.98-u)*4.8) * clip(u*17)
    tile(i, .86 + .11*comb + .084*flick, density*edge)
save(sheet, 'water.webp', method=6, quality=95)
rng = dry_rng

# Seamless strips. Red is rubber transferred to tarmac.
# Green is the darker, compacted wheel path through loose aggregate.
v, u = (np.indices((768, 96)) + .5) / np.array([768, 96])[:, None, None]
g = rng.standard_normal(u.shape)
fine = noise(42, u*.73, v*3) + g
stripe = np.abs(u - .5 + .0036*fine)
grooves = np.exp(-((stripe-.177)*48)**2) + np.exp(-((stripe-.056)*63)**2)
rubber = (.73 + noise(27,u,v*.09)*.087 + noise(7,u,v)*.063 + fine*.061 - grooves*.32)
rubber *= clip((.399-stripe)*14)
stones = noise(24, u*.42, v*4)
dirt = (.65 + stones*.164 + fine*.099)*clip((.37-stripe+.041*stones+.024*g)*7.3)
# Blue holds the compacted sand with offset diagonal lugs and grooves.
# The inverse alpha channel carries a raised strip of loose sand flanking
# the impression. Keep channels independent to avoid chroma bleed.
s = stripe + .006*stones
outside = clip((s-.152)*84)
z = v*19 + (u>.5)*.49 - s*(1.74+.75*outside) + .018*g
sipe = clip((np.abs(z-np.round(z))-.079)*36)
slot = np.exp(-((s-.162)*103)**2) + np.exp(-((s-.045)*99)**2)
cut = clip((.302-s)*76)
sand = cut*(.372 + .418*sipe - .273*slot + .055*stones + .041*g)
sand += np.exp(-((s-.308)/.018)**2)*.59
lip = np.exp(-((s-.359)/.042)**2)*(.723+.156*stones+.083*g)
mask = np.dstack((rubber, dirt, sand, 1.-lip))
save(Image.fromarray(np.uint8(clip(mask)*255)), 'tread.webp', lossless=True, method=6)
