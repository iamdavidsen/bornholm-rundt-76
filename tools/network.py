"""Smooth the art-directed racing lines, split and name every junction.
Writes the editable, open ODbL centerlines used by navigation, simulation and shaders.
"""
import numpy as np
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
import shapely
from shapely import LineString,Point
from shapely.ops import substring
from collections import Counter,defaultdict
from itertools import combinations
from layout import ROUTES,SECTION_NAMES
from atlas import *

def parse():
    nodes={}
    curves=[]
    rawnodes={}
    for i,(name,style,width,points) in enumerate(ROUTES):
        p=[]
        named={}
        for word in points.split():
            if '=' in word:
                label,word=word.split('=')
                assert label not in nodes
                nodes[label]=list(map(int,word.split(',')))
            t=nodes.get(word)
            if t is None:t=list(map(int,word.split(',')))
            p.append(t)
        curves.append(np.array(p,dtype=float))
    for j,c in enumerate(curves):
        for i,p in enumerate(c):
            rawnodes.setdefault(tuple(p),[]).append((j,i))
    for xy,uses in rawnodes.items():
        if len(uses)>1 and list(xy) not in nodes.values():
            nodes['cross'+str(len(nodes))]=list(xy)
    return nodes,curves

def build():
    nodes,curves=parse()
    anchors={tuple(v):k for k,v in nodes.items()}
    xy={k:list(map(float,v)) for k,v in nodes.items()}
    lines=[]
    markers=[]
    spans=[]
    for i,c in enumerate(curves):
        repeat=np.array_equal(c[0],c[-1])
        lengths=np.linalg.norm(np.diff(c,axis=0),axis=1)
        u=np.r_[0,np.cumsum(lengths**.92)]
        f=CubicSpline(u,c,bc_type='periodic' if repeat else 'natural')
        us=np.concatenate([np.linspace(u[j],u[j+1],int(np.ceil(t)),endpoint=False) for j,t in enumerate(lengths)]+[[u[-1]]])
        s=f(us)
        # One-metre samples make even tight multiple-apex corners smooth
        ls=np.r_[0,np.cumsum(np.linalg.norm(np.diff(s,axis=0),axis=1))]
        labels=[]
        for j,q in enumerate(c):
            k=anchors.get(tuple(q))
            if k is None and j in [0,len(c)-1]:
                k='terminus'+str(len(xy));xy[k]=q.tolist()
            if k is not None:labels.append([float(ls[np.searchsorted(us,u[j])]),k])
        lines.append(LineString(s));markers.append(labels);spans.append(ls)
        if not lines[-1].is_simple:print('self-intersection',i,ROUTES[i][0])
    for i,j in combinations(range(len(lines)),2):
        a,b=lines[i],lines[j]
        if not a.intersects(b):continue
        hits=a.intersection(b)
        for hit in shapely.get_parts(hits):
            if hit.is_empty or hit.geom_type!='Point':continue
            u=a.project(hit);v=b.project(hit)
            d1,k1=min((abs(x-u),k) for x,k in markers[i])
            d2,k2=min((abs(x-v),k) for x,k in markers[j])
            if d1<.05 and d2<.05 and k1==k2:continue
            label=k1 if d1<.05 else k2 if d2<.05 else 'junction'+str(len(xy))
            xy[label]=[hit.x,hit.y]
            if d1>=.05:markers[i].append([u,label])
            if d2>=.05:markers[j].append([v,label])
            print('automatic junction:',label,i,j,np.round(xy[label]),'links',round(d1),k1,round(d2),k2)
    edges=[]
    for i,ls in enumerate(lines):
        name,style,width,_=ROUTES[i]
        m=sorted(markers[i])
        for (u,n1),(v,n2) in zip(m,m[1:]):
            if v-u<40:print('short link',name,n1,n2,round(v-u,1))
            s=shapely.get_coordinates(ls)
            t=np.linspace(u,v,max(3,int(np.ceil((v-u)/3))+1))
            p=np.column_stack([np.interp(t,spans[i],s[:,k]) for k in range(2)])
            p[0]=xy[n1];p[-1]=xy[n2]
            local=SECTION_NAMES.get((name,n1),name)
            edges.append(dict(id=len(edges),a=n1,b=n2,way=i,name=local,kind=style,width=width,length=v-u,p=p,start=u))
    return xy,edges,lines,markers

