import type {Island} from './terrain'
import type {Obstacles} from './obstacles'
import type {Towns} from './towns'
import {makeParking} from './parking'

// Sited on the recessed aprons, in the same frame as the shops and
// pavement. Leave the road and the delivery lanes between buildings clear.
export const fountains=[
  {name:'Store Torv',x:817.68,z:5703.21,yaw:.176,radius:2.79,round:true},
  {name:'Nexø Torv',x:7598.84,z:6779.03,yaw:-.082,radius:2.33,round:false},
] as const

/** Factory service vans and flatbeds still in use at the fishing quays. */
type Delivery=['varevogn'|'lastvogn',number,number,number,number,number]
export const deliveries:Delivery[]=[
  ['varevogn',766.01,5706.57,-.042,.987,0xf5c584],
  ['lastvogn',7578.86,6778.14,-1.647,.96,0xe6e8df],
]

export function makeMarkets(island:Island,towns:Towns,solid:Obstacles){
  makeParking(island,solid)
  for(const p of fountains){
    const {x,z,radius,round}=p,y=island.height(x,z)
    solid.add('wall',x,y-.45,z,2*radius,0,0,1.43)
    solid.add('wall',x,y,z,round?.83:1.04,0,0,round?1.8:2.07)
    island.occlude(x,z,radius*1.52,.83)
  }
  for(const [name,x,z,yaw,scale,tint] of deliveries){
    const y=island.height(x,z)
    const length=name==='varevogn'?4.8:5.54
    towns.placements.push({name,x,y,z,yaw,scale,tint})
    solid.add('wall',x,y-.23,z,1.93*scale,length*scale,yaw,2.38*scale)
    island.occlude(x,z,3.8,.57)
  }
}
