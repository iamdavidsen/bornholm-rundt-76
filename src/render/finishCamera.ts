import * as T from 'three/webgpu'
import {angle,clamp,distSq,mix,sat,type XYZ} from '../math'
import type {Car} from '../drive/physics'
import type {Event as Race} from '../race/events'
import type {RaceTape} from '../race/replay'
import {sample} from '../race/line'
import type {SkyFrame} from '../world/conditions'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import type {Survey} from './roadside'
import {SUN} from './lighting'
import {stripeOnly} from './raceDay'
import {VEHICLES} from './vehicles'

type Shot={eye:T.Vector3,rotation:T.Quaternion,fov:number}
type Block=XYZ&{hx:number,hz:number,c:number,s:number,top:number}
const {sin,cos,hypot,abs,min,max}=Math
const up=new T.Vector3(0,1,0),axis=new T.Vector3(0,0,1)
const body=(car:Car)=>VEHICLES.find(spec=>spec.body===car.body)!

/** Segment against an oriented box. Keep the vertical interval separate so a
 * camera just above the rail can still see the car's nose and contact patch. */
function blocks(o:Block,eye:XYZ,p:XYZ,pad:number){
  const u=eye.x-o.x,v=eye.z-o.z
  const x=u*o.c+v*o.s,z=v*o.c-u*o.s
  const dx=p.x-eye.x,dz=p.z-eye.z
  const ix=1/(dx*o.c+dz*o.s||1e-9),iz=1/(dz*o.c-dx*o.s||1e-9)
  const a=(-o.hx-pad-x)*ix,b=(o.hx+pad-x)*ix
  const c=(-o.hz-pad-z)*iz,d=(o.hz+pad-z)*iz
  const enter=max(0,min(a,b),min(c,d)),exit=min(.986,max(a,b),max(c,d))
  if(enter>exit)return false
  const y0=mix(eye.y,p.y,enter),y1=mix(eye.y,p.y,exit)
  return min(y0,y1)<o.top+pad&&max(y0,y1)>o.y-pad
}

/** Obstacles are indexed in 32 m cells. The pennants, race advertising
 * and timing bridge deliberately have no collision volume in the solver. */
function sightlines(car:Car,field:readonly Car[],event:Race,ground:Island,solids:Obstacles,survey?:Survey){
  const boxes:Block[]=[]
  const box=(x:number,y:number,z:number,hx:number,hz:number,heading:number,top:number)=>{
    boxes.push({x,y,z,hx,hz,c:cos(heading),s:sin(heading),top})
  }
  const seen=new Set<number>()
  for(let i=(car.x-16)>>5;i<=(car.x+16)>>5;i++)for(let j=(car.z-16)>>5;j<=(car.z+16)>>5;j++){
    const bin=solids.bins.get(i+1024*j)
    if(!bin)continue
    for(const o of bin){
      if(seen.has(o.id)||o.asset?.motion||distSq(o,car)>(o.radius+16)**2)continue
      seen.add(o.id)
      const lip=o.kind==='tree'?.32:o.kind==='building'?.26:.08
      boxes.push({x:o.x,y:o.y-.08,z:o.z,c:o.cos,s:-o.sin,hx:o.hx+lip,hz:(o.hz||o.hx)+lip,top:o.top+lip})
    }
  }
  // Street lights and bollards are intentionally absent from the rail
  // index. Keep the actual pose of a damaged lamp or a tumbling bench.
  const samplePoint=new T.Vector3()
  for(const p of solids.furniture.nearby(car.x,car.z,15)){
    for(const [x,y,z,r] of p.shape.points){
      const q=samplePoint.set(x,y-p.shape.cg,z).applyQuaternion(p.rotation).add(p.position)
      box(q.x,q.y-r-.08,q.z,r+.08,r+.08,0,q.y+r+.08)
    }
  }
  // A toppled trunk and a flying boulder can be well away from their bins.
  for(const m of solids.breakables.active){
    if(m.hidden||distSq(m,car)>(16+m.radius)**2)continue
    if(m.tree){
      const span=m.radius*sin(m.turn)
      box(m.x+m.dx*span*.5,m.y-.2,m.z+m.dz*span*.5,span*.5+.35,.36,Math.atan2(m.dz,m.dx),
        m.y+m.radius*cos(m.turn)+.57)
    }else box(m.x,m.y-m.radius,m.z,m.radius,m.radius,0,m.y+m.centre+m.radius)
  }
  for(const c of field){
    if(c===car||distSq(c,car)>18**2)continue
    const spec=body(c)
    const rise=abs(sin(c.pitch))*spec.length*.5+abs(sin(c.roll))*spec.width*.5
    box(c.x,c.y-rise,c.z,spec.width*.5,spec.length*.5,c.heading,c.y+spec.height+rise)
  }
  const g=event.gates.at(-1)!
  const signs:Block[]=[]
  if(!stripeOnly(g,car)){
    const arm=g.width*.5+(g.offRoad?1.2:.81)
    let top=ground.height(g.x,g.z)
    for(const side of [-1,1]){
      const x=g.x+side*arm*cos(g.heading),z=g.z+side*arm*sin(g.heading)
      const y=ground.height(x,z)
      top=max(top,y)
      box(x,y-.2,z,.49,.48,g.heading,y+9)
    }
    box(g.x,top+(g.offRoad?5.56:5.18),g.z,arm+.58,.53,g.heading,top+8.8)
    for(const d of g.offRoad?[6,17]:[3.63,9.44,15.25]){
      const p=sample(event.line,g.s-d)
      for(const side of [-1,1]){
        const x=p.x+side*(p.width*.5+.715)*cos(p.heading)
        const z=p.z+side*(p.width*.5+.715)*sin(p.heading)
        const y=ground.height(x,z)
        box(x,y-.15,z,.26,1.79,p.heading,y+1.08)
        signs.push(boxes.at(-1)!)
      }
    }
  }
  if(survey){
    for(const p of survey.boards)if(distSq(p,car)<18**2)
      box(p.x,p.y-.1,p.z,p.w*.5+.27,.14,p.h,p.y+2.18)
    for(const p of survey.posts)if(distSq(p,car)<16**2)
      box(p.x,p.y-.1,p.z,.12,.1,p.h,p.y+.97)
    for(const strip of survey.strips){
      if(strip.kind==='rail')continue
      for(let i=0;i<strip.nodes.length;i++){
        const a=strip.nodes[i]
        if(distSq(a,car)>22**2)continue
        if(strip.kind==='wire')box(a.x,a.y,a.z,.22,.22,0,a.y+7.8)
        else if(i){
          const b=strip.nodes[i-1]
          box((a.x+b.x)*.5,min(a.y,b.y),(a.z+b.z)*.5,hypot(b.x-a.x,b.z-a.z)*.5,.13,
            Math.atan2(b.z-a.z,b.x-a.x),max(a.y,b.y)+1.35)
        }
      }
    }
  }
  return {boxes,signs}
}