def inspect(xy,edges,lines,markers):
    coast,main,towns,roads,locs=geolayers()
    towns|={'Klemensker':[2400,3700],'Østermarie':[5690,4620],'Nyker':[1612,4651],'Vestermarie':[2692,5503],'Pedersker':[5568,7673],'Rø':[3793,2665],'Aarsballe':[3356,4470],'Hammerknuden':[1761,456]}
    print(len(edges),'edges',len(xy),'junctions')
    print(Counter(e['kind'] for e in edges))
    print({k:round(sum(e['length'] for e in edges if e['kind']==k)) for k in ['coast','main','country','street','gravel','all']})
    print('total',round(sum(e['length'] for e in edges)))
    alt=source('dem',4)
    links=defaultdict(list)
    for e in edges:
        p=e['p']
        for k,r in [(e['a'],1),(e['b'],-1)]:
            v=p[::r][min(len(p)-1,4)]-p[::r][0]
            links[k].append((e['id'],np.arctan2(v[0],v[1]),e['way']))
    for k,j in links.items():
        if len(j)==1:print('dead end',k,j)
        for a,b in combinations(j,2):
            angle=abs(np.degrees((a[1]-b[1]+np.pi)%(2*np.pi)-np.pi))
            if angle<31:print('shallow',k,round(angle,1),a[2],b[2])
    for i,line in enumerate(lines):
        a=np.array(line.coords)
        vel=np.diff(a,axis=0)
        h=np.unwrap(np.arctan2(vel[:,0],vel[:,1]))
        r=1/(np.abs(gaussian_filter1d(np.gradient(h),3)/np.linalg.norm(vel,axis=1))+1e-10)
        if r.min()<30:print('tight',i,ROUTES[i][0],round(r.min(),2),a[np.argmin(r)].round())
        offset=line.difference(coast.buffer(-13))
        if not offset.is_empty:
            d=line.difference(coast)
            print('coast',i,round(offset.length),round(d.length),'outside',list(np.round(d.bounds)) if not d.is_empty else '')
    for i,j in combinations(edges,2):
        if i['way']==j['way'] or {i['a'],i['b']}&{j['a'],j['b']}:continue
        if np.any(i['p'].min(0)-25>j['p'].max(0)) or np.any(j['p'].min(0)-25>i['p'].max(0)):continue
        d=LineString(i['p']).distance(LineString(j['p']))
        if d<25:print('near edges',i['way'],i['a'],i['b'],j['way'],j['a'],j['b'],round(d))
    g=4
    a=np.full((H//g,W//g,3),[28,56,76],np.uint8)
    cv2.fillPoly(a,[np.rint(np.array(coast.exterior.coords)/g).astype('int32')],(121,132,108))
    cover=source('cover',g)[:-1,:-1]
    a[cover==10]=(72,99,87)
    a[cover==50]=(155,119,108)
    for e in edges:
        color={'main':(239,231,206),'coast':(255,154,54),'gravel':(102,229,219),'country':(249,231,198),'street':(219,192,159)}[e['kind']]
        cv2.polylines(a,[np.rint(e['p']/g).astype('int32')],False,color,3 if e['kind']=='coast' else 2,cv2.LINE_AA)
    for label,q in xy.items():
        x,y=np.rint(np.array(q)/g).astype(int)
        cv2.circle(a,(x,y),3,(255,255,255),-1)
        cv2.putText(a,label,(x+6,y-2),cv2.FONT_HERSHEY_SIMPLEX,.45,(22,42,46),3,cv2.LINE_AA)
        cv2.putText(a,label,(x+6,y-2),cv2.FONT_HERSHEY_SIMPLEX,.45,(255,253,218),1,cv2.LINE_AA)
    Image.fromarray(a).save(ART/'network.png')
    out=dict(width=W,height=H,scale=SCALE,attribution='© OpenStreetMap contributors · https://www.openstreetmap.org/copyright · ODbL 1.0',
        shore=np.rint(np.array(coast.simplify(3).exterior.coords)*10).astype(int).ravel().tolist(),
        towns=towns,sites=locs,nodes={n:[round(v,2) for v in x] for n,x in xy.items()},
        edges=[{**{k:e[k] for k in ('a','b','width','way','kind','name')},'p':np.rint(e['p']*100).astype(int).ravel().tolist()} for e in edges])
    (DEST/'routes.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':')))
if __name__=='__main__':inspect(*build())
