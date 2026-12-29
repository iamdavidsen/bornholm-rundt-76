"""Grow the game's one-sampler coastal and farmland atlas.

From game/ run ../.venv-bornholm/bin/python tools/hedgerow.py.
Every tile is a stand of plants, with light reaching the upper leaves,
occlusion in the thatch and colour bled into transparent texels for mips.
"""
from pathlib import Path
from math import sin, cos, pi
from random import Random
from PIL import Image, ImageDraw
from foliage import save

size, oversample = 384, 3
q = size*oversample
r = Random(134966).uniform


def scale(c, k):
    return tuple(max(0, min(255, round(v*k))) for v in c)


def mix(a, b, t):
    return tuple(u+(v-u)*t for u,v in zip(a,b))


def grow(k):
    tile = Image.new("RGBA", (q,q))
    draw = ImageDraw.Draw(tile)

    def xy(x,y):
        return round(x*q),round((1-y)*q)

    def brush(x,y,u,v,radius,c):
        # A tapered, independently folded blade. The bright edge is just
        # broad enough to survive a mip level in a low tracking shot.
        d=max(.00001,((x-u)**2+(y-v)**2)**.5)
        nx,ny=(y-v)/d*radius,(u-x)/d*radius
        draw.polygon([xy(x-nx,y-ny),xy(x+nx,y+ny),xy(u,v)],fill=c)

    def fleck(x,y,w,h,c):
        draw.ellipse([xy(x-w,y+h),xy(x+w,y-h)],fill=c)

    def blade(x,y,lean,h,w,c,arched=0):
        points=[]
        step=6
        for i in range(step+1):
            t=i/step
            u=x+lean*(.34*t+.66*t*t)
            v=y+h*t-arched*t**4
            breadth=w*(.16+.84*(1-t*t))
            points.append((u,v,breadth))
        for i,(u,v,width) in enumerate(points[1:]):
            px,py,pw=points[i]
            tone=scale(c,.29+.76*((i+1)/step)**.67)
            draw.polygon([xy(px-pw,py),xy(px+pw,py),xy(u+width,v),xy(u-width,v)],fill=tone)
            if w>.0029:
                draw.line([xy(px-pw,py),xy(u-width,v)],fill=scale(tone,1.22),width=1)
        return points[-1][:2]

    def grain(x,y,lean,c,barley=False):
        for i in range(7):
            t=i/7
            xx=x+lean*.19*t
            yy=y+t*.091
            for sign in (-1,1):
                u=xx+sign*(.0072-.0031*t)
                v=yy+.016
                brush(xx,yy,u,v,.0043,scale(c,r(.8,1.17)))
                draw.line([xy(u,v),xy(u+sign*.007+lean*.04,v+(.042 if barley else .014))],
                          fill=scale(c,r(1.05,1.28)),width=1)

    def inflorescence(x,y,lean,c):
        for i in range(6):
            t=i/5
            u=x+lean*.17*t
            v=y+.105*t
            for sign in (-1,1):
                brush(u,v,u+sign*r(.011,.026)*(1-t*.54),v+r(.024,.043),.002,
                      scale(c,r(.72,1.13)))
            draw.line([xy(u,v),xy(u+lean*.034,v+.021)],fill=scale(c,.87),width=1)

    def flower(x,y,b,col,poppy=False):
        h=r(.31,.82)
        a0=r(0,2*pi)
        for i in range(6 if poppy else 9):
            a=a0+2*pi*i/(6 if poppy else 9)
            w=b*(.68 if poppy else .41)
            fleck(x+b*cos(a)*.58,y+h*b*sin(a)*.62,w,w*h,scale(col,r(.83,1.09)))
        fleck(x,y,.27*b,.3*b*h,(67,47,24) if poppy else (248,192,66))

    def fern(x,lean,h,light):
        x0,y0=x,.012
        for i in range(20):
            t=(i+1)/20
            u=x+lean*(.5*t+.5*t*t)
            v=h*(1.7*t-.74*t*t)
            c=mix((36,67,23),(144,165,84),t)
            draw.line([xy(x0,y0),xy(u,v)],fill=scale((152,145,86),.45+t*.46),width=3)
            for sign in (-1,1):
                d=(.071-.033*t)*sin(t*pi)**.65
                dx=sign*d+lean*.06
                dy=.031+r(-.016,.013)-sign*.04*lean
                tone=scale(c,light*r(.68,1.18))
                brush(u,v,u+dx,v+dy,.012*(.8+.2*sin(t*pi)),tone)
                for off in range(1,5):
                    s=off/5
                    brush(u+dx*s,v+dy*s,u+dx*s+.009*sign,v+dy*s+.017,.0034,scale(tone,1.18))
            x0,y0=u,v

    def heather(x,h,variation,flowering):
        # A low, woody, articulated spray. Several plants make one cushion.
        u,v=x,.015
        for i in range(10):
            t=i/10
            a=r(-.48,.48)+variation
            xx=u+.1*h*sin(a)
            yy=v+.1*h*cos(a)
            draw.line([xy(u,v),xy(xx,yy)],fill=(93,75,43),width=3)
            for sign in (-1,1):
                length=h*r(.10,.19)
                xp=xx+length*sin(a+sign*r(.44,1.01))
                yp=yy+length*cos(a+sign*.44)
                pal=mix((34,47,20),(128,132,71),t)
                brush(xx,yy,xp,yp,.009,scale(pal,r(.66,1.22)))
                for j in range(6):
                    uf,vf=xx+(xp-xx)*j/6,yy+(yp-yy)*j/6
                    brush(uf,vf,uf+.011*(-1)**j,vf+.018,.0047,scale(pal,r(.76,1.14)))
                    if t>.5 and j>=2 and flowering:
                        fleck(uf,vf,r(.003,.007),r(.005,.011),scale((169,92,125),r(.55,1.25)))
            u,v=xx,yy

    crop=k in (4,5)
    shore=k==8
    for j in range(354 if crop else 249 if k not in (9,10,11,14) else 120):
        # Strongly clustered roots. More negative space near the ends
        # keeps neighbouring tufts from making a straight wall of grain.
        xx=r(-1,1)
        x=.5+xx*(.437 if crop else .368)
        h=r(.64,.86) if crop else (r(.28,.92) if shore else r(.24,.76))
        h*=1-abs(xx)**2*(.22 if crop else .52)
        y=r(.012,.065)
        lean=max(.041-x,min(.955-x,(r(-.086,.084) if crop else r(-.163,.165))+xx*.048))
        w=r(.002,.0056) if crop else r(.0015,.0055)
        c=mix((63,97,36),(150,154,74),r(.04,.93))
        if k in (6,11,14):c=mix((45,77,32),(103,137,68),r(.06,.91))
        if crop:c=mix((143,112,39),(225,198,103),r(0,1))
        if k in (1,7,13):c=mix((76,97,39),(177,160,91),r(.01,1))
        if shore:
            w*=.79
            c=mix((82,116,69),(194,173,111),r(0,1))
        if k in (9,10,11,14):h*=.59
        c=scale(c,r(.65,1.18))
        u,v=blade(x,y,lean,h,w,c,0 if crop else r(.002,.184)*h)
        if crop and r(0,1)<.43:
            grain(u,v,lean,scale((228,198,122),r(.71,1.18)),k==4)
        elif k in (1,7,8,13) and r(0,1)<.069:
            inflorescence(u,v,lean,scale((227,199,139),r(.71,1.16)))
    if k in (9,10):
        for j in range(68):
            n=r(-1,1)
            heather(.5+.32*n,r(.47,.78)*(1-.28*n*n),n*.31,k==10 and r(0,1)<.52)
    if k in (11,14):
        for j in range(22 if k==11 else 13):
            x=r(.15,.83)
            n=(x-.5)*2
            fern(x,max(.097-x,min(.898-x,n*.14+r(-.23,.23))),r(.33,.86)*(1-.45*n*n),r(.68,1.23))
    if k in (2,3,6,12,14,15):
        for j in range({2:13,3:14,6:9,12:7,14:4,15:7}[k]):
            x=r(.14,.86)
            h=r(.54,.91)*(1-.23*abs(x-.5))
            lean=r(-.073,.089)
            u,v=blade(x,.013,lean,h,.002,(111,139,61))
            for s in (-1,1):
                brush(x,h*.55,x+s*.047,h*.67,.008,(97,129,53))
            if k in (12,15):
                for i in range(6):
                    a=i/5-.5
                    t=.069+.032*cos(a*3.1)
                    draw.line([xy(u,v-.07),xy(u+.12*a,v-.07+t)],fill=(140,143,81),width=1)
                    flower(u+.12*a,v-.07+t,r(.009,.015),(241,231,194))
            elif k==14:
                for i in range(12):
                    t=i/12
                    fleck(u+.012*(-1)**i,v-.21+.22*t,.011*(1-.38*t),.015,
                          scale((173,94,152),r(.8,1.28)))
            else:
                tone={2:(254,245,217),3:(238,156,23),6:(168,163,227)}[k]
                flower(u,v,r(.011,.022),tone)
    return tile.resize((size,size),Image.Resampling.LANCZOS)


if __name__=="__main__":
    dst=Image.new("RGBA",(4*size,4*size))
    for k in range(16):
        dst.paste(grow(k),(size*(k%4),size*(k//4)))
    save(dst,Path(__file__).resolve().parents[1]/"public/world/hedgerow.webp")
