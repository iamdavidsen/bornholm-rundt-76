import type {Career} from '../profile'
import {mod} from '../math'
import {advance,dayLengths,modes,moments,skyAt,timeText,worldPlan,eventPlan,
  type SkyPlan,type Weather} from '../world/conditions'

/** One free-roam clock per save. Race weather belongs to the event, never
 * to a menu, camera or AI driver. Only the active clock runs. */
export class IslandClock{
  private race:SkyPlan|null=null
  private photo:SkyPlan|null=null
  draft:SkyPlan|null=null
  editing?:string
  seconds=0
  readonly frame=skyAt(worldPlan())
  constructor(readonly career:Career){this.sample()}
  get free(){return this.career.data.sky}
  get live(){return this.race??this.free}
  get shown(){return this.draft??this.photo??this.live}
  get locked(){return !!this.race&&!this.photo}
  get photography(){return !!this.photo}
  sample(){
    return skyAt(this.shown,this.frame,this.seconds)
  }
  tick(seconds:number){
    this.seconds+=seconds
    advance(this.live,seconds)
    return this.sample()
  }
  start(id:string,official=false){
    this.race=official?eventPlan(id):this.career.forecast(id)
    return this.sample()
  }
  finish(){
    this.race=null
    return this.sample()
  }
  photograph(on:boolean){
    this.photo=on?{...this.live}:null
    return this.sample()
  }
  edit(event?:string){
    this.editing=event
    this.draft=event?this.career.forecast(event):{...this.shown}
    return this.sample()
  }
  cancel(){
    this.editing=undefined;this.draft=null
    return this.sample()
  }
  private commit(p:SkyPlan,event?:string){
    if(this.locked)return
    if(event?.startsWith('pin-')){
      this.career.pinForecast={id:event,plan:{...p}}
      return
    }
    if(event){
      if(p.course&&p.hour===eventPlan(event).hour&&p.cycle===eventPlan(event).cycle)delete this.career.data.skies[event]
      else this.career.data.skies[event]={...p}
    }else if(this.photo)this.photo={...p}
    else{
      this.career.data.sky={...p}
      const opts=this.career.options
      opts.wet=skyAt(p).damp>.52
      opts.light=nearestMoment(p.hour)
    }
    if(!this.photo)this.career.save()
  }
  apply(){
    if(this.draft)this.commit(this.draft,this.editing)
    return this.cancel()
  }
  changeTime(hour:number){
    if(this.draft&&!this.locked)this.draft.hour=mod(hour,24)
    return this.sample()
  }
  changeWeather(weather:Weather){
    if(this.draft&&!this.locked&&modes.includes(weather)){
      delete this.draft.course
      this.draft.weather=weather;this.draft.phase=0
    }
    return this.sample()
  }
  changeCycle(cycle:number){
    if(this.draft&&!this.locked&&dayLengths.includes(cycle))this.draft.cycle=cycle
  }
  reset(original=true){
    if(!this.locked){
      this.draft=this.editing?original&&!this.editing.startsWith('pin-')?eventPlan(this.editing):{...this.free}:worldPlan()
    }
    return this.sample()
  }
  choose(moment:number,event?:string){
    if(this.locked)return
    const plan=this.draft??(event?this.career.forecast(event):{...this.shown})
    const idx=mod(moment,moments.length)
    plan.hour=moments[idx].hour
    if(!this.draft)this.commit(plan,event)
    this.sample()
    return moments[idx].label+'   '+timeText(plan.hour)
  }
  /** One touch advances to the next familiar lighting setup. */
  step(delta=1,event?:string){
    const p=event?this.career.forecast(event):this.shown
    return this.choose(nearestMoment(p.hour)+delta,event)
  }
}
export function nearestMoment(hour:number){
  let idx=0,best=24
  moments.forEach(({hour:h},i)=>{
    const d=Math.abs(mod(h-hour+12,24)-12)
    if(d<best){best=d;idx=i}
  })
  return idx
}
