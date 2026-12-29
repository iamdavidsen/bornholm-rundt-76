import * as T from 'three/webgpu'
import {attribute,mix,positionWorld,smoothstep,texture,uv,vec2,vec3} from 'three/tsl'
import {random,TAU} from '../math'
import {architectureSize as dimensions} from './architecture'
import {type Board,type Breakwater,type Harbours,type Port,dockPoint} from '../world/harbours'
import {map} from './maps'
import {paint} from './harbourPaint'
import {DockGeometry as Builder} from './harbourWorks'

const red=0xc03424,green=0x187564,ivory=0xf0e9d8,iron=0x31383d,galvanised=0x818582
const tar=0x242526,oak=0x826043,ochre=0xe6a43d

/** The salt spray stains everything within the first metre of the sea.
 * Map colour and microtexture reuse the terrain's existing texture cache. */
async function surface(){
  const [stone,rain]=await Promise.all([map('granite'),map('weather')])
  const surface=new T.MeshStandardNodeMaterial({roughness:.72})
  const q=positionWorld
  const wet=smoothstep(.22,1.33,q.y).oneMinus()
  const dirt=texture(rain,vec2(q.x.sub(q.z.mul(.853)),q.y.mul(.37).add(q.z.mul(.04))).div(4.3)).b
  const colour=attribute('color','vec3')
  const grain=texture(stone,uv()).g.mul(1.7).add(.21)
  const age=dirt.mul(.39).add(.77)
  const moss=mix(vec3(1),vec3(.39,.51,.41),wet)
  surface.colorNode=colour.mul(grain).mul(age).mul(moss)
  surface.roughnessNode=age.mul(.658).sub(wet.mul(.31))
  surface.name='Harbour · salt, tar and weatherbeaten timber'
  return surface
}

/** Pier lights with colour bands, gallery and an iron access ladder.
 * The upper glazing is solid to avoid alpha sorting against the sky. */
function beacon(b:Builder,d:Builder,p:Breakwater){
  const u=p.length-p.width*.55,y=p.y,colour=p.mark==='green'?green:red
  b.cylinder(u,y+.19,0,1.18,.38,0x939389,12,1.068)
  b.cylinder(u,y+.49,0,.81,.29,iron,10)
  b.cylinder(u,y+2.42,0,.78,3.83,ivory,12,.55)
  for(const a of [1.32,3.04]){
    const r=.816-a*.0599
    b.cylinder(u,y+a,0,r+.032,.8,colour,12,r-.013)
  }
  b.cylinder(u,y+4.38,0,1.08,.14,iron,12)
  b.cylinder(u,y+4.66,0,.58,.47,colour,12)
  b.cylinder(u,y+5.23,0,.49,.79,0xffddb1,10)
  b.cylinder(u,y+5.68,0,.68,.22,iron,12,.48)
  b.cylinder(u,y+5.93,0,.47,.36,colour,12,.056)
  b.cylinder(u,y+6.31,0,.067,.41,iron)
  for(let i=0;i<8;i++){
    const s=Math.sin(TAU*i/8),c=Math.cos(TAU*i/8)
    d.cylinder(u+c*.474,y+5.23,s*.474,.038,.86,iron,5)
    d.cylinder(u+c*.98,y+4.98,s*.98,.032,1.1,iron,5)
  }
  for(const h of [4.93,5.48])d.ring(u,y+h,0,.98,.038,iron,false,12)
  for(const sign of [-1,1])d.rod([u-.95,y+.05,sign*.212],[u-.87,y+5.5,sign*.212],.032,iron)
  for(let i=1;i<=16;i++)d.rod([u-.96+i*.005,y+i*.32,-.21],[u-.96+i*.005,y+i*.32,.21],.026,iron)
}

