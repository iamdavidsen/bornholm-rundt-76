import type {XYZ} from '../math'
import type {BattleEvent,BattlePlayer,BattleView} from './battleTypes'
import {alive,mid} from './armature'

interface Hit {
  source:number
  epoch:number
  damage:number
  time:number
}
function attacker(war:BattleView,id:number){
  return id>=10000?war.extra.find(a=>a.id===id):war.units[id]
}

/** Keep only the last four seconds of incoming damage. The public event
 * ring also contains shots from every other battle on the island and
 * can cycle through the whole exchange before the player goes down. */
export class LastShot {
  private hits:Hit[]=[]
  private source=-2
  private epoch=-1
  range=0
  attackers=0
  damage=0
  hitsTaken=0
  heavy=false
  clear(){
    this.hits.length=0
    this.source=-2;this.epoch=-1
    this.range=this.attackers=this.hitsTaken=this.damage=0
    this.heavy=false
  }
  hit(war:BattleView,e:BattleEvent){
    const from=attacker(war,e.source)
    while(this.hits.length&&e.time-this.hits[0].time>4)this.hits.shift()
    if(from)this.hits.push({source:e.source,epoch:from.epoch??0,time:e.time,damage:e.damage})
  }
  finish(war:BattleView,p:BattlePlayer,e:BattleEvent){
    const a=attacker(war,e.source)
    if(!a||a.side===p.side)return
    this.source=e.source;this.epoch=a.epoch??0
    const y='kind' in a?mid(a):a.y
    this.heavy=!('kind' in a)||a.vehicle
    this.range=Math.max(1,Math.round(Math.hypot(a.x-p.x,y-mid(p),a.z-p.z)))
    const shooters=new Set<number>()
    for(const h of this.hits){
      if(e.time-h.time>4)continue
      shooters.add(h.source)
      if(h.source===this.source&&h.epoch===this.epoch){
        this.damage+=h.damage
        this.hitsTaken++
      }
    }
    this.attackers=shooters.size
    this.damage=Math.round(this.damage)
  }
  /** An ejected pilot, dead soldier or a new occupant of a recycled slot
   * cannot inherit the highlight. Always recheck the actual line of sight. */
  locate(war:BattleView,out:XYZ){
    const a=attacker(war,this.source)
    if(!a||(a.epoch??0)!==this.epoch)return false
    if('kind' in a){
      if(!alive(a)||a.state==='parked')return false
      out.y=mid(a)
    }else{
      if(!(a.radius>0))return false
      out.y=a.y
    }
    out.x=a.x;out.z=a.z
    return true
  }
  clearView(war:BattleView,eye:XYZ,at:XYZ){
    const hit=war.trace(eye,at)
    return !hit||hit.target===this.source
  }
}
