"""Original 1970s sponsor decals, race numbers, helmet strip and road plates."""
import json,sys,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageColor
import numpy as np
sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
WORK=HERE/'.work'
sys.path[:0]=[str(HERE),str(HERE.parent/'vehicle')]
from roster import ENTRIES
from maps import pad,LEATHER,palette,model_colors,reflection,prism,KEYS,SCALE,FILM,SMOOTH
from livery import label,flag,oval

BLACK='#091826'
IVORY='#fff4d8'
RED='#e33716'
GOLD='#ffbb17'
SWATCH=[
    ('BÆLT',IVORY,'#c71f1c'),('KRONE',BLACK,GOLD),('SNOR',IVORY,'#163e81'),
    ('EIK',BLACK,IVORY),('KOBBER',IVORY,'#cc460c'),('NEXØ',IVORY,'#155847'),
    ('TEJN',IVORY,'#a61924'),('RALLY',IVORY,BLACK),('ØKO',BLACK,GOLD)
]
class Press:
    def __init__(self,body,n):
        self.body=body
        self.estate=body=='estate'
        self.entry=e=ENTRIES[body]
        self.driver=e['drivers'][n]
        self.number=e['numbers'][n]
        self.pid=e['id']+n
        self.car=e['model'].upper()
        self.team=e['team'].upper()
        self.base=e['color']
        self.stripe=e['stripe']
        self.accent=e['accent']
        self.chip=GOLD if n else RED
        self.mate=n
        self.art=Image.new('RGBA',(4096,3584))
        self.ink=ImageDraw.Draw(self.art)
    def logo(self,image,pos,w,h,i):
        name,fg,bg=SWATCH[i%len(SWATCH)]
        d=ImageDraw.Draw(image)
        x,y=pos
        d.rounded_rectangle((x-w/2,y-h/2,x+w/2,y+h/2),max(2,h*.064),fill=bg,outline=IVORY,width=2)
        if i%3==0:
            d.polygon([(x-w*.446,y+h*.308),(x-w*.386,y-h*.308),(x-w*.308,y-h*.308),(x-w*.377,y+h*.308)],fill=fg)
            label(image,(x+w*.076,y),name,w*.69,h*.63,fg,'race')
        elif i%3==1:
            d.rounded_rectangle((x-w*.473,y-h*.44,x+w*.473,y+h*.44),h*.16,outline=fg,width=2)
            label(image,(x,y),name,w*.794,h*.535,fg,'heavy')
        else:
            label(image,(x,y),name,w*.786,h*.643,fg,'num',stroke=1)
    def roundel(self,x,y,w,h,top=False):
        a=Image.new('RGBA',(580,480))
        d=ImageDraw.Draw(a)
        if self.estate:
            d.rounded_rectangle((2,2,577,477),18,fill=IVORY,outline=BLACK,width=8)
            d.rounded_rectangle((11,11,569,90),9,fill=self.stripe)
            label(a,(288,50),'B O R N H O L M    ’ 7 6',464,47,IVORY,'bold')
            label(a,(284,254),str(self.number),462,282,BLACK,'num',stroke=7)
            label(a,(287,432),'R A L L Y      X',378,33,self.stripe,'heavy')
        else:
            oval(d,290,240,282,235,IVORY,BLACK,7)
            oval(d,290,240,266,221,IVORY,self.stripe,5)
            label(a,(290,78),'B O R N H O L M',267,31,BLACK,'heavy')
            label(a,(284,245),str(self.number),414,227,BLACK,'num',stroke=11)
            label(a,(290,401),'P  1  2',137,30,BLACK,'bold')
        a=a.resize((round(w),round(h)),SMOOTH)
        if top:a=a.transpose(Image.Transpose.ROTATE_90)
        self.art.alpha_composite(a,(round(x-a.width/2),round(y-a.height/2)))
    def side(self,s):
        def p(y,z):return (2048+4096*y*s/4.88,(737 if s>0 else 1505)-745*z)
        d=self.ink;a=self.art
        def block(points,col):
            d.polygon([p(y,z) for y,z in points],fill=col)
        if self.estate:
            block([(-2.41,.006),(2.41,.006),(2.41,.268),(-2.41,.268)],self.stripe)
            for k,c in enumerate([self.accent,self.stripe]):
                r=.02*k
                block([(-2.38,.268+r),(2.38,.268+r),(2.38,.281+r),(-2.38,.281+r)],c)
            # Diagonal sash turning the corner of the rear doors.
            for off,c,w in ((.0,self.stripe,.676),(.732,self.accent,.181),(.963,self.stripe,.057)):
                block([(-.314-off,.275),(-.314-off-w,.275),(-1.049-off-w,.949),(-1.049-off,.949)],c)
            block([(-2.398,.554),(-1.979,.519),(-1.228,.906),(-2.398,.914)],self.stripe)
            self.roundel(*p(.138,.512),517,310)
            for k in range(4):
                x,y=p(.721,.366+.077*k)
                self.logo(a,(x,y),192,47,k)
            for k in range(3):self.logo(a,p(-.698,.403+.089*k),247,55,k+4)
            self.logo(a,p(1.949,.494),177,66,8)
            label(a,p(.043,.236),'B A S T I O N     •     5 X     T U R B O',939,28,IVORY,'heavy')
            label(a,p(-1.32,.81),'R U D E G Å R D',468,41,IVORY,'race')
            flag(a,*p(.444,.76),71)
            label(a,p(.161,.754),self.driver.upper(),282,31,BLACK,'bold')
            label(a,p(1.363,.793),'F O U R  /  F I R E',439,31,BLACK,'race')
        else:
            # Tapered bands continue through the tail fins and sidepod.
            block([(-2.38,.072),(2.38,.072),(2.38,.134),(-.127,.18),(-1.18,.659),(-2.38,.708)],self.stripe)
            block([(-2.38,.076),(2.38,.076),(2.38,.109),(-.374,.129),(-1.496,.595),(-2.38,.655)],self.accent)
            block([(-2.38,.095),(2.38,.095),(2.38,.118),(-.411,.156),(-1.936,.639),(-2.38,.665)],BLACK)
            block([(1.775,.114),(2.303,.143),(2.219,.247),(1.725,.201),(.409,.511),(.36,.44)],self.stripe)
            self.roundel(*p(.116,.36),392,354)
            for j in range(4):self.logo(a,p(.507,.242+.084*j),185,51,j)
            for j in range(3):self.logo(a,p(-1.833,.312+.076*j),237,47,j+4)
            label(a,p(-.04,.121),'N A T T E R G A L     •     P 1 2',704,21,self.accent,'heavy')
            flag(a,*p(.331,.544),54)
            label(a,p(.135,.543),self.driver.upper(),235,26,BLACK,'bold')
            label(a,p(-1.226,.699),'G L Ø D E R',326,28,BLACK,'race')
        # Small asymmetry for the second works car.
        if self.mate:
            for i in range(2):
                block([(1.673+.048*i,.531),(1.702+.048*i,.531),(1.812+.048*i,.784),(1.783+.048*i,.784)],GOLD)
    def top(self):
        def p(x,y):return (2048+4096*y/4.88,2560+x*900)
        d=self.ink;a=self.art
        def block(points,col):d.polygon([p(x,y) for x,y in points],fill=col)
        if self.estate:
            for s in (-1,1):
                for off,w,c in ((.41,.123,self.stripe),(.55,.029,self.accent),(.596,.011,self.stripe)):
                    block([(s*off,-2.36),(s*(off+w),-2.36),(s*(off+w),2.37),(s*off,2.37)],c)
                for k in range(3):self.logo(a,p(s*.747,1.193+.209*k),141,56,4+k)
            block([(-.41,-1.311),(-.41,-1.212),(.41,-.839),(.41,-.939)],self.accent)
            block([(-.41,-1.541),(-.41,-1.354),(.41,-.984),(.41,-1.162)],self.stripe)
            self.roundel(*p(0,-.685),576,575,True)
            label(a,p(0,1.39),'BASTION',623,147,self.stripe,'race',90)
            label(a,p(0,1.561),'R A L L Y    S E R V I C E',516,39,BLACK,'bold',90)
            label(a,p(0,1.878),'5  X',162,65,self.accent,'heavy',90)
        else:
            # Double centre stripe, separate fine pinlines along the fenders.
            for s in (-1,1):
                for off,width,c in ((.009,.122,self.stripe),(.149,.027,self.accent),(.189,.009,BLACK)):
                    block([(s*off,-2.35),(s*(off+width),-2.35),(s*(off+width),2.35),(s*off,2.35)],c)
                block([(s*.887,-2.32),(s*1.011,-2.32),(s*1.013,2.32),(s*.615,2.317),(s*.775,1.872),(s*.861,.423)],self.stripe)
                block([(s*.811,-2.19),(s*.845,-2.19),(s*.821,.662),(s*.756,1.769),(s*.599,2.312),(s*.582,2.312),(s*.715,1.724),(s*.783,.621)],self.accent)
                label(a,p(s*.673,1.424),'G L Ø D E R',436,72,BLACK,'heavy',180 if s<0 else 0)
                for j in range(2):self.logo(a,p(s*.666,-1.435+.247*j),169,65,3+j)
                if self.mate:
                    for j in range(2):
                        v=1.77+j*.117
                        block([(s*.471,v),(s*.943,v-.109),(s*.943,v-.052),(s*.471,v+.064)],GOLD)
            self.roundel(*p(0,1.36),468,394,True)
            self.roundel(*p(0,-.27),390,348,True)
            label(a,p(0,2.083),'NATTERGAL',651,80,BLACK,'race',90)
            for s in (-1,1):
                label(a,p(s*.332,-.289),'P 1 2',183,57,BLACK,'heavy',180 if s<0 else 0)

    def insets(self):
        tiny=Image.new('RGBA',(1024,576),BLACK)
        d=ImageDraw.Draw(tiny)
        d.rectangle((0,0,1023,138),fill=self.stripe)
        d.rectangle((0,126,1023,137),fill=self.accent)
        label(tiny,(512,60),self.team,869,83,IVORY,'race')
        d.rounded_rectangle((4,161,1018,353),20,outline=IVORY,width=5)
        label(tiny,(512,255),'BH  %02d•76'%self.number,795,109,IVORY,'tech')
        d.rectangle((0,380,1023,575),fill=self.stripe)
        label(tiny,(511,482),self.car,904,122,IVORY,'race')
        band=Image.new('RGBA',(2048,128),self.stripe)
        d=ImageDraw.Draw(band)
        flag(band,104,64,126)
        label(band,(581,64),self.driver.upper(),749,72,IVORY,'heavy')
        oval(d,1100,64,58,58,IVORY)
        label(band,(1100,64),str(self.number),78,58,BLACK,'num')
        label(band,(1425,64),self.team,451,62,IVORY,'race')
        label(band,(1863,64),'5X' if self.estate else 'P12',214,86,IVORY,'race')
        return tiny.convert('RGB'),band.convert('RGB')
    def instruments(self):
        # Preserve calibrated scale marks and switch UVs, reprint the faces.
        face=Image.open(FILM/('blue-details.png' if self.estate else 'red-details.png')).convert('RGBA')
        draw=ImageDraw.Draw(face)
        name=self.car.split()[0]
        for x in (512,1536):
            draw.rectangle((x-160,1313,x+160,1376),fill=face.getpixel((x,1385)))
            label(face,(x,1344),name,296,44,GOLD,'race')
        draw.rectangle((1114,726,1211,768),fill=face.getpixel((1163,720)))
        label(face,(1163,748),'5X' if self.estate else 'P12',71,22,GOLD,'race')
        # The independently packed plates free a full rectangle in the film
        # atlas for a handwritten route card or the fuel and rev limit plate.
        if self.estate:
            # The tyre sidewall samples only the perimeter of its UV island.
            # A separate stopwatch fits inside its hub without another draw.
            oval(draw,544,524,242,242,BLACK,IVORY,7)
            for n in range(60):
                a=n*math.pi/30
                def at(r):return 544+r*math.sin(a),524-r*math.cos(a)
                draw.line([at(219),at(181 if n%5==0 else 202)],fill=IVORY,width=7 if n%5==0 else 4)
                if n%5==0:label(face,at(148),f'{n:02}',58,42,IVORY,'bold')
            label(face,(544,449),'T I D',112,32,GOLD,'race')
            oval(draw,544,524,18,18,IVORY)
            draw.line([(544,524),(489,611)],fill=GOLD,width=9)
            draw.rectangle((1024,0,2047,575),fill=IVORY)
            draw.rectangle((1024,4,2047,109),fill=self.stripe)
            label(face,(1521,64),'R U D E G Å R D   /   S S   0 4',843,48,IVORY,'heavy')
            for j,(at,text) in enumerate([('1.40','V 3    •    60'),('1.46','H 2    /    BRO'),('1.64','V 5    +   200')]):
                y=188+j*147
                draw.line((1024,y+67,2048,y+67),fill='#71786e',width=4)
                draw.line((1312,y-73,1312,y+67),fill=RED,width=4)
                label(face,(1168,y),at,193,78,BLACK,'tech')
                label(face,(1695,y),text,528,84,'#044368','race')
        else:
            draw.rectangle((1024,0,2047,575),fill=BLACK)
            draw.rounded_rectangle((1044,21,2025,550),22,outline=IVORY,width=8)
            draw.rectangle((1059,37,2009,178),fill=self.stripe)
            label(face,(1536,111),'D O B B E L T   T Æ N D I N G',878,77,IVORY,'race')
            label(face,(1536,282),'MAX     9450    RPM',791,89,IVORY,'bold')
            label(face,(1536,441),'M A G   I             M A G   II',817,58,GOLD,'heavy')
        return face.convert('RGB')
    def export(self,source):
        e=self.entry
        c=model_colors(dict(index=self.pid,color=self.base[1:],stripe=self.stripe[1:],accent=self.accent[1:]),source)
        rgb=ImageColor.getrgb
        c.update(blue=rgb(self.accent),helmetpaint=rgb(self.base if self.mate else self.accent),
          helmetstripe=rgb(self.stripe),helmettrim=rgb(self.chip),web=rgb(self.stripe),suit=rgb('#29354b' if self.estate else '#bfaa7a'),
          wheelpaint=rgb('#f2e7ca' if self.estate else '#be8735'))
        self.side(-1);self.side(1);self.top()
        tiny,band=self.insets()
        details=self.instruments()
        panel=Image.new('RGB',self.art.size,c['bodyprint'])
        panel.paste(self.art,(0,0),self.art)
        size=int(SCALE*2048)
        image=Image.new('RGB',(size,size),(19,20,19))
        image.paste(panel.resize((size,size*3//4),SMOOTH),(0,0))
        pad(image,details,4,1540,1016,504)
        pad(image,tiny,1028,1540,504,288)
        pad(image,band,1028,1844,504,32)
        grain=(.127+.88*LEATHER)[...,None]*np.array(c['glovepalm'])
        pad(image,Image.fromarray(np.uint8(np.clip(grain,0.,255.))),1028,1884,248,160)
        pad(image,reflection(c['paint'],0),1284,1884,248,66)
        pad(image,reflection(c['paint'],-1),1284,1962,120,80)
        pad(image,reflection(c['paint'], 1),1412,1962,120,80)
        cell=round(SCALE*64)
        for k,name in enumerate(KEYS):
            x=cell*(24+k%8)
            y=cell*(24+k//8)
            tint=c.get(name,(24,25,26))
            if name in ('beam','brake','ruby','amber','reflector'):
                image.paste(prism(name,tint).resize((cell,cell),SMOOTH),(x,y))
            elif name=='gearlabel':
                pad(image,Image.open(FILM/'dogleg.png'),1541+k%8*64,1541+k//8*64,54,54)
            else:image.paste(tint,(x,y,x+cell,y+cell))
        mask=Image.new('L',(size,size),128)
        mask.paste(self.art.getchannel('A').resize((size,size*3//4),SMOOTH).point(
            lambda value:128+value*127/255),(0,0))
        image.putalpha(mask)
        target=WORK/f'{self.pid:02}.webp'
        image.save(target,quality=97,method=5)
        print(target,self.driver,round(target.stat().st_size/1024),'KiB',flush=True)

if __name__=='__main__':
    data={'keys':KEYS,'orm':{}}
    for model in ENTRIES:
        file=WORK/model/'source.json'
        if not file.exists():continue
        material=json.loads(file.read_text())['material']
        data['orm'][model]=[palette(k,material) for k in KEYS]
        (WORK/'tables.json').write_text(json.dumps(data))
        if not sys.argv[1:] or model in sys.argv[1:]:
            for n in (0,1):Press(model,n).export(material)
