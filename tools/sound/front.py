"""Print the optional sandbox's mono point sources and their cue table.

Provide a directory with the original Sound effects in shots/, rack/ and
steps/. Other ingredients are the existing game edits of the driving and
flight effects. Only the two mastered banks and the cue table ship.
"""
import argparse
from pathlib import Path
import re
import numpy as np
from scipy import ndimage, signal
import soundfile as sf

GAME = Path(__file__).resolve().parents[2]
SR, RATE = 48000, 24000
TAU = np.pi * 2
rng = np.random.default_rng(197608)
samples = lambda t: int(round(t*SR))
clock = lambda t: np.arange(samples(t)) / SR
unit = lambda x: x/max(1e-8, np.mean(x*x)**.5)
sine = lambda t,hz,phase=0: np.sin(TAU*hz*t+phase)
smooth = lambda x: (lambda a:a*a*(3-2*a))(np.clip(x,0,1))
def band(x, lo, hi):
    return signal.sosfiltfilt(signal.butter(3, [lo,hi], btype='bandpass', fs=SR, output='sos'), x)

def noise(t,lo,hi):
    return unit(band(rng.normal(size=len(t)),lo,hi))

def crest(x,ms=56,rate=SR):
    return ndimage.uniform_filter1d(x*x, round(rate*ms/1000), mode='constant').max()**.5

def body(t,hz,life,sweep=1.6):
    # A short pressure wave with an asymmetric recoil.
    p = TAU*hz*(t+sweep*.015*(1-np.exp(-t/.015)))
    return (np.sin(p) + .21*np.sin(p*1.94-.45))*np.exp(-t/life)*smooth(t/.002)

def decay(t,lo,hi,life,on=.002):
    return noise(t,lo,hi)*smooth(t/on)*np.exp(-t/life)

def delayed(x,t):
    n=samples(t)
    return np.pad(x,(n,0))[:len(x)]

def fibres(t,n,on,length,lo,hi):
    # Separate grains rather than a section of constant background hiss.
    y=np.zeros_like(t)
    for i in range(n):
        pos=rng.uniform(on,on+length)
        s=t-pos
        y+=rng.uniform(.2,1)*smooth(s/.001)*np.exp(-np.maximum(s,0)/rng.uniform(.002,.021))
    return y*noise(t,lo,hi)

class Library:
    def __init__(self, base, takes):
        self.items={}
        for name in ('shots','rack','steps'):
            path,=[f for f in (takes/name).glob('*.wav') if not f.name.startswith('play-')]
            x,h=sf.read(path, always_2d=True)
            assert h==SR
            self.items[name]=x.mean(axis=1)
        for bank,file,h in [('flightBank','audio/flight/intercept.wav',24000), ('bank','sound/paddock.wav',32000)]:
            x,rate=sf.read(base/'public'/file)
            assert h==rate
            for key,head,n in re.findall(r'\b(\w+):\s*\[\s*(\d+),\s*(\d+)\]',(base/'src/audio'/f'{bank}.ts').read_text()):
                if bank=='bank' and key not in {'pickup1','muscle1','gravel','spray','loose'} and not key.startswith(('chip','shift','pop','bump','land')): continue
                self.items[key]=x[int(head):int(head)+int(n)],rate

    def cut(self,key,t,start=0,pitch=1,lo=44,hi=10100):
        a=self.items[key]
        x,h=a if isinstance(a,tuple) else (a,SR)
        pos=h*(start+t*pitch)
        if key in ('pickup1','muscle1'): pos%=len(x)
        y=band(np.interp(pos,np.arange(len(x)),x,left=0,right=0),lo,hi)
        return y/max(1e-8,crest(y))