/** The visual dimensions include flared arches and overhangs missing from
 * the rounded collision body. Use the same transform as the sprung chassis. */
function shape(car:Car){
  const spec=body(car),w=spec.width*.5,h=spec.height,l=spec.length*.5
  const chassis=new T.Matrix4().makeRotationFromEuler(new T.Euler(car.pitch,-car.heading,car.roll,'YXZ'))
    .setPosition(car.x,car.y,car.z)
  const at=(x:number,y:number,z:number)=>new T.Vector3(w*x,h*y,l*z).applyMatrix4(chassis)
  const sides=[-1,1].map(s=>[
    at(s*.88,.36,-.97),at(s,.35,-.73),at(s,.34,.8),at(s*.88,.49,.99),
    at(s*.68,.98,-.21),at(s*.68,.98,.39),
    at(s*.9,.025,-spec.wheelbase/spec.length),at(s*.9,.025,spec.wheelbase/spec.length)
  ])
  const centre=at(0,.52,0),nose=at(0,.41,-1),glass=at(0,.81,-.43)
  const hull=[...sides.flat(),at(0,1,0),nose,at(0,.38,1)]
  // In a low shot the splitter can project well below the front wheel.
  // Allow for its overhang, especially on the long-nosed endurance cars.
  if(car.body!=='dune'&&car.body!=='sprint'&&car.body!=='pickup'){
    for(const s of [-1,1])hull.push(at(s*.79,.058,-.975))
  }
  const checks=sides.map(side=>[nose,glass,centre,sides[0][0],sides[1][0],...side.slice(1)])
  const windows=[at(-.47,.8,-.4),at(.47,.8,-.4),at(0,.82,.22)]
  return {centre,hull,checks,windows}
}

/** Fit the photographed silhouette rather than the car origin. The nearer
 * headlight grows much faster than the far wing with a wide, low lens.
 * Work in camera ray slopes so no persistent off-axis projection is needed. */
