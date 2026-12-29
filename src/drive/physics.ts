import { FIXED_DT, SPECS, type Body, type CarSpec, type DriveInput, type Ground, type Surface } from './spec'
import { resolveContact } from './collision'
import { Powertrain } from './powertrain'
import { Actuators } from './controls'
import { Corner, GROUND } from './wheel'
import { roadFilm } from './soiling'
import { clamp, damp, sat } from '../math'
export * from './spec'
export { collideCars } from './collision'

const G = 9.81
const flat: Ground = () => ({ height: 0, surface: 'asphalt' })
/** Road queries, race adjudication and inter-car impulses run at 120 Hz.
 * The stiff tyre, wheel, drivetrain and body equations integrate at 480 Hz. */
export const SUBSTEPS = 4

/**
 * Double-track, 14 degree-of-freedom ride and handling model.
 *
 * The body translates in XYZ and rotates in yaw, pitch and roll. Each of the
 * four corners has vertical travel and an independent axle speed. Roll and
 * pitch use a limited-angle sprung-body model. Springs and bar forces act
 * through the suspension mounts, tyre forces act at road height. Yaw is the
 * integral of contact moments about the CG, including collision impulses.
 *
 * SI units. X east, Z south, clockwise yaw from north. Position is the
 * film rig's axle midpoint at nominal ground level, velocities at the CG.
 */
export class Car {
  readonly spec:CarSpec
  readonly wheels: Corner[]
  readonly transmission:Powertrain
  readonly controls=new Actuators()
  x=0; y=0; z=0
  vx=0; private sprungVy=0; vz=0
  /** Vertical velocity of the whole vehicle, including wheel masses. */
  get vy(){
    let momentum=this.sprungMass*this.sprungVy
    for(const w of this.wheels)momentum+=w.hubVy*w.unsprung
    return momentum/this.spec.mass
  }
  set vy(value:number){
    const delta=value-this.vy
    this.sprungVy+=delta
    for(const w of this.wheels)w.hubVy+=delta
  }
  heading=0; yawRate=0
  pitch=0; roll=0
  pitchRate=0; rollRate=0
  speed=0; forwardSpeed=0; sideSpeed=0
  /** Aerodynamic shelter behind another car, 0 (open air) to 1 (full tow). */
  tow=0
  steer=0; rpm=1000; gear=1; shiftTime=0
  throttle=0; brake=0; handbrake=0; cornering=0
  longitudinal=0; lateral=0
  surface:Surface='asphalt'
  grounded=true
  slip=0; skid=0
  soil=0; dust=0
  airTime=0; landing=0; impact=0
  private launchX=0; private launchZ=0
  /** Horizontal travel between the lift-off and touchdown solver samples. */
  flightMetres=0; landedAfter=0
  /** World contact for the most recent impact peak. Rendering only. */
  impactX=0; impactZ=0; impactStamp=0
  readonly cgForward:number
  /** Half the chassis diagonal, for rejecting distant pairs cheaply. */
  readonly contactRadius:number
  /** Yaw moment of inertia per kg for the impact solver. */
  readonly inertia:number
  readonly sprungMass:number
  private readonly pitchInertia:number
  private readonly rollInertia:number
  private readonly brakeBias:number
  private readonly aero:number
  private lastY=0
  private forcePitch=0
  private forceRoll=0
  private support=0

