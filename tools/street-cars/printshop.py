"""Hand-drawn period decals in the coach's matched UV chart."""
from PIL import Image,ImageDraw
from livery import label,flag
from entries import MODELS

BLACK='#14202a'
CREAM='#fff4d8'
RED='#bd2923'
GOLD='#ffbb43'

def roundel(canvas,p,n,r,small,top=False):
    a=Image.new('RGBA',(600,600))
    d=ImageDraw.Draw(a)
    for sz,c in ((264,CREAM),(259,BLACK),(248,CREAM)):
        bounds=(300-sz,300-sz,300+sz,300+sz)
        if small:d.rounded_rectangle(bounds,23,c)
        else:d.ellipse(bounds,c)
    if small:
        d.rectangle((49,49,551,133),BLACK)
        label(a,(300,94),'BORNHOLM   •   1976',396,50,CREAM,'heavy')
        label(a,(291,320),str(n),329,329,BLACK,'num',stroke=8)
        label(a,(300,514),'K L A S S E    A',213,23,BLACK,'heavy')
    else:
        label(a,(300,124),'B O R N H O L M',261,38,BLACK,'heavy')
        label(a,(295,306),str(n),384,283,BLACK,'num',stroke=7)
        label(a,(300,490),'1 9 7 6',108,26,BLACK,'heavy')
    if top:a=a.transpose(Image.Transpose.ROTATE_90)
    w=round(2*r*300/264)
    a=a.resize((w,w),Image.Resampling.LANCZOS)
    canvas.alpha_composite(a,(round(p[0]-w/2),round(p[1]-w/2)))

