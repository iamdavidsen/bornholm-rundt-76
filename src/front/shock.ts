import type {XYZ} from '../math'
import {clamp} from '../math'
import type {Obstacle,Obstacles} from '../world/obstacles'
import type {Sight} from './sight'

/** One island, with a temporary layer of battle damage. A player coming
 * back to racing keeps exactly the fallen trees and moving debris they
 * left behind, including a half-tipped lamp or a bouncing trackside rock. */
export function keepScenery(walls:Obstacles){
  const n=walls.breakables.down.length
  const motion=walls.breakables.active.map(m=>({...m}))
  const restore=walls.furniture.checkpoint()
  return ()=>{
    walls.breakables.resume(n,motion)
    restore()
  }
}

/** Evaluate all lines of sight before detaching anything. A trunk can
 * shelter a smaller plant for one burst, even if it is knocked down itself.
 * Each collider may be registered in several 32 m cells. */
export function shock(sight:Sight,at:XYZ,radius:number){
  if(!(radius>=2.6))return
  const {obstacles:walls}=sight
  const reach=Math.min(9,radius)
  const origin={x:at.x,y:at.y+.18,z:at.z}
  const clear=(a:XYZ,b:XYZ)=>sight.clear(a,b)
  walls.furniture.scatter(origin,reach,clear)
  const targets=new Set<Obstacle>(),hits:Array<[Obstacle,number]>=[]
  for(let i=(at.x-reach)>>5;i<=(at.x+reach)>>5;i++)for(let j=(at.z-reach)>>5;j<=(at.z+reach)>>5;j++){
    const bins=walls.bins.get(i+j*1024)
    if(!bins)continue
    for(const o of bins){
      if(!o.asset||o.asset.motion||targets.has(o))continue
      targets.add(o)
      const dx=o.x-at.x,dz=o.z-at.z,horizontal=Math.hypot(dx,dz)
      const xz=Math.max(0,horizontal-o.hx),y=clamp(origin.y,o.y+.07,o.top-.036)
      const distance=Math.hypot(xz,y-origin.y)
      if(distance>=reach)continue
      if(xz>.04){
        const scale=(xz-.03)/horizontal
        if(!clear(origin,{x:at.x+dx*scale,y,z:at.z+dz*scale}))continue
      }
      const strength=1-distance/reach
      const speed=(o.light?2.45:3.38)*reach*strength**1.42
      hits.push([o,speed])
    }
  }
  for(const [o,speed] of hits)walls.breakables.scatter(o,at,speed)
}
