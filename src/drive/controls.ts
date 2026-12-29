import type { Car } from './physics'
import { steeringLock, type DriveInput } from './spec'
import { GROUND } from './wheel'
import {clamp,sat,damp,ease} from '../math'

/**
 * Driver aids operate the same controls as the driver. This layer has no
 * access to a route and never writes to the pose or velocities of the car.
 * Positive wheel angle steers right. Negative body slip in a right turn
 * means the rear is sliding toward the outside of that turn.
 */
export class Actuators {
  private rack = 0
  private committed = 0
  private tapTime = 0
  private tapAssist = 0
  private dwell = 0
  private launchTime = 0
  private reversal = 0
  private counter = 0
  private slipControl = 0
  private slide = 0
  private pathAccel = 0
  private power = 0
  spinAllowed = 0
  private initiated = 0
  private headingRate = 0
  /** A stationary free-roam spawn holds the service brake until either pedal moves. */
  parked = false
  reverse = false
  correction = 0
  gas = 0
  traction = 0

  reset(speed:number) {
    this.rack = this.tapTime = this.tapAssist = this.committed = this.dwell = this.launchTime = this.reversal = this.counter = this.slide = this.pathAccel = this.power = 0
    this.gas = this.traction = this.slipControl = this.correction = this.initiated = this.headingRate = this.spinAllowed = 0
    this.reverse = speed < 0
    this.parked = false
  }