function mooring(b:Builder,x:number,y:number,z:number,r=.127){
  b.box(x,y+.037,z,r*3.46,.092,r*2.9,iron)
  b.cylinder(x,y+.19,z,r,.291,0x282e31)
  b.cylinder(x,y+.35,z,r*1.41,.148,0x313a3b)
  b.cylinder(x,y+.428,z,r*1.43,.043,0xba8d56)
}
function ladder(b:Builder,x:number,y:number,z:number){
  for(const s of [-1,1]){
    b.cylinder(x+s*.238,(y+.35)*.5,z+.19,.034,y+.37,galvanised)
    b.rod([x+s*.238,y+.51,z-.47],[x+s*.238,y+.35,z+.19],.034,galvanised)
    b.cylinder(x+s*.238,y+.26,z-.47,.034,.51,galvanised)
  }
  for(let a=.28;a<y+.01;a+=.31)b.rod([x-.238,a,z+.2],[x+.238,a,z+.2],.03,galvanised)
}

function marine(b:Builder,d:Builder,p:Breakwater,rnd:()=>number){
  const {style,y,width:w,length:l}=p
  b.at(p.x,p.z,p.yaw);d.at(p.x,p.z,p.yaw)
  const v=w*.5,mid=l*.5
  if(style==='jetty'){
    b.box(mid,y-.108,0,l,.167,w,0x725542)
    for(const s of [-1,1])b.box(mid,y-.276,s*(v-.123),l,.207,.168,0x503b2e)
    const n=Math.ceil(l/4.42)
    for(let i=0;i<=n;i++)for(const s of [-1,1]){
      const x=.21+i*(l-.42)/n,z=s*(v-.17)
      b.cylinder(x,(y+.17)*.5,z,.127,y+.627,0x534031,7)
      d.cylinder(x,y+.42,z,.131,.148,ivory,7)
      if(i%3===0)mooring(d,x+.54,y,z*.81,.095)
    }
    const planks=Math.ceil(l/.209),k=l/planks
    for(let j=0;j<planks;j++)d.box((j+.5)*k,y-.016,0,k-.008,.054,w+.03*rnd(),oak,.76+.42*rnd())
    return
  }
  const pier=style==='berth',mole=style==='mole'
  if(pier||mole){
    const lOff=mole?w*.31:0
    b.box(mid,y-.23,0,l+2*lOff,.38,w,0x937f6e)
    b.box(mid,(y-.76)*.5,0,l+2*lOff,y+.54,w-.17,0x524a42)
  }else if(style==='wall'){
    b.box(mid,y+.22,0,l,.63,w,0x817567)
    return
  }else {
    b.box(mid,(y-.53)*.5,0,l,y+.39,w,0x635749)
    // One cast cap spans the last row of terrain triangles. Its underside
    // extends down behind the face and its outer edge follows the rail.
    b.box(mid,y-.89,-1.21,l,1.81,2.88,0x766c62)
    const n=Math.ceil(l/2.5),k=l/n
    for(let i=0;i<n;i++)b.box((i+.5)*k,y-.076,-1.21,k-.021,.222,2.83,0x978c7c,.9+.2*rnd())
  }
  // The courses on the outer face are deliberately staggered. Include a
  // dark line below the coping and curved fenders suspended from chains.
  for(const sign of pier||mole?[-1,1]:[1]){
    const edge=sign*v
    const cap=pier?.43:mole?.59:.49
    const n=Math.ceil(l/(pier?3.5:2.08)),length=l/n
    b.box(mid,y-.19,edge-sign*cap*.38,l,.378,cap+.12,0x615a52)
    for(let i=0;i<n;i++)b.box((i+.5)*length,y-.084,edge-sign*cap*.39,length-.016,.341,cap,0xb5ab9a,.77+.28*rnd())
    if(mole&&sign===1)b.box(mid,y+.315,edge-sign*.67,l,.71,.692,0x988875)
    const rows=Math.max(2,Math.ceil(y/.68)),h=(y-.21)/rows
    for(let j=0;j<rows;j++){
      const n=Math.ceil(l/(1.57+rnd()*.42))
      for(let i=0;i<n;i++){
        const a=i*l/n,c=(i+1)*l/n
        d.box((a+c)*.5,(j+.44)*h,edge-sign*.082,c-a-.018,h-.022,.24+rnd()*.06,0x928372,.59+.38*rnd())
      }
    }
    if(mole)continue
    for(let i=1.65;i<l-1.6;i+=7.62){
      mooring(d,i,y,edge-sign*.57)
      d.box(i,y*.46,edge+sign*.186,.207,y+.212,.196,0x594236)
      d.box(i,y*.83,edge+sign*.195,.218,.14,.212,iron)
      const t=i+1.07
      for(const s of [-1,1])d.rod([t+s*.18,y-.25,edge+sign*.064],[t+s*.085,y-.61,edge+sign*.26],.03,iron)
      d.ring(t,y-.88,edge+sign*.25,.327,.105,tar,true,12)
    }
    if(sign>0)for(let i=4.8;i<l-2.5;i+=29.54)ladder(d,i,y,edge+.11)
    // Worn safety rail through the sections open to vehicles.
    for(let i=0;i<l-.2;i+=5.84){
      const end=Math.min(l,i+4.67)
      const z=pier?sign*(v-.76):-1.03
      for(let t=i+.1;t<=end;t+=2.21){
        b.cylinder(t,y+.354,z,.052,.808,0x39464b,6)
        d.cylinder(t,y+.668,z,.055,.084,ivory,6)
      }
      for(const h of [.37,.736])b.rod([i,y+h,z],[end,y+h,z],.035,0x465257)
    }
  }
  if(mole&&p.mark)beacon(b,d,p)
  if(pier){
    b.box(.36,y+.182,0,.61,.45,w,0x8e8673)
    for(const s of [-1,1]){
      b.box(mid,y+.019,s*2.35,l-.7,.056,.104,iron)
      b.box(mid,y+.044,s*2.35,l-.72,.025,.049,galvanised)
    }
  }
}


