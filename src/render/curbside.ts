import * as T from 'three/webgpu'
import {attribute,float,fwidth,instanceColor,mix,sin,smoothstep,normalView,positionGeometry,positionLocal,positionViewDirection,vec3} from 'three/tsl'
import type {Island} from '../world/terrain'
import {parkedCars,parkingSpace} from '../world/parking'
import {TAU} from '../math'
import {lakeLight,wetness} from './lighting'
import {worldLocked} from './still'
import {Parts,type Scatter} from './scatter'
import type {FixtureContacts} from './fixtureContact'

const paint=0xffffff,bright=0xc9c9c4,rubber=0x252326,ink=0x11151a,tread=0x242423
const lens=0xb8bdba,red=0xb31813,amber=0xe47716,glass=0x38494d,vinyl=0xe5ddd0
const upholstery=0x493833,lining=0x232326,mirror=0x72828c,fluted=0xadbdc7

/** Local +Z points towards the grille. Short three-door and a longer
 * four-door notchback, both on narrow steel wheels with chrome caps. */
type Section=[height:number,halfWidth:number,tail:number,nose:number,radius:number]
function flank(w:number,y:number){
  const t=(.712-y)/.44
  return w+.003+.019*t-.073*t*t*t
}
class Coach extends Parts {
  finishes:number[]=[]
  panes:number[]=[]
  constructor(readonly close:boolean){super()}
  override add(g:T.BufferGeometry,x:number,y:number,z:number,col:T.ColorRepresentation,rx=0,ry=0,rz=0){
    const from=this.pos.length/3
    super.add(g,x,y,z,col,rx,ry,rz)
    const metal=col===bright||col===mirror,window=col===glass,enamel=col===paint
    const polished=col===lens||col===red||col===amber||col===fluted||window
    const rough=metal?.163:enamel?.247:polished?.135:.69
    for(let i=from;i<this.pos.length/3;i++){
      const y=this.pos[i*3+1]
      const ao=window?.51+1.36*(y-.88):Math.min(1,.505+y*.751)
      for(let k=i*3;k<i*3+3;k++)this.rgba[k]*=ao
      this.finishes.push(enamel?1:0,metal?.885:enamel?.31:window?.36:col===lens?.58:.018,
        rough,window?1:col===lens?2:col===fluted?4:polished?3:0)
    }
    return this
  }
  /** One short fillet per edge, with split face normals on the flats. */
  soft(x:number,y:number,z:number,w:number,h:number,d:number,col:number,r:number,rx=0){
    if(!this.close)return this.box(x,y,z,w,h,d,col,rx)
    r=Math.min(r,.49*Math.min(w,h,d))
    const g=new T.BoxGeometry(w,h,d,3,3,3)
    const {position,normal}=g.attributes
    for(let i=0;i<position.count;i++){
      const u=position.getX(i),v=position.getY(i),t=position.getZ(i)
      let a=Math.abs(u)>w*.4?Math.sign(u):0,b=Math.abs(v)>h*.4?Math.sign(v):0,c=Math.abs(t)>d*.4?Math.sign(t):0
      const l=Math.hypot(a,b,c)
      a/=l;b/=l;c/=l
      normal.setXYZ(i,a,b,c)
      position.setXYZ(i,Math.sign(u)*(w/2-r)+a*r,Math.sign(v)*(h/2-r)+b*r,Math.sign(t)*(d/2-r)+c*r)
    }
    return this.add(g,x,y,z,col,rx)
  }
  sheet(points:number[],faces:number[],col:number){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setIndex(faces);g.computeVertexNormals()
    const start=this.ix.length
    this.add(g,0,0,0,col)
    if(col===glass||col===fluted)this.panes.push(...this.ix.splice(start))
  }
  /** Rounded sections make the highlights bend around the corner posts. */
  shell(col:number,...rows:Section[]){
    const g=new T.BufferGeometry(),pts:number[]=[],tri:number[]=[]
    const n=this.close?5:2,count=4*(n+1)
    for(const [y,w,a,b,r] of rows){
      const offset=pts.length/3
      for(let j=0;j<4;j++)for(let k=0;k<=n;k++){
        const theta=TAU*.25*(j+k/n)
        pts.push((j<2?w-r:r-w)+r*Math.sin(theta),y,(j===0||j===3?b-r:a+r)+r*Math.cos(theta))
        if(offset>0){
          const u=j*(n+1)+k,i=offset+u,l=offset+(u+1)%count
          tri.push(i-count,l-count,i,l-count,l,i)
        }
      }
    }
    const last=rows[rows.length-1],centre=pts.length/3
    pts.push(0,last[0],(last[2]+last[3])*.5)
    for(let i=0;i<count;i++)tri.push(centre-count+i,centre-count+(i+1)%count,centre)
    if(rows[0][0]>1){
      const underside=pts.slice(0,3*count),cap:number[]=[]
      underside.push(0,rows[0][0],(rows[0][2]+rows[0][3])*.5)
      for(let i=0;i<count;i++)cap.push((i+1)%count,i,count)
      this.sheet(underside,cap,lining)
    }
    g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
    g.setIndex(tri)
    g.computeVertexNormals()
    this.add(g,0,0,0,col)
  }
  bar(a:number[],b:number[],w:number,d:number,col:number){
    const p=new T.Vector3(...a),q=new T.Vector3(...b),v=q.clone().sub(p)
    const g=new T.BoxGeometry(w,v.length(),d)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.normalize()))
    p.lerp(q,.5)
    this.add(g,p.x,p.y,p.z,col)
  }
  button(x:number,y:number,z:number,r:number,d:number,col:number,side=false){
    this.add(new T.CylinderGeometry(r,r,d,this.close?20:9),x,y,z,col,Math.PI/2,side?Math.PI/2:0)
  }
  wheel(x:number,z:number,r:number){
    const s=Math.sign(x)
    this.button(x-s*.048,r+.026,z,r+.023,.037,ink,true)
    if(!this.close){
      this.button(x,r,z,r,.154,tread,true)
      this.button(x+s*.084,r,z,r*.662,.027,bright,true)
      this.button(x+s*.098,r,z,r*.533,.013,ink,true)
      this.button(x+s*.107,r,z,r*.372,.017,bright,true)
      return
    }
    const start=this.pos.length/3,sedan=r>.3
    // Cross section through the rounded tyre, rolled rim, pierced dish
    // and pressed hubcap. Radius is relative to each model's tyre.
    const turn=(col:number,...profile:[number,number][])=>{
      const pts:number[]=[],tri:number[]=[],n=28
      for(const [offset,scale] of profile){
        const base=pts.length/3
        for(let i=0;i<n;i++){
          const a=TAU*i/n
          pts.push(x+offset*s,r+r*scale*Math.cos(a),z+s*r*scale*Math.sin(a))
          if(!base)continue
          const j=base+i,k=base+(i+1)%n
          tri.push(j-n,k-n,j,k-n,k,j)
        }
      }
      this.sheet(pts,tri,col)
    }
    turn(tread,[-.081,.72],[-.078,.971],[-.054,1],[.056,1],[.077,.98],[.091,.926],
      [.096,.85],[.094,.776],[.089,.704],[.087,.648])
    turn(0x171719,[.094,.773],[.097,.762],[.092,.738])
    turn(bright,[.086,.683],[.096,.677],[.106,.65],[.105,.634],[.093,.611])
    turn(0x746e64,[.092,.618],[.089,.571],[.088,.462],[.103,.393])
    turn(ink,[.099,.423],[.106,.397],[.105,.361])
    turn(bright,[.101,.385],[.115,.389],[.122,.348],[.133,.279],[.142,.131],[.143,.047])
    this.button(x+s*.141,r,z,r*.072,.011,sedan?ink:red,true)
    const vents=sedan?12:9,pts:number[]=[],tri:number[]=[]
    for(let i=0;i<vents;i++){
      const a=TAU*i/vents,first=pts.length/3
      for(let j=0;j<8;j++){
        const theta=TAU*j/8
        const q=a+Math.sin(theta)*(sedan?.128:.171)
        const rad=r*(.514+.047*Math.cos(theta))
        pts.push(x+s*.091,r+rad*Math.cos(q),z+s*rad*Math.sin(q))
        if(j>=2)tri.push(first,first+j-1,first+j)
      }
    }
    this.sheet(pts,tri,ink)
    // Reflected light is occluded under the lip of each wheel arch.
    for(let i=start*3;i<this.pos.length;i+=3){
      const shade=Math.min(1,Math.max(.246,1-(this.pos[i+1]/r-1.42)*1.13))
      for(let j=i;j<i+3;j++)this.rgba[j]*=shade
    }
  }
  /** One pressed skin, cut up and over each wheel. The lower edge rolls
   * back into the arch, so there is no seam where a cuboid meets the wing. */
  body(w:number,f:number,front:number,rear:number,r:number){
    const corner=.084
    const points:number[]=[],tri:number[]=[]
    const around=this.close?5:2,steps=this.close?18:8
    const rows=this.close?[0,.052,.203,.501,.77,.926,1]:[0,.21,.617,1]
    const stride=rows.length+1
    const edge=(sx:number,sz:number,dx:number,dz:number,low:number,flare=0)=>{
      const x=sx*flank(w,low)+dx,z=sz*f+dz
      points.push(x-sx*.173,low+.008,z-sz*.117)
      for(const t of rows){
        const u=low+(.712-low)*t
        const inset=Math.max(0,.477-u)
        points.push(sx*(flank(w,u)+flare*(1-t)**3)+dx,u,z-sz*inset*inset*1.034)
      }
    }
    for(let j=0;j<4;j++){
      const s=j<2?1:-1,d=j===0||j===3?1:-1
      for(let i=0;i<=around;i++){
        const a=TAU*.25*(j+i/around)
        edge(s,d,corner*(Math.sin(a)-s),corner*(Math.cos(a)-d),.275)
      }
      if(j%2)continue
      for(const z of s===1?[front,rear]:[rear,front]){
        for(let i=0;i<=steps;i++){
          const a=Math.PI*i/steps
          edge(s,0,0,z+s*Math.cos(a)*(r+.046),r+Math.sin(a)*(r+.046),.014)
        }
        this.wheel(s*(w-.115),z,r)
      }
    }
    const n=points.length/3
    for(let i=0;i<n;i+=stride)for(let k=0;k<stride-1;k++){
      const u=i+k,v=(u+stride)%n
      tri.push(u,v,u+1,u+1,v,v+1)
    }
    this.sheet(points,tri,paint)
  }
  /** Pressed metal bowl, bulb shield and fluted cover are concentric.
   * At distance both collapse to an unlit two-piece headlamp. */
  headlamp(x:number,z:number,r:number){
    if(!this.close){
      this.button(x,.612,z+.055,r+.011,.057,bright)
      this.button(x,.612,z+.078,r,.016,lens)
      return
    }
    const turn=(col:number,...profile:[number,number][])=>{
      const pts:number[]=[],tri:number[]=[],n=24
      for(const [offset,scale] of profile){
        const base=pts.length/3
        for(let i=0;i<n;i++){
          const a=TAU*i/n
          pts.push(x+r*scale*Math.cos(a),.612+r*scale*Math.sin(a),z+offset)
          if(!base)continue
          const j=base+i,k=base+(i+1)%n
          tri.push(j-n,k-n,j,k-n,k,j)
        }
      }
      const end=profile[profile.length-1]
      if(end[1]<.5){
        const centre=pts.length/3
        pts.push(x,.612,z+end[0])
        for(let i=0;i<n;i++)tri.push(centre-n+i,centre-n+(i+1)%n,centre)
      }
      this.sheet(pts,tri,col)
    }
    turn(bright,[.044,1.097],[.076,1.097],[.083,1.045],[.083,.989],[.077,.968])
    turn(lens,[.081,.989],[.075,.919],[.066,.764],[.061,.367])
    this.button(x,.612,z+.069,r*.191,.012,mirror)
    this.button(x,.612,z+.078,r*.086,.009,vinyl)
    turn(fluted,[.081,.989],[.09,.814],[.095,.496],[.098,.214])
  }
  plate(z:number,sedan:boolean){
    const sign=Math.sign(z)
    this.box(0,.492,z-sign*.016,.452,.125,.028,ink)
    this.box(0,.492,z,.431,.11,.015,bright)
    this.box(0,.492,z+sign*.012,.419,.101,.015,ink)
    if(!this.close)return
    // Pressed black plates with a narrow border.
    const strokes=[63,6,91,79,102,109,125,7,127,111]
    const chars=sedan?[118,119,strokes[4],strokes[1],strokes[2],strokes[7],strokes[8]]:
      [121,118,strokes[6],strokes[3],strokes[9],strokes[1],strokes[0]]
    const pts:number[]=[],tri:number[]=[]
    for(const [i,bits] of chars.entries()){
      const x=sign*((i-3)*.052+(i<2?-.009:i>=4?.007:0))
      for(let j=0;j<7;j++)if(bits&(1<<j)){
        const horizontal=j===0||j===3||j===6
        const u=x+sign*(horizontal?0:j<3?.016:-.016)
        const v=.492+[2,1,-1,-2,-1,1,0][j]*.017
        const a=sign*(horizontal?.0165:.0039),b=horizontal?.0039:.0169,k=pts.length/3
        const d=z+sign*.021
        pts.push(u-a,v-b,d,u+a,v-b,d,u+a,v+b,d,u-a,v+b,d)
        tri.push(k,k+1,k+2,k,k+2,k+3)
      }
    }
    this.sheet(pts,tri,vinyl)
  }
  /** A continuous joint across the shoulder, curling around the rear arch. */
  joint(s:number,w:number,z:number,rear:number,r:number){
    const path=[[.84,-.044],[.822,-.039],[.783,-.014],[.721,.007]]
    const pts:number[]=[],tri:number[]=[],rearDoor=z<-.8
    for(let i=0;i<=(rearDoor?14:7);i++){
      const h=.711-.384*i/(rearDoor?14:7)
      const edge=rearDoor?Math.max(z,rear+Math.sqrt(Math.max(0,(r+.082)**2-(h-r)**2))):z
      const low=r+Math.sqrt(Math.max(0,(r+.046)**2-(edge-rear)**2))
      const lip=.014*((.712-h)/(.712-low))**3
      path.push([h,flank(w,h)-w+lip+.005,edge])
    }
    for(const [h,off,end=z] of path){
      const k=pts.length/3,x=s*(w+off),gap=s*.0033
      pts.push(x,h,end-gap,x,h,end+gap)
      if(k)tri.push(k-2,k-1,k,k,k-1,k+1)
    }
    this.sheet(pts,tri,ink)
  }
  finish(){
    // Opaque trim and interior first, then the outward laminated screens.
    // With one convex glass shell and front faces only each pixel sees a
    // single pane. Keep depth writes and a single instanced draw.
    this.ix.push(...this.panes)
    return this.build().setAttribute('lacquer',new T.Float32BufferAttribute(this.finishes,4))
  }
}

