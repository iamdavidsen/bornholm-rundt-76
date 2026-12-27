"""Original 1970s sponsor screen prints and the embedded 3K surface atlas."""
from coach import *
from PIL import ImageColor,ImageFilter
import functools
tables=json.loads((DONOR/'tables.json').read_text())
keys=tables['keys']+['accent','badge','reg']
orm=tables['orm']['rally']+[[195,74,37],[98,90,30],[68,83,23]]
(WORK/'tables.json').write_text(json.dumps(dict(keys=keys,orm={k:orm for k in ['dune','pickup']})))
@functools.lru_cache(maxsize=20)
def font(name):
    if name.startswith('Lib'):p=Path('/usr/share/fonts/liberation-sans-fonts')/('LiberationSans-'+name[3:]+'.ttf')
    else:p=Path('/usr/share/fonts/julietaula-montserrat-fonts')/('Montserrat-'+name+'.otf')
    return ImageFont.truetype(str(p),size=243)
def label(im,t,where,col,fontname='BlackItalic',stroke=0):
    x,y,w,h=[int(round(v)) for v in where]
    ff=font(fontname)
    bbox=ff.getbbox(t,stroke_width=stroke)
    mask=Image.new('L',(bbox[2]-bbox[0],bbox[3]-bbox[1]),0)
    ImageDraw.Draw(mask).text((-bbox[0],-bbox[1]),t,font=ff,fill=255,stroke_width=stroke)
    mask=mask.resize((w,h),Image.Resampling.LANCZOS)
    im.paste(col,(x,y,x+w,y+h),mask)
def dk(d,x,y,w):
    d.rectangle([x,y,x+w,y+.733*w],'#f4e3cb')
    d.rectangle([x,y,x+.273*w,y+.733*w],'#c41e2d')
    d.rectangle([x+.414*w,y,x+w,y+.733*w],'#c41e2d')
    d.rectangle([x,y+.289*w,x+w,y+.435*w],'#f4e3cb')

def color(name):
    return (*ImageColor.getrgb(name),128)