/** Bow and stern lines are led from the film hull's actual rail stations
 * to nearby bollards or jetty piles. End the last few centimetres inside
 * the topsides so the rocking hull stays in contact with the rope. */
function tieUp(d:Builder,p:Port){
  const anchors:{x:number;y:number;z:number}[]=[]
  for(const a of p.works){
    const l=a.length,w=a.width
    if(a.style==='jetty'){
      const n=Math.ceil(l/4.42)
      for(let i=0;i<=n;i++)for(const side of [-1,1]){
        anchors.push({...dockPoint(a,.21+i*(l-.42)/n,side*(w*.5-.17)),y:a.y+.29})
      }
    }else if(a.style==='wharf'||a.style==='berth'){
      for(const side of a.style==='wharf'?[1]:[-1,1]){
        for(let i=1.65;i<l-1.6;i+=7.62){
          anchors.push({...dockPoint(a,i,side*(w*.5-.57)),y:a.y+.234})
        }
      }
    }
  }
  d.at(0,0)
  for(const a of p.moored){
    const k=a.scale??1,boat={x:a.x,z:a.z,yaw:a.yaw??0}
    const ferry=a.name==='klippebris'
    const stations=ferry?[[-31,5.79,5.43],[38.75,7.73,5.04]]:
      a.name==='sailboat'?[[-4.1,1.21,.95],[3.91,.567,1.11]]:
      [[-5.55,1.80,1.45],[5.18,1.30,1.85]]
    for(const [z,w,h] of stations){
      let reach=ferry?9:5.84
      let nearest:typeof anchors[number]|undefined,side=1
      for(const sign of [-1,1]){
        const edge=dockPoint(boat,w*k*sign,z*k)
        for(const candidate of anchors){
          const dist=Math.hypot(candidate.x-edge.x,candidate.z-edge.z)
          if(dist<reach){reach=dist;nearest=candidate;side=sign}
        }
      }
      if(!nearest)continue
      const {x,y,z:v}=nearest
      const rail=dockPoint(boat,w*k*side,z*k)
      const cleat=dockPoint(boat,(w-.26)*k*side,z*k)
      const gauge=ferry?.054:.026
      d.rope([x,y,v],[rail.x,k*h+.089,rail.z],Math.min(.33,reach*.07),gauge,0x966f4c,7)
      d.rod([rail.x,k*h+.089,rail.z],[cleat.x,k*h-.25,cleat.z],gauge,0x966f4c)
    }
  }
}

