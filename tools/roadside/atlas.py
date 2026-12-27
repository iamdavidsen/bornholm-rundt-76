"""Print the game’s enamel sign sheet and the small packed metallic/roughness
sheet. Lettering and colour follow the film's production/director/signs.py.
Run from the project root using .venv-bornholm/bin/python game/tools/roadside/atlas.py.
"""
from pathlib import Path
import json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter

GAME=Path(__file__).resolve().parents[2]
ART=GAME/'public/roadside'
ART.mkdir(parents=True,exist_ok=True)
FONT=Path(os.environ.get('BORN_ROADS_FONT','/usr/share/fonts/julietaula-montserrat-fonts/Montserrat-Bold.otf'))
names=list(json.loads((GAME/'public/world/routes.json').read_text())['towns'])
rng=np.random.default_rng(19760318)
W,H=2048,1024
cream=(247,241,222)
red=(192,37,35)
black=(24,27,30)
canvas=np.empty((H,W,3),np.uint8)
canvas[:]=cream
# R channel intentionally unused. G = microfacet roughness, B = metalness.
finish=np.empty_like(canvas)
finish[:]=[255,116,8]
areas={}

def paste(key,x,y,pixels,rough=116,metal=8):
    arr=np.uint8(np.clip(pixels,0,255))
    h,w=arr.shape[:2]
    canvas[y-6:y+h+6,x-6:x+w+6]=np.pad(arr,((6,6),(6,6),(0,0)),'edge')
    region=np.empty_like(arr)
    region[:]=[255,0,0]
    region[:,:,1]=np.clip(rough,0,255)
    region[:,:,2]=np.clip(metal,0,255)
    finish[y-6:y+h+6,x-6:x+w+6]=np.pad(region,((6,6),(6,6),(0,0)),'edge')
    areas[key]=[x,y,w,h]