def design(kind,second):
    dune=kind=='dune'
    coach=coords(kind)
    number=coach['numbers'][second]
    driver=coach['drivers'][second].upper()
    body,cream,accent=[coach[k] for k in ('color','stripe','accent')]
    ink='#121e2b' if dune else '#093336'
    gold='#efa628' if dune else '#f7af3b'
    hot='#be2c17' if dune else '#cf3715'
    chalk='#ffedcd'
    team=coach['team'].upper()
    art=Image.new('RGBA',(3072,2304),color(body))
    brand='KLINT' if dune else 'B R O K'
    def patch(part,bg=body):
        _,_,w,h=ART[part]
        im=Image.new('RGBA',(w,h),color(bg))
        return im,ImageDraw.Draw(im)
    def paste(p,im):
        x,y,w,h=ART[p]
        art.paste(im,(x,y))
        # Mip-safe borders stop neighbouring colours leaking at distance.
        for n in range(1,9):
            art.paste(im.crop((0,0,w,1)),(x,y-n));art.paste(im.crop((0,h-1,w,h)),(x,y+h+n-1))
            art.paste(im.crop((0,0,1,h)),(x-n,y));art.paste(im.crop((w-1,0,w,h)),(x+w+n-1,y))
    def roundel(im,x,y,r,squash=1):
        d=ImageDraw.Draw(im)
        for k,c in [(1,cream),(.967,ink),(.933,cream)]:
            d.ellipse((x-r*k,y-r*k*squash,x+r*k,y+r*k*squash),fill=c)
        label(im,str(number),(x-.688*r,y-.58*r*squash,r*1.374,r*1.16*squash),ink,'LibBoldItalic',8)
        label(im,'R U N D T',(x-r*.358,y+.658*r*squash,r*.716,r*.088*squash),ink,'Black')
    for s,part in enumerate(['left','right']):
        im,d=patch(part)
        bands=[(0,cream),(9,gold),(24,cream),(40,hot),(89,ink),(173,cream),(189,ink)]
        for dy,c in bands:
            if dune:pts=[(0,214),(1108,214),(1188,236),(1283,311),(1610,311),(1755,246),(1939,102),(2500,102),(3040,12)]
            else:pts=[(0,79),(575,79),(625,104),(841,244),(1739,244),(1936,96),(2134,72),(3040,72)]
            d.polygon([(x,y+dy) for x,y in pts]+[(x,y+dy+10) for x,y in pts[::-1]],fill=c)
            if dy!=189:d.polygon([(x,y+dy+1) for x,y in pts]+[(x,y+dy+dict([(a,b-a+1) for (a,_),(b,_) in zip(bands,bands[1:])])[dy]) for x,y in pts[::-1]],fill=c)
        if s:im=im.transpose(Image.Transpose.FLIP_LEFT_RIGHT);d=ImageDraw.Draw(im)
        if dune:
            roundel(im,1520,383,122,1.012)
            d.rounded_rectangle((1080,287,1310,390),radius=13,fill=ink)
            label(im,'SØMARK',(1091,302,207,41),cream)
            label(im,'S A N D P I L   1 6 0 0',(1094,357,201,21),gold,'Bold')
            d.rounded_rectangle((1721,287,1931,455),radius=13,fill=ink)
            label(im,'V O L T',(1736,304,168,26),cream,'Black')
            d.rectangle((1736,344,1915,397),fill=gold)
            label(im,'FINK',(1754,353,136,35),ink)
            label(im,'6 0 °  N',(1753,412,141,22),cream,'Black')
        else:
            cx=1337 if not s else 1703
            roundel(im,cx,321,165,1.11)
            x=1820 if not s else 206
            d.rounded_rectangle((x+154,79,x+935,195),radius=22,fill=ink)
            label(im,'N E X Ø    V Æ R K',(x+201,88,689,40),cream,'BlackItalic')
            label(im,'R A C I N G    D I V I S I O N',(x+319,161,429,20),gold,'ExtraBold')
            bx=992 if not s else 1879
            for i,(tag,col,bg) in enumerate([('SKÆR',ink,cream),('HOLT',cream,hot),('B   •   8',ink,gold)]):
                y=276+i*59
                d.rectangle([bx,y,bx+157,y+51],fill=bg)
                label(im,tag,(bx+13,y+10,129,31),col,'BlackItalic')
            x=1252 if not s else 1565
            label(im,driver,(x,67,211,27),cream,'Black')
            dk(d,x-47,66,34)
            x0=295 if not s else 2549
            d.rounded_rectangle((x0-20,72,x0+194,121),radius=12,fill=ink)
            label(im,'4800 V8',(x0,80,174,32),cream)
        paste(part,im)
    im,d=patch('hood')
    if dune:
        for i,col in enumerate([cream,accent,cream,hot,gold]):
            w=[280,252,117,91,36][i]
            d.polygon([(650-w,0),(650+w,0),(650+w*.687,1064),(650-w*.687,1064)],fill=col)
        roundel(im,650,530,267,.90)
        label(im,'K L I N T',(500,917,300,42),cream)
    else:
        for s in (-1,1):
            d.rectangle((650+s*386-19,0,650+s*386+19,1064),cream)
            d.rectangle((650+s*321-22,0,650+s*321+22,1064),gold)
        d.rectangle((383,0,917,1064),ink)
        roundel(im,650,515,221)
        label(im,'N E X Ø   V Æ R K',(439,835,419,43),cream)
    paste('hood',im.transpose(Image.Transpose.ROTATE_180))
    im,d=patch('rear')
    for k,c in [(0,ink),(16,cream),(28,body),(54,ink)]:
        d.rounded_rectangle((k,k,1699-k,527-k),radius=34,fill=c)
    for yy,hh,col in [(77,18,gold),(105,10,hot),(413,13,hot),(435,18,gold)]:
        d.rectangle((71,yy,1628,yy+hh),fill=col)
    label(im,brand,(206,171,1038,185),cream,'BlackItalic' if dune else 'Black')
    d.rounded_rectangle((1346,140,1597,382),radius=33,fill=cream)
    label(im,str(number),(1366,178,210,165),ink,'LibBoldItalic',8)
    paste('rear',im)
    im,d=patch('brand',ink)
    label(im,brand,(30,28,1040,151),cream,'BlackItalic' if dune else 'Black')
    paste('brand',im)
    im,d=patch('round')
    roundel(im,272,272,268)
    paste('round',im)
    im,d=patch('pit',cream)
    dk(d,22,82,130)
    label(im,driver,(188,67,619,110),ink)
    label(im,team,(204,196,581,33),ink)
    paste('pit',im)
    im,d=patch('tag',gold)
    d.rectangle((8,8,255,255),outline=ink,width=12)
    label(im,'NEXØ',(34,42,196,53),ink)
    label(im,'4×4',(39,112,185,69),ink)
    label(im,'R A C I N G',(51,203,160,20),ink)
    paste('tag',im)
    atlas=Image.open(DONOR/'02.webp').convert('RGBA')
    atlas.paste(art,(0,0))
    # Keep authored instrument artwork, customise driver embroidery, cap,
    # wheel finish, seats, number plates, team badges, sidewall supplier.
    im=Image.new('RGBA',(615,218),color('#181d1e'));d=ImageDraw.Draw(im)
    d.rounded_rectangle((7,7,606,210),radius=26,outline=cream,width=10)
    label(im,'BH  '+str(number)+'·76',(44,47,525,119),cream,'LibBold',4)
    atlas.paste(im,(1593,2315))
    im=Image.new('RGBA',(754,47),color(cream));d=ImageDraw.Draw(im)
    dk(d,10,6,47)
    label(im,driver,(74,9,292,30),ink)
    label(im,str(number),(396,6,44,32),ink,'Black')
    label(im,team,(468,8,272,30),ink)
    atlas.paste(im,(1542,2766))
    # Matching painted flank in the static mirror fallback.
    for left in [1926,2118]:
        patch=atlas.crop((left,2943,left+180,3063))
        arr=np.array(patch);m=(arr[:,:,0].astype(float)>arr[:,:,2]*1.7)&(arr[:,:,0]>95)
        arr[m,:3]=np.uint8(np.array(ImageColor.getrgb(body))*.55)
        atlas.paste(Image.fromarray(arr),(left,2943))
    swatches={'paint':body,'stripe':cream,'bodyprint':body,'accent':accent,'helmetpaint':cream if not second else body,
              'helmetstripe':body if not second else ink,'helmettrim':ink if not second else cream,
              'wheelpaint':'#ce9039' if dune else '#f1e8ca','belt':'#e6691d' if not dune else '#d53219',
              'web':cream if second else '#cf461b','suit':ink if not second else cream,
              'blue':body,'thread':'#d5a866','graphite':'#30383c','canopy':'#26333b',
              'hide':'#392f28' if not dune else '#233040','leather':'#925532'}
    d=ImageDraw.Draw(atlas)
    for k,c in swatches.items():
        i=keys.index(k);x=2304+i%8*96;y=2304+i//8*96
        d.rectangle((x,y,x+95,y+95),fill=color(c))
    i=(20 if dune else 22)+second
    atlas.save(WORK/f'{i}.webp',quality=96,method=4)
    print(i,coach['team'],driver,atlas.size,flush=True)
if __name__=='__main__':
    for name in sys.argv[1:] or ['dune','pickup']:
        for second in range(2):design(name,second)

