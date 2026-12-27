"""Repack the film's screen prints and PBR values for one material per opaque mesh."""
import sys
import json
from pathlib import Path
from PIL import Image,ImageColor,ImageDraw,ImageFilter
import numpy as np

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
FILM=HERE.parents[2]/'production'/'vehicles'
WORK=HERE/'.work'
sys.path.insert(0,str(FILM))
from teams import ROSTER

SMOOTH=Image.Resampling.LANCZOS
PILOTS=Image.open(FILM/'pilots.png').convert('RGB')
LEATHER=np.asarray(Image.open(FILM/'glove-grain.png').convert('L'),dtype='f4')/234.
MODELS={key:json.loads((WORK/key/'source.json').read_text()) for key in ('gt','rs','rally','wedge')}
KEYS=sorted({m['key'] for k in MODELS.values() for m in k['pieces']}|{'canopy','fogglass'})
assert len(KEYS)<=64
SCALE=1.5

def finishes():
    """Repack the film's procedural material fields into reusable game maps.

    The lacquer stores its two height derivatives rather than its raw height.
    This avoids several taps per pixel and keeps the finish stable in motion.
    Resize the data channels independently, with no alpha premultiplication.
    """
    source=np.load(WORK/'finishes.npz')
    fields={
        'lacquer':('Lacquer',768),'spray':('Road spray',1024),
        'prisms':('Pressed glass',512),'sweep':('Wiper arcs',512),
        'stitch':('Upholstery',640),'lathe':('Turned rims',512),
        'gauges':('Instrument metalwork',384)
    }
    for name,(field,width) in fields.items():
        src=source[field]
        height=round(width*src.shape[0]/src.shape[1])
        a=np.stack([np.asarray(Image.fromarray(src[:,:,i]).resize((width,height),SMOOTH))
                    for i in range(4)],axis=2).astype('f4')/255.
        if name=='lacquer':
            h=a[:,:,0]-.37*a[:,:,2]+.051*a[:,:,1]
            sx=np.roll(h,-1,axis=1)-np.roll(h,1,axis=1)
            sy=np.roll(h,-1,axis=0)-np.roll(h,1,axis=0)
            a=np.stack([.5+sx,.5+sy,.48*a[:,:,0]+.68*a[:,:,1]+.24*a[:,:,2],a[:,:,3]],axis=2)
        if name=='gauges':a=a[:,:,:3]
        else:
            # Keep alpha nonzero to preserve the three independent channels
            # even on decoders that discard fully transparent texels.
            a[:,:,3]=np.maximum(a[:,:,3],.063)
        image=Image.fromarray(np.uint8(np.round(np.clip(a,0.,1.)*255.)))
        target=WORK/(name+'.webp')
        image.save(target,quality=91,method=5,exact=True)
        print(target.name,round(target.stat().st_size/1024),'KiB',flush=True)

def prism(key,colour):
    """Unlit glass. The animation uses the same coordinates for each bulb."""
    y,x=(np.mgrid[:64,:64].astype('f4')-31.5)/27
    r=np.hypot(x,y)
    if key=='beam':
        value=.52+.28*np.exp(-2.*r*r)+.19*y+.041*np.cos(41.*x)
        value+=.13*np.cos(7.*r)+.08*np.cos(48.*r)
        value+=.21*np.exp(-45.*np.square(y-.29))
    elif key in ('brake','ruby','amber'):
        ribs=.055*np.cos(37.*y)+.069*np.cos(41.*x)+.057*np.cos(r*49)
        value=.86+.28*np.exp(-r*r*5)-.27*np.clip(r,0.,1.)+ribs
    else:
        value=.786+.14*np.cos(35.*r)+.09*np.sin(35.*x)-.06*x
    return Image.fromarray(np.uint8(np.clip(value[...,None]*np.array(colour),0.,255.)))

def reflection(colour,side):
    """Low-contrast defocused glazing for cars without a live rear camera."""
    w,h=(240,160) if side else (496,132)
    y,x=np.mgrid[:h,:w].astype('f4')
    y/=h
    x/=w
    stops=np.array([[68,99,129],[155,179,187],[206,210,191],[71,88,84],[34,42,45],[93,103,103],[52,64,70]])
    horizon=y+.018*np.sin(9*x+side)+.013*np.sin(36*x+2)
    sky=np.stack([np.interp(horizon,[0.,.42,.508,.535,.613,.68,1.],row) for row in stops.T],axis=2)
    sky*=.90-.32*(x[...,None]-.5)**2
    img=Image.fromarray(np.uint8(sky)).filter(ImageFilter.GaussianBlur(8))
    d=ImageDraw.Draw(img)
    if side:
        # A sliver of the door caught in the inboard edge of the mirror.
        if side>0:img=img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        d=ImageDraw.Draw(img)
        d.polygon([(w,0),(w,h),(171,h),(194,106),(209,86),(233,0)],fill=(16,25,29))
        d.polygon([(w,93),(w,h),(171,h),(205,106)],fill=tuple(int(c*.48) for c in colour))
        d.line([(w,93),(205,106),(171,h)],fill=(123,131,129),width=4)
        if side>0:img=img.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    else:
        d.polygon([(0,0),(w,0),(w,59),(419,18),(302,8),(137,11),(64,22),(0,56)],fill=(25,32,37))
        d.polygon([(0,57),(41,86),(57,92),(421,90),(w,39),(w,h),(0,h)],fill=(34,43,48))
        for pts in [[(126,109),(387,-6)],[(103,-5),(389,112)]]:
            d.line(pts,fill=(32,43,50),width=10)
            d.line(pts,fill=(100,109,117),width=3)
        for cx in (63,431):
            d.rounded_rectangle((cx-48,34,cx+48,176),24,fill=(17,25,30))
    return img.filter(ImageFilter.GaussianBlur(2.1))