class Bank:
    def __init__(self):
        self.clips={}
        self.audio=[]
        self.length=0
    def add(self,name,x,loop=False):
        y=signal.resample_poly(band(x,34,10380),1,2)
        if loop:
            # A circular crossfade. Include both sides when the platform
            # resamples the complete bank to the device's output rate.
            n=RATE//4
            w=smooth(np.arange(n)/(n-1))
            y[:n]=np.sqrt(w)*y[:n]+np.sqrt(1-w)*y[-n:]
            y=unit(y[:-n])*.15
        else:
            t=np.arange(len(y))/RATE
            y*=smooth(t/.0014)*smooth((t[-1]-t)/min(.132,t[-1]*.29))
            y*=.220/max(1e-8,crest(y,76,RATE))
        y=.891*np.tanh(y/.891)
        guard=RATE//100
        assert name not in self.clips and len(y)%guard==0 and len(y)>2*guard
        self.clips[name]=self.length+guard,len(y)
        self.audio.extend([y[-guard:] if loop else np.zeros(guard),y,y[:guard] if loop else np.zeros(guard)])
        self.length+=len(y)+guard*2

    def write(self):
        target=GAME/'public/sound'
        target.mkdir(exist_ok=True,parents=True)
        pcm=np.rint(np.concatenate(self.audio)*32767).astype(np.int16)
        for ext in ('wav','flac'):
            path=target/f'front.{ext}'
            sf.write(path,pcm,RATE,subtype='PCM_16')
            print(f'{len(self.clips)} effects, {len(pcm)/RATE:.2f} s, {path.name} {path.stat().st_size} B')
        with (GAME/'src/audio/frontBank.ts').open('w') as f:
            f.write('// tools/sound/front.py. Mono source frames with circular guard samples.\n')
            f.write(f'export const frontHz={RATE}\nexport const frontBank={{\n')
            for name,(head,size) in self.clips.items():
                f.write(f'  {name}:[{head},{size}],\n')
            f.write('} as const\n')

def guns(cut,save):
    # One physical strike per event. No burst rhythm is printed on the
    # rounds, so the bolt and envelope follow the simulation fire rate.
    for name,n,d,pitch,hz,life,snap,tail in [
        ('rifle',3,.37,1.016,123,.042,.86,.54),
        ('shotgun',2,.61,.695,71,.119,.67,1.14),
        ('marksman',2,.72,.993,114,.074,1.37,.76),
        ('pistol',2,.31,1.27,174,.03,.77,.35),
        ('flak',2,.39,.817,86,.049,.65,.87),
        ('vulcan',2,.21,1.075,144,.034,.57,.53),
        ('cannon',1,.84,.617,62,.121,.77,1.32),
    ]:
        for i in range(n):
            t=clock(d)
            p=pitch*rng.uniform(.967,1.043)
            tap=cut('shots',t,[3.036,6.021,9.021][i],p,74,9860)
            # Each shot starts at the ear. The broad diffuse pressure of
            # the report builds after the crack and before the lock cycles.
            crack=decay(t,1240,9050,.011,.0007)+.62*decay(t,480,4250,.026)
            air=decay(t,75,892,life*1.73,.004)+.38*decay(t,234,4780,life*2,.011)
            wave=body(t,hz*rng.uniform(.91,1.07),life,1.8)
            shell=cut('tank',t,.007,p*1.27,76,2750) + .49*cut('pop'+str(i),t,.003,p,96,4340)
            y=.88*tap+snap*1.66*crack+1.79*wave+tail*(1.22*air+.61*shell)
            if name=='shotgun':
                y+=.43*delayed(tap,.017)+.46*delayed(air,.021)+.4*delayed(crack,.009)
                y+=.34*fibres(t,19,.012,.108,520,4480)*np.exp(-t*9)+.71*body(t,94,.097,1.1)
            if name=='marksman':
                y+=.42*delayed(decay(t,801,5890,.037,.002),.041)
                y+=.31*delayed(cut('whip',t,0,.82,523,4140),.049)
                y+=.29*delayed(cut('wash',t,.007,.76,94,1530),.098)
            if name in ('marksman','cannon'):
                y+=.5*delayed(cut('wash',t,0,.98,106,3290),.044)
            if name=='cannon': y+=cut('jet',t,0,1.31,46,2710)
            if name in ('rifle','pistol','vulcan','flak'):
                y+=.159*delayed(cut('rack',t,5.821,1.36*p,561,8720),.036)
            save(name+str(i),y)

    for name,d,p in [('launcher',.78,1.3),('missile',.69,1.11)]:
        t=clock(d)
        if name=='missile':
            y=.43*cut('sam',t,0,p,113,7780)+1.16*cut('missile',t,0,1.26)
            y+=.36*delayed(cut('rocket',t,.15,.86,425,6340),.043)*np.exp(-t*1.7)
        else:
            y=cut('sam',t,0,p,56,7100)+.54*cut('tank',t,0,.873)
        y+=body(t,67,.126,2.1)*1.23+decay(t,716,5130,.044,.002)
        save(name,y)
    t=clock(.42)
    save('grenade',cut('rack',t,3.05,1.62,610,8700)+.25*delayed(cut('loose',t,.4,1.48,73,2300),.071)*np.exp(-t*4.1))

