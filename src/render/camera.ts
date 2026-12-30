import * as T from 'three/webgpu'
import type {Car} from '../drive/physics'
import type {Controls} from '../input'
import type {VehicleVisual} from './vehicles'
import {angle,clamp,damp,ease,mix,sat} from '../math'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'

type LookInput=Pick<Controls,'lookX'|'lookY'|'stickX'|'stickY'|'looking'|'rear'>

/** Closed-form critically damped response. Independent state lets a road
 * impulse move the suspension, seat and boom on different time scales. */
class Spring {
  value=0
  private rate=0
  private previous=0
  reset(value:number){this.previous=this.value=value;this.rate=0}
  to(goal:number,frequency:number,dt:number,angular=false){
    if(!dt)return this.value
    // For the moving boom, solve against the line between poses. Holding
    // the latest yaw for a whole frame makes long frames turn faster.
    const delta=angular?angle(goal-this.previous):0
    const speed=delta/dt
    const gap=angular?angle(this.value-this.previous)+2*speed/frequency:this.value-goal
    const velocity=this.rate-speed+frequency*gap
    const decay=Math.exp(-frequency*dt)
    this.previous=goal
    this.rate=speed+(this.rate-speed-velocity*frequency*dt)*decay
    return this.value+=delta+(gap+velocity*dt)*decay-gap
  }
}

