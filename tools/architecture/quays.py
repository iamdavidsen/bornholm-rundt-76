"""Original enamel panel art for the Rønne loading lanes and eastern harbours."""
import os
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE=Path(__file__).resolve().parent
OUT=HERE/'.work/rebuilt' if os.environ.get('ARCHITECTURE_CHECK') else HERE.parents[1]/'public/architecture'
OUT.mkdir(exist_ok=True,parents=True)
FONT=Path(os.environ.get('BORN_ROADS_FONT','/usr/share/fonts/julietaula-montserrat-fonts/Montserrat-Bold.otf'))
sheet=Image.new('RGB',(2048,1024),'#172e40')
paper='#f7f0dc'
navy='#183946'
ochre='#e9a845'
scarlet='#aa3022'
def anchor(dr,x,y,r,c):
    def xy(a,b):return round(x+a*r),round(y+b*r)
    def line(points,w):dr.line([xy(a,b) for a,b in points],c,max(2,round(w*r)),joint='curve')
    dr.ellipse([xy(-.178,-.98),xy(.178,-.624)],outline=c,width=round(.103*r))
    line([(-.52,-.432),(.52,-.432)],.145)
    line([(0,-.63),(0,.893)],.168)
    for s in (-1,1):
        line([(0,.867),(.426*s,.717),(.681*s,.512),(.823*s,.157)],.149)
        dr.polygon([xy(.878*s,.01),xy(.471*s,.25),xy(.995*s,.45)],c)
def panel(x,y,w,h,body,ink,bg,anchor_icon=False,border=4):
    card=Image.new('RGB',(w,h),bg)
    dr=ImageDraw.Draw(card)
    if border:
        dr.rounded_rectangle((10,10,w-11,h-11),17,outline=ink,width=border)
    size=round(.745*h)
    inset=h*1.24 if anchor_icon else .0
    while True:
        font=ImageFont.truetype(str(FONT),size)
        box=font.getbbox(body)
        if box[2]-box[0]<w-h*.5-inset and box[3]-box[1]<h*.72:break
        size-=1
    dx=(w+inset-box[2]-box[0])*.5
    dr.text((dx,(h-box[1]-box[3])*.5),body,font=font,fill=ink)
    if anchor_icon:
        anchor(dr,h*.61,h*.51,h*.358,ink)
        dr.line((h*1.161,h*.156,h*1.161,h*.843),fill=ink,width=3)
    # Punched fixing holes and hand-enamelled edge.
    for i in [24,w-25]:
        for j in [24,h-25]:
            dr.ellipse((i-5,j-4,i+5,j+6),fill='#273139')
            dr.ellipse((i-3,j-4,i+2,j+3),fill='#adaba5')
    sheet.paste(card,(x,y))
panel(8,8,2032,208,'RØNNE   FÆRGEHAVN',paper,navy,True)
panel(8,232,1008,208,'GUDHJEM HAVN',navy,paper,True)
panel(1032,232,1008,208,'SVANEKE HAVN',navy,paper,True)
panel(8,456,1008,164,'RØGEDE SILD',paper,scarlet)
panel(1032,456,1008,164,'FISKEUDSALG',paper,navy)
panel(8,636,1008,168,'BILFÆRGEN',navy,ochre)
panel(1032,636,1008,168,'NEXØ HAVN',paper,navy,True)
for i in range(4):panel(8+i*512,820,496,196,'BANE '+str(i+1),paper,navy if i%2 else scarlet)
r=np.random.default_rng(7051)
h,w=sheet.height,sheet.width
scuff=r.normal(1.,.009,(h,w)).astype('f')
for _ in range(72):
    i,j=r.integers(0,h),r.integers(0,w)
    scuff[i:i+1,j:j+r.integers(1,11)]*=r.uniform(.46,.79)
Image.fromarray(np.uint8(np.clip(np.asarray(sheet)*scuff[...,None],0,255))).save(OUT/'Havne.webp',quality=88,method=6)