def energy(cut,save):
    # The pulse coil and its heavier plasma variant share two detuned
    # resonances. Their decay, sweep and discharges differ.
    for name,n,d,hz,span,life,pitch in [
        ('pulse',3,.37,268,1460,.093,1.32),
        ('plasma',2,.65,148,699,.147,.91),
        ('drone',2,.27,527,1690,.057,1.72),
    ]:
        for i in range(n):
            t=clock(d)
            p=pitch*rng.uniform(.943,1.045)
            a=life*.49
            phase=TAU*(hz*t+span*a*(1-np.exp(-t/a)))*rng.uniform(.96,1.05)
            coil=np.sin(phase+.71*np.sin(phase*1.62))+.41*np.sin(phase*1.087)
            coil*=np.exp(-t/life)*smooth(t/.0027)
            plasma=cut('plasma',t,.026,p,210,8040)*np.exp(-t/(life*2.35))
            arc=cut('pulse',t,.002,p,64,7810)*np.exp(-t/(life*2.1))
            y=.76*coil+.65*plasma+.63*arc+body(t,hz*.34,life,1.03)
            y+=.83*decay(t,398,7200,.015)+.42*decay(t,104,1210,life)
            if name=='pulse':
                # Two banks of three coils. The second bank uses a lower
                # resonance and a different return spring. They fire one
                # at a time even at the weapon's maximum rate.
                bend=TAU*(334*t-168*.033*(1-np.exp(-t/.033)))*rng.uniform(.974,1.032)
                drift=.58*np.sin(phase*1.013)+.35*np.sin(bend*1.34)
                field=(np.sin(bend+drift)+.43*np.sin(1.51*bend+drift))
                returning=field*smooth(t/.011)*np.exp(-t/.092)
                snap=.57*delayed(arc,.021)
                for j in (0,1):
                    slot=j*3+i
                    hz=[137,162,143,128,152,119][slot]
                    decayTime=[.067,.083,.073,.092,.077,.068][slot]
                    drop=[.034,.021,.029,.041,.018,.026][slot]
                    low=TAU*hz*(t+drop*1.15*(1-np.exp(-t/drop)))
                    lock=np.sin(low+.39*np.sin(low*2.013))+.61*np.sin(low*1.54+.53)+.22*np.sin(low*3.097+.74)
                    lock*=smooth(t/.003)*np.exp(-t/decayTime)
                    attack=delayed(y,.006*j)
                    z=attack+.53*coil+.81*returning+.73*snap
                    z+=lock*(1.71+.28*j)+.38*body(t,91+8*i,.075,1.5)
                    if j:z+=.53*delayed(plasma,.018)+.19*cut('flare',t,.007,1.38,981,6730)
                    save(name+str(slot),z)
                continue
            if name=='plasma': y+=.52*delayed(cut('rupture',t,.03,1.36,95,4200),.022)
            save(name+str(i),y)

