"""Prepare the locally generated weather and loose impact takes for the Bornholm driving mix.

Run separately from build.py. The release includes the final bank and
markers. Private source takes live in .work/clouds and stay off the server.
"""
from pathlib import Path
import subprocess
import numpy as np
from scipy import signal
import soundfile as sf

GAME = Path(__file__).resolve().parents[2]
SOURCES = Path(__file__).resolve().parent / '.work' / 'clouds'
RATE = 48000


def take(name):
    x, rate = sf.read(SOURCES / (name + '.wav'))
    assert rate == RATE and x.shape[1] == 2 and np.isfinite(x).all()
    return x


def band(x, lo, hi):
    return signal.sosfilt(signal.butter(3, [lo, hi], btype='bandpass', fs=RATE, output='sos'), x, axis=0)


def level(x, rms):
    return x * (rms / np.sqrt(np.mean(x*x)))


def loop(x, at, duration, edge=.6):
    """Join independent overlapping material at constant power with a quiet seam."""
    n = round(duration*RATE)
    overlap = round(edge*RATE)
    start = round(at*RATE)
    y = x[start:start+n].copy()
    phase = np.linspace(0, np.pi/2, overlap)[:, None]
    y[:overlap] = np.sin(phase)*y[:overlap] + np.cos(phase)*x[start+n:start+n+overlap]
    # Preserve the shape and spacing of individual droplets. Tame the very
    # closest ticks before the browser compressor can duck a whole engine.
    return level(np.tanh(level(y, .23)), .135)


def showers():
    glass = take('glass')
    outside = take('outside')
    # A little body in the outside wash. Keep the high ticks for the closer view.
    garden = band(outside, 116, 12100) + .57*band(outside, 255, 3500)
    screen = band(glass, 198, 10400) + .58*band(glass, 410, 3900)
    # Isolate a restrained hollow patter in the roof take. Its very sparse
    # ticks alone sound too exposed. Fill between them with softened impacts
    # at a different scale, decorrelated from the front glass in time and pitch.
    metal = band(take('roof'), 215, 2850)
    layer = signal.resample_poly(glass[:, ::-1], 3, 2, axis=0)[119000:]
    body = band(layer[:len(metal)], 173, 2460)
    under = level(body, 1) + .14*np.tanh(level(metal, .51))/.36
    return {
        'downfall': loop(garden, .64, 19.87, .87),
        'glass': loop(screen, .36, 15.77, .66),
        'roof': loop(under, 2.01, 17.92, .91),
    }


def collisions():
    """Short individual attacks. The tree landing is triggered on contact."""
    wood = take('timber')
    def location(name):
        x, r = sf.read(GAME.parent / 'production' / 'sound' / 'assets' / (name+'.wav'))
        assert r == RATE and x.shape[1] == 2
        return x
    stones = location('shingle')
    scree = location('quarryroll')

    def hit(src, at, duration, level=.85, rate=1., lo=60, hi=15000):
        x = band(src[round(at*RATE):round((at+duration)*RATE)], lo, hi)
        if rate!=1:
            x = signal.resample_poly(x, 100, round(rate*100), axis=0)
        x[:165] *= np.linspace(0,1,165)[:,None]
        n=min(6000,len(x)//3)
        x[-n:] *= np.linspace(1,0,n)[:,None]
        x = np.tanh(x*1.72/np.max(np.abs(x)))
        return x * (level / np.max(np.abs(x)))

    def layer(a, b, offset):
        y = np.zeros((max(len(a),len(b)+offset),2))
        y[:len(a)] += a
        y[offset:offset+len(b)] += b
        return .902*y/np.max(np.abs(y))

    return {
        'snap': layer(hit(wood,.293,.311,.86,.78), hit(wood,3.8,.61,.62,.94,480), 910),
        'split': layer(hit(wood,3.79,.673,.78,.74), hit(wood,.305,.247,.75,.56), 320),
        'branches': layer(hit(wood,8.739,.856,.82,.87,72), hit(wood,7.36,.584,.37,.73), 7300),
        'tumble': layer(hit(stones,1.298,.71,.83,.88), hit(scree,7.996,.818,.64,.76,290), 1370),
        'clout': layer(hit(stones,5.697,.444,.84,.83), hit(scree,8.69,.55,.69,1.04,220), 2690)
    }


def main():
    sounds = showers()
    sounds.update(collisions())
    dest = GAME / 'public' / 'sound' / 'rain.ogg'
    dest.parent.mkdir(parents=True, exist_ok=True)
    table = ['// tools/sound/showers.py — [start, length] at 48 kHz.',
             'export const showers = {']
    parts = []
    pos = 0
    pad = RATE//10
    for name, x in sounds.items():
        table.append(f'  {name}: [{pos+pad},{len(x)}],')
        block = np.pad(x, ((pad, pad), (0, 0)), 'wrap')
        pos += len(block)
        parts.append(block)
    # Guard intervals are copies of adjacent material across each seam. Opus
    # can use prediction without leaking the previous sound into the loop.
    audio = np.concatenate(parts).astype('<f4')
    assert abs(audio).max() < .97
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','f32le',
                    '-ar',str(RATE),'-ac','2','-i','pipe:0','-c:a','libopus',
                    '-b:a','92k','-vbr','constrained','-application','audio',
                    '-map_metadata','-1',str(dest)],input=audio.tobytes(),check=True)
    table.extend(['} as const',''])
    (GAME / 'src' / 'audio' / 'showers.ts').write_text('\n'.join(table))
    print(f'{len(audio)/RATE:.2f} seconds, {dest.stat().st_size/1e6:.3f} MB')


if __name__ == '__main__':
    main()