def panels(e):
    index=e['index'];n=e['number'];small=e['body']=='sprint'
    main,line,flare=e['color'],e['stripe'],e['accent']
    team=e['team'].upper()
    mate=index%2
    im=Image.new('RGBA',(4096,3584));d=ImageDraw.Draw(im)
    S=4096/MODELS[e['body']]['span']
    x0=2.05 if small else 2.667
    for side in (-1,1):
        def pt(y,z):return (2048+side*y*S,(755 if side>0 else 1523)-z*775)
        def poly(points,c):d.polygon([pt(y,z) for y,z in points],c)
        def band(z,w,c,a=-x0,b=x0):poly([(a,z),(b,z),(b,z+w),(a,z+w)],c)
        def text(y,z,w,h,word,c=CREAM,font='race'):label(im,pt(y,z),word,w*S,h*775,c,font)
        if small:
            # A wide spear wraps the rear wheel and rises onto the hip.
            for off,thickness,c in ((.046,.043,BLACK),(.021,.025,flare),(-.143,.164,line),(-.188,.023,flare)):
                path=[(-x0,.754),(-1.06,.754),(-.354,.376),(.61,.376),(1.54,.50),(x0,.50)]
                poly([(y,z+off) for y,z in path]+[(y,z+off+thickness) for y,z in path[::-1]],c)
            band(.148,.089,BLACK)
            band(.238,.015,flare)
            band(.266,.011,line)
            text(0,.193,.652,.047,'L I L L E B Æ L T    S P O R T',line,'heavy')
            text(-1.179,.704,.355,.062,'LÆRKE',BLACK)
            text(.753,.638,.166,.046,'S 12',line)
            for x in [-1.025,-.787,.788,1.025]:
                for j in range(3):
                    a=x-.118+j*.066
                    poly([(a,.178),(a+.041,.178),(a+.094,.264),(a+.055,.264)],line)
            # Tiny maker bibs and driver flag tucked above the door pull.
            center=(-.021,.483)
            flag(im,*pt(-.397,.681),37)
            text(-.292,.681,.151,.034,e['driver'].upper(),line,'heavy')
            for j,(word,c,ink) in enumerate([('NORD BAT',GOLD,BLACK),('BRYG',BLACK,line),('LØFT',RED,line)]):
                x,y=pt(.361,.562-.079*j)
                d.rounded_rectangle((x-90,y-26,x+90,y+26),6,c,outline=CREAM,width=2)
                label(im,(x,y),word,153,31,ink,'race')
        else:
            # Metallic copper, a satin waist stripe and a trailing cove.
            for z0,z1,c in ((-.041,-.021,flare),(-.007,.172,line),(.189,.20,flare)):
                path=[(-x0,.63),(-1.186,.63),(-.774,.461),(.792,.461),(1.21,.69),(x0,.69)]
                poly([(y,z+z0) for y,z in path]+[(y,z+z1) for y,z in path[::-1]],c)
            band(.151,.111,line)
            band(.265,.015,flare)
            band(.199,.018,flare,-x0,-.7)
            band(.199,.018,flare,.7,x0)
            for y in [-.84,-.746,.745,.84]:
                poly([(y-.049,.148),(y-.018,.148),(y+.047,.239),(y+.016,.239)],flare)
            text(-.104,.208,.991,.058,'C O P P E R H E A D',CREAM,'heavy')
            text(-1.318,.816,.405,.071,'430 R',CREAM,'race')
            text(1.391,.792,.46,.046,'B R A D D O C K',CREAM,'heavy')
            center=(-.089,.505)
            flag(im,*pt(-.551,.704),39)
            text(-.385,.704,.236,.038,e['driver'].upper(),CREAM,'bold')
            for j,(word,c,ink) in enumerate([('BLAZE',RED,CREAM),('AXON 76',CREAM,BLACK),('HIGH OCTANE',GOLD,BLACK),('VOLT',BLACK,CREAM)]):
                x,y=pt(.619,.628-.08*j)
                d.rounded_rectangle((x-103,y-28,x+103,y+28),5,c,outline=CREAM,width=2)
                label(im,(x,y),word,177,34,ink,'race')
        roundel(im,pt(*center),n,174 if small else 172,small)
    def xy(y,x):return 2048+y*S,2560+x*858
    def top(pts,c):d.polygon([xy(y,x) for y,x in pts],c)
    def ribbon(a,b,c,y0=-x0,y1=x0):top([(y0,a),(y1,a),(y1,b),(y0,b)],c)
    if small:
        ribbon(-.82,.82,line,-1.272,.516)
        # One asymmetrical race ribbon, repeated on the steel hood.
        for center in ([-.268] if not mate else [.268]):
            ribbon(center-.166,center+.166,BLACK)
            ribbon(center-.151,center+.151,flare)
            ribbon(center-.11,center+.11,main)
            for sx in (-1,1):ribbon(center+sx*.175,center+sx*.187,BLACK)
        roundel(im,xy(1.334,-.201 if mate else .201),n,166,True,True)
        roundel(im,xy(-.315,.096 if not mate else -.096),n,262,True,True)
    else:
        for s in (-1,1):
            ribbon(s*.019,s*.309,line)
            ribbon(s*.324,s*.355,flare)
            ribbon(s*.370,s*.384,line)
            if mate:ribbon(s*.22,s*.273,RED)
        roundel(im,xy(-.523,0),n,265,False,True)
        roundel(im,xy(2.032,0),n,187,False,True)
    return im

def details(e):
    small=e['body']=='sprint'
    n=e['number'];main=e['color'];line=e['stripe'];flare=e['accent']
    im=Image.new('RGBA',(2048,2048),BLACK);d=ImageDraw.Draw(im)
    d.rectangle((1024,0,2047,139),BLACK)
    d.rectangle((1024,123,2047,139),flare)
    label(im,(1536,64),e['team'].upper(),790,72,line if small else CREAM,'race')
    for s in (-1,1):
        if small:flag(im,1536+456*s,63,79)
        else:
            for j in range(3):
                x=1536+456*s-32+j*23
                d.polygon([(x-12,96),(x+31,22),(x+48,22),(x+5,96)],flare)
    for y,word in [(160,f'BH  {n:02}•76'),(378,e['model'].upper())]:
        d.rounded_rectangle((1024,y,2047,y+195),13,fill='#13181d',outline=CREAM,width=8)
        label(im,(1536,y+93),word,811,122,CREAM,'tall' if y==160 else 'race',stroke=2)
    return im