type Panel=(u:number,v:number,depth:number)=>number[]

/** Windscreen, side lights and backlight all share the rolled perimeter
 * of the body. The pressed lip, rubber channel and plated bead follow
 * each opening instead of approximating their corners with straight bars. */
function windowFrame(p:Coach,at:Panel,width:number,height:number,end:boolean){
  const steps=p.close?4:1,n=4*(steps+1)
  function ring(inset:number,radius:number,depth:number){
    const points:number[]=[]
    const rx=radius/width,ry=radius/height
    for(let j=0;j<4;j++)for(let i=0;i<=steps;i++){
      const theta=(j+i/steps)*Math.PI/2
      const u=(j===0||j===3?1-inset/width-rx:inset/width+rx)+Math.cos(theta)*rx
      const v=(j<2?1-inset/height-ry:inset/height+ry)+Math.sin(theta)*ry
      points.push(...at(u,v,depth))
    }
    return points
  }
  const seam:number[]=[]
  for(let i=0;i<n;i++){
    const j=(i+1)%n
    seam.push(i,j,i+n,j,j+n,i+n)
  }
  let last=ring(0,.0001,0)
  const lip=(inset:number,radius:number,depth:number,col:number)=>{
    const next=ring(inset,radius,depth)
    p.sheet([...last,...next],seam,col)
    last=next
  }
  const r=end?.045:.037
  lip(.019,r+.019,.006,paint)
  if(p.close){
    lip(.026,r+.013,.012,rubber)
    lip(.033,r+.009,.014,bright)
  }
  lip(.044,r,.004,ink)
  // The far A, B and C posts are fabric-lined. The opposite window
  // remains open to the surroundings when seen through the windscreen.
  if(p.close)p.sheet([...ring(0,.0001,-.002),...ring(.046,r,-.011)],seam.reverse(),lining)
  const faces:number[]=[]
  for(let i=0;i<n;i++)faces.push(i,(i+1)%n,n)
  const center=at(.5,.5,end?.023:.012)
  p.sheet([...last,...center],faces,glass)
}

