"""Cut the film's private recordings into two small, seamless Web Audio sample banks.

Run from the root of the project after the film audio sessions are present:
    .venv-bornholm/bin/python -B game/tools/sound/build.py
Publishes the FLAC banks, matching PCM fallbacks and src/audio/bank.ts.
"""
from pathlib import Path
import math
import os
import sys
import json
from lossless import rebuild

os.environ['OPENBLAS_NUM_THREADS'] = '1'
GAME = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(GAME.parent / 'production' / 'sound'))

import numpy as np
from scipy import signal
import soundfile as sf
from engine import Drive, get_region
from dsp import (F, SR, TAU, bpf, cut, delay, even, fade, hpf, lay, lpf, normal,
                 peak, ramp, read, respeed, rms, samples, smooth)

PUBLIC = GAME / 'public' / 'sound'
INDEX = GAME / 'src' / 'audio' / 'bank.ts'
RNG = np.random.default_rng(7633)
# Each region is a real take in the film editor's crank-angle coordinate system.
# Separate pulls, lifts and idle beds keep high-rpm rasp out of low-speed driving.
REGIONS = {
    'gt':    [(0,'idle'), (0,'pull'), (0,'pull'), (0,'pull'), (0,'scream'), (0,'pull'), (0,'pull'), (0,'lift')],
    'rs':    [(1,'idle'), (1,'lope'), (1,'pull'), (1,'roar'), (1,'pull'), (1,'scream'), (1,'lope'), (1,'lift')],
    'rally': [(2,'idle'), (2,'pull'), (2,'pull'), (2,'pull'), (2,'pull'), (2,'pull'), (2,'pull'), (2,'pull')],
    'wedge': [(3,'idle'), (1,'lope'), (2,'wedge'),(2,'wedge'),(2,'wedge'),(2,'wedge'),(2,'wedge'),(1,'lift')],
    'dune':  [(2,'idle'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull')],
    'pickup':[(1,'idle'),(1,'lope'),(1,'lope'),(1,'pull'),(1,'pull'),(1,'roar'),(1,'lope'),(1,'lift')],
    'sprint':[(2,'idle'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull'),(2,'pull')],
    'muscle':[(3,'idle'),(1,'lope'),(1,'pull'),(1,'roar'),(1,'roar'),(1,'scream'),(1,'lope'),(1,'lift')],
    'arrow': [(0,'idle'),(0,'pull'),(0,'pull'),(0,'scream'),(0,'scream'),(0,'pull'),(0,'pull'),(0,'lift')],
    'estate':[(2,'idle'),(0,'pull'),(0,'pull'),(0,'pull'),(0,'pull'),(0,'pull'),(2,'pull'),(0,'lift')],
}
BASE_RPM = {
    'gt':    [1030, 2050, 3230, 4470, 5700, 6970, 2720, 5460],
    'rs':    [1000, 1930, 3290, 4400, 5860, 7300, 2680, 5230],
    'rally': [1060, 2150, 3150, 4330, 5540, 6870, 2830, 5520],
    'wedge': [1010, 1980, 3220, 4260, 5510, 6850, 2730, 5200],
    'dune':  [1040, 1960, 3180, 4420, 5770, 6950, 2480, 5780],
    'pickup':[960,  1650, 2530, 3240, 4220, 5290, 2460, 4400],
    'sprint':[1070, 2360, 3470, 4860, 6340, 7910, 3490, 6580],
    'muscle':[980,  1740, 2790, 3570, 4730, 5910, 2670, 4880],
    'arrow': [1150, 2580, 3850, 5420, 6990, 8650, 3560, 6710],
    'estate':[1010, 2070, 3030, 3910, 5060, 6410, 2680, 5240],
}


def splice(x, count, fade_time=.12, angular=False):
    """Continue seamlessly across the boundary using a raised-cosine splice."""
    n = min(len(x)-count, samples(fade_time))
    assert n > 0
    a = x[:count].copy()
    f = smooth(0, 1, ramp(n, 0, 1))
    # A matched motor overlap has a different RMS from a pair of diffuse sounds.
    b = x[count:count+n]
    rho = np.mean(a[:n]*b) / (rms(a[:n])*rms(b)) if angular else 0
    curve = ((1-f)**2 + f*f + 2*f*(1-f)*max(-.48, rho))**-.5
    if a.ndim > 1:
        f, curve = f[:,None], curve[:,None]
    a[:n] = ((1-f)*b + f*a[:n]) * curve
    return a


class Atlas:
    def __init__(self, name, rate, stereo=False):
        self.name = name
        self.clips = []
        self.rate = rate
        self.stereo = stereo
        self.table = {}
        self.length = 0

    def add(self, name, x, loop=False):
        assert np.isfinite(x).all() and (x.ndim == 2) == self.stereo
        assert name not in self.table
        # The waveform extends a little beyond each marker so browser-side
        # sample-rate conversion sees the continuation of the loop at the seam.
        pad = 144
        q = SR // math.gcd(SR,self.rate)
        x = x[:len(x)//q*q]
        pre = np.pad(x, ((pad,pad),) + ((0,0),)*(x.ndim-1), 'wrap' if loop else 'constant')
        block = signal.resample_poly(pre,self.rate,SR,axis=0).astype(F)
        g = pad * self.rate // SR
        block = fade_edges(block,g)
        if abs(block).max()>.97:
            block = peak(block,.97)
        self.table[name] = (self.length + g, len(block)-2*g)
        self.length += len(block)
        self.clips.append(block)
        return len(block) - 2*g

    def loop(self, name, x, level=.16, edge=.21):
        z=splice(x,len(x)-samples(edge),edge)
        self.add(name,normal(np.tanh(normal(z,.36)),level),True)

    def shot(self,name,x,level=.90):
        x=fade(hpf(x,34),.003,min(.079,len(x)/SR*.19))
        self.add(name,peak(x,level))

    def export(self):
        y=np.concatenate(self.clips)
        dither=(RNG.random(y.shape,dtype=F)-RNG.random(y.shape,dtype=F))/65536
        path = PUBLIC / (self.name+'.wav')
        sf.write(path,y+dither,self.rate,subtype='PCM_16')
        rebuild(path)
        print(f'{path.name}: {len(self.table)} clips, {len(y)/self.rate:.2f} s, {path.stat().st_size/1e6:.3f} MB')
        return path.stat().st_size


def fade_edges(x,n):
    x[:n]*=np.linspace(0,1,n).reshape((n,)+(1,)*(x.ndim-1))
    x[-n:]*=np.linspace(1,0,n).reshape((n,)+(1,)*(x.ndim-1))
    return x


class ConstantDrive(Drive):
    """Use the film's adaptive granular performance editor at one shaft speed."""
    def __init__(self, body, slot):
        self.body, self.slot = body, slot
        self.car = int(body in ('wedge','rs'))
        self.rng = np.random.default_rng(4763 + 593*list(REGIONS).index(body)+slot*31)
        reference = BASE_RPM[body][slot]
        seconds = (2.53,1.58,1.79,1.85,1.91,2.13,1.56,1.72)[slot]
        self.cycles = round(reference/120*seconds)
        # Exact integer 720-degree engine cycles. Also exact integer samples
        # when converting to the 32 kHz bank or a 44.1/48 kHz audio context.
        self.count = round(SR*120*self.cycles/reference/480)*480
        self.speed = self.cycles*120*SR/self.count
        self.n = self.count+samples(.42)
        self.rpm=np.full(self.n,self.speed,F)
        self.drpm=np.zeros(self.n,F)
        self.load=np.full(self.n,.90 if slot<6 else .08,F)
        self.phase=np.arange(self.n)*(self.cycles/self.count)
        self.rate=np.ones(self.n,F)

    def region(self,i,role):
        src, name=REGIONS[self.body][self.slot]
        if role=='mouth':
            if self.body=='gt' and self.slot in (3,5): name='scream'
            if self.body=='gt' and self.slot==4: name='pull'
            if self.body=='rs' and self.slot in (2,4): name='roar'
            if self.body=='rs' and self.slot==3: name='pull'
            if self.body=='wedge' and self.slot in (2,3,4,5): src,name=1,'roar'
            if self.body=='pickup' and self.slot in (3,4,5): src,name=1,'roar'
            if self.body=='muscle' and self.slot in (2,3,4): src,name=2,'wedge'
            if self.body in ('dune','sprint') and self.slot in (3,4,5): src,name=0,'pull'
            if self.body=='estate' and self.slot in (1,2,3,4,5): src,name=2,'pull'
            if self.body=='arrow' and self.slot in (2,3,4,5): src,name=2,'wedge'
        return get_region(src,name)

    def chamber(self):
        # Exhaust pulse spacing and unequal pipe lengths for each car. The R4
        # has a 1-3-4-2 order. The flat and crossplane eights get distinct banks.
        firing, width, colour, base = {
            'gt':    ([1,5,3,6,2,4],.00032,1.12,117),
            'rs':    ([1,8,4,3,6,5,7,2],.00085,.88,92),
            'rally': ([1,3,4,2],.00042,1.29,135),
            'wedge': ([1,5,4,8,3,7,2,6],.00028,1.01,104),
            'dune':  ([1,4,3,2],.00151,.98,125),
            'pickup':([1,5,4,2,6,3,7,8],.00108,.71,76),
            'sprint':([1,3,4,2],.00028,1.52,162),
            'muscle':([1,8,4,3,6,5,7,2],.00137,.84,82),
            'arrow': ([1,7,5,11,3,9,6,12,2,8,4,10],.00017,1.42,145),
            'estate':([1,2,4,5,3],.00067,1.05,107),
        }[self.body]
        order=np.floor(len(firing)*self.phase).astype(int)
        idx=np.flatnonzero(np.diff(order)>0)+1
        seq=np.take(firing,order[idx]%len(firing))
        bank=np.where(seq%2,1,-1) if self.body in ('rs','pickup','muscle') else np.where(seq>len(firing)/2,1,-1)
        offset=width*(1+bank)/2 + seq*.000046 + self.rng.normal(0,.000062,len(idx))
        level=(.89-.11*bank)*self.rng.normal(1,.109,len(idx))
        pulse=np.zeros(self.n,F)
        np.add.at(pulse,(idx+np.rint(offset*SR).astype(int)).clip(0,self.n-1),level)
        t=np.arange(samples(.044))/SR
        ir=sum(h*np.sin(TAU*f*t)*np.exp(-t*1000/q) for f,h,q in
               [(base,1,11.3),(167*colour,.67,7.4),(407*colour,.55,4.7),
                (788*colour,.41,2.7),(1641*colour,.36,1.5)])
        ir+=self.rng.normal(0,.33,len(t))*np.exp(-t/.00047)
        y=signal.oaconvolve(pulse,ir,'full')[:self.n]
        return normal(hpf(np.tanh(.75*y).astype(F),43),1)

    def perform(self):
        body=self.granulate('body')
        mouth=self.granulate('mouth')
        tone={'gt':1.06, 'rs':.87, 'rally':1.21, 'wedge':.96, 'dune':1.14, 'pickup':.67,
              'sprint':1.35, 'muscle':.84, 'arrow':1.5, 'estate':.91}[self.body]
        upper=normal(hpf(mouth,1060*tone),1)
        x=normal(body,1)
        x+=upper*(.21 if self.slot>=6 else .29 if self.slot!=0 else .10)
        # The six new manifolds use the recordings for induction texture, with
        # their own cylinder count, exhaust routes and intake box resonance.
        if self.body in ('arrow','estate'):
            x=normal(hpf(x,720 if self.body=='arrow' else 410),.48)
        x+=self.chamber() * {'gt':.32,'rs':.47,'rally':.30,'wedge':.40,'dune':.94,
                              'pickup':.71,'sprint':.60,'muscle':.97,'arrow':.98,'estate':1.18}[self.body]
        if self.body=='muscle':
            x+=.65*lpf(x,243,2)+.32*bpf(mouth,410,660)
            x=np.tanh(.98*x)
        if self.body=='pickup':
            x=.85*lpf(x,1420,2)+.24*x+.59*lpf(x,198,2)
        if self.body=='sprint':
            x+=.48*normal(bpf(mouth,925,3240),1)
        if self.body=='dune':
            x+=.37*delay(lpf(x,1100,2),.0029)[:len(x)]
        if self.body=='arrow':
            x+=.72*normal(bpf(mouth,1620,5130),1)
        if self.body=='estate':
            x=.86*lpf(x,2100,2)+.26*x+.31*bpf(x,196,435)
        if self.body in ('rs','wedge'):
            x+=lpf(x,300,1)*(.46 if self.body=='rs' else .26)
        if self.slot>=6:
            # Closed butterflies under engine braking and a softer intake.
            x=lpf(x,2820,1)+.26*hpf(mouth,460)
        x=even(hpf(x,37),.14,.36,.91)
        x=np.tanh(.485*x)
        x=lpf(x,9400*tone,3)
        x=splice(x[samples(.158):],self.count,.193,True)
        return normal(x,.167)


def motor_bank(bank):
    motors={}
    for body,refs in REGIONS.items():
        spec=[]
        for j in range(len(refs)):
            d=ConstantDrive(body,j)
            sig=d.perform()
            label=f'{body}{j}'
            n=bank.add(label,sig,True)
            rpm=120*d.cycles*bank.rate/n
            assert abs(d.speed-rpm)<.00001
            spec.append([label, round(rpm,7)])
        motors[body]=spec
        print(body, ' '.join(str(round(x[1])) for x in spec))
    return motors


def spot(duration, *events):
    x=np.zeros(samples(duration),F)
    for t,clip,level in events:
        lay(x,peak(clip),t,level)
    return x


def foley(bank):
    # Grip develops from a subdued scrub through a full sliding squeal.
    fr=read('friction',True)
    scrub=fr[samples(.17):samples(2.07),0]
    howl=fr[samples(4.37):samples(8.13),1]
    bank.loop('rubber',even(hpf(scrub,172),.22,.39),edge=.177)
    bank.loop('squeal',even(hpf(howl,215),.21,.39),edge=.24)
    stone=read('quarryroll',True)[samples(1.34):samples(6.32),0]
    bank.loop('gravel',even(hpf(stone,138),.24,.45))
    # Wheel arch contact below the higher individual pebble strikes.
    dirt=read('friction')[samples(13.23):samples(15.15)]
    grass=read('dunes')[samples(1):samples(5.58)]
    grass=.73*even(bpf(grass,70,1330),.23,.51)
    for i in [0,1]:
        lay(grass,even(bpf(fade(dirt,.15,.13),109,2460),.22,.37),2.02*i,.58)
    bank.loop('loose',grass)
    air=read('wind',True)[samples(.9):samples(8.18)]
    tyre=normal(bpf(read('cockpit')[samples(.62):samples(6.32)],60,4000),1)
    tyre+=.61*even(hpf(air[:len(tyre),0],470),.36,.51)
    tyre+=.48*even(bpf(air[:len(tyre),1],104,562),.39,.51)
    bank.loop('paving',even(tyre,.31,.38))
    # Split the rapid tread hiss from independent wet spray droplets.
    splashes=read('baltic')[samples(13.54):samples(19.22)]
    spray=even(hpf(splashes,910),.15,.42)
    spray+=1.36*even(hpf(air[:len(spray),1],1432),.12,.33)
    bank.loop('spray',spray)
    for j,key in enumerate((1.386,2.247,3.686,4.045,5.762,6.69)):
        bank.shot('chip'+str(j),hpf(cut('shingle',key-.022,key+.178,edges=(.002,.04)),292))
    for j,key in enumerate((8.94,9.60,10.54,11.61)):
        click=hpf(cut('machinery',key-.091,key+.233,pitch=1.09),81)
        jar=lpf(cut('shingle',5.714,6.06,pitch=.89 if j%2 else 1.08),544)
        thud=lpf(cut('backfire',1.332,1.58,pitch=.94),198)
        bank.shot('shift'+str(j),spot(.39,(0,click,.92),(.029,jar,.59),(.013,thud,.44)))
    for j,(at,end) in enumerate(((.195,.423),(.473,.678),(1.057,1.34),
                                 (1.394,1.6),(5.205,5.412),(6.148,6.32))):
        crack=hpf(cut('backfire',at-.012,end,pitch=1.08,edges=(.002,.043)),74)
        low=lpf(cut('backfire',.18,.413,pitch=.73,edges=(.002,.048)),389)
        a=[.65,.91,1.38,1.849,2.14,2.54][j]
        spit=hpf(cut('overrun',a,a+.284,edges=(.004,.04)),410)
        # A sharp second outlet and a tuned pressure pulse stand clear of
        # sustained intake sound even when the clutch is out for only 100 ms.
        crack+=.85*hpf(crack,1530)
        bank.shot('pop'+str(j),spot(.35,(0,crack,1),(0,low,.55),(.030,spit,.38),
                                      (.016,body_note(74+3*j,.186),.38)))
    for j,key in enumerate((.434,5.282)):
        stroke=cut('suspension',key-.018,key+.82,pitch=.91+ .20*j,edges=(.002,.17))
        plate=cut('shingle',5.728,6.05,pitch=.92+.3*j)
        bank.shot('land'+str(j),spot(.87,(0,stroke,1),(.064,plate,.32),
                   (.009,body_note(63+j*5,.36),.37)))
    for j,key in enumerate((.434,5.282,5.576,.698)):
        tap=cut('suspension',key-.018,key+.132,edges=(.003,.035))
        bank.shot('bump'+str(j),lpf(tap,1370))
    steel=cut('armco',.963,1.57,edges=(.002,.133))
    shell=lpf(cut('armco',.984,1.56,pitch=.52,edges=(.004,.18)),2630)
    fold=bpf(cut('suspension',.568,.982,pitch=.76),43,900)
    glass=hpf(cut('safetyglass',.263,1.74,edges=(.003,.18)),245)
    bank.shot('crash',spot(1.55,(0,steel,1),(.021,shell,.71),(.066,fold,.42),
                             (.037,glass,.51),(.015,body_note(49,.6),.61)))
    bank.shot('bang',spot(.84,(0,respeed(steel,1.38),.68),(.009,fold,.72),
                              (.011,body_note(73,.41),.51)))
    bank.shot('scrape',hpf(cut('scrape',2.45,3.44,edges=(.012,.118)),112))
    bank.shot('shutter',cut('shutter',.326,.815,edges=(.003,.08)))
    bank.shot('relay',cut('machinery',9.564,9.741,pitch=1.41,edges=(.003,.013)))
    bank.shot('gull',hpf(cut('baltic',6.452,8.822,edges=(.136,.16)),689))
    bank.shot('birds',hpf(cut('roundchurch',3.04,5.66,edges=(.131,.27)),1110))
    for j,(at,ch) in enumerate(((14.334,0),(19.892,1))):
        x=read('wind',True)[samples(at-.14):samples(at+.247),ch]
        t=np.arange(len(x))/SR-.14
        x=bpf(x,91,4680)
        bank.shot('rush'+str(j),x*np.exp(-np.abs(t/.089)**1.43))


def body_note(frequency,t60):
    t=np.arange(samples(t60))/SR
    y=np.sin(TAU*(frequency*t+1.09*(1-np.exp(-43*t))))*np.exp(-6.9*t/t60)
    return fade(y,.003,.022)


def stereo(bank):
    wave=read('baltic',True)[samples(13.19):samples(24.34)]
    bank.loop('tide',hpf(wave,85),edge=.72)
    woods=read('dunes',True)[samples(.5):samples(8.88)]
    bank.loop('meadow',hpf(woods,73),edge=.67)
    air=read('wind',True)[samples(1.73):samples(7.99)]
    body=even(bpf(air,78,308),.48,.46)
    hiss=even(hpf(air,476),.36,.48)
    bank.loop('wind',body*.83+hiss*.74,edge=.38)
    inn=read('cockpit',True)[samples(7.57):samples(12.04)]
    bank.loop('cabin',bpf(inn,43,3700),edge=.32)


def main():
    PUBLIC.mkdir(exist_ok=True,parents=True)
    dry,air = Atlas('paddock',32000),Atlas('island',24000,True)
    motors=motor_bank(dry)
    foley(dry)
    stereo(air)
    byte_count=dry.export()+air.export()
    assert byte_count <= 15_500_000,byte_count
    # All markers are integer frames at the corresponding bank rate.
    out=['// Generated from original film audio by tools/sound/build.py.',
         '// Clip markers are [start, length] in PCM frames. Motor pairs give the base rpm.']
    for name,obj in [('dryClips',dry.table),('stereoClips',air.table),('motors',motors)]:
        out.append('export const '+name+' = {')
        out.extend(f'  {k}: {json.dumps(v, separators=(",",":"))},' for k,v in obj.items())
        out.append('} as const\n')
    INDEX.write_text('\n'.join(out))

if __name__=='__main__':
    main()