  /** The sport rack provides caster assistance through the steering only.
   * Raw leaves wheel position entirely to the driver. Its variable ratio
   * gives extra lock in the direction of a slide for keyboard recovery. */
  private freeSteering(c:Car,request:number,control:number,lock:number,active:number,dt:number,demand:number,direct:number){
    const {spec,forwardSpeed:u,speed}=c
    this.initiated=this.committed=0
    // Retain a powered correction through key release. A coasting turn,
    // a sustained turn or a handbrake entry must keep the original exit.
    if(!request)this.tapTime=0
    else if(Math.abs(request)>.45)this.tapTime=Math.min(.2,this.tapTime+dt)
    if(!active||demand<.45||c.handbrake>.02||this.reverse)this.tapAssist=0
    else if(request!==0)this.tapAssist=1-ease((this.tapTime-.15)/.05)
    // Sport steering. Outside the elastic region a rolling tyre wants
    // to point along the path of its hub. A driver lets the steering run
    // through their hands as the back of the car comes around.
    const rear = Math.atan2(c.sideSpeed-c.yawRate*spec.front*spec.wheelbase,Math.max(3,Math.abs(u)))
    const front = Math.atan2(c.sideSpeed+c.yawRate*(1-spec.front)*spec.wheelbase,Math.max(3,Math.abs(u)))
    // The tightest steering ratio and full pedal ask for extra wheelspin.
    // Caster follows the front contact patches through a slide. Give the
    // driver more of the rack as the car loads up and less as it slows.
    const committed=active&&spec.drive==='RWD'&&!this.reverse ?
      ease((Math.abs(control)-.69)/.26)*ease((demand-.53)/.41)*sat(1-2*c.handbrake)*(1-ease((speed-8.4)/4.35)):0
    this.power=active ? damp(this.power,committed,committed>this.power?32:17,dt):0
    const power=this.power
    const bias=clamp(speed-5.8,-2,3)
    const along=(c.longitudinal*u+c.lateral*c.sideSpeed)/Math.max(3,speed)
    this.pathAccel=damp(this.pathAccel,along,8.8,dt)
    const path=(c.lateral*u-c.longitudinal*c.sideSpeed)/Math.max(speed*speed,36-power*29.75)
    this.headingRate=damp(this.headingRate,clamp(path,-3.3,3.3),22,dt)
    const sideslipRate=this.headingRate-c.yawRate

    // With the rear tyres locked, let the driver turn into the bend. As
    // they roll again, feed the steering assistance back in progressively.
    const loose=ease((Math.abs(rear)-.045)/.17)
    const decay=4.9-4.4*loose*ease((demand-.35)/.48)
    this.slide=Math.max(c.handbrake,this.slide*Math.exp(-dt*decay))
    const drag=active ? this.slide*(1-power)*ease((speed-2)/4):0
    // A sliding car can be travelling briskly sideways with a tiny forward
    // component. Leave caster available when the driver lets go of the wheel.
    const unwind=ease((Math.abs(rear)-.2)/.3)*(1-ease(Math.abs(control)*4))*ease((u-.35)/1.5)
    const rolling=power+(1-power)*unwind
    const moving=ease((u-2.7)/5)*(1-rolling)+rolling*ease((speed-1)/2)
    const slide=ease((Math.abs(rear)-.052-drag*.09)/(.172+drag*.2))
    const catchSlip=clamp(front*(.986-.026*power-drag*.048)+
      sideslipRate*(.146+.089*power-drag*.044),-1.3,1.3)
    const alignment=slide*moving*sat(active*3)
    const resistance=1-(.154+.49*ease((lock-.102)/.25))*alignment
    // The Raw rack needs extra lock to catch a broad slide. Giving it the
    // entire drift ratio in a small lane change can start a second slide.
    // No steering is applied without the driver's own countersteer input.
    const extra=active===0&&control*rear>0?Math.min(.51,Math.abs(rear)*
      (.913*(1-direct*(1-ease((Math.abs(rear)-.14)/.12))))):0
    const looseLock=lock*resistance+extra+drag*.028
    const leverage=Math.max(.035,.206+.046*bias+.036*clamp(this.pathAccel,-5,5))
    const tightLock=lock*(1-alignment)+leverage*alignment
    const driver=control*(looseLock+(tightLock-looseLock)*power)
    const overspeed=ease((speed-16)/15)
    const centering=(1-ease(Math.abs(control)*2.1))*clamp(rear*.246-c.yawRate*.064,-.068,.068)*(.55+(1-.55)*ease((Math.abs(rear)-.014)/.062))
    // A powered flick can leave a low-speed slide going after the keys
    // are released. Increase the centring torque as the rack unwinds,
    // then fade to normal. Leave a single turn or handbrake entry alone.
    const unwindGain=direct*3.25*ease((speed-8)/10)*(1-ease((speed-16)/22.5))*demand*ease(this.reversal*2)
    const excess=c.yawRate-clamp(c.yawRate,-10.7/Math.max(6,speed),10.7/Math.max(6,speed))
    // Under power a spinning rear axle can keep building yaw long after a
    // short tap. Let caster unwind the front wheels as the driver centres
    // the rack. Keep the existing response during a deliberate slide.
    const settling = this.tapAssist&&spec.drive==='RWD'?
      this.tapAssist*2.75*ease((speed-6)/4)*(1-ease((speed-30)/10))*ease((demand-.45)/.45)*
      (1-ease(Math.abs(request)/.45))*(1-ease(this.slide*6))*ease(((c.wheels[2].ratio+c.wheels[3].ratio)*.5-.078)/.108) : 0
    const feedback=clamp(sideslipRate*.044,-.05,.05)*ease((Math.abs(rear)-.013)/.086) +
      centering*(overspeed+Math.max(unwindGain,settling)) - overspeed*clamp(excess*.136,-.075,.075)
    // At full power a spinning rear axle is sensitive even to road camber.
    // Only arm from a near standstill. A throttle stab at corner exit must
    // never add this extra caster. Steering, lifting or braking disarms it.
    const launch=spec.drive==='RWD'&&c.surface==='asphalt'&&active>0&&!this.reverse&&
      demand>.6&&Math.abs(request)<.08&&Math.abs(control)<.15&&this.slide<.03&&
      (speed<4||this.launchTime>0)
    this.launchTime=launch?Math.min(1,this.launchTime+dt):0
    const spinning=this.launchTime>.52&&u>4?ease((this.launchTime-.52)/.48)*
      ease(((c.wheels[2].tread+c.wheels[3].tread)*.5-u-1)/2.8)*
      ease((u-4)/6)*ease((demand-.6)/.3)*(1-ease(Math.abs(control)/.15))*(1-ease((Math.abs(rear)-.035)/.075)):0
    const caster=spinning*clamp(rear*.62-c.yawRate*.16,-.036,.036)
    const desired=catchSlip*alignment + (feedback+caster)*moving*sat(active*3)*(1-slide)*(1-drag)
    this.counter=damp(this.counter,desired,36,dt)
    // During a quick change of direction, the hubs still travel towards
    // the outside of the previous bend. Turn through that slip angle so
    // the front contact patches can develop force in the new direction.
    // Always use the finite rack rate below, including during a reversal.
    const opposing=direct*ease(-request*c.yawRate*9)*ease(request*front*42)*ease((speed-12)/11)*
      (1-drag)*(1-ease((Math.abs(rear)-.21)/.2))*sat(active*3)
    const wheel=clamp(driver+this.counter+opposing*clamp(front*.85,-.10,.10),-.681,.681)
    c.steer+=clamp(wheel-c.steer,-2.61*dt,2.61*dt)
    this.correction=0
    const slow=1-ease((speed-8)/9)
    this.spinAllowed=1
    c.cornering=0

    // Mild traction control uses load-weighted wheelspin. Let the driven
    // axle break away. Never apply the brake to a spinning wheel in Sport.
    if(!active)return 0
    let wheelspin=0,load=0,slipSum=0,fieldLoad=0
    for(const w of c.wheels){
      if(!w.grounded || (w.front ? spec.split : 1-spec.split)===0)continue
      const optimum=GROUND[w.surface].optimum*w.adhesion
      const slip=w.ratio*(this.reverse?-1:1)
      const loss = (slip-optimum)*sat(Math.abs(w.tread-u)/.95)
      wheelspin=Math.max(wheelspin,loss)
      load+=w.load
      if(w.surface!=='asphalt'&&w.surface!=='gravel')fieldLoad+=w.load
      slipSum+=w.load*loss
    }
    const delta=slipSum/Math.max(1,load)
    const roadCut=sat((.67*delta+.33*wheelspin-.048*(1-slow))*(2.81+slow*1.65))*active*(1+slow*.84)
    // At low speed allow the rear tyres to keep spinning under power.
    // As the car gathers speed, restore longitudinal grip progressively.
    const trim=(1-power*(.406-.056*bias))*(1-.25*drag*(1-power))
    if(!fieldLoad){
      // A held binary accelerator can use up all of the rear grip. Ease
      // power as the axle starts to slide, then give control back for
      // deliberate oversteer. Handbrake entries and donuts stay available.
      const movingFast=ease((speed-16)/13)
      const tipOut=spec.drive==='RWD'?.25*opposing*(1-ease((Math.abs(rear)-.09)/.14))*ease((speed-14)/9):0
      const reserve=direct*.24*ease((Math.abs(control)-.48)/.45)*movingFast*
        ease((Math.abs(rear)-.021)/.064)*(1-ease((Math.abs(rear)-.128)/.1))*(1-drag)
      // In the lower gears a powered left/right flick can keep both rear
      // tyres spinning through the change of direction. Briefly ease the
      // pedal until yaw reverses. Keep throttle for a held powerslide.
      const unload=spec.drive==='RWD'&&c.surface==='asphalt'&&this.reversal>0?
        .75*direct*ease(this.reversal*2)*ease((demand-.5)*2)*(1-drag)*
        ease((speed-10)/4)*(1-ease((speed-20)/7))*ease(-request*c.yawRate*9)*
        ease((Math.abs(rear)-.045)/.068)*(1-ease((Math.abs(rear)-.22)/.13)):0
      return Math.max(roadCut*trim,tipOut,reserve,unload)
    }
    // A bump can unload just one tyre. Favour the wheel still carrying
    // weight so the engine keeps pulling. Allow extra spin to get moving,
    // then work closer to the tyre's peak to keep some grip for steering.
    const launchSpin=.18*(1-ease(speed/10))
    const fieldCut=sat((delta*.927+.073*wheelspin+.082-launchSpin)*7.25)*sat(active*2.15)
    return (roadCut+(fieldCut-roadCut)*fieldLoad/load)*trim
  }

