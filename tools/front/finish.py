"""One 4×4 material card. Each swatch is used by all actors and LODs."""
from PIL import Image,ImageDraw,ImageFilter,ImageFont
import numpy as np

def surface(target):
    rng=np.random.default_rng(197603)
    frame=Image.new('RGB',(1024,1024))
    n=256
    y,x=np.indices((n,n))
    def noise(w=n,h=n):
        a=rng.standard_normal((h,w)).astype('float32')
        if a.shape==(n,n):return a
        return np.asarray(Image.fromarray(a).resize((n,n),Image.Resampling.BICUBIC))
    def cell(i,a):
        if not isinstance(a,Image.Image):a=Image.fromarray(np.uint8(np.clip(a,0,255)))
        frame.paste(a.convert('RGB'),(256*(i%4),256*(i//4)))
    cell(0,np.full((n,n),244))
    twill=np.sin(.5*np.pi*(x+y))*.45+np.sin(.5*np.pi*(x-y))*.26+np.cos(np.pi*y)*.31
    cell(1,220+twill*21+noise()*12+noise(44,55)*9+noise(8,9)*11+noise(4,4)*10)
    cell(2,225+noise()*8+noise(30,38)*8+noise(9,9)*11+noise(5,13)*6)
    cell(3,222+noise()*9+noise(75,84)*10+noise(14,12)*9+noise(8,8)*6)
    cell(4,226+noise()*9+noise(120,8)*5+noise(7,7)*5)
    phase=x*.28+noise(5,3)*2.1+np.cos(.033*y+np.cos(x*.023)*1.3)*1.85
    wood=217+np.sin(phase)*15+np.sin(phase*3.1)*12+noise(141,6)*17+noise(16,3)*15+noise()*6
    cell(5,wood)
    cell(6,231+noise(4,6)*5+noise()*2)
    cell(7,215+noise()*10+noise(57,21)*12+noise(7,13)*13+np.sin(x*.31+noise(11,10)*3)*12)
    cell(8,227+noise(9,9)*9+noise(44,26)*5+noise()*6+np.sin(.13*x-.04*y+noise(9,9))*4)
    for k in range(9,16):
        plate=Image.new('RGB',(256,256),'#182d32')
        d=ImageDraw.Draw(plate)
        if k==9:
            d.rectangle((0,0,255,255),'#c12534')
            d.rectangle((86,0,110,255),'#f8f2d9')
            d.rectangle((0,107,255,145),'#f8f2d9')
        elif k==12:
            # Thin brown mirror over the dark inner seal, polished at
            # the brow. The moving horizon is supplied by the shader.
            line=98+3*np.cos(.024*x)+noise(5,2)*.7
            level=96+49*(y<line)+56*np.exp(-((y-line)/42)**2)
            level+=19*np.sin(.048*y)+21*np.sin(.12*x+.027*y)**8
            level+=noise(38,89)*5+noise()*3
            shade=np.minimum(np.minimum(x,255-x),np.minimum(y,255-y))
            level*=.69+.34*np.clip(shade*.15,0,1)
            level+=np.where((y>12)&(y<17),52,0)
            cell(k,level)
            continue
        elif k in (10,11):
            d.rectangle((4,4,251,251),outline='#a9b49c',width=7)
            d.polygon([(24,38),(120,16),(232,38),(232,83),(120,61),(24,83)],'#58ede4')
            d.polygon([(24,94),(120,74),(232,94),(232,113),(120,93),(24,113)],'#e5dec7')
            d.text((127,164),['76','31','09'][k-10],anchor='mm',font=ImageFont.load_default(size=118),fill='#f4edd4',stroke_width=5)
        elif k in (13,14):
            d.rectangle((0,0,256,256),'#16252c')
            d.rectangle((3,4,251,251),outline='#b9b8a2',width=5)
            d.rectangle((12,14,244,64),'#fbad44' if k==13 else '#7ae0da')
            d.text((127,40),'VAGT   1976' if k==13 else 'ELEKTRON',anchor='mm',font=ImageFont.load_default(size=32),fill='#16191a',stroke_width=1)
            for i,t in enumerate(('BK  21943','H • 16-08','329 A / 4')):
                d.text((22,83+i*54),t,font=ImageFont.load_default(size=29),fill='#e8dfcd')
                d.line((15,129+i*54,240,129+i*54),'#969c8d',3)
        else:
            d.rectangle((0,0,255,255),'#273939')
            for i in range(-4,7):
                d.line((i*74,0,i*74-110,256),'#e6a644',32)
        cell(k,np.asarray(plate)+noise()[:,:,None]*8+noise(42,39)[:,:,None]*5)
    frame.save(target,'WEBP',quality=90,method=6)