function cabin(p:Coach,sedan:boolean,w:number,roof:number,tail:number,nose:number,a:number,b:number,dw:number){
  const y=.843,h=roof-.054-y,c=.081
  const width=(v:number)=>w-.055-(dw-.055)*v
  const back=(v:number)=>tail+(a-tail)*v
  const front=(v:number)=>nose+(b-nose)*v
  const aft=sedan?-.2:-.349
  // Narrow coachwork posts run from the exact endpoints of adjacent panes.
  for(const s of [-1,1]){
    for(const dir of [-1,1]){
      const pts:number[]=[],tri:number[]=[]
      const steps=p.close?6:2
      for(let i=0;i<=steps;i++){
        const theta=Math.PI*.5*(s*dir>0?i/steps:1-i/steps)
        for(const v of [0,1]){
          pts.push(s*(width(v)-c+c*Math.sin(theta)),y+h*v,
            (dir===1?front(v):back(v))+dir*c*(Math.cos(theta)-1))
        }
        const k=i*2
        if(i)tri.push(k-2,k,k-1,k,k+1,k-1)
      }
      p.sheet(pts,tri,paint)
      if(p.close)p.sheet(pts,tri.reverse(),lining)
    }
    const end:Panel=(u,v,d)=>[s*(u*2-1)*(width(v)-c),y+v*h,
      (s>0?front(v):back(v))+s*(d+.088*u*(1-u))]
    windowFrame(p,end,2*(width(.5)-c),h,true)
    const start=(v:number)=>back(v)+c,stop=(v:number)=>front(v)-c
    for(const right of [false,true]){
      const side:Panel=(u,v,d)=>{
        const lo=right?aft:start(v),hi=right?stop(v):aft,t=s>0?1-u:u
        return [s*(width(v)+d+.033*u*(1-u)),y+v*h,lo+(hi-lo)*t]
      }
      windowFrame(p,side,right?stop(.5)-aft:aft-start(.5),h,false)
      if(p.close&&right){
        const q=s>0?.155:.845
        p.bar(side(q,.084,.013),side(q,.916,.013),.019,.021,rubber)
        p.bar(side(q,.084,.019),side(q,.916,.019),.009,.009,bright)
      }
    }
    if(!p.close)continue
    if(s>0)for(const x of [.333,.75]){
      const axis=end(x,.031,.011),joint=end(x-.101,.132,.029)
      p.bar(axis,joint,.016,.018,ink)
      p.bar(end(x-.277,.102,.016),end(x+.075,.166,.016),.013,.013,ink)
      p.bar(end(x-.229,.111,.024),end(x+.035,.159,.024),.007,.008,bright)
    }
    if(s<0&&!sedan){
      p.bar(end(.48,.049,.008),end(.67,.185,.032),.016,.016,rubber)
      p.bar(end(.47,.088,.021),end(.842,.28,.021),.019,.015,ink)
    }
    // Inside kick panels, a pair of fluted front seats and head rests.
    const x=s*(w-.388),hide=sedan?upholstery:0x413b32
    p.soft(x,.952,-.241,.48,.316,.132,hide,.046,-.175)
    for(const k of [-1,1]){
      p.pole(x+k*.081,1.128,-.262,.009,.092,bright)
      p.soft(x+k*.199,.975,-.203,.072,.257,.126,hide,.031,-.175)
    }
    p.soft(x,1.208,-.269,.302,.141,.129,hide,.052,-.15)
    for(let j=-2;j<=2;j++)p.box(x+j*.061,.985,-.175,.006,.22,.006,lining,-.175)
    p.soft(x,1.013,tail+.376,.415,.148,.166,hide,.062,-.24)
    p.box(s*(w-.103),.851,-.206,.065,.09,1.878,lining)
    p.soft(s*(w-.458),roof-.125,b-.04,.413,.094,.035,lining,.014)
  }
  p.soft(0,.866,nose-.267,2*w-.281,.142,.263,lining,.047)
  p.soft(0,.883,tail+.372,2*w-.294,.187,.134,sedan?upholstery:0x413b32,.039,-.235)
  p.box(0,.875,tail+.18,2*w-.355,.042,.248,lining)
  if(!p.close)return
  p.box(0,.859,(tail+nose)/2,2*w-.219,.032,nose-tail-.252,lining)
  const driver=w-.412
  p.soft(driver,.956,nose-.309,.401,.139,.196,ink,.063)
  p.add(new T.TorusGeometry(.164,.015,6,24),driver,.968,nose-.481,rubber,.47)
  p.bar([driver-.163,.968,nose-.481],[driver+.163,.968,nose-.481],.026,.018,bright)
  p.button(driver,.968,nose-.481,.047,.062,ink)
  p.pole(0,roof-.104,b-.072,.009,.13,rubber)
  p.soft(0,roof-.175,b-.072,.258,.081,.037,rubber,.019)
  p.box(0,roof-.175,b-.091,.214,.052,.006,mirror)
}