  constructor(readonly body:Body='gt',spec:CarSpec=SPECS[body]) {
    this.spec=spec
    const {front,wheelbase,track,mass,width,length}=spec
    this.transmission=new Powertrain(spec)
    this.cgForward=(front-.5)*wheelbase
    const diagonalSq=length*length+width*width
    this.contactRadius=.5*Math.sqrt(diagonalSq)
    this.inertia=diagonalSq*spec.gyration
    this.wheels=[-1,1,-1,1].map((side,i)=>new Corner(
      side*(i<2?track:spec.rearTrack??track-.008)*.5, wheelbase*(i<2?.5:-.5),
      (i<2?front:1-front)*.5,spec
    ))
    this.sprungMass=this.wheels.reduce((sum,w)=>sum+w.sprung,0)
    this.pitchInertia=this.sprungMass*(.079*length*length+.073*width*width)
    this.rollInertia=this.sprungMass*(.205*width*width)
    this.brakeBias=clamp(front+spec.cg/wheelbase*.84+.016,.57,.765)
    this.aero=spec.aero
    this.reset(0,0,0,flat)
  }
  reset(x:number,z:number,heading:number,ground:Ground=flat,speed=0) {
    this.x=x;this.z=z;this.heading=heading
    this.tow=0
    this.vx=speed*Math.sin(heading);this.vz=-speed*Math.cos(heading)
    this.sprungVy=this.yawRate=this.pitchRate=this.rollRate=0
    this.steer=this.throttle=this.brake=this.handbrake=this.cornering=0
    this.longitudinal=this.lateral=this.airTime=this.landing=this.impact=this.skid=0
    this.impactX=this.impactZ=this.impactStamp=0
    this.flightMetres=this.landedAfter=0
    this.grounded=true
    this.forcePitch=this.forceRoll=this.support=0
    this.transmission.reset(speed)
    this.controls.reset(speed)
    this.rpm=this.transmission.rpm;this.gear=this.transmission.gear;this.shiftTime=0
    this.refreshVelocity()
    this.sample(ground,0)
    const [fl,fr,rl,rr]=this.wheels
    this.y=this.lastY=(fl.height+fr.height+rl.height+rr.height)*.25
    this.pitch=Math.asin(clamp((fl.height+fr.height-rl.height-rr.height)/(2*this.spec.wheelbase),-.64,.64))
    this.roll=Math.asin(clamp((fr.height+rr.height-fl.height-rl.height)/(2*this.spec.track),-.59,.59))
    // A rolling start follows the road tangent. Starting with zero vertical
    // speed on a downhill would leave the entire car above the road.
    this.sprungVy=speed*Math.sin(this.pitch)
    for(const w of this.wheels){
      w.reset(speed)
      w.rate=w.hubVy=this.sprungVy
    }
    return this
  }

  refreshVelocity(){
    const s=Math.sin(this.heading),c=Math.cos(this.heading)
    this.forwardSpeed=this.vx*s-this.vz*c
    this.sideSpeed=this.vx*c+this.vz*s
    this.speed=Math.hypot(this.vx,this.vz)
    this.slip=Math.atan2(this.sideSpeed,Math.max(Math.abs(this.forwardSpeed),1.5))
  }