def graphic(idx,key,im):
    x=306*(idx%5)+8
    y=78*(idx//5)+7
    p=np.asarray(im.resize((290,64),Image.Resampling.LANCZOS)).astype('f')
    d=rng.normal(size=p.shape[:2]).astype('f')
    tone=1.+.008*d+.039*gaussian_filter(d,3)-.033*(np.arange(64)[:,None]/63.)**4
    paste(key,x,y,p*tone[...,None],102.+d*4.62,13)

def nameplate(i,word,direction=False):
    # Font height stays consistent across short and long town names.
    w=round(256*min(4.4,max(2.42,1.368+.26*len(word))))
    h=256
    img=Image.new('RGB',(w,h),cream)
    dr=ImageDraw.Draw(img)
    col=red if direction else black
    if not direction:
        dr.rounded_rectangle((7,7,w-8,h-8),23,outline=col,width=13)
    else:
        dr.rectangle((0,6,w,18),fill=col)
        dr.rectangle((0,237,w,249),fill=col)
    font=ImageFont.truetype(str(FONT),207)
    ink=font.getmask(word,mode='L')
    m=Image.frombytes('L',ink.size,bytes(ink))
    r=min(1.,(w-(51 if direction else 97))/m.width,(189 if direction else 177)/m.height)
    m=m.resize((round(m.width*r),round(m.height*r)),Image.Resampling.LANCZOS)
    px=(w-m.width)//2;py=(h-m.height)//2-2
    img.paste(col,(px,py,px+m.width,py+m.height),m)
    for x in (29,w-30):
        for y in (33,222):
            dr.ellipse((x-3,y-3,x+4,y+4),fill='#958f7f')
            dr.point((x-1,y-1),fill=cream)
    graphic(i,('to:' if direction else 'in:')+word,img)

assert len(names)<=29
for i,word in enumerate(names):
    nameplate(i,word)
    nameplate(i+len(names),word,True)
for i,n in enumerate([2,3]):
    # Same red/ivory pattern as the film on a narrower rolled panel.
    im=Image.new('RGB',(n*300,256),red)
    d=ImageDraw.Draw(im)
    for k in range(n):
        x=k*300
        d.polygon([(x+12,0),(x+161,0),(x+282,128),(x+161,255),(x+12,255),(x+133,128)],fill=cream)
    graphic(58+i,'bend'+str(n),im)

# Faded timber, hot-dip steel spangle, old enamel and sawcut end grain.
def noise(h,w,blur=0):
    p=rng.normal(size=(h,w)).astype('f')
    if blur:p=gaussian_filter(p,blur,mode='wrap')
    return p/max(p.std(),.00001)
def panel(k,name,tone,rough,metal,grain='base'):
    w,h=492,112
    j,i=np.mgrid[:h,:w].astype('f')
    a=noise(h,w);b=noise(h,w,2.1);c=noise(h,w,8.4)
    wear=np.clip(abs(j/h-.5)*2-.875,0.,1.)*7.
    stain=np.zeros((h,w,3))
    col=np.array(tone,dtype='f')[None,None]
    if grain=='steel':
        spangle=np.sign(noise(h,w,.79))*6.+a*4.4+b*3.1
        lines=noise(h,w,(.27,8.1))
        pits=np.clip(.43*a+.63*b+.39*c-1.773,0.,1.)
        lum=spangle+1.79*lines+3.89*c-14*wear-17.*pits
        stain+=pits[...,None]*np.array([9.,-7.,-21.])
        rough=rough-.71*lum+191*pits
        metal=metal+lum*.25-184*pits
    elif grain=='wood':
        joints=noise(h,w,(1.93,57.))
        key=j+.88*noise(h,w,13.)+.46*joints
        knots=np.zeros_like(key)
        for _ in range(5):
            x0,y0=rng.uniform(-50,w+50),rng.uniform(1,h)
            r=np.hypot((i-x0)*.316,j-y0)
            wave=np.exp(-(r/8.9)**2)
            key+=wave*(j-y0)*1.62
            knots+=wave*(24.*np.cos(r*3.46)-37.)
        splits=np.clip(-noise(h,w,(.295,19.5))-1.55,0.,1.)
        lum=(a*3.91+noise(h,w,(.34,6.51))*5.71+joints*8.13+
             np.sin(key*2.186)*5.62+knots-41*splits+3.81*c-9.78*wear)
        rough=rough+.31*lum
    elif grain=='end':
        r=np.hypot((i-w*.53)*(h/w),j-h*.41)+.64*b
        lum=10.*np.cos(r*2.67)+a*4.+c*6.-wear*23
    elif grain=='ceramic':
        dirt=np.clip(b*.47+c*.74-1.2,0.,1.)
        lum=3.*b+1.93*a+4.92*c-26.*dirt-18.*wear
        stain-=dirt[...,None]*np.array([0.,6.,14.])
        rough=rough+17*dirt
    else:lum=a*2.+b*1.9+c*.85
    paste(name,1546,k*128+8,col+lum[...,None]+stain,rough,metal)

panel(0,'steel',(190,197,196),95,184,'steel')
panel(1,'back',(143,151,154),135,161,'steel')
panel(2,'wood',(155,130,99),199,0,'wood')
panel(3,'tar',(111,82,61),172,0,'wood')
panel(4,'end',(166,145,116),214,0,'end')
panel(5,'paint',(243,237,216),142,4,'ceramic')
panel(6,'glass',(255,254,245),57,37)
panel(7,'solid',(254,254,254),158,3)
Image.fromarray(canvas).save(ART/'enamel.webp',quality=96,method=6,exact=True)
Image.fromarray(finish).resize((512,256),Image.Resampling.LANCZOS).save(ART/'surface.webp',quality=93,method=6)
(ART/'atlas.json').write_text(json.dumps(areas,separators=(',',':'),ensure_ascii=False)+'\n')
print('Printed',len(areas),'plates. Sizes:',[(p.name,p.stat().st_size) for p in ART.iterdir()])

