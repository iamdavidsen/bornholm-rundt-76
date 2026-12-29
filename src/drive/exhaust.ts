import {ease,nextRandom,sat} from '../math'
import type {Car} from './physics'

/** Match transient sound and light without depending on either output
 * being active. Both consumers follow the sampled car on race time. */
export const echoDelay=.099
export class Afterfire {
  gear=0
  throttle=0
  event=0
  outlet=0
  age=1
  delay=0
  level=0
  echo=0
  private heat=0
  private fuel=0
  private peak=0
  private readonly cursor={seed:0}
  constructor(car:Car){this.reset(car)}
  reset(car:Car){
    this.gear=car.gear
    this.throttle=this.peak=car.throttle
    this.age=1
    this.event=this.heat=this.fuel=this.level=this.echo=0
  }
  lifting(car:Car){return this.peak>.61&&car.throttle<.20}
  /** True just on the frame that schedules a new ignition transient. */
  step(car:Car,dt:number,hero:boolean){
    const n=sat(car.rpm/car.spec.redline),hot=n>.48&&car.gear>0
    const target=ease((n-.30)/.54)*ease((car.throttle-.12)/.73)
    this.heat+=(target-this.heat)*(1-Math.exp(-dt*(target>this.heat?7.3:1.55)))
    this.age+=dt
    // Power under load fills the pipe over roughly half a second. A
    // throttle stab following a release cannot reuse the previous charge.
    if(hero){
      const feed=ease((n-.26)/.46)*ease((this.throttle-.32)/.44)
      const flow=1.4+car.spec.power/410
      this.fuel=this.throttle<.2&&car.throttle>=.2?0:sat(this.fuel+dt*(flow*feed-.38))
    }
    const change=car.gear!==this.gear
    const lift=!change&&hero&&hot&&this.lifting(car)&&this.age>=.47
    if(change||lift){
      const up=car.gear>this.gear,moving=car.gear>0&&this.gear>0
      this.age=this.level=this.echo=this.peak=0
      this.delay=change?.023:.044
      this.event++
      // Reacquire the same outlet after a mute or a camera cut. A coarse
      // patch of road and the engaged gear survive either consumer
      // restarting, unlike a frame count or an independent RNG sequence.
      this.cursor.seed=car.spec.redline+car.gear*37+Math.round(car.x/24)*16381+Math.round(car.z/24)*389
      const roll=nextRandom(this.cursor)
      this.outlet=nextRandom(this.cursor)<.5?0:1
      let chance=0
      if(lift){
        const charge=ease((this.fuel-.12)/.74)
        this.level=(.061+.117*n+.165*this.heat)*(.18+.82*charge)
        chance=n>.72&&charge>.6?.51*charge*this.heat:0
      }else if(moving&&hot&&(hero||roll>.31)){
        const main=up?.126+.147*this.throttle+.15*this.heat:.075+.181*this.heat
        this.level=main*(hero?1:.90)
        chance=this.fuel*this.heat*(up?.55:.29)
      }
      if(hero&&roll<chance)this.echo=.27+.24*this.heat
      this.fuel=change&&moving&&up?this.fuel*.34:0
    }
    this.peak=Math.max(car.throttle,this.peak*Math.exp(-dt*2.8))
    this.gear=car.gear
    this.throttle=car.throttle
    return (change||lift)&&this.level>0
  }
}
