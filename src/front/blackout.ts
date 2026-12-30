import type {Architecture,ArchitecturePlacement} from '../render/architecture'
import type {BattlePoint} from './battleTypes'
import {distSq} from '../math'
import {district} from './lines'

interface Home {address:number;threshold:number}
interface Street {
  homes:Home[];closed:number;attack:number;quiet:number;alarm:number
}

/** A raider passing through or a lost supply link won't cause a blackout. */
export function underFire(q:BattlePoint){
  if(q.contested)return q.human+q.alien>=3
  return q.owner==='alien'?q.human>=3:q.owner==='human'&&q.alien>=3
}
const fraction=(n:number)=>n-Math.floor(n)
const residence=/^(house[1-6]|bakery|inn|apotek|boghandel|radio|vaerksted|keramik|fisk|stadsgaard|vognport|altan|farm)$/

/** Civil defence is attached to addresses, independent of the visible
 * instance list. Only a change of state touches a house. After the last
 * shots, open the outskirts first and then the streets near the relay. */
export class Blackout{
  private streets:Street[]=[]
  private last=-1
  private points?:BattlePoint[]
  constructor(private buildings:Architecture,private placements:readonly ArchitecturePlacement[]){}
  private map(points:BattlePoint[]){
    this.points=points
    this.streets=points.map(()=>({homes:[],closed:0,attack:0,quiet:0,alarm:0}))
    this.placements.forEach((p,address)=>{
      if(p.passage||!residence.test(p.frontage??p.name))return
      const q=district(points,p),range=Math.sqrt(distSq(q,p))
      if(range>457)return
      const home=fraction(Math.sin(p.x*.317+p.z*.879)*17339)
      // Some doors stay open for shelter and aid, especially on the outskirts.
      if(home<.138+.39*(range/457)**2)return
      const block=fraction(Math.sin(Math.floor(p.x/56)*3.123+Math.floor(p.z/56)*2.107)*4176)
      const threshold=.063+range*.00113+block*.283+home*.132
      this.streets[q.id].homes.push({address,threshold})
    })
    for(const s of this.streets)s.homes.sort((a,b)=>a.threshold-b.threshold)
  }
  clear(){
    for(const s of this.streets){
      for(let i=0;i<s.closed;i++)this.buildings.shutter?.(s.homes[i].address,false)
    }
    this.last=-1;this.points=undefined;this.streets.length=0
  }
  update(points:BattlePoint[],time:number){
    if(!this.buildings.shutter)return
    if(points!==this.points||time<this.last){
      this.clear()
      this.map(points)
      this.last=time
    }
    const dt=time-this.last
    if(dt<.127)return
    this.last=time
    for(const q of points){
      const s=this.streets[q.id]
      if(underFire(q)){
        s.attack+=dt
        if(s.attack>2.6){
          s.quiet=time+7
          s.alarm=Math.min(1,s.alarm+Math.min(dt,s.attack-2.6)/12)
        }
      }else{
        s.attack=0
        if(time>s.quiet)s.alarm=Math.max(0,s.alarm-Math.min(dt,time-s.quiet)/21)
      }
      while(s.closed<s.homes.length&&s.homes[s.closed].threshold<=s.alarm)
        this.buildings.shutter(s.homes[s.closed++].address,true)
      while(s.closed&&s.homes[s.closed-1].threshold>s.alarm)
        this.buildings.shutter(s.homes[--s.closed].address,false)
    }
  }
}