function motor(sedan:boolean,close:boolean){
  const p=new Coach(close)
  const w=sedan?.866:.765,f=sedan?2.061:1.739
  const rear=sedan?-1.188:-1.16,front=sedan?1.352:1.16,r=sedan?.309:.282
  const tail=sedan?-1.414:-1.605,nose=sedan?.9:.939
  const roof=sedan?1.38:1.425,a=tail+(sedan?.405:.245),b=nose-(sedan?.482:.415)
  const dw=sedan?.165:.132
  // Belly pan, sills, wheel wells and a rolled shoulder.
  p.soft(0,.366,0,2*w-.383,.381,2*f-.361,ink,.079)
  p.body(w,f,front,rear,r)
  p.shell(paint,[.712,w+.003,-f,f,.084],
    [.784,w-.018,-f+.014,f-.035,.115],[.82,w-.044,-f+.046,f-.11,.133],
    [.841,w-.087,-f+.086,f-.151,.162],[.852,w-.178,-f+.165,f-.196,.174])
  p.shell(paint,[.809,w-.03,tail-.045,nose+.074,.107],[.855,w-.049,tail-.012,nose+.035,.069])
  cabin(p,sedan,w,roof,tail,nose,a,b,dw)
  const cap=sedan?vinyl:paint
  p.shell(cap,[roof-.066,w-dw+.021,a-.026,b+.031,.098],[roof-.043,w-dw+.011,a-.012,b+.021,.135],
    [roof-.021,w-dw-.02,a+.018,b-.023,.157],[roof,w-dw-.143,a+.162,b-.155,.178])
  const chrome=sedan?bright:rubber
  for(const s of [-1,1]){
    const pillar=sedan?-.2:-.349
    for(let i=0;i<(sedan?2:1);i++){
      const z=pillar-.761*i
      if(close){
        p.box(s*(w+.009),.659,z+.137,.016,.042,.154,ink)
        if(!i)p.button(s*(w+.013),.614,z+.076,.012,.014,bright,true)
      }
      p.soft(s*(w+.022),.67,z+.14,.034,.026,.173,bright,.011)
    }
    p.box(s*(w+.009),.724,0,.021,.027,2*f-.159,bright)
    p.box(s*(w-.036),.278,(rear+front)/2,.051,.082,front-rear-r*2-.105,rubber)
    p.box(s*(w-.027),.782,.65,.075,.039,.079,ink)
    p.bar([s*(w-.007),.775,.65],[s*(w+.065),.933,.618],.026,.028,chrome)
    p.soft(s*(w+.069),.937,.626,.165,.101,.072,chrome,.03)
    p.box(s*(w+.069),.937,.59,.131,.071,.008,mirror)
    p.soft(0,.333,s*(f+.031),2*w+.032,.125,.116,chrome,.052)
    p.soft(0,.325,s*(f+.081),2*w-.049,sedan?.043:.064,.038,ink,.015)
    if(close){
      for(const z of (sedan?[.858,pillar,-1.047]:[.786,pillar]))p.joint(s,w,z,rear,r)
      p.box(s*(w-.046),.847,(tail+nose)/2,.019,.016,nose-tail-.098,bright)
      p.box(s*(w-dw+.013),roof-.06,(a+b)/2,.017,.012,b-a-.147,bright)
      p.box(s*(w+.021),.722,0,.005,.011,2*f-.164,ink)
      p.box(s*(w-.017),.313,(rear+front)/2,.023,.017,front-rear-r*2-.114,bright)
      const z0=nose+.086,z1=f-.277
      p.box(s*(w-.232),.854,(z0+z1)/2,.005,.004,z1-z0,rubber)
      for(let i=0;i<5;i++)p.box(.333*s,.853,z0+.033+i*.022,.321,.005,.011,rubber)
      if(sedan){
        for(const z of [f+.047,-f-.047])p.soft(.483*s,.319,z,.069,.157,.112,rubber,.023)
        p.box(s*(w-.232),.854,(-z1+tail)/2,.005,.004,z1+tail-.058,rubber)
        p.box(0,.374,s*(f+.082),2*w-.134,.009,.019,bright)
      }else{
        p.box(0,.346,s*(f+.098),2*w-.097,.011,.011,bright)
        for(let i=0;i<4;i++)p.box(s*(w+.01),.578,-.625-i*.037,.006,.077,.014,rubber,.09)
      }
      const marker=front+r+.067
      p.box(s*(w+.011),.642,marker,.009,.038,.086,ink)
      p.box(s*(w+.019),.642,marker,.013,.027,.071,amber)
    }
    const lamp=(w-(sedan?.277:.161))*s,span=sedan?.406:.163
    const ht=sedan?.133:.234,cy=sedan?.592:.57
    p.soft(lamp,cy,-f-.022,span+.052,ht+.048,.076,bright,.019)
    p.soft(lamp,cy,-f-.049,span+.03,ht+.032,.038,ink,.016)
    p.soft(lamp,cy,-f-.064,span,ht,.038,red,.018)
    p.soft(lamp+(sedan?.149*s:0),cy+(sedan?0:.076),-f-.075,sedan?.095:.15,sedan?.126:.074,.025,amber,.012)
    if(close){
      p.box(lamp-(sedan?.162*s:0),cy-(sedan?0:.091),-f-.083,sedan?.062:.14,sedan?.125:.034,.014,lens)
      p.box(lamp,cy-.012,-f-.085,span,.005,.006,rubber)
    }
    p.soft((w-.22)*s,.428,f+.021,.206,.051,.053,amber,.012)
    const pair=sedan?[.433,.654]:[.546]
    for(const x of pair)p.headlamp(s*x,f,sedan?.094:.112)
    p.plate((f+(s>0?.068:.014))*s,sedan)
  }
  p.soft(0,.605,f+.016,sedan?1.583:1.369,.268,.053,bright,.025)
  p.soft(0,.605,f+.027,sedan?1.556:1.344,.251,.046,ink,.019)
  for(let i=0;i<(close?7:3);i++)p.box(0,.602+(i-(close?3:1))*(close?.029:.073),f+.054,
    sedan?.625:.798,.008,.021,sedan?bright:i%2?rubber:mirror)
  p.box(0,.62,f+.069,.087,.081,.017,bright)
  p.box(0,.617,f+.078,.065,.063,.009,red)
  if(close){
    for(const s of [-1,1])p.bar([s*.022,.639,f+.083],[0,.598,f+.083],.008,.005,vinyl)
    p.box(0,.742,-f-.018,2*w-.184,.014,.026,bright)
    p.box(0,.712,-f-.025,2*w-.219,.012,.02,rubber)
    p.box(0,.621,-f-.044,.093,.052,.025,bright)
    p.button(0,.621,-f-.064,.017,.024,ink)
    for(let i=-6;i<=6;i++)p.box(i*.049,.604,f+.051,.006,.177,.013,sedan?mirror:rubber)
  }
  p.button(-.479,.222,-f+.064,.035,.288,rubber)
  if(close){
    p.button(-.479,.222,-f-.073,.038,.04,bright)
    p.button(-.479,.222,-f-.094,.031,.003,ink)
  }
  return p.finish()
}

