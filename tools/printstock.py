"""Sample the Bornholm film's colour transform for the game.

Run .venv-bornholm/bin/python game/tools/printstock.py from the project root.
The default is the film's Blender 5.2 OCIO configuration. BORN_OCIO can point
to another copy of that configuration. Only the baked table ships.
"""
from pathlib import Path
import sys
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'production/director'))
from proof import agx

SIDE = 41
OUT = ROOT / 'game/src/render/printstock.bin'


def smooth(a, b, x):
    u = np.clip((x-a)/(b-a), 0, 1)
    return u*u*(3-2*u)


def develop(linear):
    # Same Blender linear Rec.709 to display sRGB processor as the offline DI.
    rgb = np.array(linear, dtype='f', order='C', copy=True)
    agx().applyRGB(rgb.reshape(-1, 3))
    y = np.clip(rgb @ np.array([.2126, .7152, .0722], dtype='f'), 0, 1)
    shade = smooth(.64, .035, y)
    sun = smooth(.49, .977, y)
    # Retain low-contrast road detail and distinguish dark cars in tree shade.
    scarlet = smooth(.11, .42, rgb[...,0]-rgb[...,1])*smooth(.09, .43, rgb[...,0]-rgb[...,2])
    # The game's low-cost leaf shader includes baked transmission. Take
    # excess yellow-green out of leaf shadows while retaining sunlit crops.
    green = smooth(.04, .26, rgb[...,1]-rgb[...,2])*(1-smooth(.03,.21,rgb[...,0]-rgb[...,1]))
    chroma = 1.039 - .073*sun - .059*shade + .037*scarlet - .206*green
    trim = (y-.412)*.144*smooth(.94, .72, y)*smooth(.039, .22, y)
    trim -= .022*green
    toe = .018*shade*shade
    rgb = (rgb-y[..., None])*chroma[..., None]+(y+trim+toe)[..., None]
    cold = shade*(.18+.82*smooth(.015, .225, y))
    rgb += cold[..., None]*np.array([-.008, .008, .022])
    rgb += sun[..., None]*np.array([.012, .002, -.018])
    # Keep the film's red paint out of orange in warm direct sunlight.
    rgb[..., 1] -= .038*scarlet+.009*green
    rgb[..., 2] += .019*scarlet
    # Ease the saturated enamel into the shoulder but keep white light white.
    hot = np.maximum(0, rgb[..., 0]-.86)
    rgb[..., 0] -= (hot-.126*(1-np.exp(-hot/.126)))*smooth(.047,.23,rgb[...,0]-rgb[...,2])
    return np.clip(rgb, 0, 1)


if __name__ == '__main__':
    # Log shaper covers black through nearly 16 times scene white. R changes
    # fastest for a 3D GPU texture sampled at (r, g, b) in both backends.
    axis = (np.exp2(np.linspace(0, 11, SIDE))-1)/128
    b,g,r = np.meshgrid(axis,axis,axis,indexing='ij')
    rgb = develop(np.stack([r,g,b],axis=-1))
    out = np.full((SIDE,SIDE,SIDE,4), 255, dtype=np.uint8)
    out[...,:3] = np.round(rgb*255)
    OUT.write_bytes(out.tobytes())
    print(OUT, OUT.stat().st_size, 'bytes')