def handling(cut,save):
    # Reload phases triggered separately by the animation clock.
    for name,start,d,p in [('latch',2.012,.12,.87),('rack',3.055,.33,.921),
                           ('seat',5.784,.21,.802),('charge',7.689,.32,.97),('pump',9.787,.51,.88)]:
        t=clock(d)
        y=cut('rack',t,start,p,146,10100)
        if name!='latch':
            y+=.16*cut('shift2' if name=='seat' else 'shift0',t,.007,1.33,98,4110)
        if name=='pump':
            # Distinct rear and forward stops with a drawing scrape.
            y=.43*y+cut('rack',t,7.708,.967,181,8610)*smooth((.21-t)/.043)
            y+=.83*delayed(cut('rack',t,5.812,.893,131,9160),.196)
            y+=.21*noise(t,469,3100)*smooth((t-.015)/.047)*smooth((.219-t)/.041)
        save(name,y)
    t=clock(.38)
    save('casing',.5*cut('chip3',t,0,1.72,2100,10240)+.26*delayed(cut('chip5',t,0,1.43,1720,9800),.109)+
         (.46*sine(t,2772)+.34*sine(t,4250))*np.exp(-t*23)*smooth(t/.002))
    t=clock(.54)
    save('cell',cut('rack',t,3.051,.66)+.19*cut('needle',t,.42,1.45,504,8570)+
         (.42*sine(t,262,1020*t*t)+.18*sine(t,521,1980*t*t))*smooth(t/.13))
    t=clock(.46)
    save('vent',.85*cut('missile',t,0,1.47,316,8760)+
         .47*noise(t,475,4910)*smooth(t/.052)*np.exp(-t/.247))
    t=clock(.69)
    cry=.21*cut('talon',t,.641,1.31,130,2510)*smooth(t/.068)
    for onset,hz in [(.014,421),(.172,563),(.262,369)]:
        u=np.maximum(t-onset,0)
        f=TAU*hz*(u+.19*.047*(1-np.exp(-u/.047))+.0015*sine(u,35))
        harmonics=np.sin(f+.41*np.sin(f*1.51))+.39*np.sin(f*1.53)+.21*np.sin(f*2.997)
        cry+=harmonics*smooth(u/.02)*np.exp(-u/.086)
    save('signal',cry)

def ground(cut,save):
    # Each step includes the whole heel, roll and toe-off. Keep loaded
    # boots distinct on hard, granular, soft and waterlogged ground.
    for name,pair,pitch in [('road',(1.044,3.066,4.046,6.072),.99),('grit',(5.087,8.086,7.062,9.083),.96),
                            ('grass',(7.062,9.083,5.087,8.086),.94),('sand',(11.024,12.010,3.066,2.079),.83),
                            ('water',(6.072,2.079,1.044,10.02),.92)]:
        for i,start in enumerate(pair):
            t=clock(.29)
            boot=cut('steps',t,start,pitch,65,8340)
            s=.19+i*.938
            if name=='road':
                sole=.07*cut('chip4',t,.003,1.08,712,5570)+.13*decay(t,562,2060,.083,.012)
            elif name=='grit':
                sole=.39*cut('gravel',t,s,.88,425,7230)*smooth(t/.018)*np.exp(-t/.141)
                sole+=.247*fibres(t,23,.019,.174,530,7270)
            elif name=='grass':
                sole=.52*cut('loose',t,s,1.03,222,3810)*smooth(t/.032)*np.exp(-t/.105)
                sole+=.114*fibres(t,17,.018,.167,1040,4800)
            elif name=='sand':
                sole=.48*decay(t,235,1970,.083,.044)+.17*decay(t,1763,7440,.084,.013)
            else:
                sole=.54*cut('spray',t,s,1.32,433,7350)*smooth(t/.018)*np.exp(-t/.084)
                sole+=.26*fibres(t,26,.016,.143,1120,8690)
                for k in range(7):
                    hz=rng.uniform(490,2100)
                    z=t-rng.uniform(.016,.14)
                    sole+=.14*sine(z,hz,47000*z*z)*np.exp(-np.maximum(0,z)/.012)*smooth(z/.002)
            cloth=.18*decay(t,237,1310,.083,.041)+.086*decay(t,1062,6820,.067,.058)
            save(name+str(i),boot+sole+cloth+.18*delayed(boot,rng.uniform(.058,.096)))
    t=clock(.39)
    save('leap',decay(t,89,1160,.118,.084)+.34*decay(t,837,3610,.107,.126)+
        .14*delayed(cut('loose',t,.345,1.17,308,2160),.046)*np.exp(-t*5))
    t=clock(.45)
    save('land',cut('steps',t,.081,.732)+.71*body(t,67,.071)+
         .34*delayed(cut('land1',t,0,1.33,114,1060),.023)+.13*delayed(cut('rack',t,3.056,1.28),.067))

