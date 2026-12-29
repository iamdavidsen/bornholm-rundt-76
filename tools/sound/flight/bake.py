"""Adapt isolated effects from the two Bornholm films to in-game point sources.

The browser needs only the baked bank and cue table. The film sources are not
distributed. Rebuild inside the production workspace with NumPy, scipy and
soundfile. All effects are original, with no voice, score or final mix audio.
"""
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy import ndimage, signal
import soundfile as sf

GAME = Path(__file__).resolve().parents[3]
OUT = GAME / 'public/audio/flight'
OUT.mkdir(exist_ok=True, parents=True)
SR = 48000
RATE = 24000
GUARD = 1200
catalog = {}
bank = [np.zeros(GUARD)]
samples = lambda t: int(round(t * SR))
clock = lambda t: np.arange(samples(t)) / SR
unit = lambda a: a / max(1e-8, np.sqrt(np.mean(a*a)))
def osc(t, hz, drift=.0):
    return np.sin(2*np.pi*hz*t + drift)
def band(y, lo, hi):
    return signal.sosfiltfilt(signal.butter(3, [lo, hi], btype='bandpass', fs=SR, output='sos'), y)
def smooth(t):
    x = np.clip(t,0,1)
    return x*x*(3-2*x)

@lru_cache(maxsize=7)
def source(name):
    show = 'crosswind' if name == 'lensing' else 'watchtower'
    path = GAME.parent / show / 'sound/assets' / (name+'.wav')
    x, sr = sf.read(path,always_2d=True)
    assert sr == SR
    return .57*x[:,0]+.43*x[:,1]

def cut(name, head, length, lo=50, hi=9700, rate=1., even=False):
    a=source(name)
    p=samples(head)+clock(length)*(rate*SR)
    i=np.floor(p).astype(int)
    assert min(i)>=0 and max(i)+1<len(a), name
    x=band(a[i]+(a[i+1]-a[i])*(p-i),lo,hi)
    if even:
        local=np.sqrt(np.maximum(0,ndimage.uniform_filter1d(x*x,samples(.26))))
        x/=np.maximum(local,np.mean(local)*.28)**.81
    return unit(x)