const ink=0x143948
const panels={
  gate:[8,8,2032,208],nexo:[1032,636,1008,168],gudhjem:[8,232,1008,208],svaneke:[1032,232,1008,208],
  herring:[8,456,1008,164],fish:[1032,456,1008,164],ferry:[8,636,1008,168]
}

/** Striped sailcloth above a timber counter. Display boxes and rows of
 * silvery herring are all geometry, seen up close when parking in the yard. */
function stall(b:Builder,d:Builder,a:Builder,o:Board){
  const {y,width:w,label}=o,c=label==='fish'?ink:red
  const side=w*.5-.098
  for(const s of [-1,1])for(const v of [-1,1]){
    b.box(s*side,y+1.32,v*1.12,.139,2.911,.142,0x68472e)
    b.box(s*side,y+.112,v*1.12,.17,.247,.168,iron)
  }
  b.box(0,y+.453,.633,w-.3,.913,.83,ink)
  b.box(0,y+.934,.633,w-.19,.101,1.04,0xcdb69a)
  b.box(0,y+1.04,-1.15,w,2.1,.12,0x392b24)
  b.box(0,y+1.22,-.92,w-.2,.071,.48,oak)
  b.box(0,y+1.79,-.92,w-.2,.071,.48,oak)
  for(let i=0;i<34;i++){
    const u=(i-16.5)*(w-.28)/34
    d.box(u,y+.45,1.06,(w-.28)/34-.008,.814,.05,0x8c4c32,.75+.131*(i%4))
    if(i%3===0)for(let j=0;j<2;j++){
      d.cylinder(u,y+1.421+j*.567,-.82,.145,.32,0xc3b7a4,8)
      d.cylinder(u,y+1.492+j*.567,-.82,.15,.07,j?red:ink,8)
      d.cylinder(u,y+1.582+j*.567,-.82,.151,.049,iron,8)
    }
  }
  for(let i=0;i<5;i++){
    const u=(i-2)*(w-.38)/5,k=(w-.64)/5
    b.box(u,y+1.076,.677,k,.144,.714,0xa27b49)
    for(const s of [-1,1]){
      d.box(u+s*(k-.03)*.5,y+1.164,.68,.032,.221,.76,0xba9263)
      d.box(u,y+1.132,.68+.362*s,k,.157,.041,0xc9985b)
    }
    for(let j=0;j<6;j++){
      const x=u+(j-2.5)*k/7
      d.rod([x-.043,y+1.198,.452],[x+.062,y+1.17,.92],.056,i%2?0xa5804c:0x9cadad,6)
      d.rod([x-.041,y+1.233,.457],[x+.066,y+1.221,.88],.028,i%2?0x68412a:0x36434d)
    }
  }
  const pitch=(w+.44)/17
  for(let j=0;j<17;j++){
    const col=j%2?ivory:c,u=(j-8)*pitch
    for(const s of [-1,1]){
      const v=1.49*s
      b.quad([u-s*pitch*.5,y+2.436,v],[u+s*pitch*.5,y+2.436,v],
        [u+s*pitch*.5,y+3.217,0],[u-s*pitch*.5,y+3.217,0],col)
      b.box(u,y+2.345,v,pitch,.19,.042,col)
    }
  }
  b.box(0,y+2.91,1.419,w*.865,w*.144,.072,ink)
  a.sign(0,y+2.91,1.465,w*.85,panels[label])
  for(const s of [-1,1])d.box(s*w*.34,y+2.651,1.373,.081,.762,.084,iron)
}