def impacts(cut,save):
    t=clock(.19)
    save('pass',decay(t,674,9380,.011)+.36*delayed(decay(t,424,3180,.027),.019)+.26*body(t,269,.026))
    t=clock(.23)
    save('streak',.46*cut('plasma',t,.019,1.74,720,10100)*np.exp(-t*12)+
         .64*decay(t,736,5220,.047,.015)+.42*body(t,531,.047,2.7))
    t=clock(.26)
    save('dirt',decay(t,174,1130,.031)+.38*decay(t,812,5320,.037)+.15*fibres(t,14,.017,.108,1360,7560))
    t=clock(.39)
    save('metal',.78*cut('chip2',t,.005,1.15,243,9120)+.44*decay(t,412,7160,.035)+
         .5*body(t,1481,.069,.29)+.32*body(t,2412,.084,.5))
    t=clock(.28)
    save('impact',.56*cut('bump2',t,.003,.98,80,2190)+.43*decay(t,392,4320,.058)+.69*body(t,119,.052))
    for i in range(2):
        t=clock(.43)
        fragments=decay(t,450,4710,.044)+.46*decay(t,764,9380,.013,.002)
        fragments+=.47*body(t,155,.047,1.9)+.24*fibres(t,14,.019,.098,456,4830)
        save('burst'+str(i),fragments+.71*cut('detonation',t,.006,1.73+i*.12,96,4240))
        t=clock(.71)
        save('shell'+str(i),.86*cut('detonation',t,.003,1.16+i*.18,70,4370)+1.2*body(t,88,.079)
             +.67*decay(t,216,2380,.073)+.43*delayed(cut('wash',t,.003,1.13),.04))
        t=clock(1.37)
        y=cut('jet' if i else 'rupture',t,0,1+.11*i,45,7430)
        y+=.79*cut('detonation',t,.004,.773+i*.09)+1.54*body(t,62-9*i,.127)
        y+=.58*decay(t,739,7930,.043)+.34*delayed(fibres(t,53,.086,.693,338,5040),.035)*np.exp(-t/.33)
        save('blast'+str(i),y)

def feedback(cut,save):
    # Brief near-ear confirmation. Use a matching interval for a capture
    # and end of match, leaving the rest of the score to the radio.
    for name,notes,span in [('tag',[1160,1672],.013),('down',[849,1268],.032),
                            ('take',[392,587,784],.081),('lose',[523,392,262],.082),
                            ('win',[196,294,392,466,587],.122),('loss',[330,294,247,165],.128)]:
        hot=name in ('tag','down')
        t=clock(.17 if hot else .91 if name in ('win','loss') else .61)
        y=decay(t,498,5510,.009 if hot else .034)*.31
        if hot:y+=.19*cut('chip3',t,.002,1.38,541,7030)
        for i,hz in enumerate(notes):
            z=t-span*i
            envelope=smooth(z/(.002 if hot else .006))*np.exp(-np.maximum(z,0)/(.019 if hot else .132))
            phase=TAU*hz*z+.55*sine(z,hz*1.013)+.11*sine(z,6)-.31*np.exp(-np.maximum(z,0)/.019)
            y+=envelope*(.55*np.sin(phase)+.22*sine(z,hz*2.013)+.44*sine(z,hz*.5))
        if hot:
            y+=.35*cut('chip2',t,.007,1.42,740,7910)
        else:
            y+=.32*cut('rack',t,5.804,.92,135,4330)+.46*body(t,111,.107)
            y+=.079*decay(t,376,4190,.291)
        save(name,y)
    t=clock(.32)
    save('hurt',1.14*body(t,72,.084)+.58*cut('bump1',t,.007,.77,41,910)+.61*decay(t,149,2740,.037))