def save(name, y, loop=False):
    # Decimate after summing and keep an integer 10 ms grid at the
    # loop heads, including on hardware resampling 24 kHz to 44.1 kHz.
    y=signal.resample_poly(band(y,32,10400),1,2)
    if loop:
        n=int(.26*RATE)
        g=smooth(np.arange(n)/(n-1))
        y[:n]=y[-n:]*np.sqrt(1.-g)+y[:n]*np.sqrt(g)
        y=y[:-n]
        level=.145
        y=unit(y-np.mean(y))*level
    else:
        t=np.arange(len(y))/RATE
        y*=smooth(t/.003)*smooth((t[-1]-t)/min(.183,t[-1]*.34))
        transient=np.sqrt(ndimage.uniform_filter1d(y*y,round(RATE*.093),mode='constant').max())
        y*=.181/transient
    # Leave headroom for several nearby emitters. Duplicate both sides
    # of each circular boundary before the browser's resampling filter.
    y=.901*np.tanh(y/.901)
    assert len(y)%(RATE//100)==0 and len(y)>2*GUARD
    bank.append(y[-GUARD:] if loop else np.zeros(GUARD))
    catalog[name]=(sum(map(len,bank)),len(y))
    bank.extend([y,y[:GUARD] if loop else np.zeros(GUARD)])

def engines():
    # The jet's turbine intake and loud aft cone are independently panned.
    # No pass-by pitch is stored here. All motion is applied in the game.
    d=4.26
    t=clock(d)
    exhaust=cut('fire',6.32,d,62,8190,even=True)
    low=cut('gust',12.15,d,37,935,even=True)
    after=cut('thermal',.79,d,57,9470,1.14,True)
    swirl=osc(t,129.,.23*osc(t,1.41))+.26*osc(t,399.7)
    burner=.73*exhaust+.486*low+.483*after+.133*swirl
    save('burner',burner*(.9+.08*osc(t,2.77)+.063*osc(t,5.21)),True)

    d=3.46
    t=clock(d)
    compressor=cut('spool',11.77,d,373,9800,1.038,True)
    shear=cut('canopy',4.38,d,910,9730,1.117,True)
    spindles=osc(t,846.,.61*osc(t,1.941))+.39*osc(t,1653.3,.27*osc(t,2.3))
    save('intake',.83*compressor+.28*shear+.141*spindles,True)

    d=3.46
    t=clock(d)
    skin=cut('depth',16.43,d,57,4280,.966,True)
    wind=cut('thermal',5.51,d,261,5700,1.27,True)
    ph=.389*osc(t,6.01)
    call=.38*osc(t,238.1,ph)+.254*osc(t,476.5,ph*2)
    save('needle',.94*skin+.357*wind+call,True)

    d=3.26
    t=clock(d)
    air=cut('depth',18.64,d,74,2180,1.36,True)
    field=cut('lensing',4.08,d,189,5760,.84,True)
    buzz=osc(t,5.17+.18*osc(t,.34))
    shell=osc(t,371.,.51*buzz)+.87*osc(t,578.,.73*buzz)
    save('talon',.63*field+(.52+.129*buzz)*air+.176*shell,True)

    d=4.76
    t=clock(d)
    # The opposing Field arms beat against one another on the Anvil.
    gravity=cut('lensing',8.24,d,46,1490,.747,True)
    growl=cut('depth',6.27,d,48,2820,.739,True)
    arms=sum(osc(t,f,.43*osc(t,1.08))+.56*osc(t,f*2.117)+.31*osc(t,f*3.93)
             for f in (39.87,40.71))
    save('anvil',.61*gravity+.612*growl+.361*arms,True)

    d=2.06
    save('rocket',.78*cut('motors',1.64,d,113,8830,1.073,True)+
         .551*cut('thermal',11.73,d,56,8870,1.11,True),True)

def blast(d,hz=80):
    t=clock(d)
    return unit(np.exp(-7.3*t)*osc(t,hz*.56,11*(1-np.exp(-21*t))))*smooth(t/.012)

def spots():
    # Mix and print each report at its acoustic origin. Ripples and town
    # returns are added separately according to the moving listener.
    d=.63
    t=clock(d)
    hull=cut('vulcan',1.135,d,44,9150,.917)*smooth((.278-t)/.048)
    spin=cut('vulcan',2.477,d,276,9850,1.21)*smooth((t-.165)/.145)
    save('aaa',hull+.51*spin+.174*blast(d,154))
    d=.51
    t=clock(d)
    save('gun',cut('vulcan',6.192,d,77,9270,1.17)*smooth((.291-t)/.06)+
         .37*cut('vulcan',7.062,d,309,9810,1.13)*smooth((t-.158)/.094))
    d=1.14
    save('tank',.973*cut('blast',.4,d,31,6220,1.19)+.46*blast(d,111)+
         .171*cut('rail',3.874,d,395,9740,1.071))
    d=.81
    save('sam',.61*cut('motors',1.005,d,59,8920,1.18)+.481*cut('blast',.402,d,60,2960)+
         .16*cut('rail',1.414,d,560,9630,1.11))
    d=.56
    save('missile',.81*cut('rail',3.862,d,84,9060,1.19)+.63*cut('motors',5.075,d,85,8600,1.083))
    d=.49
    save('plasma',cut('arc',.076,d,125,9900,1.273)+.291*blast(d,243))
    d=1.09
    save('pulse',cut('arc',2.87,d,62,9480,.944)+.57*cut('lensing',14.483,d,159,6840,1.28)+.41*blast(d))
    d=.32
    save('flare',cut('rail',5.533,d,245,8970,1.47)+.47*cut('thermal',5.21,d,530,8810))
    d=1.71
    save('jet',cut('blast',7.118,d,32,7080,1.09)+.443*blast(d,97)+
         .298*cut('rending',5.811,d,172,9270,1.2))
    d=1.54
    save('rupture',cut('blast',16.142,d,41,6910,.946)+.65*cut('arc',.071,d,91,8790,.783)+
         .38*cut('lensing',3.79,d,336,8450,1.123)+.46*blast(d))
    d=.83
    save('detonation',cut('blast',.412,d,71,3970,1.315)+.31*blast(d,113))
    d=1.34
    save('breach',cut('lensing',.071,d,61,7530,1.3)+.491*cut('depth',7.92,d,64,3510,1.151)+
         .256*cut('arc',.89,d,297,8867,1.29)[::-1])
    d=1.16
    save('takeoff',cut('rail',10.402,d,73,9880,.911)+.385*cut('thermal',10.09,d,31,7620,.89))
    d=.71
    # Close passage has a sharp pressure front followed by turbulent air.
    t=clock(d)
    air=cut('gust',6.87,d,36,4627,.823)
    save('wash',air*np.exp(-3.92*t)+.371*blast(d,121)+.2*cut('fire',1.341,d,80,2540,1.19))
    d=.24
    t=clock(d)
    snap=cut('thermal',.731,d,434,7600,1.04)
    save('whip',snap*np.exp(-13.11*t)+.111*osc(t,917.,-1412.*t*t)*np.exp(-15.7*t))

if __name__=='__main__':
    engines()
    spots()
    y=np.concatenate(bank)
    sf.write(OUT/'intercept.wav',y,RATE,subtype='PCM_16')
    with (GAME/'src/audio/flightBank.ts').open('w',encoding='utf-8') as f:
        f.write('// Baked by tools/sound/flight/bake.py. Mono source frames with circular guard samples.\n')
        f.write(f'export const flightHz={RATE}\nexport const flightBank={{\n')
        for k,(offset,n) in catalog.items():
            f.write(f'  {k}:[{offset},{n}],\n')
        f.write('} as const\n')
    print(f'{len(catalog)} clips in {len(y)/RATE:.2f} seconds, {y.nbytes//4} bytes PCM')
