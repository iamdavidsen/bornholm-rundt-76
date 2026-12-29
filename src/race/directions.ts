import type {Guidance} from './drive'
import {angle,clamp,distance,type XZ} from '../math'
import {project,sample} from './line'
import {pacePlan} from './pace'
import {BrakeGuide} from './brakeGuide'
import type {CarSpec} from '../drive/spec'

interface Vehicle extends XZ{heading:number;speed:number;spec?:CarSpec}

/** Navigation has its own update cadence. Project locally between route
 * searches. Comparing the car to the far side of the next junction will
 * call a switchback a U-turn, even while the driver is following the road. */
export class Directions {
  private target:Guidance['target']|null=null
  private facingAway=0
  private wrongWay=false
  private brakeGuide=new BrakeGuide()
  update(g:Guidance,c:Vehicle,dt:number,wet:boolean|number=false,rain=0,guide=true){
    if(this.target!==g.target){
      this.target=g.target;this.wrongWay=false;this.facingAway=0
    }
    const line=g.line,at=project(line,c.x,c.z,g.s,42)
    const s=at.s,tail=s>=g.roadEnd-5,off=at.distance>10
    const a=sample(line,s-6),b=sample(line,s+6)
    // Require a sustained opposing heading against the approach AND exit.
    // Turning in early or letting the rear break loose shouldn't give a
    // false warning. Leave the warning promptly when the driver recovers.
    const facing=Math.max(Math.cos(c.heading-a.heading),Math.cos(c.heading-b.heading),
      Math.cos(c.heading-at.heading))
    const opposite=!tail&&!off&&facing<(this.wrongWay?-.26:-.62)
    this.facingAway=clamp(this.facingAway+dt*(opposite?1:-3),0,.38)
    if(this.facingAway>=.34)this.wrongWay=true
    if(this.facingAway<=.04||off||tail)this.wrongWay=false
    const plan=pacePlan(line,wet,rain,guide?c.spec:undefined)
    const note=tail||off||!guide?undefined:this.brakeGuide.update(line,plan,s,c.speed)
    const bend=tail||off?undefined:note?note.first??note.bend:plan.next(s,c.speed)
    const lead=clamp(7+c.speed*.92,12,44)
    const goal=tail?g.target:sample(line,s+lead)
    const relative=angle(Math.atan2(goal.x-c.x,c.z-goal.z)-c.heading)
    const upcoming=bend&&(bend.angle>.46||note?.brake||note?.held)&&bend.s<=g.roadEnd+5?bend:undefined
    const brake=!!upcoming&&!!note?.brake&&!!note.bend&&note.bend.s<=g.roadEnd+5
    const remaining=tail?distance(c,g.target):line[line.length-1].s-s+at.distance
    return {wrongWay:this.wrongWay,bend:upcoming,brake,relative,s,remaining}
  }
}