function business(b:Builder,d:Builder,a:Builder,o:Board){
  const {x,z,y,yaw,width:w,label}=o
  b.at(x,z,yaw);d.at(x,z,yaw);a.at(x,z,yaw)
  if(label==='fish'||label==='herring')return stall(b,d,a,o)
  const gate=label==='gate'
  const h=gate?5.68:label==='nexo'?4.33:label==='ferry'?2.31:2.24
  const colour=gate?ink:ivory
  const boxH=w*panels[label][3]/panels[label][2]
  b.box(0,y+h,0,w+.123,boxH+.094,.166,ink)
  a.sign(0,y+h,.094,w,panels[label])
  a.sign(0,y+h,-.094,w,panels[label],true)
  for(const s of [-1,1]){
    const u=s*(w*.5-(gate?.49:.37))
    if(gate){
      b.box(u,y+.4,0,.81,.95,.89,0x87827a)
      b.box(u,y+3,0,.259,5.61,.3,ink)
      for(let j=0;j<4;j++)b.box(u,y+1.17+j*.52,0,.281,.26,.312,ivory)
      for(const v of [-1,1]){
        b.rod([u,y+3.98,v*.096],[u-s*1.036,y+4.87,v*.096],.068,ink)
        d.box(u,y+.933,v*.341,.673,.118,.139,ochre)
      }
    }else{
      b.box(u,y+h*.417,0,.136,h+.693,.13,0x384547)
      if(label==='nexo'){
        b.rod([u,y+2.84,0],[u-s*.88,y+3.69,0],.065,iron)
        b.box(u,y+.45,0,.351,1.06,.35,iron)
        for(let j=0;j<2;j++)b.box(u,y+.64+j*.224,0,.368,.128,.368,ochre)
      }
      b.box(u,y+.18,0,.197,.49,.198,0x8a877c)
    }
  }
  if(!gate)return
  for(const v of [-1,1]){
    b.box(0,y+4.8,v*.286,w,.13,.111,ink)
    b.box(0,y+6.516,v*.286,w,.127,.111,ink)
    for(let i=-5;i<=5;i++){
      const k=i*1.482
      b.rod([k-.732,y+4.8,v*.29],[k,y+4.47,v*.29],.047,galvanised)
      b.rod([k+.732,y+4.8,v*.29],[k,y+4.47,v*.29],.047,galvanised)
      if(i%2!==0){
        d.rod([k,y+6.52,v*.285],[k,y+6.731,v*.787],.028,iron)
        d.cylinder(k,y+6.671,v*.8,.133,.123,iron,8,.078)
        d.cylinder(k,y+6.584,v*.8,.099,.071,ivory,8)
      }
    }
  }
  b.box(0,y+4.442,0,w-.76,.125,.675,ink)
  for(let i=0;i<4;i++){
    const u=(i-1.5)*3.49
    b.box(u,y+4.076,0,1.63,.65,.116,ink)
    a.sign(u,y+4.076,.072,1.56,[8+512*i,820,496,196])
    a.sign(u,y+4.076,-.072,1.56,[8+512*(3-i),820,496,196],true)
  }
}

/** A broad dark contact band on the water grounds vessels even outside the
 * shadow camera. The hull's shadow falls off in both dimensions, following
 * the bow profile rather than a rectangular card. */
function waterContact(p:Port){
  const vertices:number[]=[],colours:number[]=[],indices:number[]=[]
  function patch(x:number,z:number,yaw:number,w:number,l:number,ship:boolean){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const n=ship?12:4,m=ship?12:6
    const base=vertices.length/3
    for(let i=0;i<=m;i++)for(let j=0;j<=n;j++){
      const u=j/n*2-1,v=i/m*2-1
      const dx=u*(w*.5+1.66),dz=v*(l*.5+1.21)
      vertices.push(x+c*dx+s*dz,.033,z-s*dx+c*dz)
      const fall=ship?Math.max(0,1.08-u*u-v*v):Math.min(1,(1-Math.abs(v))*3.6,(1-Math.abs(u))*2.4)
      colours.push(.008,.015,.013,Math.min(.66,fall*.66))
      if(i<m&&j<n){
        const k=base+i*(n+1)+j
        indices.push(k,k+n+1,k+1,k+1,k+n+1,k+n+2)
      }
    }
  }
  for(const a of p.moored){
    const [w,l]=dimensions[a.name]
    patch(a.x,a.z,a.yaw??0,w*(a.scale??1),l*(a.scale??1),true)
  }
  for(const a of p.works)if(a.style!=='wall'){
    const q=dockPoint(a,a.length*.5)
    patch(q.x,q.z,a.yaw+Math.PI*.5,a.width,a.length,false)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colours,4))
  geo.setIndex(indices)
  return geo
}