  contact(nx:number,nz:number,depth:number,worldX=this.x,worldZ=this.z,restitution=.18) {
    return resolveContact(this,nx,nz,depth,worldX,worldZ,restitution)
  }
  private sample(ground:Ground,dt:number){
    const c=Math.cos(this.heading),s=Math.sin(this.heading)
    for(const w of this.wheels){
      w.x=this.x+w.forward*s+w.right*c
      w.z=this.z-w.forward*c+w.right*s
      const {height,surface,wet,damp,rain}=ground(w.x,w.z)
      w.rate=dt>0?clamp((height-w.height)/dt,-26,26):0
      w.height=height
      w.surface=surface
      w.damp=damp===undefined?(wet?1:0):sat(damp)
      w.rain=rain===undefined?0:sat(rain)
    }
    const [a,b,d,e]=this.wheels
    this.surface=a.surface===b.surface||a.surface===d.surface||a.surface===e.surface
      ?a.surface:b.surface===d.surface||b.surface===e.surface?b.surface:d.surface
  }
  private ride(dt:number){
    const wheels=this.wheels
    const p=Math.sin(this.pitch),r=Math.sin(this.roll)
    const dp=Math.cos(this.pitch)*this.pitchRate,dr=Math.cos(this.roll)*this.rollRate
    for(const w of wheels)w.compression=w.hub-this.y-w.forward*p-w.right*r
    let up=0,n=0,pitch=0,roll=0,closing=0
    for(let i=0;i<4;i++){
      const w=wheels[i]
      const mountVy=this.sprungVy+w.arm*dp+w.right*dr
      const lift=w.springLoad(mountVy,wheels[i^1].compression)
      up+=lift;pitch+=lift*w.arm;roll+=lift*w.right
      w.vertical(dt)
      n+=w.load
      if(w.grounded)closing=Math.max(closing,w.rate-mountVy)
    }
    const grounded=n>20
    if(grounded){
      if(this.airTime>.04){
        this.landing=Math.max(this.landing,closing)
        this.landedAfter=this.airTime
        this.flightMetres=Math.hypot(this.x-this.launchX,this.z-this.launchZ)
      }
      this.airTime=0
    }else{
      if(!this.airTime){this.launchX=this.x;this.launchZ=this.z}
      this.airTime+=dt
    }
    this.grounded=grounded
    this.support=sat(n/(this.spec.mass*G))
    const down=this.aero*this.forwardSpeed*this.forwardSpeed*this.support
    this.sprungVy+=((up-down)/this.sprungMass-G)*dt
    this.forcePitch=pitch+down*this.spec.wheelbase*.044
    this.forceRoll=roll
  }
  private contactForces(dt:number) {
    const {spec,wheels,speed,forwardSpeed:u,sideSpeed:v,yawRate}=this
    const [fl,fr,rl,rr]=wheels
    const slope=clamp((fl.height+fr.height-rl.height-rr.height)/(2*spec.wheelbase),-.68,.68)
    const bank=clamp((fr.height+rr.height-fl.height-rl.height)/(2*spec.track),-.66,.66)
    let forward=0,right=0,moment=0,resistance=0,slide=0,axle=0
    const rack=Math.tan(this.steer)
    for(let i=0;i<4;i++){
      const w=wheels[i]
      // True Ackermann inside/outside angle around a common turn centre.
      w.steer=w.front?Math.atan2(spec.wheelbase*rack,spec.wheelbase-w.right*rack):0
      const split=w.front?this.brakeBias:1-this.brakeBias
      const brakeNm=.5*spec.mass*(spec.setup?.brake??13.4)*split*this.brake*spec.radius
      const esc=this.controls.correction
      const stabilise=w.front&&w.right*esc>0?Math.abs(esc)*w.load*spec.radius*.63:0
      const wx=u-yawRate*w.right,wy=v+yawRate*w.arm
      w.resolve(dt,wx,wy,this.transmission.torque[i],
        brakeNm,w.front?0:this.handbrake,stabilise,this.controls.spinAllowed)
      axle+=w.spinTorque
      slide=Math.max(slide,w.slip)
      if(!w.grounded){
        w.normalFx=w.normalFy=0
        continue
      }
      // The four-wheel plane supplies the cross-slope. Along the actual
      // path of this tyre, match the measured rise instead. On a short bump
      // the plane alone misses the work required to lift the wheel. The
      // normal reaction then satisfies Fx*wx + Fy*wy + load*rate = 0.
      // Blend back to the plane at walking pace and bound cliff gradients.
      const correction=(w.rate-wx*slope-wy*bank)/Math.max(4,wx*wx+wy*wy)
      w.normalFx=-clamp(slope+correction*wx,-.68,.68)*w.load
      w.normalFy=-clamp(bank+correction*wy,-.66,.66)*w.load
      const fx=w.longitudinal+w.normalFx,fy=w.lateral+w.normalFy
      forward+=fx;right+=fy
      moment+=w.arm*fy-w.right*fx
      const terrain=GROUND[w.surface]
      const pressure=w.surface==='grass'||w.surface==='sand'?spec.groundPressure??1:1
      resistance+=Math.min(w.load/G,w.wt*1.72)*(terrain.roll+terrain.sink*speed*speed*pressure)/
        (w.surface==='asphalt'?1:spec.loose)
    }
    this.skid=damp(this.skid,slide,slide>this.skid?35:13,dt)
    this.longitudinal=forward/spec.mass
    this.lateral=right/spec.mass
    // Axle acceleration transfers an equal and opposite angular impulse
    // to the body, even in flight. No commanded or target yaw rate.
    this.pitchRate+=(this.forcePitch+forward*spec.cg+axle)*dt/this.pitchInertia
    this.rollRate+=(this.forceRoll+right*spec.cg)*dt/this.rollInertia
    this.yawRate+=moment*dt/(spec.mass*this.inertia)
    const s=Math.sin(this.heading),c=Math.cos(this.heading)
    this.vx+=(this.longitudinal*s+this.lateral*c)*dt
    this.vz+=(this.lateral*s-this.longitudinal*c)*dt
    // A tow only reduces air resistance. No extra power, grip or speed cap.
    const drag=.613*spec.cdA*speed*speed*(1-.30*this.tow)
    const keep=1-sat(dt*(drag+resistance)/(spec.mass*Math.max(1e-6,Math.hypot(this.vx,this.vz))))
    this.vx*=keep;this.vz*=keep
    if(this.support>.45&&speed<.17&&this.throttle<.03&&
      (this.brake>.09||this.handbrake>.08||Math.hypot(slope,bank)<.012)){
      // Static friction once the car is below a walking crawl.
      this.vx=this.vz=this.yawRate=0
    }
  }