def shoulder(e):
    im=Image.new('RGBA',(2048,128),e['stripe'])
    d=ImageDraw.Draw(im)
    d.rectangle((0,0,2048,13),e['accent'])
    label(im,(1024,66),e['team'].upper()+'      •      '+e['driver'].upper(),1672,74,BLACK if e['body']=='sprint' else CREAM,'race')
    return im.convert('RGB')

def dash(e,base):
    """Match the two large mechanical dials to the tach and speedo pivots.
    The unused plaque over the tyre UV chart is a second inlet for a small
    separate grille emblem with thicker lettering than the rear script.
    """
    from math import radians,sin,cos
    small=e['body']=='sprint'
    im=base.convert('RGBA');d=ImageDraw.Draw(im)
    d.rectangle((1024,0,2047,573),BLACK)
    d.rounded_rectangle((1036,28,1938,332),19,'#9b2516',outline=CREAM,width=16)
    label(im,(1487,174),'430 R',771,187,CREAM,'race',stroke=4)
    # Satin spoiler applique with a straked number surround left and
    # right of the team script. Bolt lanes remain clear.
    d.rectangle((1024,348,2047,508),fill='#1d1b20')
    label(im,(1535,421),'C O P P E R H E A D',326,39,CREAM,'heavy')
    for s in (-1,1):
        for j,c in enumerate(('#9d2618',e['color'],e['accent'])):
            x=1535+s*(208+j*28)
            d.polygon([(x-26,464),(x+6,377),(x+27,377),(x-5,464)],fill=c)
        label(im,(1535+s*399,419),str(e['number']),77,76,CREAM,'num',stroke=5)
    name='LÆRKE' if small else 'BRADDOCK'
    plate='#101b21' if small else '#1c1817'
    luminous='#e6f4f0' if small else '#ffe6ad'
    redline=8.45 if small else 6.23
    for i,cx in enumerate((512,1536)):
        cy=1536
        def at(a,r):return cx+r*sin(radians(a)),cy-r*cos(radians(a))
        def ring(r,c,thickness):
            d.ellipse((cx-r,cy-r,cx+r,cy+r),outline=c,width=thickness)
        d.ellipse((cx-504,cy-504,cx+504,cy+504),plate)
        ring(500,'#131412',16)
        ring(486,'#514835',4)
        ring(396,'#093a3e' if small else '#492c1b',6)
        if i==0:
            d.arc((cx-488,cy-488,cx+488,cy+488),-225+redline*27,45,'#cd2f16',width=75)
        for j in range(51):
            a=-135+270*j/50
            big=j%5==0
            c='#ffefca' if i==0 and j>=redline*5 else luminous
            d.line([at(a,473),at(a,423 if big else 449)],c,12 if big else 5)
            if big:
                text=str(j//5*(30 if i else 1))
                label(im,at(a,342),text,len(text)*(44 if i else 57),74,c,'tall' if i or not small else 'num',stroke=3)
        label(im,(cx,cy-182),name,300 if small else 397,53,e['accent'],'race')
        label(im,(cx,cy+135),'KM / H' if i else 'x 1000 / MIN',216 if i else 302,39,luminous,'bold')
        if i:
            d.rectangle((cx-143,cy+202,cx+143,cy+276),fill='#272829')
            label(im,(cx,cy+239),f"0 {e['number']//10} {e['number']%10} 7 6",221,52,luminous,'tall')
        else:
            d.line((cx-57,cy+220,cx+57,cy+220),e['accent'],7)
            label(im,(cx,cy+269),'S 1 2' if small else '4 3 0 R',181,36,CREAM,'heavy')
    for cx in (1536,1909,1163):
        d.rectangle((cx-39,733,cx+39,751),fill='#101719')
        label(im,(cx,742),'LB' if small else 'BH',28,14,e['accent'],'heavy')
    return im.convert('RGB')
