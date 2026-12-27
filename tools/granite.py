"""Cook Vang and Hammeren from the game survey and the film's CC0 materials.

Run ../.venv-bornholm/bin/python tools/granite.py from the game directory.
The film assets and installed Node dependencies are sufficient offline.
See public/credits.html for the source studies and licences.
"""
import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from cliff_surface import bake, smooth

game = Path(__file__).resolve().parents[1]
src = game.parent/'production/assets'
size = 1536


def hq(path):
    img = cv2.imread(str(path))
    return cv2.resize(img,(size,size),interpolation=cv2.INTER_AREA).astype('f')[:,:,::-1]


def material(dest):
    """Metre-scale hairline joints and local crystalline detail.

    The green-white lichens are measured from the Lichen Rock study.
    Gneiss RG holds tangent relief, B holds colony coverage. The lighting
    model separates that from the per-vertex amount of moisture and iron.
    """
    rng = np.random.default_rng(12825)

    def noise(n):
        grid = rng.standard_normal((n,n),dtype='f')
        pad = np.pad(grid,2,mode='wrap')
        k = size//n
        return cv2.resize(pad,((n+4)*k,(n+4)*k),interpolation=cv2.INTER_CUBIC)[2*k:-2*k,2*k:-2*k]

    def rock(name, kind='diff'):
        return hq(src/(name+'_'+kind+'_2k.jpg'))

    def norm(a):
        return (a-a.mean())/a.std()

    def detail(a):
        return a-cv2.GaussianBlur(a,(0,0),3.)

    face = rock('rock_face')
    crystal = rock('rock_01')
    lichen = hq(src.parent/'locations/preview/texture_sources/lichen_rock_diff.jpg')
    spread = smooth(66,151,lichen[:,:,1]+1.73*(lichen[:,:,1]-lichen[:,:,0]))
    grit = norm(face.mean(-1))
    flake = norm(crystal.mean(-1))
    fine = norm(detail(flake))
    # Divide a periodic field of joint traces. Unequal spacing, chips and
    # erosion break otherwise conspicuously straight lines in projection.
    n = 384
    pts = np.ones((n,n),'u1')
    pts[rng.integers(0,n,25),rng.integers(0,n,25)] = 0
    idx = distance_transform_edt(np.tile(pts,(3,3)),sampling=(.49,1.14),
                                 return_distances=False,return_indices=True)
    tag = idx[0]*n+idx[1]
    edge = (tag!=np.roll(tag,1,1)) | (tag!=np.roll(tag,1,0))
    dist = distance_transform_edt(~edge)[n:2*n,n:2*n].astype('f')
    dist = cv2.resize(dist,(size,size),interpolation=cv2.INTER_CUBIC)
    y,x = np.indices(dist.shape,'f')
    dx = noise(12)*8.1+noise(48)*3.2+noise(192)*.87
    dy = noise(12)*7.6+noise(48)*3.2+noise(192)*1.12
    warped = cv2.remap(dist,x+dx,y+dy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP)
    rift = smooth(2.34,.0,warped)*smooth(-.39,.94,noise(8)+.39*noise(48)+.29*grit)
    wet = noise(8)*.67+noise(24)*.29+noise(96)*.16+grit*.43
    color = (124+grit*17+flake*10+fine*9.5+wet*8+detail(grit)*21)
    color *= 1-.64*rift
    col = color[...,None]*np.array([1.028,.989,.965],'f') + (face-face.mean(2)[...,None])*.098
    col += (.54+wet[...,None])*np.array([4.3,.57,-3.69])
    nor = .69*(rock('rock_face','nor_gl')[:,:,:2]-127.5)+.57*(rock('rock_01','nor_gl')[:,:,:2]-127.5)
    relief = .59*grit+.29*flake-6.7*rift+spread*.63
    nor[:,:,0] += 13*(np.roll(relief,1,1)-np.roll(relief,-1,1))
    nor[:,:,1] += 13*(np.roll(relief,-1,0)-np.roll(relief,1,0))
    signal = np.dstack((127.5+nor,62+133*spread+15*wet+7*fine))
    for name,pixels in [('outcrop',col),('gneiss',signal)]:
        Image.fromarray(pixels.clip(0,255).astype('uint8')).save(dest/(name+'.webp'),quality=92,method=5)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    part = parser.add_mutually_exclusive_group()
    part.add_argument('--maps-only', action='store_true')
    part.add_argument('--mesh-only', action='store_true')
    parser.add_argument('--out',type=Path,default=game/'public/world')
    args = parser.parse_args()
    args.out = args.out.resolve()
    args.out.mkdir(parents=True,exist_ok=True)
    if not args.mesh_only:
        material(args.out)
    if not args.maps_only:
        # A dense section bake occupies several hundred megabytes. Keep its
        # intermediate grids out of the game and allow independent builds.
        with TemporaryDirectory(prefix='bornholm-cliff-') as tmp:
            subprocess.run(['node','--import','tsx','tools/cliff-profile.ts',tmp],cwd=game,check=True)
            raw = Path(tmp)/'strata.raw'
            bake(Path(tmp))
            subprocess.run(['node','tools/granite.mjs',args.out,raw],cwd=game,check=True)