function frame(eye:T.Vector3,car:ReturnType<typeof shape>,aspect:number,roll:number,pair=0){
  const portrait=aspect<1.09
  const x=portrait?.5:.696-.021*pair,y=portrait?.263:.526
  const width=portrait?.78:pair?.398:.432
  // In portrait, the car must also clear the title above and the
  // standings beginning 43% down the image, including on square tablets.
  const rotation=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(eye,car.centre,up))
  rotation.multiply(new T.Quaternion().setFromAxisAngle(axis,roll))
  const inv=new T.Quaternion(),align=new T.Quaternion(),a=new T.Vector3(),b=new T.Vector3()
  let tangent=0
  for(let pass=0;pass<6;pass++){
    inv.copy(rotation).invert()
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for(const p of car.hull){
      a.subVectors(p,eye).applyQuaternion(inv)
      const u=-a.x/a.z,v=a.y/a.z
      x0=min(x0,u);x1=max(x1,u);y0=min(y0,v);y1=max(y1,v)
    }
    tangent=clamp(max((x1-x0)/(2*aspect*width),(y1-y0)/(portrait?.56:1.14)),.115,1.28)
    a.set((2*x-1)*tangent*aspect,(1-2*y)*tangent,-1).normalize()
    b.set((x0+x1)*.5,-(y0+y1)*.5,-1).normalize()
    rotation.multiply(align.setFromUnitVectors(a,b))
  }
  return {eye,rotation,fov:Math.atan(tangent)*360/Math.PI}
}

/** A still photographer at the timing beam. The caller has already sampled
 * tape.end and posed the visible cars, including the leaders' runout. Never
 * sample the replay again here: doing so would overwrite those exact poses. */
export class FinishCamera {
  private photographs=new WeakMap<RaceTape,{end:number,aspect:number,shot:Shot}>()
  constructor(private lens:T.PerspectiveCamera,private ground:Island,private solids:Obstacles,private survey?:Survey){}

  shoot(event:Race,tape:RaceTape,car:Car,field:readonly Car[],sky:SkyFrame){
    const c=this.lens
    let photo=this.photographs.get(tape)
    if(!photo||photo.end!==tape.end||photo.aspect!==c.aspect){
      const shot=this.choose(event,tape,car,field,sky)
      photo={end:tape.end,aspect:c.aspect,shot}
      this.photographs.set(tape,photo)
    }
    c.position.copy(photo.shot.eye)
    c.quaternion.copy(photo.shot.rotation)
    c.fov=photo.shot.fov
    c.near=.08
    c.zoom=1
    if(c.view?.enabled)c.clearViewOffset()
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
  }

  /** A brief fill beside the camera keeps dark paint and numbers legible
   * on wet nights. Borrow one light for the photograph without changing
   * the scene's shader variant or disturbing a close flash. */
  expose(lamp:T.PointLight,car:Car,sky:SkyFrame,render:()=>void){
    const power=max(sky.night,sky.rain*.48,sky.mist*.32,sky.cloud*.19)
    if(power<.02)return render()
    const {position,color,distance,intensity}=lamp
    if(intensity>0){
      // A distant explosion can hold the slot with almost no light at
      // the line. Account for the emitter's range and inverse square law
      // in three dimensions. Allow four metres around the car for a rival.
      const d=max(1,Math.sqrt(distSq(position,car)+(position.y-car.y)**2)-4)
      const fade=distance>0?sat(1-(d/distance)**4):1
      // A distant gate can backlight the car without lighting the
      // number. If all street lamps are busy (or on WebGL), favour the
      // flash over a weak, far-off wash. Keep nearby flashes intact.
      const threshold=d<30?.04:max(.04,power*.55)
      if(intensity*fade**2>threshold*d*d)return render()
    }
    const {x,y,z}=position,{r,g,b}=color
    const dx=this.lens.position.x-car.x,dz=this.lens.position.z-car.z
    const side=dx*cos(car.heading)+dz*sin(car.heading)<0?-1:1
    const yaw=Math.atan2(dz,dx)+side*.4
    position.set(car.x+cos(yaw)*3.8,car.y+4.4,car.z+sin(yaw)*3.8)
    color.setHex(0xfff1de)
    lamp.distance=11.2
    lamp.intensity=(42+18*sky.night)*power
    try{render()}finally{
      position.set(x,y,z)
      color.setRGB(r,g,b)
      lamp.distance=distance
      lamp.intensity=intensity
    }
  }