/** Chase boom, mounted cameras and turntable share heading and pitch conventions. */
export class Director {
  heading=0
  private readonly boomAngle=new Spring()
  private readonly pitch=new Spring()
  private readonly bank=new Spring()
  private readonly height=new Spring()
  private readonly kick=new Spring()
  private readonly tilt=new Spring()
  private readonly surge=new Spring()
  private readonly lateral=new Spring()
  private readonly arc=new Spring()
  private readonly glance=new Spring()
  private readonly obstruction=new Spring()
  private speed=0
  private turn=0
  private hold=0
  private reverse=false
  private lastView=-1
  private stamp=-1
  private focus=new T.Vector3()
  orbit=0
  elevation=0
  radius=6.9
  photoFov=45
  showFov=42
  showHeading=-2.48
  showRadius=6.26
  showPitch=.070
  showY=1.28
  constructor(readonly camera:T.PerspectiveCamera,private ground:Island,private obstacles:Obstacles){}
  reset(){
    this.lastView=-1
    this.orbit=this.elevation=this.hold=0
    this.radius=6.9;this.photoFov=45
  }
  private lens(near:number,fov:number,x=0,y=0){
    const c=this.camera
    c.near=near
    c.fov=fov
    if(x||y)c.setViewOffset(innerWidth,innerHeight,-x*innerWidth,y*innerHeight,innerWidth,innerHeight)
    else if(c.view?.enabled)c.clearViewOffset()
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
  }
  private boom(car:Car,heading:number,radius:number,height:number,pitch:number,bank=0,avoid=true,step?:number){
    const c=this.camera,dx=-Math.sin(heading),dz=Math.cos(heading)
    const target=car.y+.96
    let r=radius
    let h=car.y+height
    if(avoid){
      for(let d=1.5;d<=r+.23;d+=.29){
        const x=car.x+dx*d,z=car.z+dz*d
        // Foliage between the boom and the car is handled by the grove shader.
        const obstacle=this.obstacles.at(x,z,.22,true)
        if(obstacle && obstacle.top+.12>mix(target,h,Math.min(1,d/r))&&obstacle.y<h+.4){
          r=Math.max(1.25,d-.49)
          break
        }
      }
      if(step!==undefined){
        // A wall takes priority over damping. Release the boom gradually
        // after passing it so a gap in the hedge can't throw us backwards.
        const blocked=radius-r
        if(blocked>this.obstruction.value)this.obstruction.reset(blocked)
        r=Math.max(1.25,radius-this.obstruction.to(blocked,12,step))
      }
      if(r<3.65)h+=Math.min(.86,(3.65-r)*.48)
      h=Math.max(.31,h,this.ground.height(car.x+dx*r,car.z+dz*r)+.34)
      pitch+=Math.atan2(h-target,r)-Math.atan2(car.y+height-target,radius)
    }
    this.heading=heading
    c.position.set(car.x+dx*r,h,car.z+dz*r)
    c.rotation.set(-pitch,-heading,bank,'YXZ')
  }
  private look(input:LookInput,dt:number,manual=false){
    this.orbit=angle(this.orbit-input.lookX*.005)
    this.elevation=clamp(this.elevation+input.lookY*.0037,-.26,1.15)
    if(manual){
      this.orbit=angle(this.orbit+input.stickX*dt*2.7)
      this.elevation=clamp(this.elevation-input.stickY*dt*1.6,-.26,1.15)
    }else if(Math.abs(input.stickX)+Math.abs(input.stickY)>.02){
      this.orbit=damp(this.orbit,-input.stickX*2.68,19,dt)
      this.elevation=damp(this.elevation,-input.stickY*.4,19,dt);this.hold=0
    }else if(input.looking)this.hold=.34
    else if((this.hold-=dt)<0){
      this.orbit=damp(this.orbit,0,9,dt)
      this.elevation=damp(this.elevation,0,9,dt)
    }
    input.lookX=input.lookY=0
  }
  showroom(car:Car,t:number,dt:number,input:LookInput,garage=false){
    if(garage)this.look(input,dt,true)
    const a=innerWidth/innerHeight
    const mobile=a<1.09
    const orbit=garage?this.orbit:Math.sin(t*.15)*.102
    const elev=garage?this.elevation:Math.sin(t*.185)*.013
    // On a tall display the buildings across the street would otherwise
    // sit between the camera and the car. Widen the lens past that point.
    const desired=(this.showRadius+(garage?.72:0)+Math.cos(t*.17)*.11)*
      (mobile?Math.max(1,1.17/a):Math.max(1,1.68/a))
    const r=mobile?Math.min(desired,8.65):desired
    const fov=r===desired?this.showFov:Math.atan(Math.tan(Math.PI*this.showFov/360)*desired/r)*360/Math.PI
    const y=this.showY+Math.sin(elev)*r*.9
    this.boom(car,car.heading+this.showHeading+orbit,r*Math.cos(elev),Math.max(.4,y),this.showPitch+elev*.93,0,false)
    this.lens(.07,fov,mobile?0:garage?.151:.157,mobile?garage?.179:.035:.036)
  }
  photo(car:Car,rig:VehicleVisual,dt:number,input:LookInput){
    this.look(input,dt,true)
    rig.setCockpit(false)
    const angle=this.elevation+.18
    const distance=this.radius*clamp(.93/this.camera.aspect,1,2.5)
    this.boom(car,car.heading+this.orbit,distance*Math.cos(angle),.64+distance*Math.sin(angle),angle)
    this.lens(.04,this.photoFov)
  }
  drive(car:Car,rig:VehicleVisual,view:number,input:LookInput,step:number,motion:number,stamp:number,launchTime=0){
    const dt=clamp(step,0,.1)
    const c=this.camera
    const v=sat(car.speed/66)
    const reset=this.lastView!==view||this.stamp!==stamp
    const rear=input.rear
    if(reset){
      this.boomAngle.reset(car.heading);this.height.reset(car.y);this.pitch.reset(car.pitch)
      this.bank.reset(car.roll);this.speed=car.speed;this.turn=0
      this.tilt.reset(0);this.kick.reset(0);this.surge.reset(0);this.arc.reset(0)
      this.lateral.reset(0);this.glance.reset(0);this.obstruction.reset(0)
      this.lastView=view;this.stamp=stamp;this.reverse=false;this.orbit=this.elevation=this.hold=0
    }
    this.look(input,dt)
    // Road speed is in m/s. Let the lens open through the upper gears.
    // The second curve starts around 100 km/h. Back it off on ultrawide
    // displays, where the base projection already exposes the periphery.
    this.speed=damp(this.speed,car.speed,5,dt)
    const pace=ease((this.speed-4)/75),rush=ease((this.speed-27)/43)
    const format=(.76+.24*ease((c.aspect-.55)/.79))*(1-.46*ease((c.aspect-2.03)/1.52))
    const lens=(pace*14+rush*6.2)*format*motion
    // The chase boom tracks the mass travelling along the road. Leave
    // enough separation from the shell to see it rotate about its CG.
    // Analytic critically damped spring, independent of render cadence.
    const align=sat((car.forwardSpeed-2.5)/9)
    const slide=ease((Math.abs(car.slip)-.058)/.3)
    // At high yaw and low forward speed the car may be travelling mostly
    // sideways. Keep the rear wheels and the inside of that arc in view.
    const circling=slide*ease((Math.abs(car.yawRate)-.48)/.7)*ease((car.speed-1.6)/2)*
      (1-ease((car.speed-6.5)/9))*ease((car.forwardSpeed-.4)/1.4)
    const orbiting=this.arc.to(circling,10,dt)
    const follow=align+(1-align)*orbiting*.79
    const goal=car.heading+clamp(car.slip,-1.07,1.07)*(.68+.21*slide)*follow
    const chase=this.boomAngle.to(goal,mix(38,32,v)+5*(1-motion)-4*slide,dt,true)
    const surge=this.surge.to(clamp(car.longitudinal/9.81,-1.13,1),13,dt)
    const load=this.lateral.to(clamp(car.lateral/9.81,-1.21,1.21)*align,14,dt)
    const lookIn=this.glance.to(clamp(.031*car.yawRate*align+.012*load,-.05,.05)*(1-.86*slide),25,dt)*motion

    // Keep the horizon readable. The long grade passes through, wheel
    // chatter stays in the car, and a landing settles once without ringing.
    const gradePitch=this.pitch.to(clamp(car.pitch,-.39,.39),car.grounded?9.5+7*motion:7,dt)
    const bank=this.bank.to(clamp(car.roll,-.46,.46),11+6*motion,dt)
    const heave=this.height.to(car.y,23+5*motion,dt)-car.y
    const impact=Math.max((car.impact-1.6)/14,(car.landing-2.2)/9)
    const dip=this.kick.to(sat(impact),24,dt)*.007*motion
    const tilt=this.tilt.to(-surge*.020+ease(car.shiftTime/.17)*.004,17,dt)*motion
    const cabin=view===3&&!rear
    rig.setCockpit(cabin)
    const wide=clamp((1.3-c.aspect)*20,0,17)
    if(view>=2&&!rear){
      const offset=this.focus
      if(cabin){
        offset.fromArray(rig.spec.eyes)
        offset.x-=.046*load*motion
        offset.y-=.045+.013*Math.abs(surge)*motion
        offset.z+=.09+.043*surge*motion
      }
      else offset.set(0,rig.spec.eyes[1]-.047,-.64)
      rig.root.updateMatrixWorld(true)
      c.position.copy(offset).applyMatrix4(rig.body.matrixWorld)
      // Stabilize around the top of the dash or bonnet. Translating by the
      // pitch error times that distance keeps the near reference steady as
      // the suspension moves under a level gaze. Stay inside the screen rail.
      const travel=cabin?.04:.062
      const correction=(car.pitch-gradePitch)*(cabin?.72:1.28)
      c.position.y+=travel*Math.tanh(correction/travel)
      this.heading=car.heading+clamp(this.orbit,-1.47,1.47)+lookIn*(cabin?1.18:1)
      const pitch=(cabin?-.142:-.071)+gradePitch-this.elevation*.54-dip
      c.rotation.set(pitch,-this.heading,bank*(cabin?.46:.34)*motion,'YXZ')
      this.lens(.025,(cabin?64:58)+lens*(cabin?.68:.92)+wide)
      return
    }
    const low=view===1
    if(car.gear<0&&car.forwardSpeed<-2.35)this.reverse=true
    if(car.gear>0||car.forwardSpeed>-.4)this.reverse=false
    const turn=(rear||this.reverse)?Math.PI:0
    if(turn!==this.turn){this.obstruction.reset(0);this.turn=turn}
    const h=chase+turn+this.orbit
    const grade=Math.cos(h-car.heading)*gradePitch
    const slope=clamp(grade*.86,-.25,.25)
    const br=tilt*.65
    const lift=orbiting*motion*(low?.42:1)
    // Lower the eye into the fast road texture and pass closer to the
    // body as the field widens. Preserve the roof sightline of taller cars.
    // Use the damped orbit for donuts so a slide never snaps the boom.
    const tuck=rush*motion*(1-.84*orbiting)*format
    const tall=Math.max(0,rig.spec.height-1.33)
    const r=(low?5.76:6.42)+1.55*lift+.37*pace*motion-(low?.7:1.04)*tuck+
      (car.spec.length-4.3)*.51+wide*.077-br*6+surge*.17*motion
    const elev=this.elevation-slope
    const y=(low?1.53:2.44)+tall*(low?.91:.58)+1.64*lift+pace*motion*.21-(low?.16:.78)*tuck+
      Math.sin(elev)*r+.42*Math.tanh(heave/.42)+br*2
    const gaze=(low?.052:.138)+tall*(low?.123:.081)+.146*lift+elev+br*.64+dip-(low?.018:.075)*tuck
    this.boom(car,h,r*Math.cos(elev),y,gaze,-clamp(load*.011+bank*.12,-.042,.042)*motion,true,dt)
    const glance=lookIn*.97*Math.max(0,Math.cos(this.orbit))*(turn?0:1)
    this.heading+=glance
    c.rotation.y=-this.heading
    // On the Third Light grid, start just over the right shoulder.
    // Settle into the ordinary chase boom before the lights go out.
    const peek=rear||low||launchTime>=0?0:ease((-launchTime-.16)/2.07)*ease(motion/.65)*(1-orbiting)
    let gridLens=0
    if(peek>0){
      const narrow=ease((1.36-c.aspect)/.78),side=(1.55-.48*narrow)*peek,back=.82*narrow*peek
      c.position.x+=side*Math.cos(h)-back*Math.sin(h)
      c.position.z+=side*Math.sin(h)+back*Math.cos(h)
      c.position.y-=.77*peek
      c.rotation.x+=.14*peek
      this.heading-=(.192+.03*narrow)*peek;c.rotation.y=-this.heading
      gridLens=(7-6.3*narrow)*peek
    }
    this.lens(.088,(low?52:54)+wide+lens+surge*.28*motion-gridLens)
  }
}