def motors(cut,save):
    # Re-pitch a diesel ground loop and a separate track layer by engine
    # load and speed. Alien hover vehicles use a low split turbine.
    t=clock(2.77)
    stroke=TAU*(31.08*t+.083*np.sin(7.43*t)+.044*np.sin(9.27*t))
    diesel=.38*cut('pickup1',t,.041,.86,39,2560)+.56*cut('muscle1',t,.151,.93,45,2190)
    diesel+=.32*cut('anvil',t,.183,.82,39,1560)
    diesel+=.33*np.sin(stroke*2)+.18*np.sin(stroke*3-.49)+.13*np.sin(stroke*5)
    diesel+=.32*noise(t,598,3209)*(.5+.5*np.cos(stroke*2))**8
    save('diesel',diesel,True)
    t=clock(2.41)
    link=TAU*(15.88*t+.075*np.sin(7.21*t)+.033*np.sin(12.5*t))
    plates=(.5+.5*np.cos(link))**8
    save('tracks',.53*cut('gravel',t,.127,.74,89,2760)+
         plates*(.49*noise(t,112,538)+.36*noise(t,1235,6810))+
         .14*noise(t,107,1170)*np.cos(link*1.18),True)
    t=clock(2.79)
    phase=TAU*64.71*t+.76*np.sin(10.73*t)
    y=.74*cut('talon',t,.018,.82,47,3410)+.56*cut('needle',t,.3,.81,97,4130)
    y+=.32*np.sin(phase*1.53)+.27*np.sin(phase*1.58)+.19*np.sin(phase*3.1)
    save('hover',y,True)

def interceptor(cut,save):
    # The Vesper and Mako share weapon commands. Only the Vesper's
    # discharge has this high-speed induction arc under the feed mechanism.
    for i in range(3):
        t=clock(.23)
        twist=TAU*((177+19*i)*t+(718+84*i)*.018*(1-np.exp(-t/.018)))
        sweep=(np.sin(twist)+.56*np.sin(twist*1.57)+.31*np.sin(twist*2.97))
        y=cut('plasma',t,.043,1.97+i*.141,246,7350)*np.exp(-t/.087)
        y+=.94*cut('shots',t,[3.036,6.021,9.021][i],1.28,79,6430)
        y+=1.36*sweep*np.exp(-t/.052)+1.07*body(t,105,.043,2.1)
        save('spire'+str(i),band(y+.47*decay(t,741,6610,.023),43,6410))
    t=clock(.77)
    y=.89*cut('missile',t,0,1.17,163,7400)+.71*cut('pulse',t,.008,1.41,59,6410)
    y+=.45*cut('needle',t,.183,1.13,315,7460)*np.exp(-t*3)+1.9*body(t,73,.124,1.85)
    save('torpedo',y)