  private choose(event:Race,tape:RaceTape,car:Car,field:readonly Car[],sky:SkyFrame){
    const ground=this.ground,aspect=this.lens.aspect
    const shell=shape(car),{boxes,signs}=sightlines(car,field,event,ground,this.solids,this.survey)
    const rivals=field.filter(c=>c!==car&&distSq(car,c)<44**2)
    const close=aspect>=1.09&&rivals.some(c=>distSq(c,car)<3.94**2)
    const prev=tape.peek(tape.end-.12),drift=distSq(car,prev)
    const heading=drift>.3&&drift<15**2?Math.atan2(car.x-prev.x,prev.z-car.z):car.heading
    const slide=clamp(angle(heading-car.heading),-.75,.75)
    const wet=max(sky.rain,sky.damp),dark=sky.night
    const radius=clamp(body(car).length*1.67,6.28,8.78)
    let best=Infinity,photo:Shot|undefined,tiltAtLine=0,pair=0
    const local=new T.Vector3(),inv=new T.Quaternion()
    const consider=(bearing:number,r:number,h:number)=>{
      const side=bearing<0?-1:1,theta=car.heading+bearing
      const x=car.x+sin(theta)*r,z=car.z-cos(theta)*r
      const grade=sin(car.pitch)*cos(bearing)+sin(car.roll)*sin(bearing)
      const y=max(ground.height(x,z)+1.04,car.y+clamp(r*grade,-1.45,1.45)+h)
      const eye=new T.Vector3(x,y,z)
      let cost=5.1*(abs(bearing)-.863)**2+.82*abs(h-1.41)+.26*abs(r-radius)
      // Prefer a bright flank, and keep a little lead room towards the
      // centre of the frame. A second car can reverse that preference.
      if(side>0)cost+=.43
      cost-=(1-dark)*(1-sky.cloud)*(SUN.x*sin(theta)-SUN.z*cos(theta))*.69
      cost+=abs(slide*.89-bearing)*.27
      cost+=max(0,.65-abs(bearing))*dark*1.85
      cost+=max(0,ground.shoulder(x,z)-.66)*.46
      if(cost>best+3.6)return
      const points=shell.checks[side<0?0:1]
      // Test near body contours, not just a ray to the driver. If every
      // ordinary camera is blocked, the crane still picks the least loss.
      for(const b of boxes){
        if(blocks(b,eye,eye,.32))cost+=5000
        for(let i=0;i<points.length;i++){
          if(blocks(b,eye,points[i],.09))cost+=i<3?135:33
        }
        if(cost>best+3.6)return
      }
      for(const p of [points[0],points[5],points[6]]){
        for(let i=1;i<12;i++){
          const u=i/12,px=mix(x,p.x,u),pz=mix(z,p.z,u)
          const clearance=mix(y,p.y,u)-ground.height(px,pz)
          if(clearance<.125){cost+=68;break}
          if(clearance<1.22&&ground.shoulder(px,pz)>4.4){
            const cover=ground.land(px,pz)
            if(cover==='grain'||cover==='wheat'){cost+=7;break}
          }
        }
      }
      if(cost>best+3.6)return
      // A brightly lettered sponsor board seen *through* the windscreen
      // can overpower the driver. Look beyond the shell before choosing.
      for(const p of shell.windows){
        local.subVectors(p,eye).multiplyScalar(3.6).add(eye)
        for(const b of signs)if(blocks(b,eye,local,.022)){cost+=.31;break}
      }
      const tilt=clamp(side*(.021+.009*wet)+slide*.023-car.roll*.11,-.048,.048)
      const shot=frame(eye,shell,aspect,tilt)
      inv.copy(shot.rotation).invert()
      const half=Math.tan(shot.fov*Math.PI/360)
      let company=0
      for(const rival of rivals){
        local.set(rival.x-x,rival.y+body(rival).height*.57-y,rival.z-z).applyQuaternion(inv)
        if(local.z>-.35)continue
        const u=.5-local.x/(local.z*half*aspect*2),v=.5+local.y/(local.z*half*2)
        const gap=abs(u-(aspect<1.09?.5:.696))
        const room=min(u-(aspect<1.09?.02:.38),.99-u,v,.84-v)
        if(room<=0||gap<.085)continue
        const visible=sat(room*11)*sat((gap-.085)*8)*sat(19/-local.z)
        company+=visible*(local.z>-13?2.45:1.51)
      }
      cost-=min(3.35,company)
      if(cost<best){best=cost;photo=shot;tiltAtLine=tilt;pair=close&&company>0?side:0}
    }
    for(const a of [.84,.65,1.04,.46,1.23,.26,1.4,0]){
      for(const side of [-1,1]){
        consider(a*side,radius,1.41)
        consider(a*side,radius,1.01)
        consider(a*side,radius*.81,2.25)
        consider(a*side,radius*1.26,1.76)
        if(a===0)break
      }
    }
    if(best>3)for(const a of [-1.22,-.8,-.4,0,.4,.8,1.22]){
      consider(a,radius*.73,3.55)
      consider(a,radius*.58,4.52)
    }
    // A wheel-to-wheel finish gets a touch more breathing room on the
    // rival’s side. Pick the best angle before making this final crop.
    return pair?frame(photo!.eye,shell,aspect,tiltAtLine,pair):photo!
  }
}
