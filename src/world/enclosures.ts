import type {XZ} from '../math'
import type {Obstacles} from './obstacles'

interface Yard extends XZ {
  c:number;s:number;left:number;top:number;right:number;bottom:number
}

// An enclosed lawn is walkable and visible. It is not a valid place to
// deploy a ground patrol with no way out through a permanently shut gate.
const yards=new WeakMap<Obstacles,Yard[]>()

export function enclose(walls:Obstacles,p:XZ&{yaw:number},[left,top,right,bottom]:number[]){
  let list=yards.get(walls)
  if(!list)yards.set(walls,list=[])
  list.push({x:p.x,z:p.z,c:Math.cos(p.yaw),s:Math.sin(p.yaw),left,top,right,bottom})
}

export function enclosed(walls:Obstacles,x:number,z:number){
  const list=yards.get(walls)
  if(list)for(const p of list){
    const dx=x-p.x,dz=z-p.z
    const u=p.c*dx-p.s*dz,v=p.s*dx+p.c*dz
    if(u>p.left&&u<p.right&&v>p.top&&v<p.bottom)return true
  }
  return false
}
