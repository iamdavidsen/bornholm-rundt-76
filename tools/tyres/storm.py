"""Original linear masks for cockpit drops, falling rain and road splashes."""
from fx_sheet import save
import math
import numpy as np
from PIL import Image, ImageDraw
rng = np.random.default_rng(14733)
clip = lambda a: np.clip(a,0,1)

# Each drop has a meniscus, distorted sky and a capillary tail. A random
# birth threshold lets the same portion of glass refill progressively.
w, h = 1536, 896
field = np.zeros((h,w,4),'f')
for count,lo,hi in [(15800,.37,1.32),(2900,1.31,2.1),(845,2.1,3.8),(184,3.8,5.98),(26,5.8,8.35)]:
    for _ in range(count):
        radius = rng.uniform(lo,hi)
        x,y = rng.random(2)*[w,h]
        k = rng.uniform(.87,1.32)
        skew = rng.normal()*.13
        trail = rng.uniform(2,12) if radius>2.65 and rng.random()<.30 else 0
        dx = math.ceil(radius*(1.64 + abs(skew)*trail))
        rows = np.arange(math.floor(y-radius*1.72),math.ceil(y+radius*(1.94+trail)))
        cols = np.arange(math.floor(x-dx),math.ceil(x+dx))
        v = (rows[:,None]-y)/(radius*k)
        u = (cols[None,:]-x+skew*(rows[:,None]-y))/radius
        u *= 1+.17*clip(v)
        r2 = u*u+v*v
        cap = np.sqrt(clip(1-r2))
        edge = clip((1-r2)*4.47)
        a = edge*(.85-.39*cap)
        # Refracted horizon and the pin light on the upper edge of a bead.
        spec = np.exp(-((u+.32)**2/.108+(v-.57)**2/.025))
        rim = np.exp(-((v+.56+u*u*.29)/.33)**2)
        luminance = .018+.061*cap+rim*.74+spec*.6
        if trail:
            tail = clip(1-u*u*4)*clip(1-v/trail)*(v>0)
            a += .26*tail
            luminance += .48*tail
        sample = np.broadcast_arrays(luminance,clip(.5+.5*u),rng.uniform(.036,.984),a)
        idx = np.ix_(rows%h,cols%w)
        old = field[idx]
        field[idx] = np.where((a>old[:,:,3])[:,:,None],np.dstack(sample),old)
save(Image.fromarray(np.uint8(255*clip(field))), 'windshield.webp', method=6, lossless=True)

# Top-left quarter, bottom-left quarter and the right half are distinct
# subimages. Within a row each tile has a unique breakup and shutter.
n = 64
sheet = Image.new("RGBA",(4*n,4*n))
yy,xx = (np.indices((n,n))+.5)/n*2-1
for i in range(16):
    if i<4:
        line = np.exp(-(xx/(.24+.043*i))**2)
        weight = clip((.94-np.abs(yy))*(2.5+.43*i))
        tip = np.exp(-((yy-.636)*6)**2)
        alpha = line*weight*(.67-.18*yy+.33*tip)
    elif i<8:
        d = np.hypot(xx,yy)
        theta = np.arctan2(yy,xx)
        phase = .641+.008*np.cos(theta*9+i)
        wave = np.exp(-((d-phase)/.048)**2)+.32*np.exp(-((d-.448)/.037)**2)
        alpha = wave*(.47+.42*np.cos(2*theta+i)**2)
    else:
        crown = Image.new("L",(n*3,n*3))
        draw = ImageDraw.Draw(crown)
        for j in range(32 if i<12 else 13):
            side = rng.uniform(-.78,.78)
            top = rng.uniform(.34,.79)
            f = rng.uniform(.23,1)
            u = 96+side*f*108
            v = 179-194*top*(1-(1.-f)**2)
            r = rng.uniform(1,4)
            draw.ellipse([u-r,v-r,u+r,v+r],int(rng.uniform(108,255)))
            if i<12:
                draw.line([96+side*23,177,u,v],int(rng.uniform(51,164)),int(rng.uniform(1,4)))
        alpha = np.asarray(crown.resize((n,n),Image.Resampling.LANCZOS))/255.
        alpha *= clip((.95-np.maximum(np.abs(xx),np.abs(yy)))*14)
    img = np.dstack((np.ones_like(xx),np.ones_like(xx),np.ones_like(xx),clip(alpha)))
    sheet.paste(Image.fromarray(np.uint8(255*img)),(n*(i%4),n*(i//4)))
save(sheet, 'squall.webp', method=6, lossless=True)