  private advance(dt:number) {
    const old=this.heading, oldPitch=Math.sin(this.pitch)
    this.heading+=this.yawRate*dt
    this.x+=this.vx*dt+(Math.sin(old)-Math.sin(this.heading))*this.cgForward
    this.z+=this.vz*dt+(Math.cos(this.heading)-Math.cos(old))*this.cgForward
    // This ride model covers hard landings and banks, not inverted vehicles.
    this.pitchRate=clamp(this.pitchRate,-3.15,3.15)
    this.rollRate=clamp(this.rollRate,-3.45,3.45)
    this.pitch=clamp(this.pitch+dt*this.pitchRate,-.81,.81)
    this.roll=clamp(this.roll+dt*this.rollRate,-.78,.78)
    // The skid plate becomes a final inelastic stop if the suspension
    // bottoms at both axles on a very hard landing. Use the support plane,
    // so one isolated high kerb cannot impart a whole-body impulse.
    const delta=(Math.sin(this.pitch)-oldPitch)*this.cgForward
    if(this.grounded&&this.sprungVy<0){
      const [a,b,c,d]=this.wheels
      const floor=(a.height+b.height+c.height+d.height)*.25-.127
      const clearance=Math.max(0,this.y-delta-floor)
      this.sprungVy=Math.max(this.sprungVy,-clearance/dt)
    }
    this.y+=this.sprungVy*dt-delta
  }

  step(input:DriveInput, ground:Ground, dt=FIXED_DT) {
    if(!(dt>0))return
    if(dt>FIXED_DT*1.001){
      const n=Math.ceil(dt/FIXED_DT)
      for(let j=0;j<n;j++)this.step(input,ground,dt/n)
      return
    }
    // A caller may place the entire car above the road for a drop test.
    if(Math.abs(this.y-this.lastY)>.3){
      for(const w of this.wheels){
        w.hub=this.y+Math.sin(this.pitch)*w.forward+Math.sin(this.roll)*w.right-w.hanging
        w.hubVy=this.sprungVy
      }
    }
    this.refreshVelocity()
    this.landedAfter=0
    this.landing*=Math.exp(-10*dt)
    this.impact*=Math.exp(-9*dt)
    this.controls.update(this,input,dt)
    const h=dt/SUBSTEPS
    const gearbox=this.transmission
    gearbox.manual=!!input.manual
    for(let i=0;i<SUBSTEPS;i++){
      this.ride(h)
      gearbox.step(h,this.wheels,this.forwardSpeed,this.throttle,this.brake,this.handbrake,this.controls.reverse)
      this.contactForces(h)
      this.advance(h)
      this.refreshVelocity()
      this.sample(ground,h)
    }
    if(this.airTime>.1)this.flightMetres=Math.hypot(this.x-this.launchX,this.z-this.launchZ)
    this.rpm=gearbox.rpm;this.gear=gearbox.gear;this.shiftTime=gearbox.shiftTime
    const film=roadFilm(this,dt)
    this.soil=film.soil;this.dust=film.dust
    this.lastY=this.y
    const p=Math.sin(this.pitch),r=Math.sin(this.roll)
    for(const w of this.wheels){
      w.y=w.grounded?w.height:Math.max(w.height,w.hub)
      w.offset=w.hub-this.y-p*w.forward-r*w.right
    }
  }
}
