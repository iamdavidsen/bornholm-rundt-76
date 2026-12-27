"""Light a different set of the film's furnished rooms in each house.

Each channel encodes one occupancy pattern. The same geometry projection
as the sunlit atlas transfers opening shapes and occlusion to distant LODs.
"""
from elevations import *

def occupied():
    cv2.setNumThreads(1)
    sheet=np.load(WORK/'sheet.npy')
    result=np.zeros_like(sheet)
    x,y,w,h=ISLANDS['interior'][:4]
    # The source contains sixteen rooms with different curtains and furniture.
    room=sheet[y:y+h,x:x+w].astype('f')@np.array([.2126,.7152,.0722])/255.
    i,j=np.mgrid[:h,:w]
    u,v=(j-8)/100.,(i-8)/100.
    m,n=np.clip(u.astype('i'),0,3),np.clip(v.astype('i'),0,3)
    distribution=np.array([[.74,.00,.04],[.03,.96,.08],[.48,.46,.03],[.72,.72,.92],
                           [.03,.56,.54],[.00,.04,.86],[.94,.04,.58],[.04,.02,.02],
                           [.02,.04,.77],[.02,.58,.04],[.22,.04,.34],[.61,.53,.06],
                           [.88,.04,.05],[.02,.06,.02],[.04,.96,.26],[.46,.06,.78]])
    intensity=np.clip((room-.047)*4.5,.008,1.)**1.31
    # Shade the edges and retain the silhouette of the furniture.
    lamp=.62+.38*np.exp(-4.3*((u-m-.52)**2+(v-n-.38)**2))
    rooms=distribution[4*n+m]*(intensity*lamp)[:,:,None]
    result[y:y+h,x:x+w]=texels(srgb(rooms))
    for name,value in [('lamp',.75),('fresnel',1.),('glass',.011)]:
        x,y,w,h=ISLANDS[name][:4]
        result[y:y+h,x:x+w]=texels(srgb(np.array(value)))
    for name in [*HOUSES,'farm']:
        data=np.load(WORK/(name+'.cut.npz'))
        p,u,near=data['p'],data['u'],data['near']
        rgb=np.ones_like(p)
        if name=='farm':
            farm_walls(p,u,rgb,data['wall'],result,near,False)
        else:
            house_atlas(name,p,u,rgb,result,near,False)
    linearLight=linear(result.astype('f')/255.)
    compact=texels(srgb(resize(linearLight,2048,1024)))
    Image.fromarray(compact).save(OUT/'Dusk.webp',lossless=True,method=6)

if __name__=='__main__':
    occupied()