def chorus(cut,save):
    # The Choir carries three resonators with different dispersions.
    # Take the common armature clack from the same mechanism as the
    # Guard weapons. Each voice closes around a different overtone.
    for i in range(2):
        t=clock(.55)
        # Splinter opens into a fan of short, scattering glass harmonics.
        crystals=fibres(t,29,.003,.138,1230,8130)*np.exp(-t*8)
        for n in range(9):
            u=np.maximum(0,t-rng.uniform(.004,.045))
            hz=(291+n*129)*rng.uniform(.93,1.08)
            f=TAU*hz*(u+.045*(1-np.exp(-u/.031))+.039*u*u)
            crystals+=(np.sin(f)+.53*np.sin(f*1.571))*smooth(u/.002)*np.exp(-u/.081)
        y=.84*cut('plasma',t,.02,.768+.052*i,53,7300)*np.exp(-t/.293)
        y+=.48*crystals+2.03*body(t,88-8*i,.104,1.81)
        y+=.69*decay(t,89,670,.119)+1.4*decay(t,536,8360,.032)
        y+=delayed(.56*cut('rupture',t,.048,1.18,127,3740),.029)*np.exp(-t/.213)
        # A quieter return coincides with the operator's fore-arm.
        u=np.maximum(0,t-.192)
        y+=.46*delayed(cut('rack',t,5.795,1.31,192,4570),.201)
        y+=.37*sine(u,194,3650*u*u)*smooth(u/.031)*np.exp(-u/.084)
        save('splinter'+str(i),y)

        t=clock(.68)
        # Lumen goes the other way, settling on a nearly pure pitch.
        f=TAU*(177+14*i)*(t+.108*(1-np.exp(-t/.024)))
        beam=np.sin(f+.48*np.sin(f*1.503))+.43*np.sin(2.02*f+.18)+.21*np.sin(3.017*f)
        y=.936*beam*smooth(t/.002)*np.exp(-t/.116)+1.87*body(t,87+5*i,.089,2.4)
        y+=1.38*decay(t,1220,8790,.016)+.72*cut('whip',t,0,1.34+.096*i,293,8780)
        y+=.52*cut('pulse',t,.002,.85+.089*i,119,6620)*np.exp(-t/.37)
        y+=.28*delayed(decay(t,490,5800,.126,.041),.047)
        y+=.52*delayed(cut('shots',t,3.036,1.05,73,4810),.002)
        y+=.49*delayed(cut('wash',t,.009,.811,147,5430),.044)
        y+=.24*delayed(beam,.037)*np.exp(-t/.147)+.143*delayed(beam,.081)*np.exp(-t/.13)
        save('lumen'+str(i),y)

        t=clock(.29)
        # Whisper is short enough to allow fast pistol follow-ups.
        f=TAU*((257-22*i)*t+15*(1-np.exp(-t/.015)))
        spark=np.sin(f+.66*np.sin(1.47*f))+.43*np.sin(1.51*f)
        y=1.48*body(t,147+11*i,.057)+.99*spark*smooth(t/.003)*np.exp(-t/.071)
        y+=.49*cut('plasma',t,.008,1.56,321,8130)*np.exp(-t/.141)
        y+=.39*cut('rack',t,5.811,1.45,129,6410)+.72*decay(t,312,7210,.017)
        y+=.32*decay(t,126,1260,.046)
        save('whisper'+str(i),y)
    t=clock(.32)
    flick=cut('rack',t,3.051,1.17,690,8130)
    y=.53*flick+.37*delayed(flick,.091)+.59*decay(t,246,4210,.113,.039)
    y+=sine(t,335,3160*t*t)*smooth(t/.073)*np.exp(-t/.097)
    save('echo',y)

def shore(cut,save):
    # A hand sculls through open water, followed by little bubbles of
    # displaced air. This is separate from the boot steps on wet stone.
    for i in range(2):
        t=clock(.49)
        splash=cut('spray',t,1.54*i+.13,.732+i*.104,130,5180)
        y=splash*smooth(t/.11)*np.exp(-t/.298)+.64*decay(t,66,472,.248,.085)
        y+=.104*fibres(t,37,.029,.241,390,4910)*np.exp(-t/.25)
        y+=.56*delayed(decay(t,95,332,.185,.092),.122)
        for n in range(54):
            u=np.maximum(0,t-rng.uniform(.039,.413))
            shape=smooth(u/.004)*np.exp(-u/rng.uniform(.011,.026))
            y+=shape*sine(u,rng.uniform(152,811),rng.uniform(3100,17900)*u*u)*rng.uniform(.096,.49)
        save('swim'+str(i),y)
    # Loaded teeth in the turret bearing. A separate layer from the
    # track clatter, even when the hull is stationary.
    t=clock(1.66)
    f=TAU*219*t+.29*np.sin(t*23.31)+.17*np.sin(t*77.14)
    drive=np.sin(f)+.44*np.sin(f*2+.11)+.24*np.sin(f*5.03)+.18*np.sin(f*6.87)
    y=.52*drive+.33*noise(t,220,1860)+.17*noise(t,440,4780)
    y+=.56*cut('gravel',t,.947,1.18,121,1610)
    save('traverse',y,True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('takes',type=Path)
    parser.add_argument('--base',type=Path,default=GAME)
    args=parser.parse_args()
    source=Library(args.base,args.takes)
    bank=Bank()
    for make in (guns,energy,handling,ground,impacts,feedback,motors,interceptor,chorus,shore):
        make(source.cut,bank.add)
    bank.write()