// Two riveted storage tanks beside the northern shed. The shell and
// roofline share the existing quay material and draw, even from the town.
function fuel(b:Builder,d:Builder,p:Port){
  for(const {x,y,z,r,h} of p.tanks??[]){
    b.at(x,z);d.at(x,z)
    const cap=y+h,trim=0x9b4831
    b.cylinder(0,y+.23,0,r+.26,.61,0x868179,18)
    b.cylinder(0,y+h/2,0,r,h,0xdedbc8,20)
    b.cylinder(0,y+.92,0,r+.039,1.08,0x64645b,20)
    b.cylinder(0,cap-1.6,0,r+.046,.68,trim,20)
    b.cylinder(0,cap+.22,0,r+.13,.59,0x837d6e,20,.78)
    b.cylinder(0,cap+.84,0,.57,.71,galvanised)
    b.ring(0,cap+1,0,r-.19,.041,iron,false,16)
    for(let i=0;i<16;i++){
      const a=i*TAU/16
      b.cylinder((r-.19)*Math.sin(a),cap+.43,(r-.19)*Math.cos(a),.047,1.19,iron,4)
    }
    for(let i=1;i<5;i++)d.ring(0,y+i*h/5,0,r+.012,.033,0x958975,false,20)
    for(const side of [-.32,.32])d.cylinder(-r-.19,y+h*.5+.61,side,.045,h+1.12,iron,5)
    for(let a=.47;a<h+.1;a+=.36)d.rod([-r-.19,y+a,-.32],[-r-.19,y+a,.32],.034,iron,4)
    b.cylinder(-r+.104,cap-.33,1.72,.21,2.4,trim)
    b.rod([-r+.11,cap+.76,1.72],[-r+1.57,cap+.76,1.72],.185,trim,8)
    b.cylinder(-r+1.57,cap+.42,1.72,.185,.91,trim)
    b.cylinder(-r+.104,y+h*.5,1.72,.193,h-1,trim)
  }
}

