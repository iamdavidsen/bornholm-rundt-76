import * as T from 'three/webgpu'
import {dockPoint,type Harbours} from '../world/harbours'
import {airfield as field} from '../world/airfield'
import {beacon} from '../world/north'
import {ease} from '../math'

export type Lantern={matrix:T.Matrix4,cool:boolean}
export const sodium=new T.Color(1,.442,.137)
export const mercury=new T.Color(.12,.406,1)
const ivory=new T.Color(1,.84,.57),red=new T.Color(1,.013,.003),green=new T.Color(.009,1,.284)
const white=new T.Color(.72,.867,1)
export interface Signal{
  at:T.Vector3
  type:'tower'|'pier'|'runway'|'mast'
  tint:T.Color
  radius:number
  period:number
  phase:number
  reach:number
}
/** Anchor to the actual model pivots. These are game rhythms, deliberately
 * distinct when viewed from the course, not nautical navigation data. */
export function navigationLights(ports:Harbours){
  const lights:Signal[]=[]
  const {island,towns,shore}=ports
  function bulb(x:number,y:number,z:number,type:Signal['type'],tint:T.Color,
    radius:number,period:number,reach:number){
    lights.push({at:new T.Vector3(x,y,z),type,tint,radius,period,phase:x*.038+z*.0103,reach})
  }
  for(const p of towns.placements){
    const h=p.name==='lighthouse'?16.54:p.name==='dueodde'?42.28:p.name==='bagfyr'?10.25:0
    if(!h)continue
    const scale=p.scale??1
    bulb(p.x,p.y+h*scale,p.z,'tower',ivory,scale*(h>14?2.16:1.04),h>30?6:h>14?8:0,910)
  }
  bulb(beacon.x,beacon.y+17.18,beacon.z,'tower',white,2.38,9,905)
  for(const p of shore)for(const d of p.works)if(d.mark){
    const q=dockPoint(d,d.length-d.width*.55)
    bulb(q.x,d.y+5.23,q.z,'pier',d.mark==='green'?green:red,.586,p.name==='Nexø Havn'?0:d.mark==='green'?3.74:2.86,488)
  }
  function apron(u:number,v:number,h:number,type:Signal['type'],tint:T.Color,radius:number,period=0){
    const q=field.pos(u,v)
    bulb(q.x,island.height(q.x,q.z)+h,q.z,type,tint,radius,period,type==='mast'?640:302)
  }
  const tower=field.equipment.find(p=>p.kind==='tower')!
  apron(tower.u,tower.v,23.89,'mast',red,.244,2.18)
  for(const dir of [-1,1])apron(tower.u+dir*3.2,tower.v+dir*3.2,21.21,'mast',red,.147)
  for(const [u,v] of field.socks)apron(u,v,7.99,'mast',red,.119)
  for(const [u,v] of field.edgeLights)apron(u,v,.269,'runway',white,.119)
  return lights
}

/** Two real, bounded sources for paint, buildings, foliage and the road.
 * Every more distant post has its own lens and low cost ground light. When
 * the third-closest lamp catches a slot, fade both into the ground solution
 * before exchanging them, so nothing snaps when driving between streets. */
export class StreetSpill{
  private readonly spots:T.PointLight[]=[]
  constructor(scene:T.Scene,enable:boolean){
    if(!enable||new URLSearchParams(location.search).has('nospill'))return
    for(let i=0;i<2;i++){
      const light=new T.PointLight(0xffcc88,0,18,2)
      light.name='Street illumination '+(i+1)
      this.spots.push(light)
      scene.add(light)
    }
  }
  /** Free between lamp posts. Can be borrowed for a single photograph. */
  get unused(){return this.spots.find(light=>light.intensity===0)}
  update(eye:T.Vector3,posts:Lantern[],night:number){
    if(!this.spots.length)return
    for(const light of this.spots)light.intensity=0
    if(night<.001)return
    let a=-1,b=-1,d1=1296,d2=d1,d3=d1
    for(let i=0;i<posts.length;i++){
      const m=posts[i].matrix.elements
      if(m[5]<.98)continue
      const d=(m[12]-eye.x)**2+(m[14]-eye.z)**2+(m[13]+4-eye.y)**2
      if(d<d1){d3=d2;d2=d1;d1=d;b=a;a=i}
      else if(d<d2){d3=d2;d2=d;b=i}
      else if(d<d3)d3=d
    }
    for(let slot=0;slot<2;slot++){
      const i=slot?b:a
      if(i<0)continue
      const post=posts[i],m=post.matrix.elements,light=this.spots[slot]
      const dist=Math.sqrt(slot?d2:d1),gain=ease((36-dist)/14)*ease((Math.sqrt(d3)-dist)/4)
      light.position.set(m[12]+m[4]*4.19,m[13]+m[5]*4.19,m[14]+m[6]*4.19)
      light.color.copy(post.cool?mercury:sodium)
      light.intensity=(post.cool?77:49)*night*gain
    }
  }
}
