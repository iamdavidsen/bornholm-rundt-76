"""Cook the island in a 2 m grid. The same field drives suspension and rendering.

Road design is solved globally: grade and curvature penalties share degrees of
freedom at each junction. The resulting section sweeps cut shoulders into the
actual relief. Baked distances remain sub-pixel accurate for road edges.
"""
import gzip
from collections import defaultdict, Counter
from time import perf_counter
from scipy import sparse
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree
from scipy.ndimage import map_coordinates, gaussian_filter1d
from atlas import *

G=2
shape=(H//G+1,W//G+1)
rng=np.random.default_rng(7633)
data=json.loads((DEST/'routes.json').read_text())
edges=data['edges']
nodes=data['nodes']
def tick(*msg):
    print(f'{perf_counter()-start:.1f}s',*msg,flush=True)
start=perf_counter()

def smooth(x):
    v=np.clip(x,0,1)
    return v*v*(3-2*v)
def noise(r):
    a=rng.standard_normal((H//r+2,W//r+2),dtype=np.float32)
    return cv2.resize(a,shape[::-1],interpolation=cv2.INTER_CUBIC)
def blur(a,m):return cv2.GaussianBlur(a,(0,0),m/G)
def read(a,p):
    return map_coordinates(a,[p[:,1]/G,p[:,0]/G],order=1,mode='nearest')
def field(dst,x,z,r,k=0):
    x0=max(0,int((x-r)/G));x1=min(shape[1],int((x+r)/G)+1)
    z0=max(0,int((z-r)/G));z1=min(shape[0],int((z+r)/G)+1)
    i,j=np.ogrid[z0:z1,x0:x1]
    d=np.hypot(j*G-x,i*G-z)
    patch=dst[z0:z1,x0:x1]
    return patch,smooth((r-d)/max(1,r-k))
def level(dst,x,z,r,inner,h):
    patch,w=field(dst,x,z,r,inner)
    patch[:]=patch*(1-w)+h*w

def terrain():
    a=np.zeros(shape,np.uint8)
    poly=np.array(data['shore'],dtype=np.float32).reshape(-1,2)/10
    cv2.fillPoly(a,[np.rint(poly/G).astype(np.int32)],1)
    coast=(cv2.distanceTransform(a,cv2.DIST_L2,5)-cv2.distanceTransform(1-a,cv2.DIST_L2,5))*G
    shore=blur(coast,2.7)
    del coast
    c=source('cover',G)
    ht=source('dem',G)
    # This is a DSM. Remove canopy bias and roof spikes before shaping hills.
    forest=blur((c==10).astype(np.float32),10.)
    raw=np.clip(ht-forest*10-blur((c==50).astype(np.float32),10)*3,0,172)
    rugged=blur(raw,7)
    land=blur(raw,20)*.69
    # Deep incision of the northwestern granite escarpment.
    z,x=np.ogrid[:shape[0],:shape[1]]
    north=smooth((3100-z.astype(np.float32)*G)/1100)*smooth((3150-x.astype(np.float32)*G)/1300)
    land*=1+north*.13
    land+=(rugged-blur(raw,20))*(.18+north*.37)
    del ht,raw,rugged
    mask=smooth((250-shore)/170)
    land+=noise(66)*(.65+.38*north)+noise(33)*.36
    land+=noise(12)*(.1+(mask*north)*1.12)+noise(5)*(.022+mask*north*.41)
    beach=smooth((z.astype(np.float32)*G-6300)/650)
    # Low dunes, coves and continuous rock faces. Keep the coast fully connected.
    land=np.maximum(land,1.9+np.minimum(4,np.maximum(0,shore)*.035))
    land*=.92+.08*smooth((shore-10)/45)
    land=land*smooth((shore+3)/(17+beach*18-north*6))-.48
    land=np.where(shore<0,np.maximum(-6,shore*.38)-.46,land)
    land=np.where((shore>0)&(shore<62)&(beach>.6),land*.75+.55+noise(24)*.29,land)
    # The town chicanes climb away from the quays, not from the surrounding
    # canopy and the roofline represented in the original DSM.
    for x,z,r,flat,base,grade in [(5025,2675,380,67,3.8,.091),(628,5774,290,96,2.4,.039),
             (7777,4750,218,58,4.2,.068),(7665,6777,275,116,2.6,.062),(7790,5650,207,52,5.1,.084),
             (7194,4491,188,47,3.6,.077),(7918,4960,228,104,3.0,.046),(825,3330,212,90,4.1,.071)]:
        patch,w=field(land,x,z,r,flat+50)
        i,j=np.ogrid[max(0,int((z-r)/G)):min(shape[0],int((z+r)/G)+1),max(0,int((x-r)/G)):min(shape[1],int((x+r)/G)+1)]
        limit=base+np.maximum(0,np.hypot(j*G-x,i*G-z)-flat)*grade
        patch[:]=patch*(1-w)+np.minimum(patch,limit)*w
    # Adjust the relief for landmark foundations and the historic quay.
    for x,z,r,k,h in [(7916,4888,96,44,2.75),(7860,4840,82,39,3.8),(7900,5050,96,42,3.8),
                      (1266,1742,102,34,8.5),(1617,1013,113,62,47),(5033,2674,74,33,3.7),
                      (625,5720,135,94,2.55),(690,5855,90,54,2.8),(681,5619,80,40,2.7),
                      (7666,6740,120,76,2.5),(7626,6887,70,37,2.8),(6690,8758,64,32,4.2)]:
        level(land,x,z,r,k,h)
    land[shore<-4]=-1.75
    land[shore<-12]=-5
    del mask,beach
    tick('relief',round(float(land.max()),2),'m')
    return land.astype('f4'),shore,c,north

def graded(land):
    # Shared indices enforce equal heights even at a five-way crossing.
    idx={key:i for i,key in enumerate(nodes)}
    pos=list(nodes.values())
    join=Counter()
    for e in edges:
        p=np.array(e['p'],dtype=np.float64).reshape(-1,2)*.01
        ids=[idx[e['a']],*range(len(pos),len(pos)+len(p)-2),idx[e['b']]]
        pos.extend(p[1:-1])
        e['ids']=np.array(ids)
        e['points']=p
        join[ids[0]]+=1
        join[ids[-1]]+=1
    pos=np.array(pos)
    rows=[]
    def term(ids,w):
        rows.append((np.asarray(ids),np.asarray(w)))
    for e in edges:
        ids=e['ids']
        gravel=e['kind']=='gravel'
        for k,(i,j) in enumerate(zip(ids[:-1],ids[1:])):
            taper=min(k if join[ids[0]]>2 else 100,len(ids)-k-2 if join[ids[-1]]>2 else 100)
            term([i,j],np.array([-1,1])*((5.5 if gravel else 7.5)+39*max(0,1-taper/7)**1.5))
        for i,j,k in zip(ids[:-2],ids[1:-1],ids[2:]):term([i,j,k],np.array([1,-2,1])*(24 if gravel else 60))
    # Continue tangent through two-way road sections, gently level multi-way junctions.
    exits=defaultdict(list)
    for e in edges:
        q=e['ids'];exits[q[0]].append(q[1]);exits[q[-1]].append(q[-2])
    for i,adj in exits.items():
        if len(adj)==2:term([adj[0],i,adj[1]],[64,-128,64])
        else:
            for j in adj:term([j,i],[26,-26])
    B=sparse.csr_matrix((np.concatenate([w for _,w in rows]),
                         np.concatenate([ids for ids,w in rows]),
                         np.cumsum([0]+[len(w) for _,w in rows])),shape=(len(rows),len(pos)))
    # Solve slope-limited weighted least squares using a few re-weighting passes.
    P=sparse.eye(len(pos),format='csc')+(B.T@B).tocsc()
    L=np.concatenate([e['ids'][:-1] for e in edges]);R=np.concatenate([e['ids'][1:] for e in edges])
    A=sparse.csr_matrix((np.tile([1.,-1.],len(L)),np.stack([L,R],1).ravel(),np.arange(0,len(L)*2+1,2)),shape=(len(L),len(pos)))
    maxgrade=np.concatenate([np.full(len(e['ids'])-1,.157 if e['kind']=='gravel' else .105) for e in edges])
    height=np.maximum(2.2,read(land,pos))
    length=np.linalg.norm(pos[L]-pos[R],axis=1)
    h=spsolve(P,height)
    damp=np.zeros(len(L))
    for k in range(10):
        bad=np.maximum(0,np.abs(A@h)/length-maxgrade)
        if bad.max()<.002:break
        damp+=bad*4300
        h=spsolve(P+A.T@sparse.diags(damp)@A,height)
    tick('grade',*[round(float(k),3) for k in np.percentile(np.abs(A@h)/length,[50,90,99,100])])
    # Rolling summits interrupt long straights on a few unsealed stages.
    jumps=[]
    # Derive the first forest crossing from its way. Generated junction IDs
    # change when new roads are added elsewhere on the island.
    forest_end=next(e['b'] for e in edges if e['a']=='echodal' and e['name']=='Jomfrubjerget')
    ribbons=[('eko','lyng',.40,1.58,10.8),('lyng','mark',.32,1.15,10.2),('vstop','vang',.42,.78,9),
        ('raghammer','stranden',.32,1.92,12.5),('myr','heden',.48,1.5,10.),('vangby','nord',.73,1.7,12.),
        ('elle','balka',.57,1.24,10.3),('krattet','laesaa',.47,.98,9.3),('echodal',forest_end,.71,1.24,10.)]
    for e in edges:
        p=e['points']
        e['level']=h[e['ids']].copy()
        t=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
        for a,b,place,amount,l in ribbons:
            if e['a']==a and e['b']==b:
                f=t[-1]*place
                e['level']+=amount*np.exp(-.5*((t-f)/l)**2)-.33*amount*np.exp(-.5*((t-f-26)/(1.31*l))**2)
                jumps.append([*p[np.argmin(abs(t-f))].round(1),a,b])
        v=np.gradient(p,axis=0)
        head=np.unwrap(np.arctan2(v[:,0],-v[:,1]))
        curvature=np.gradient(head)/np.gradient(t)
        start=smooth(t/30)*smooth((t[-1]-t)/30)
        e['cant']=-np.clip(gaussian_filter1d(curvature,3)*2.65,-.044,.044)*start
    (ART/'jumps.json').write_text(json.dumps(jumps))
    tick(len(jumps),'jump crests')
    
def carve(land,shore):
    paved=np.full(shape,127,dtype=np.int8)
    gravel=paved.copy()
    nearest=np.full(shape,75,np.float32)
    raised=np.zeros_like(land)
    weights=np.zeros_like(land)
    for e in edges:
        a=e['points']
        x0,z0=np.maximum(0,np.floor((a.min(0)-54)/G).astype(int))
        x1,z1=np.minimum(shape[::-1],np.ceil((a.max(0)+54)/G).astype(int))
        b=np.zeros((z1-z0,x1-x0),np.uint8)
        cv2.polylines(b,[np.rint(a/G-[x0,z0]).astype('int32')],False,1,thickness=50)
        i,j=b.nonzero();i+=z0;j+=x0
        q=np.stack([j,i],axis=1)*G
        k=cKDTree(a).query(q)[1]
        r=np.clip(k-1,0,len(a)-2)
        def project(r):
            v=a[r+1]-a[r]
            w=q-a[r]
            l=np.sum(v*v,axis=1)
            u=np.clip(np.sum(w*v,axis=1)/l,0,1)
            rel=w-v*u[:,None]
            d=np.linalg.norm(rel,axis=1)
            offset=(v[:,0]*w[:,1]-v[:,1]*w[:,0])/np.sqrt(l)
            return d,u,offset
        d,u,offset=project(r)
        k=np.minimum(len(a)-2,k)
        other,t,side=project(k)
        f=other<d
        r[f]=k[f];u[f]=t[f];offset[f]=side[f];d[f]=other[f]
        signed=d-e['width']*.5
        arr=gravel if e['kind']=='gravel' else paved
        arr[i,j]=np.minimum(arr[i,j],np.clip(np.round(signed*16),-127,127).astype(np.int8))
        nearest[i,j]=np.minimum(nearest[i,j],signed)
        # Intersections crossfade only where multiple road envelopes touch.
        w=np.exp(-np.minimum(74,(d/5)**1.85))
        level=e['level'][r]*(1-u)+e['level'][r+1]*u
        bank=e['cant'][r]*(1-u)+e['cant'][r+1]*u
        level+=bank*np.clip(offset,-7,7)
        level-=np.minimum(.22,np.maximum(0,signed-.3)*.07)
        raised[i,j]+=w*level
        weights[i,j]+=w
    raised/=np.maximum(1e-36,weights)
    del weights
    raised=blur(raised,2.4)
    width=np.where(shore<40,11.3,33)
    alpha=smooth((nearest-2.8)/width).astype('f4')
    terra=land+(raised-land)*(1-alpha)
    del width,alpha,raised
    # Ledges and scarps for a continuous rock cutting, beyond the shoulder.
    slope=np.hypot(*np.gradient(blur(terra,3.5)))/G
    rough=np.clip((slope-.16)*2,0,1)*smooth((nearest-4)/8)
    terra+=(noise(14)*.76+noise(6)*.27)*rough
    # No steps or cracks across the whole seam. Road noise remains sub-centimetre.
    terra=terra.astype('f4')
    tick('road field')
    return terra,nearest,paved,gravel,slope

def classify(y,shore,c,north,dist,slope):
    tu=np.ones(shape,np.uint8)
    tu[c==10]=3
    tu[c==50]=6
    # Individual oat, rapeseed and grass fields.
    a=rng.integers(0,4,(56,48)).astype('uint8')
    plots=cv2.resize(a,shape[::-1],interpolation=cv2.INTER_NEAREST)
    tu[c==40]=np.array([2,2,7,9],np.uint8)[plots[c==40]]
    tu[c==60]=8
    sea=shore< (24+np.minimum(125,np.maximum(0,(np.arange(shape[0])[:,None]*G-7900)*.20)))
    south=((np.arange(shape[0])[:,None]*G>7150)|((np.arange(shape[0])[:,None]*G>3750)&(np.arange(shape[1])[None,:]*G<520)))
    tu[sea & south]=4
    tu[(shore<11)&(~south)]=5
    tu[(slope>.30)&(dist>2)]=5
    tu[((slope>.175)&(north>.6))&(dist>2)]=5
    for x,z,r in [(1305,1700,148),(1250,1770,89)]:
        patch,w=field(tu,x,z,r,34)
        patch[w>.22]=8
    # A few steep islands of brushed rock in Hammerknuden.
    tu[(dist<2.1)&(tu==3)]=1
    tu[y<-.1]=0
    return tu
def save(y,cover,road,gravel):
    # Store heights in signed integer units of 5 mm. A delta predictor and gzip keep the
    # cook small and allow streaming decode in browsers without a proprietary codec.
    value=np.clip(np.rint(y*200),-32767,32767).astype('<i2')
    delta=value.copy()
    delta[:,1:]=value[:,1:]-value[:,:-1]
    delta[:,2:]-=delta[:,1:-1]
    with gzip.GzipFile(filename=str(DEST/'terrain.bin.gz'),mode='wb',mtime=0,compresslevel=5) as f:
        for v in (delta,cover,road,gravel):f.write(memoryview(np.ascontiguousarray(v)))
    for name,v in [('height',value),('cover',cover),('tarmac',road),('dirt',gravel)]:np.save(ART/f'field-{name}.npy',v)
    tick('saved',round((DEST/'terrain.bin.gz').stat().st_size/1e6,2),'MB')
    for kind in ['gravel','asphalt']:
        a=[e for e in edges if (e['kind']=='gravel')==(kind=='gravel')]
        grades=[]
        for e in a:
            p=e['points']
            h=read(y,p)
            grade=np.abs(np.diff(h)/np.linalg.norm(np.diff(p,axis=0),axis=1))
            if grade.max()>.17:print(e['a'],e['b'],'steep',np.round(grade.max(),3),p[np.argmax(grade)].round())
            grades.extend(grade)
        tick(kind,'grades',np.percentile(grades,[50,95,99,100]).round(4))
if __name__=='__main__':
    cv2.setNumThreads(5)
    land,shore,c,north=terrain()
    graded(land)
    y,nearest,paved,gravel,slope=carve(land,shore)
    cover=classify(y,shore,c,north,nearest,slope)
    save(y,cover,paved,gravel)

