import type {XYZ} from '../math'
import type {SkyFrame} from '../world/conditions'
import type {BattleView} from './battleTypes'
import {clamp,ease} from '../math'
import {border} from './lines'

/** Project the light scattered over the front onto the underside of the
 * clouds. A constant term and two horizontal harmonics approximate the
 * overlapping lobes, avoiding a light list per pixel. The observer may
 * turn freely. A nearby burst is handled separately by the explosion. */
export class Afterglow {
  x=0;z=0;all=0
  local=0
  private previous:BattleView|undefined
  private px=0;private pz=0;private at=-100
  private last=0
  private blasts=new Float32Array(13)
  private near=0
  private ax=0;private az=0;private ambient=0

  update(war:BattleView,eye:XYZ,sky:SkyFrame){
    const time=war.time
    const cut=this.previous!==war||time<this.at||time-this.at>2||(this.px-eye.x)**2+(this.pz-eye.z)**2>155**2
    if(!cut&&this.at+.065>time)return
    if(cut){
      this.blasts.fill(0);this.previous=war;this.last=0
    }
    const dt=cut?0:time-this.at
    this.px=eye.x;this.pz=eye.z;this.at=time
    for(let i=0;i<this.blasts.length;i++)this.blasts[i]*=Math.exp(-dt*.44)
    const events=war.events
    for(let i=events.length-1;i>=0&&events[i].id>this.last;i--){
      const e=events[i]
      if(e.kind!=='explosion'||time-e.time>2.4)continue
      let nearest=-1,best=550**2
      for(const q of war.points){
        const d=(q.x-e.x)**2+(q.z-e.z)**2
        if(d<best){nearest=q.id;best=d}
      }
      if(nearest>=0)this.blasts[nearest]=Math.min(1,this.blasts[nearest]+.16+e.size*.029)
    }
    this.last=events.at(-1)?.id??this.last
    let x=0,z=0,all=0,near=0
    for(const q of war.points){
      const vx=q.x-eye.x,vz=q.z-eye.z
      const d=Math.hypot(vx,vz)
      const recent=q.changedAt?ease(1-(time-q.changedAt)/104):0
      const fire=(q.contested?.84:0)+(border(q)?.48:.023)+recent*.51+this.blasts[q.id]*.87
      const distanceWeight=ease(d/330)/(1+(d/2360)**2)
      const strength=distanceWeight*fire
      x+=vx/Math.max(1,d)*strength
      z+=vz/Math.max(1,d)*strength
      all+=strength
      near+=Math.min(fire,1.58)*ease(1-d/1130)
    }
    // Envelope the distant glow over seconds. No frame-by-frame strobe
    // when an objective becomes contested or a column empties a magazine.
    const blend=cut?1:1-Math.exp(-dt*.56)
    this.ax+=(x-this.ax)*blend
    this.az+=(z-this.az)*blend
    this.ambient+=(all-this.ambient)*blend
    this.near+=(near-this.near)*blend
    const fire=(.037+sky.night*.049)*(1-.58*sky.rain)/(1+.42*this.ambient)
    this.x=this.ax*fire;this.z=this.az*fire;this.all=this.ambient*fire
    this.local=clamp(.24+this.near*.54,.24,1)*(1-.55*sky.rain-.23*sky.mist)
  }
}
