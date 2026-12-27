"""Download only the Bornholm windows of the public Cloud Optimized GeoTIFFs."""
import os
from pathlib import Path
import rasterio as rio
from rasterio.windows import from_bounds
base=Path(__file__).resolve().parents[2]/'references'/'bornholm'/'relief'
base.mkdir(exist_ok=True)
def grab(url):
    name=url.rsplit('/',1)[1]
    out=base/name
    if out.exists():return
    with rio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_MAX_RETRY=2):
        with rio.open('/vsicurl/'+url) as src:
            w,s,e,n=src.bounds
            bounds=(max(w,14.64),max(s,54.95),min(e,15.2),min(n,55.32))
            window=from_bounds(*bounds,transform=src.transform).round_offsets().round_lengths()
            data=src.read(1,window=window)
            profile=src.profile.copy()
            profile.update(width=data.shape[1],height=data.shape[0],transform=src.window_transform(window),compress='DEFLATE',count=1)
            with rio.open(out,'w',**profile) as dst:dst.write(data,1)
            print(name,data.shape,float(data.min()),float(data.max()),flush=True)
if __name__=='__main__':
    for x in [14,15]:
        for y in [55,54]:
            tile=f'Copernicus_DSM_COG_10_N{y}_00_E0{x}_00_DEM'
            grab(f'https://copernicus-dem-30m.s3.amazonaws.com/{tile}/{tile}.tif')
    for lon in [12,15]:
        tile=f'ESA_WorldCover_10m_2021_v200_N54E0{lon}_Map.tif'
        grab(f'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/{tile}')
