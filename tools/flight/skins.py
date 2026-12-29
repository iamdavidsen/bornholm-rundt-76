"""Make one game-sized texture sheet from the two films' livery & panel maps."""
from pathlib import Path
import numpy as np
from PIL import Image,ImageOps

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]
SRC=ROOT/'watchtower/art/aircraft/design'
OUT=HERE.parents[1]/'public/flight'
SIDE=768
GUTTER=6
# Each tile has an extended border so mip filtering does not pull the
# next tail's colour into a seam. The upper half is sRGB + cutout.
spec=[SRC/f'Fleet-{kind}-{n}.png' for kind in ('lark','mako') for n in (1,2)]
spec+=[SRC/name for name in ('Alloy-lark.png','Alloy-mako.png','Nacre.png')]
spec+=[ROOT/'crosswind/art/foes/palimpsest.png']
sheet=Image.new('RGBA',(SIDE*4,SIDE*2))
for i,src in enumerate(spec):
    frame=Image.open(src).convert('RGBA')
    s=SIDE-2*GUTTER
    tile=frame.resize((s,s),Image.Resampling.LANCZOS)
    if i>=4:
        # Keep low-amplitude panel wear readable from a chase camera.
        a=np.array(tile).astype(float)/255
        a[:,:,0]=((a[:,:,0]-.5)*1.62+.5).clip(.05,.97)
        tile=Image.fromarray(np.rint(a*255).astype('uint8'))
    tile=Image.fromarray(np.pad(np.array(tile),((GUTTER,GUTTER),(GUTTER,GUTTER),(0,0)),mode='edge'))
    sheet.paste(tile,(SIDE*(i%4),SIDE*(i//4)))
sheet.save(OUT/'liveries.webp',quality=93,method=6,exact=True)
