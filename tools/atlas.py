"""Spatial reference shared by the road, terrain and map baking tools.
The island is compressed 4:1 horizontally. One game unit equals one metre.
X is east and Z is south in local space. Height is positive up.
"""
from pathlib import Path
import sys
import numpy as np
from PIL import Image,ImageDraw,ImageFont
import json
import cv2
import rasterio as rio
from rasterio.warp import reproject,Resampling
from scipy.ndimage import gaussian_filter
import shapely
from shapely import Polygon
GAME=Path(__file__).resolve().parents[1]
ROOT=GAME.parent
BASE=ROOT/'references'/'bornholm'
ART=GAME/'artifacts'
DEST=GAME/'public/world'
sys.path.insert(0,str(ROOT))
SCALE=.25
W,H = 8192,9216
origin=np.array([478000,6129000])
scale=np.array([SCALE,-SCALE])
def game(p):return (np.array(p)-origin)*scale
def utm(p):return np.array(p)/scale+origin
def box(p):return np.clip(np.round(p).astype(int),0,1e6)
def geolayers():
    from production.director import island
    coast=Polygon(game(island.coast.exterior.coords))
    course,marks,parts=island.planned()
    towns={n:game(p).round(2).tolist() for i,n,s,p in marks}
    roads=[(game(p),k,n) for p,k,n in island.roads]
    locs={}
    for path in BASE.glob('*/layout.json'):
        locs[path.parent.name]=game(island.utm([json.loads(path.read_text())['center_lon_lat']])[0]).round(2).tolist()
    main=game(course)
    return coast,main,towns,roads,locs
def source(tag,g=4):
    name=ART/f'{tag}-{g}.npy'
    if name.exists():return np.load(name)
    h=int(H//g)+1
    w=int(W//g)+1
    out=np.zeros((h,w),np.float32 if tag=='dem' else np.uint8)
    resolution=g/SCALE
    t=rio.transform.from_origin(origin[0]-resolution*.5,origin[1]+resolution*.5,resolution,resolution)
    for path in sorted((BASE/'relief').glob(('Copernic' if tag=='dem' else 'ESA')+'*.tif')):
        with rio.open(path) as src:
            reproject(rio.band(src,1),out,src_transform=src.transform,src_crs=src.crs,dst_transform=t,dst_crs=rio.crs.CRS.from_epsg(25833),init_dest_nodata=False,resampling=Resampling.bilinear if tag=='dem' else Resampling.nearest)
    np.save(name,out)
    return out
def orient():
    g=4
    coast,main,towns,roads,locs=geolayers()
    print('Towns',towns,'Sites',locs)
    print(coast.bounds,coast.area,main.shape)
    dem=source('dem',g)
    cover=source('cover',g)
    gy,gx=np.gradient(gaussian_filter(dem,3))
    shade=np.clip((gx+gy)*.08+.84,.4,1.3)
    c=np.zeros((*dem.shape,3),np.float32)
    c[:]=[181,185,138]
    for k,color in [(10,[77,113,84]),(50,[173,115,98]),(60,[200,185,150]),(80,[57,88,103]),(30,[150,168,109])]:c[cover==k]=color
    c=np.clip(c*shade[...,None],0,255).astype(np.uint8)
    cv2.polylines(c,[np.round(np.array(coast.exterior.coords)/g).astype('int32')],True,(138,225,249),1,cv2.LINE_AA)
    for p,k,n in roads:
        if k not in ('primary','secondary','tertiary','unclassified'):continue
        color=dict(primary=(251,226,137),secondary=(249,210,157),tertiary=(222,216,185),unclassified=(162,160,132))[k]
        cv2.polylines(c,[np.round(p/g).astype('int32')],False,color,2 if k in ['primary','secondary'] else 1,cv2.LINE_AA)
    cv2.polylines(c,[np.round(main/g).astype('int32')],False,(237,61,72),2,cv2.LINE_AA)
    im=Image.fromarray(c)
    draw=ImageDraw.Draw(im,'RGBA')
    font=ImageFont.truetype('/usr/share/fonts/julietaula-montserrat-fonts/Montserrat-Bold.otf',17)
    grid=ImageFont.truetype('/usr/share/fonts/julietaula-montserrat-fonts/Montserrat-SemiBold.otf',14)
    for x in range(0,W+1,500):
        draw.line((x/g,0,x/g,H/g),(0,0,0,112))
        for z in range(0,H+1,500):
            draw.line((0,z/g,W/g,z/g),(0,0,0,25))
            if x%2000==0:draw.text((x/g+5,z/g+2),str(z),font=grid,fill='white',stroke_width=1,stroke_fill='#1a2028')
            if z%2000==0:draw.text((x/g+5,z/g+25),str(x),font=grid,fill='#ffdc55',stroke_width=1,stroke_fill='#1a2028')
    for n,(x,z) in towns.items():
        draw.ellipse((x/g-3,z/g-3,x/g+3,z/g+3),fill='#ffffff')
        draw.text((x/g+6,z/g-15),n,font=font,fill='white',stroke_width=2,stroke_fill='#141927')
    im.save(ART/'atlas.png')
if __name__=='__main__':orient()