function finish(){
  const m=new T.MeshPhysicalNodeMaterial({vertexColors:true,transparent:true,depthWrite:true,
    forceSinglePass:true,clearcoat:1})
  const coat=attribute('lacquer','vec4')
  // Only painted panels take the instance tint. Reverse the automatic
  // colour multiplication on lights, glass, tyres and bright trim.
  const neutral=vec3(1).div(instanceColor.max(.003))
  const facing=normalView.dot(positionViewDirection).abs().saturate().oneMinus().pow(2.2)
  const pane=smoothstep(.15,.55,coat.w).mul(smoothstep(1.25,1.8,coat.w).oneMinus())
  const bowl=smoothstep(1.25,1.8,coat.w),cover=smoothstep(3.21,3.8,coat.w)
  const x=positionGeometry.x,y=positionGeometry.y
  const ripple=(v:T.Node<'float'>,freq:number)=>sin(v.mul(freq)).mul(smoothstep(1.3,3.4,fwidth(v).mul(freq)).oneMinus())
  const fluting=ripple(x,548).mul(.161).add(ripple(y,126).mul(.056))
    .add(ripple(x.add(y.mul(.12)),259).mul(.037))
  const reflector=positionGeometry.z.greaterThan(1.5).select(float(1),float(0)).mul(bowl)
    .mul(smoothstep(2.15,2.77,coat.w).oneMinus())
  const glint=ripple(x,86).mul(.14).add(ripple(y,227).mul(.16)).add(.44)
  m.positionNode=worldLocked(positionLocal)
  m.colorNode=mix(neutral,vec3(1),coat.x).mul(wetness.mul(.145).oneMinus()).mul(bowl.mul(fluting).add(1))
  m.roughnessNode=coat.z.sub(wetness.mul(.082)).max(.084)
  m.metalnessNode=coat.y
  m.clearcoatNode=coat.x.mul(.794).add(pane).add(bowl).saturate()
  m.clearcoatRoughnessNode=float(.119).sub(wetness.mul(.047))
  // Filter the fine heater traces before they become subpixel.
  const rear=pane.mul(smoothstep(.88,1.17,positionGeometry.z.negate()))
  const heater=smoothstep(.866,.989,ripple(y,118)).mul(rear).mul(.113)
  m.opacityNode=pane.mul(facing.mul(.438).add(.462).add(wetness.mul(.065))).add(pane.oneMinus()).add(heater).saturate()
    .sub(cover.mul(float(.664).sub(fluting)))
  m.emissiveNode=vec3(.054,.073,.092).mul(facing).mul(coat.z.mul(-1.85).add(1).max(0))
    .mul(smoothstep(.43,1.14,y)).add(vec3(.179,.157,.115).mul(glint).mul(reflector)).mul(lakeLight)
  return m
}

export function curbside(scene:Scatter,island:Island,contact:FixtureContacts){
  const material=finish()
  const models=[false,true].map(sedan=>scene.model(sedan?'Vinga 18':'Siv 900',[
    {geometry:motor(sedan,true),material},
    {geometry:motor(sedan,false),material,at:49}
  ],149,3,36))
  for(const car of parkedCars){
    const {x,z,yaw,sedan,tint}=car
    const {roll,pitch,y}=parkingSpace(island,car)
    const side=new T.Vector3(1,roll,0).normalize()
    const up=new T.Vector3(-roll,1,-pitch).normalize()
    const grade=new T.Matrix4().makeBasis(side,up,new T.Vector3().crossVectors(side,up))
    const frame=new T.Matrix4().makeRotationY(yaw).multiply(grade).setPosition(x,y,z)
    scene.add(models[+sedan],frame,tint)
    for(const s of [-1,1]){
      const v=s*(sedan?.991:.856)
      contact(x+Math.sin(yaw)*v,z+Math.cos(yaw)*v,yaw,1.286,1.451)
    }
  }
}
