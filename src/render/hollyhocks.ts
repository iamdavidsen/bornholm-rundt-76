import * as T from 'three/webgpu'
import {random,TAU} from '../math'
import {Parts} from './scatter'

const up=new T.Vector3(0,1,0)
const direction=(a:number,h=0)=>new T.Vector3(Math.cos(a),h,Math.sin(a)).normalize()

/** One shared solid mesh for all the planters. Two windings on a leaf
 * share a soft, upturned normal so a backlit leaf transmits a little sun.
 * Petals cast their own silhouettes in the ordinary street shadow map. */
export function hollyhocks(){
  const p=new Parts(),roll=random(708)
  function vertex(point:T.Vector3,normal:T.Vector3,c:T.Color,light=1){
    const i=p.pos.length/3
    p.pos.push(point.x,point.y,point.z)
    p.norm.push(normal.x,normal.y,normal.z)
    p.rgba.push(c.r*light,c.g*light,c.b*light)
    return i
  }
  // Front and back share vertices in the opaque street material.
  function face(i:number,j:number,k:number){
    p.ix.push(i,j,k,k,j,i)
  }
  const growth=new T.Color(0x709034),stalk=new T.Color(0x658235)
  const pollen=new T.Color(0xffc15d)
  function stem(a:T.Vector3,b:T.Vector3,r:number,end:number){
    const axis=b.clone().sub(a).normalize()
    const u=new T.Vector3(axis.y,-axis.x,0).normalize(),v=axis.clone().cross(u)
    const n=p.pos.length/3
    for(let i=0;i<3;i++){
      const t=TAU*i/3
      const normal=u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v,Math.sin(t))
      vertex(a.clone().addScaledVector(normal,r),normal,stalk,.87)
      vertex(b.clone().addScaledVector(normal,end),normal,stalk,1.08)
      const j=n+i*2,k=n+(i+1)%3*2
      p.ix.push(j,k,j+1,k,k+1,j+1)
    }
  }
  // Pointed sepals, unripe buds and the pollen column share a spindle.
  function bud(a:T.Vector3,axis:T.Vector3,r:number,h:number,c:T.Color,tip=c){
    const u=up.clone().cross(axis).normalize(),v=axis.clone().cross(u)
    const n=vertex(a,axis,c,.52)
    vertex(a.clone().addScaledVector(axis,h),axis,tip,1.27)
    for(let i=0;i<4;i++){
      const t=TAU*i/4
      const normal=u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v,Math.sin(t))
      vertex(a.clone().addScaledVector(normal,r).addScaledVector(axis,h*.55),normal,c,1.14)
      const j=n+2+i,k=n+2+(i+1)%4
      p.ix.push(n,k,j,n+1,j,k)
    }
  }
  // Rounded palmate leaves with a fold under the midrib. Longer basal
  // leaves curve back over the sides of the oak boards.
  const contour=[[0,0],[.062,-.235],[.179,-.381],[.29,-.319],[.465,-.51],[.68,-.46],[.695,-.31],[.904,-.266],
    [1,0],[.917,.239],[.68,.301],[.643,.483],[.445,.543],[.295,.31],[.157,.377],[.04,.245]]
  const greens=[0x759442,0x44692f,0x96a83c,0x58893d,0x497e32].map(c=>new T.Color(c))
  function leaf(o:T.Vector3,a:number,size:number,rise:number,light:number){
    const u=direction(a,rise),v=direction(a-Math.PI/2,roll()*.81-.4)
    const normal=u.clone().cross(v).normalize(),droop=.165+roll()*.594
    const c=greens[Math.floor(roll()*greens.length)]
    const n=vertex(o.clone().addScaledVector(u,size*.36),normal,c,.78*light)
    for(let i=0;i<contour.length;i++){
      const [x,y]=contour[i]
      const pos=o.clone().addScaledVector(u,x*size).addScaledVector(v,y*size)
      pos.y+=(Math.abs(y)*.225-x*x*droop)*size
      const bent=normal.clone().addScaledVector(u,x*droop).addScaledVector(v,-y*.81).normalize()
      vertex(pos,bent,c,(.396+.91*x+.16*roll())*light)
      p.ix.push(n,n+1+i,n+1+(i+1)%contour.length)
      // The underside uses every other vertex along the silhouette.
      if(i%2===0)p.ix.push(n,n+1+(i+2)%contour.length,n+1+i)
    }
  }
  function bloom(o:T.Vector3,a:number,r:number,c:T.Color){
    const axis=direction(a,.094+roll()*.636),u=up.clone().cross(axis).normalize(),v=axis.clone().cross(u)
    const base=o.clone().addScaledVector(axis,.059)
    stem(o,base,.0047,.0065)
    bud(base.clone().addScaledVector(axis,-.028),axis,r*.343,.053,growth)
    // Five ruffled petals grow out of a dark throat. Vary the depth
    // and angle per flower so the rim catches the light unevenly.
    const n=vertex(base,axis,c,.18),phase=roll()*TAU
    for(let i=0;i<20;i++){
      const t=i*TAU/20+phase
      const ray=u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v,Math.sin(t))
      const notch=i%4===0
      if(notch){
        vertex(base.clone().addScaledVector(ray,.32*r).addScaledVector(axis,.11*r),
          axis.clone().addScaledVector(ray,-.63).normalize(),c,.48+roll()*.13)
      }
      const radius=notch ? .753 : i%4===2 ? 1.062 : .95+roll()*.079
      const edge=base.clone().addScaledVector(ray,radius*r)
      edge.addScaledVector(axis,(.245+roll()*.279)*r)
      vertex(edge,axis.clone().addScaledVector(ray,roll()*.87-.38).normalize(),c,1.31+roll()*.681)
    }
    for(let i=0;i<5;i++){
      const j=n+1+i*5,k=n+1+(i+1)%5*5
      face(n,j,k)
      face(j,j+1,j+2)
      face(j,j+2,j+3)
      face(j,j+3,j+4)
      face(j,j+4,k)
      face(k,j+4,k+1)
    }
    bud(base,axis,r*.117,r*.49,pollen)
  }

  p.box(0,.161,0,1.477,.334,.464,0x31271d)
  for(const s of [-1,1]){
    for(let j=0;j<3;j++){
      p.box(0,.063+.113*j,s*.253,1.552,.105,.041,[0x614731,0x856249,0x956b4b][j])
      p.box(s*.764,.063+.113*j,0,.057,.105,.548,[0x775538,0x885f40,0x956b4b][j])
    }
    p.box(0,.355,s*.25,1.6,.029,.067,0xab8259)
    for(const z of [-.241,.241]){
      p.box(s*.72,.169,z,.07,.421,.089,0x705038)
      for(const y of [.072,.281])p.box(s*.72,y,z*1.193,.022,.023,.009,0x393631)
    }
  }
  // Stagger the five spires. Old open flowers sit lower, green buds
  // above the new petals, with the leaves turning towards the light.
  const varieties=[
    [-.573,-.011,1.154,0xea5371],[-.316,.064,1.504,0xfde5d7],
    [-.057,-.083,1.039,0xff9175],[.216,.066,1.361,0xcf2650],[.535,-.046,1.229,0xfab3b7]
  ]
  for(const [x,z,height,colour] of varieties){
    const c=new T.Color(colour),spin=roll()*TAU,lean=(roll()-.5)*.206
    const at=(t:number)=>new T.Vector3(
      x+lean*t+.022*Math.sin(spin+t*5)+.052*Math.sin(spin+t*2.6),
      .287+t*(height-.287),z+.073*Math.cos(spin+t*4))
    const count=height>1.3?5:4
    let prev=at(0)
    for(let j=0;j<count+5;j++){
      const t=1-Math.pow(1-(j+1)/(count+5),1.15),pt=at(t),a=spin+j*2.4
      stem(prev,pt,.013-.007*t,.012-.007*t)
      if(j<3)leaf(pt,a,.248-.033*j,.418,.91+t*.46)
      else if(j<count+3)bloom(pt,a,(.096+.012*roll())*(1.169-t*.49),c)
      else{
        const axis=direction(a,1.21)
        bud(pt,axis,.022,.059,growth,j===count+3?c:growth)
        bud(pt.clone().lerp(prev,.59),direction(a+2.21,.835),.022,.052,growth,c)
      }
      prev=pt
    }
    for(let i=0;i<6;i++){
      const a=i*2.4+spin
      leaf(at(.058+.072*roll()),a,.243+.122*roll(),.334+.89*roll(),.68+.46*roll())
    }
  }
  for(const z of [-1,1])for(let i=0;i<6;i++){
    const x=(i-2.5)*.216+roll()*.038
    const shoot=new T.Vector3(x,.352,z*.148)
    stem(new T.Vector3(x,.319,z*.137),shoot,.005,.004)
    leaf(shoot,z*Math.PI*.5+roll()-.54,
      .165+roll()*.097,.425+roll()*.225,.69+.42*roll())
  }
  return p.build()
}