  update(c:Car, input:DriveInput, dt:number) {
    const {speed, forwardSpeed:u, spec} = c
    const gas = sat(input.throttle), stop = sat(input.brake)
    const hand = sat(Number(input.handbrake))
    if(gas>.015||stop>.015||c.speed>.4)this.parked=false
    c.handbrake = damp(c.handbrake,hand,hand>c.handbrake ? 30 : 18,dt)
    if (!this.reverse) {
      // Holding both brakes on a hill means hold the car. Start counting
      // the brake-to-reverse delay only after the handbrake is released.
      this.dwell = stop>.12 && hand<.1 && gas<.05 && speed<.55 ? this.dwell+dt : 0
      if(this.dwell>=.28){this.reverse=true;this.dwell=0}
    } else if (gas > .05 && u > -.4) this.reverse = false
    const demand = this.reverse ? stop : gas, pedal = this.reverse ? gas : stop

    // Rate, centring and ratio are independent. Recover the previous lock
    // quickly on a reversal. Keep the same maximum angle and a progressive
    // first few degrees of travel for short taps and analogue inputs.
    const request = clamp(input.steer,-1,1)
    const aim = request * (.88 + .12 * Math.abs(request))
    const fast = sat((speed-14)/22)
    const amount = Math.abs(this.rack)
    const crossing = aim * this.rack < 0
    const returning = !crossing && Math.abs(aim) < amount
    const catchUp=input.stability===0&&c.slip*request>0?ease((Math.abs(c.slip)-.05)/.15):0
    const fastRate=input.stability===undefined||input.stability===1?1.4:1.32
    const quick=input.stability&&input.stability<1 ? 3.4*hand : 0
    const response=clamp(input.steerResponse??1,0,1.4)
    // Powerful rear-drive cars can break traction on a single short tap
    // in the lower gears. Let the rack build speed with road speed.
    const sensitive=spec.drive==='RWD'?ease((spec.power/spec.mass-.175)/.034)*(1-ease((speed-21)/16)):0
    const boost=response*(.4+.6*ease((speed-14)/13))*(c.surface==='asphalt'?1:.3)
    const rise=boost*(1-.85*sensitive)*(.82+.18*demand)
    const release=1+.98*boost*(1-sensitive)
    const exchange=boost*(.66+.34*ease((speed-14)/9))
    const flick=crossing&&amount>.18&&Math.abs(request)>.42&&demand>.6
    this.reversal=hand>.04||demand<.15?0:flick?1:Math.max(0,this.reversal-dt/1.8)
    const rate = crossing ? 8.5*(1+exchange)+catchUp*4.4 : returning ? 6.7*release :
      catchUp*4.7+quick+
      (4.44-fastRate*fast)*(1+.63*rise)+(2.12+.18*fast)*sat((amount-.15)/.38)
    const tracking=returning?21*release:25*(1+.63*rise)+quick*4
    this.rack += clamp((aim-this.rack)*Math.min(1,dt*tracking),-dt*rate*(spec.setup?.rack??1),dt*rate*(spec.setup?.rack??1))
    const lock = steeringLock(spec.wheelbase,speed)
    const ratio = 1 - (.085 + .41*fast-.105*rise)*(1-this.rack*this.rack)
    const control = this.rack*ratio

    const stability=sat(input.stability??1)
    if(stability<1){
      const cut=this.freeSteering(c,request,control,lock,stability,dt,demand,sat(response))
      if(pedal>.02||hand>.02)this.launchTime=0
      this.pedals(c,pedal,demand*sat(1-pedal*4),cut,.92,dt)
      return
    }

    this.launchTime=0
    this.tapTime=this.tapAssist=0
    // Assisted mode only. Countersteer responds to the direction of motion of the *rear axle*.
    // Brake one outside front if it still runs away. A handbrake initiation
    // gives the driver room to rotate and hold a powered drift before recovery.
    const rear = Math.atan2(c.sideSpeed-c.yawRate*spec.front*spec.wheelbase,Math.max(4,Math.abs(u)))
    const drifting = sat((Math.abs(rear)-.095)/.11)*sat((demand-.56)/.37)
    if(hand>.25 && u>4)this.initiated = Math.sign(request||c.yawRate||-rear)
    if(this.slide<.03&&hand<.1)this.initiated=0
    const signedRequest = request*this.initiated
    const powerslide=spec.drive==='RWD' && this.initiated ? drifting*sat(signedRequest*5) : 0
    this.slide = Math.max(this.slide*Math.exp(-dt*3.4),hand,powerslide)
    this.spinAllowed=powerslide
    const sign = Math.sign(u)
    const tolerance = (c.surface==='asphalt' ? .073 : .098) + this.slide*.155
    const excess = rear-clamp(rear,-tolerance,tolerance)
    const moving = sat((Math.abs(u)-2.5)/4.5)
    const neutral = 1-sat(Math.abs(request)*2.1)
    // Let small corrections settle on the new heading. Reserve the full
    // return torque for real rear slip, so releasing a key cannot erase a tap.
    const centering = .19 + .07*ease((speed-16)/15)
    const straighten = clamp(.48*rear-c.yawRate*.102,-.117,.117)*
      (centering+(1-centering)*ease((Math.abs(rear)-.014)/.061))
    // At high speed a fast rack reversal can swing the body past the
    // direction the contact patches can sustain. Unwind the wheel early.
    const [fl,fr,rl,rr] = c.wheels
    const adhesion=(fl.adhesion+fr.adhesion+rl.adhesion+rr.adhesion)*.25
    const limit=GROUND[c.surface].y*spec.grip*adhesion*10.93/Math.max(7,speed)
    const excessYaw=c.yawRate-clamp(c.yawRate,-limit,limit)
    const yawTrim=clamp(excessYaw*.255,-.115,.115)*ease((speed-11)/13)
    const normal = control*lock + moving*sign*(excess*1.28+straighten*neutral-yawTrim*(1-neutral))
    const loss = sat((Math.abs(excess)-.028)/.14)
    this.correction = Math.sign(rear)*sign*loss*moving*(1-.83*this.slide)
    // An assisted catch turns the FRONT WHEELS against the rear slide.
    // Infer course rotation from acceleration perpendicular to the actual
    // path. Turning the rack (not the chassis) still requires front grip.
    const path = (c.lateral*u-c.longitudinal*c.sideSpeed)/Math.max(speed*speed,36)
    this.headingRate = damp(this.headingRate,clamp(path,-1.9,1.9),17,dt)
    const front = Math.atan2(c.sideSpeed+c.yawRate*(1-spec.front)*spec.wheelbase,Math.max(3,Math.abs(u)))
    const targetSlip = -this.initiated*Math.max(.522*c.handbrake,(.335+.096*sat(signedRequest))*powerslide)
    const equilibrium = (rl.lateral+rr.lateral)/((1-spec.front)*spec.mass*Math.max(6,u))
    const targetYaw = equilibrium*.81+this.headingRate*.19+(c.slip-targetSlip)*3.2
    const moment = rl.arm*(rl.lateral+rr.lateral) - fl.right*(fl.longitudinal-fr.longitudinal)
      - rl.right*(rl.longitudinal-rr.longitudinal)
    const targetMoment = spec.mass*c.inertia*(targetYaw-c.yawRate)*7.5
    const desiredForce = (targetMoment-moment)/fl.arm
    const ground = GROUND[fl.surface]
    const normalLoad = Math.max(.22*spec.mass*9.81,fl.load+fr.load)
    const mu = ground.y*spec.grip*(fl.surface==='asphalt'?1:spec.loose)*(fl.adhesion+fr.adhesion)*.5
    const fraction = clamp(desiredForce/(normalLoad*mu*Math.max(.85,Math.cos(front))),-.984,.984)
    const patchSlip = Math.sign(fraction)*3*(1-Math.cbrt(1-Math.abs(fraction)))*mu/(16.9*ground.shear)
    const catchAngle = front+patchSlip
    const catching = this.initiated ? moving*ease((Math.abs(rear)-.045)/.112) : 0
    const desired = normal+(catchAngle-normal)*catching
    this.counter=damp(this.counter,clamp(desired-control*lock,-.87,.87),52,dt)
    c.steer=clamp(control*lock+this.counter,-.681,.681)

    // Help a binary accelerator feather the throttle. A released steering
    // key always cancels the brake request. The first 200 ms never call for
    // assisted braking, and analogue steering blends in continuously.
    this.committed = Math.abs(request)>.35 && !crossing ? Math.min(.4,this.committed+dt) : 0
    const load = ease((Math.abs(this.rack)-.42)/.49)
    const allow = (this.reverse||!c.grounded ? 0 : sat(input.cornerHelp??1)) *
      sat((u-10)/9)*sat(1-c.handbrake*7)*sat((.222-Math.abs(c.slip))/.085)
    c.cornering = damp(c.cornering,load*allow*sat(1-stop*4),load>c.cornering?20:13,dt)
    const trim = c.cornering*sat((u-15)/10)*sat((this.committed-.2)/.067)*ease((Math.abs(request)-.46)/.37)
    const brake = Math.max(pedal,(.383-.035*gas)*trim*(1-.64*ease((Math.abs(rear)-.09)/.096)))
    const throttle = demand*sat(1-pedal*4)*(1-.93*c.cornering)*(1-trim)
    // Driven-axle slip feedback limits motor torque, retaining engine braking
    // and allowing the flywheel and open clutch to change speed independently.
    let wheelspin=0
    for(const w of c.wheels){
      if(!w.grounded || (w.front ? spec.split : 1-spec.split)===0)continue
      const optimum=GROUND[w.surface].optimum*w.adhesion
      const slip=w.ratio*(this.reverse?-1:1)
      wheelspin=Math.max(wheelspin,(slip-optimum)*sat(Math.abs(w.tread-u)/.95))
    }
    const cut=sat(wheelspin*2.84)*(1-powerslide*.96)
    this.pedals(c,brake,throttle,cut,.79,dt)
  }

  private pedals(c:Car,brake:number,throttle:number,cut:number,strength:number,dt:number){
    c.brake = this.parked ? .44 : damp(c.brake,brake,brake>c.brake?23:31,dt)
    this.gas = damp(this.gas,throttle,throttle>this.gas?10.2:25,dt)
    if (c.brake<1e-4)c.brake=0

    this.slipControl=damp(this.slipControl,cut,cut>this.slipControl?42:16,dt)
    this.traction=this.slipControl
    c.throttle=this.gas*(1-this.traction*strength)
    if(c.throttle<1e-4)c.throttle=0
  }
}
