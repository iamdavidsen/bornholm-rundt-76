import type {PerspectiveCamera} from 'three/webgpu'
import type {Controls} from '../input'
import {angle,clamp,distance,ease,mix,type XYZ} from '../math'
import type {RaceTape,ReplayFrame} from '../race/replay'
import type {Event as RaceEvent} from '../race/events'
import {sample} from '../race/line'
import {splitSpacing} from '../race/split'
import type {Listener} from '../race/airspace'
import type {Obstacles} from '../world/obstacles'
import type {Island} from '../world/terrain'
import type {VehicleVisual} from './vehicles'
import {Director} from './camera'

export const angles=['Director','Trackside','Chase','Aerial','Cockpit'] as const
const {cos,sin,atan2}=Math
const order=[2,1,3,1,2,1,4,1,3,2,1,2]
const crane=[1.43,2.52,4.87,8.4]
type Point=ReturnType<RaceTape['peek']>

/** Cameras operate on the recorded trajectory, including excursions and
 * recoveries. Previewing a future position never moves the playhead. */
export class Telecast {
  readonly mic:Listener&{vy:number,tripod?:boolean,tripodHeading?:number,cockpit?:boolean}={x:0,y:0,z:0,heading:0,vx:0,vy:0,vz:0}
  private readonly mount:Director
  private readonly tripod={x:0,y:0,z:0}
  private readonly posts:{x:number,z:number,y:number,top:number,r:number}[]=[]
  private readonly finishGate:RaceEvent['gates'][number]
  private previous=-1
  private view=-1
  private key=-1
  private anchor=0
  private used=0
  private resetId=0
  private late=false
  constructor(private lens:PerspectiveCamera,private ground:Island,private solids:Obstacles,private tape:RaceTape,event:RaceEvent){
    this.mount=new Director(lens,ground,solids)
    this.finishGate=event.gates.at(-1)!
    // Timing equipment deliberately has no physical collisions. It does
    // have real width in a telephoto view, particularly on the finish frame.
    const split=event.special?.kind==='split'?event.special.plan:undefined
    const grid=sample(event.line,3+(event.field-1)*(split?splitSpacing:3.94)+(event.field<4?12.42:6.96))
    const branch=split?split.gravel.gates.slice(split.first,split.shared):[]
    if(split){
      // Account for the overhead structure, its posts and the two pairs
      // of verge boards when placing trackside cameras.
      for(const [delta,x,width,top] of [[-200,6,.45,7.3],[-120.4,7.25,1.97,3.9],[16,6.49,1.2,3.5]]){
        const p=sample(event.line,split.fork+delta)
        for(const sign of [-1,1]){
          const a=p.x+x*sign*cos(p.heading),b=p.z+x*sign*sin(p.heading)
          const y=ground.height(a,b)
          this.posts.push({x:a,y,z:b,top:y+top,r:width})
        }
        if(delta===-200)for(let i=-5;i<=5;i++){
          const y=ground.height(p.x,p.z)
          this.posts.push({x:p.x+i*cos(p.heading),y:y+(Math.abs(i)<=1?4:4.8),z:p.z+i*sin(p.heading),top:y+7.3,r:.69})
        }
      }
    }
    for(const g of [grid,...event.gates,...branch]){
      const arch=g===grid||Math.abs(g.s/event.lapLength-Math.round(g.s/event.lapLength))<.00001
      const arm=g.width*.5+(g.offRoad?arch?1.2:2.54:arch?.81:.785)
      for(const sign of [-1,1]){
        const x=g.x+arm*sign*cos(g.heading),z=g.z+arm*sign*sin(g.heading)
        const y=ground.height(x,z)
        this.posts.push({x,y,z,top:y+(arch?8.3:g.offRoad?6.48:split?6.05:5.25),r:arch?1.09:.86})
      }
    }
  }
  private clear(eye:XYZ,aim:XYZ){
    const dx=aim.x-eye.x,dz=aim.z-eye.z,dd=dx*dx+dz*dz||1
    for(const post of this.posts){
      const x=post.x-eye.x,z=post.z-eye.z
      if(x*x+z*z>dd+3)continue
      const u=clamp((x*dx+z*dz)/dd,0,1)
      if((x-u*dx)**2+(z-u*dz)**2>(post.r+u*.58)**2)continue
      const y=mix(eye.y,aim.y+.81,u)
      if(y>post.y-.2&&y<post.top)return false
    }
    const steps=Math.ceil(distance(eye,aim)/1.35)
    for(let i=0;i<steps;i++){
      const u=i/steps,x=mix(eye.x,aim.x,u),z=mix(eye.z,aim.z,u),y=mix(eye.y,aim.y+.86,u)
      if(y<this.ground.height(x,z)+.23)return false
      const o=this.solids.at(x,z,.22,true)
      if(o&&y<o.top+.24&&y>o.y-.25)return false
    }
    return true
  }
  /** Survey both shoulders and choose a low, uninterrupted pan when possible.
   * In town a roof or a blind brow can make a crane preferable. */
  private plant(point:Point,side:number,finish:boolean){
    if(finish){
      const g=this.finishGate,h=g.heading
      for(const lead of [12.4,16,9])for(const offset of [5.1,-5.1,3.55,-3.55,0]){
        const x=g.x+sin(h)*lead+side*cos(h)*offset,z=g.z-cos(h)*lead+side*sin(h)*offset
        const eye={x,y:Math.max(point.y-.35,this.ground.height(x,z))+1.64,z}
        if(!this.clear(eye,point))continue
        Object.assign(this.tripod,eye)
        this.mic.tripodHeading=atan2(point.x-x,z-point.z)
        return true
      }
    }
    const samples=[-1.42,-.8,-.4,.4,.8,1.42].map(dt=>this.tape.peek(this.anchor+dt))
    const dx=cos(point.heading),dz=sin(point.heading)
    let best=-Infinity
    for(const raise of crane)for(const ahead of [0,10,-10])for(const d of [1,-1]){
      const arm=side*d*(8.4+raise*.7+point.speed*.081)
      const x=point.x+dx*arm+dz*ahead,z=point.z+dz*arm-dx*ahead
      const eye={x,y:Math.max(this.ground.height(x,z),point.y-.4)+raise,z}
      if(!this.clear(eye,point))continue
      let score=0
      for(const q of samples)if(q.resets===point.resets&&this.clear(eye,q))score++
      if(score-.09*raise>best){
        best=score-.09*raise
        Object.assign(this.tripod,eye)
        this.mic.tripodHeading=atan2(point.x-eye.x,eye.z-point.z)
        if(score===samples.length)return true
      }
    }
    return best>=1
  }
  private look(eye:XYZ,aim:XYZ,fov:number){
    const c=this.lens
    c.position.set(eye.x,eye.y,eye.z)
    c.lookAt(aim.x,aim.y,aim.z)
    if(c.view?.enabled)c.clearViewOffset()
    c.near=.145
    c.fov=clamp(fov*(c.aspect<1.46?Math.min(1.76,1.46/c.aspect):1),9,90)
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
  }
  private pan(f:ReplayFrame){
    const p=f.car,eye=this.tripod
    const d=Math.hypot(p.x-eye.x,p.y-eye.y,p.z-eye.z)
    const lead=clamp(d*.021,.06,2.3)
    const target={x:p.x+sin(p.heading)*lead,y:p.y+.8+lead*.13,z:p.z-cos(p.heading)*lead}
    const end=this.anchor===this.tape.end
    if(end)target.y+=.75
    this.look(eye,target,Math.min(52,(end?9:7.2)+(end?439:389)/(d+2)))
  }
  private fly(f:ReplayFrame,side:number){
    const p=f.car
    const a=this.tape.peek(f.elapsed-.56),b=this.tape.peek(f.elapsed+.56)
    const yaw=a.resets===b.resets&&distance(a,b)>2.5?atan2(b.x-a.x,a.z-b.z):p.heading
    const dx=sin(yaw),dz=-cos(yaw)
    const arm=side*mix(14,27,ease(p.speed/46)),trail=clamp(23-(f.elapsed-this.anchor)*5,6,37)
    const x=p.x-dz*arm-dx*trail,z=p.z+dx*arm-dz*trail
    const y=Math.max(p.y+14.2+Math.abs(arm)*.37,this.ground.height(x,z)+9)
    const goal={x:p.x+5*dx,y:p.y+.85,z:p.z+5*dz}
    let eye={x,y,z}
    if(!this.clear(eye,p))eye={x:p.x-dx*4,y:p.y+32,z:p.z-dz*4}
    this.look(eye,goal,27.7)
  }
  /** Returns true for an editorial cut so motion blur and Doppler never
   * span two different tripods. Camera velocities are in race seconds. */
  shoot(f:ReplayFrame,rig:VehicleVisual,mode:number,dt:number,cut:boolean,input:Controls,motion:number){
    const time=f.elapsed,start=this.tape.start,duration=this.tape.duration
    const pace=mode===1?3.5:4.7
    const span=Math.max(.4,duration/Math.max(1,Math.round(duration/pace)))
    const key=Math.min(Math.round(duration/span)-1,Math.floor((time-start)/span))
    const homestretch=(mode===0||mode===1)&&time>this.tape.end-1.72
    const side=key%3===0?1:-1
    let edit=cut||this.previous!==mode
    if(edit||key!==this.key||(homestretch&&!this.late&&this.used!==1)){
      const chosen=mode||((time>=this.tape.end-span&&duration>8)?1:order[key%order.length])
      if(edit||!mode||chosen===1){
        this.anchor=start+(key+.55)*span
        const finish=key===Math.round(duration/span)-1&&chosen===1
        if(finish)this.anchor=this.tape.end
        const point=this.tape.peek(this.anchor)
        this.view=chosen===1&&(point.resets!==f.resets||!this.plant(point,side,finish))?2:chosen
        if(this.view!==this.used||this.view===1||edit)edit=true
      }
      this.previous=mode;this.key=key
    }
    this.late=homestretch
    if(this.view===1&&(distance(this.tripod,f.car)>155||!this.clear(this.tripod,f.car))){
      this.view=2;edit=true
    }
    if(edit)this.resetId++
    if(this.view===1||this.view===3){
      rig.setCockpit(false)
      if(this.view===1)this.pan(f)
      else this.fly(f,mode?1:side)
    }else this.mount.drive(f.car,rig,this.view===4?3:0,input,dt,motion,this.resetId)
    this.used=this.view
    const eye=this.lens.position,m=this.mic
    const speed=edit||!dt?0:1/dt
    m.vx=(eye.x-m.x)*speed;m.vy=(eye.y-m.y)*speed;m.vz=(eye.z-m.z)*speed
    if(Math.hypot(m.vx,m.vy,m.vz)>146){m.vx=m.vy=m.vz=0;edit=true}
    m.x=eye.x;m.y=eye.y;m.z=eye.z
    const matrix=this.lens.matrixWorld.elements
    m.heading=angle(atan2(-matrix[8],matrix[10]))
    m.tripod=this.view===1;m.cockpit=this.view===4
    return edit
  }
}