def encoded(value):
    return min(255,max(0,round(255*(12.92*value if value<=.0031308 else 1.055*value**(1/2.4)-.055))))

def rgb(text):
    return ImageColor.getrgb('#'+text)

def model_colors(e,source):
    out={k:tuple(encoded(v) for v in m['color']) for k,m in source.items()}
    i=e['index']
    t=i%10
    out.update(gearlabel=(44,36,21),canopy=(43,66,79),fogglass=(191,172,140))
    if i>=2:
        out.update(paint=rgb(e['color']),bodyprint=rgb(e['color']),
                   stripe=rgb(e['stripe']),accent=rgb(e['accent']),
                   suit=rgb('c9bf9f' if i%2==0 else '29354b'),
                   belt=rgb('d02411' if i%2 else 'eaad1a'),
                   helmetpaint=rgb(e['accent'] if i>=10 else 'f3e7d2'),
                   helmetstripe=rgb(e['color']),helmettrim=rgb(e['stripe']),
                   web=rgb(e['stripe'] if t not in (2,6,8) else e['accent']),
                   wheelpaint=rgb('dad7c4' if t in (1,5,7,9) else '9e7326' if t in (0,4) else '474743'))
    return out

def pad(image,art,x,y,w,h,n=4):
    x,y,w,h,n=[round(i*SCALE) for i in (x,y,w,h,n)]
    resized=art.resize((w,h),SMOOTH).convert('RGB')
    image.paste(resized,(x,y))
    for j in range(1,n+1):
        image.paste(resized.crop((0,0,w,1)),(x,y-j))
        image.paste(resized.crop((0,h-1,w,h)),(x,y+h-1+j))
        image.paste(resized.crop((0,0,1,h)),(x-j,y))
        image.paste(resized.crop((w-1,0,w,h)),(x+w-1+j,y))

def atlas(entry):
    i=entry['index']
    key=entry['body']
    colors=model_colors(entry,MODELS[key]['material'])
    base='blue' if key in ('rally','rs') else 'red'
    art=Image.open(FILM/((base+'.png') if i<2 else f'prints/{i:02}.png')).convert('RGBA')
    details=Image.open(FILM/f'{base}-details.png').convert('RGB')
    label=details if i<2 else Image.open(FILM/f'prints/{i:02}d.png').convert('RGB')
    panel=Image.new('RGB',art.size,colors['bodyprint'])
    panel.paste(art,(0,0),art)
    size=int(SCALE*2048)
    image=Image.new('RGB',(size,size),(19,20,19))
    image.paste(panel.resize((size,size*3//4),SMOOTH),(0,0))
    pad(image,details,4,1540,1016,504)
    label=label.crop((label.width//2,0,label.width,round(label.height*288/1024)))
    pad(image,label,1028,1540,504,288)
    band=PILOTS.crop((0,128*i,2048,128*i+128))
    pad(image,band,1028,1844,504,32)
    grain=(.127+.88*LEATHER)[...,None]*np.array(colors['glovepalm'])
    pad(image,Image.fromarray(np.uint8(np.clip(grain,0.,255.))),1028,1884,248,160)
    pad(image,reflection(colors['paint'],0),1284,1884,248,66)
    pad(image,reflection(colors['paint'],-1),1284,1962,120,80)
    pad(image,reflection(colors['paint'], 1),1412,1962,120,80)
    cell=round(SCALE*64)
    for k,name in enumerate(KEYS):
        x=cell*(24+k%8)
        y=cell*(24+k//8)
        colour=colors.get(name,(24,25,26))
        if name in ('beam','brake','ruby','amber','reflector'):
            image.paste(prism(name,colour).resize((cell,cell),SMOOTH),(x,y))
        elif name=='gearlabel':
            pad(image,Image.open(FILM/'dogleg.png'),1541+k%8*64,1541+k//8*64,54,54)
        else:
            image.paste(colour,(x,y,x+cell,y+cell))
    # Alpha is a decal separation here, not transparency. The metallic
    # finish stops under the cream racing stripes and door roundels.
    mask=Image.new('L',(size,size),128)
    mask.paste(art.getchannel('A').resize((size,size*3//4),SMOOTH).point(
        lambda value:128+value*127/255),(0,0))
    image.putalpha(mask)
    target=WORK/f'{i:02}.webp'
    image.save(target,quality=96,method=5)
    print(target.name,entry['team'],entry['driver'],round(target.stat().st_size/1024),'KiB',flush=True)

def palette(key,source):
    # The same tiny linear RGB table serves clearcoat, roughness and metalness.
    m=source.get(key,dict(coat=0.,rough=.52,metal=0.))
    coat,rough,metal=m['coat'],m['rough'],m['metal']
    if key=='canopy':coat,rough,metal=.91,.136,.48
    if key=='fogglass':coat,rough,metal=.85,.17,.13
    if key=='chrome':rough,metal=.165,.937
    if key=='alloy':rough,metal=.246,.805
    if key=='mirror':rough,metal=.08,.946
    if key=='beam':rough,metal=.291,.367
    if key=='glovepalm':rough,metal=.618,.017
    return [int(max(0,min(255,round(255*x)))) for x in (coat,rough,metal)]

if __name__=='__main__':
    data={'keys':KEYS,'orm':{k:[palette(name,m['material']) for name in KEYS] for k,m in MODELS.items()}}
    (WORK/'tables.json').write_text(json.dumps(data))
    if not sys.argv[1:] or 'finishes' in sys.argv[1:]:finishes()
    for e in ROSTER:
        if not sys.argv[1:] or str(e['index']) in sys.argv[1:]:atlas(e)