// One strip, from the bow wave to the last wash from the screw. Advect
// rows along the route, not on the hull: the wash curves as the boat turns.
function cutterWake(path:NonNullable<Port['passage']>,mat:T.Material){
  const lanes=[-1.5,-1.16,-1,-.86,-.64,-.33,0,.33,.64,.86,1,1.16,1.5]
  const n=lanes.length,m=78,rnd=random(280676)
  const p=new T.BufferAttribute(new Float32Array(3*n*(m+1)),3).setUsage(T.DynamicDrawUsage)
  const tones:number[]=[],triangles:number[]=[],up:number[]=[]
  for(let i=0;i<=m;i++)for(let j=0;j<n;j++){
    const u=Math.abs(lanes[j]),k=i*n+j
    const churn=i>27&&u<.65
    const contact=!churn&&u<.86
    const edge=contact?.66:churn?.25:u===1?.52:u<1.5?.13:0
    const alpha=edge*Math.min(1,i*.21,(m-i)/46)*(.23+.77*rnd())
    if(contact)tones.push(.003,.013,.018,alpha)
    else tones.push(.85,.96,.98,alpha)
    up.push(0,1,0)
    if(i<m&&j<n-1)triangles.push(k,k+1,k+n,k+1,k+n+1,k+n)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',p)
  geo.setAttribute('color',new T.Float32BufferAttribute(tones,4))
  geo.setAttribute('normal',new T.Float32BufferAttribute(up,3))
  geo.setIndex(triangles)
  const mesh=new T.Mesh(geo,mat)
  mesh.name='Nexø · cutter wake'
  const bounds=geo.boundingSphere=new T.Sphere(new T.Vector3(),32)
  mesh.renderOrder=13;mesh.receiveShadow=true
  function update(camera:T.Camera,t:number,scale:number){
    const from=path.sample(t)
    const range=Math.min(300,209*scale)
    bounds.center.set(from.x,0,from.z)
    mesh.visible=bounds.center.distanceToSquared(camera.position)<range*range
    if(!mesh.visible)return
    for(let i=0;i<=m;i++){
      const along=7-i*.39,delay=Math.max(0,-along-3.5)/path.speed
      const {x,z,yaw}=path.sample(t-delay)
      const c=Math.cos(yaw),s=Math.sin(yaw),v=Math.max(-3.5,along)
      const beam=.23+2.36*Math.min(1,i/14)+.048*Math.max(0,i-16)
      const scatter=.113*Math.sin(i*2.83+3.1*t)
      for(let j=0;j<n;j++){
        const w=lanes[j]*(beam+scatter)
        p.setXYZ(i*n+j,x+c*w+s*v,.043,z-s*w+c*v)
      }
    }
    p.needsUpdate=true
  }
  return {mesh,update}
}

/** The principal vessels and buildings share the town meshes and material.
 * These static batches supply the connecting stonework, iron and deck details. */
export async function createHarbours(ports:Harbours){
  const group=new T.Group()
  group.name='Bornholm · fishing and ferry harbours'
  const [mat,panels]=await Promise.all([
    surface(),new T.TextureLoader().loadAsync('./architecture/Havne.webp?quay=2')])
  panels.anisotropy=8
  panels.colorSpace=T.SRGBColorSpace
  const enamel=new T.MeshStandardMaterial({map:panels,roughness:.48,metalness:.14})
  const paintMat=new T.MeshStandardMaterial({vertexColors:true,transparent:true,roughness:.827,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
  const shadow=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2})
  const cells:{mesh:T.Mesh,bounds:T.Sphere,near:boolean}[]=[]
  function add(name:string,geo:T.BufferGeometry,material:T.Material,near=false){
    const mesh=new T.Mesh(geo,material)
    mesh.matrixAutoUpdate=false
    mesh.castShadow=material===mat;mesh.receiveShadow=material!==shadow
    mesh.name=name
    if(!geo.boundingSphere)geo.computeBoundingSphere()
    cells.push({mesh,bounds:geo.boundingSphere!,near})
    group.add(mesh)
    return mesh
  }
  const path=ports.shore.find(p=>p.passage)?.passage
  const wash=path&&cutterWake(path,paintMat)
  if(wash)group.add(wash.mesh)
  const rnd=random(140676)
  for(const p of ports.shore){
    const b=new Builder(),d=new Builder(),a=new Builder()
    for(const a of p.works)marine(b,d,a,rnd)
    tieUp(d,p)
    fuel(b,d,p)
    for(const h of p.boards)business(b,d,a,h)
    add(p.name+' · painted enamel',a.build(),enamel)
    add(p.name+' · loading bays',paint(p,ports.island),paintMat,true).renderOrder=-3
    add(p.name+' · harbour walls',b.build(),mat)
    const detail=add(p.name+' · moorings',d.build(),mat,true)
    // Sub-pixel masonry courses and cleats are already shaded by the
    // solid shell. Keep the much heavier fittings batch out of its shadow pass.
    if(p.name==='Nexø Havn')detail.castShadow=false
    add(p.name+' · waterline',waterContact(p),shadow).renderOrder=12
  }
  return {group,update(camera:T.Camera,t:number,scale:number,horizon:number){
    wash?.update(camera,t,scale)
    for(const a of cells){
      const reach=a.near?127*scale:horizon
      a.mesh.visible=camera.position.distanceToSquared(a.bounds.center)<(a.bounds.radius+reach)**2
    }
  }}
}

