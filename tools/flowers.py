"""Anti-aliased meadow, wheat and verge sprays with baked root occlusion."""
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw
from foliage import save
from math import sin,cos,pi
out=Path(__file__).resolve().parents[1]/'public/world'
rng=np.random.default_rng(8731)
r=rng.uniform
def tone(p,v=1):
    return tuple(int(np.clip(x*v,0,255)) for x in p)+(255,)
q=512
def patch(index):
    scale=2
    im=Image.new('RGBA',(q*scale,q*scale))
    draw=ImageDraw.Draw(im)
    def p(x,y):return (int(x*q*scale),int((1-y)*q*scale))
    def flower(x,y,t,col,petals,n):
        for j in range(petals):
            a=2*pi*j/petals
            cx=x+t*.67*cos(a)
            cy=y+t*.49*sin(a)
            draw.ellipse([p(cx-.42*t,cy+.32*t),p(cx+.42*t,cy-.32*t)],fill=tone(col,r(.7,1.17)))
        draw.ellipse([p(x-.34*t,y+.26*t),p(x+.34*t,y-.26*t)],fill=tone((234,175,69)))
    palettes=[(149,151,55),(178,161,67),(116,139,49),(118,130,53),
              (215,177,73),(213,175,70),(119,151,53),(154,132,78)]
    pal=palettes[index]
    for j in range(430 if index<4 else 320):
        x=r(.061,.94)
        h=r(.31,.82)*(1-(abs(x-.5)*1.75)**2)*r(.83,1.12)+.098
        if index in [4,5]:h=r(.68,.87)
        if index in [2,3]:h*=.75
        le=r(-.16,.16)*min((x-.04)*6,(.96-x)*6,1)
        w=r(.002,.0066)
        c=r(.54,1.25)
        if index>=6:w*=1.33
        for k in range(5):
            def xy(t,sign):return p(x+le*(.12*t+t*t*.88)+w*sign*(1-t*t),.021+(h-.024)*t)
            color=c*(.23+.82*((k+1)/5)**.77)
            draw.polygon([xy(k/5,-1),xy(k/5,1),xy((k+1)/5,1),xy((k+1)/5,-1)],fill=tone(pal,color))
        if (index in [1,4,5,7] and r(0,1)<(.48 if index in [4,5] else .16)):
            x+=le
            length=r(.064,.102)
            for k in range(5):
                midx=x+k*.014*le
                y=h-length*.64+k*length*.17
                draw.ellipse([p(midx-.0034,y+.023),p(midx+.0034,y)],fill=tone((226,190,103),c*r(.8,1.22)))
                for t in [-1,1]:
                    draw.line([p(midx,y),p(midx+t*.008,y+.045)],fill=tone((232,210,134),c),width=1)
    if index in [2,3,6,7]:
        for j in range(18 if index<4 else 9):
            x=r(.08,.92);y=r(.43,.88)
            draw.line([p(x+r(-.06,.06),.04),p(x,y)],fill=tone(pal,r(.66,1.13)),width=2)
            flower(x,y,r(.008,.025),[(245,245,219),(255,190,28),(162,148,223),(255,249,217)][[2,3,6,7].index(index)],7,j)
    return im.resize((q,q),Image.Resampling.LANCZOS)
if __name__=='__main__':
    dst=Image.new('RGBA',(4*q,2*q))
    for k in range(8):
        dst.paste(patch(k),(q*(k%4),q*(k//4)))
    save(dst,out/'meadow.webp')

