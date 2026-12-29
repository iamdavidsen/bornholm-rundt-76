"""Seamless, local-metre analogue of the film's oak and lichen coating."""
from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates
from PIL import Image

N=768
rng=np.random.default_rng(1331976)
def field(n):
    source=rng.normal(size=(n,n)).astype('f')
    uv=np.arange(N)*n/N
    sheet=map_coordinates(source,np.meshgrid(uv,uv),mode='grid-wrap',order=3)
    return (sheet-sheet.mean())/sheet.std()

patch=field(8)+field(13)*.55+field(27)*.275+field(48)*.135+field(80)*.086
dye=np.array([[39,44,40],[91,103,71],[55,72,48],[117,113,87]],'f')
base=dye[np.digitize(patch,[-1.31,-.42,.51])]
mill=field(35)*4+field(90)*4+field(9)*5+field(306)*3
wear=field(273)*.22+field(87)*.41+field(26)*.76
scratch=np.clip((wear-2.27)*1.95,0,1)
coat=base+mill[:,:,None]+rng.normal(size=(N,N,1))*5.8
coat+=(152-coat)*scratch[:,:,None]
out=Path(__file__).resolve().parents[2]/'public/defence/felt.webp'
Image.fromarray(np.clip(coat,0,255).astype('u1')).save(out,quality=88,method=6)
print(out.name,out.stat().st_size)
