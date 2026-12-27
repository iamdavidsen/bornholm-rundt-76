import type {Car} from '../drive/physics'
import type {VehicleSpec} from './vehicles'
import {clamp} from '../math'

type Ground= {height:(x:number,z:number)=>number}

/** Convert the solver's four probes on a horizontal rectangle to a rigid
 * model with a fixed wheelbase and track. Only call this on a render copy.
 * The dynamics integrate suspension along world Y. The visible hubs slide
 * along chassis Y and the tyre marks must agree with the resulting tread. */
export function seatWheels(car:Car,road:Ground,mounts:VehicleSpec['wheels']){
  // Suspension rest plane y = sin(pitch)*forward + sin(roll)*right.
  // Orthonormal YXZ axes with the same two grades. Using the raw angles
  // would over-rotate a model on steep, compound banks.
  const forward=Math.sin(car.pitch),right=Math.sin(car.roll)
  car.pitch=Math.atan(forward)
  const cp=Math.cos(car.pitch),sp=Math.sin(car.pitch)
  car.roll=Math.atan(right*cp)
  const cr=Math.cos(car.roll),sr=Math.sin(car.roll)
  const c=Math.cos(car.heading),s=Math.sin(car.heading)
  // Chassis up vector after steering-independent heading, pitch and bank.
  const nx=-sr*c-sp*cr*s,ny=cp*cr,nz=-sr*s+sp*cr*c
  for(let i=0;i<4;i++){
    const w=car.wheels[i],a=mounts[i]
    // Rest contact, below the hub by the rolling radius in chassis space.
    const rx=cr*a[0],rz=sp*sr*a[0]+cp*a[2]
    const x=car.x+c*rx-s*rz,y=car.y+cp*sr*a[0]-sp*a[2],z=car.z+s*rx+c*rz
    const down=-w.hanging-.029, up=w.bump+.015
    let stroke=clamp(w.offset*ny,down,up)
    if(w.grounded){
      // Resolve the small shift of the contact relative to a vertical probe.
      // One projection is exact on a plane parallel to the chassis. The
      // second handles changing crossfall at the edge of a bank.
      stroke=clamp((road.height(x,z)-y)*ny,down,up)
      if(Math.abs(stroke)*(1-ny)>.00004){
        const error=road.height(x+nx*stroke,z+nz*stroke)-(y+ny*stroke)
        stroke=clamp(stroke+error*ny,down,up)
      }
    }
    w.offset=stroke
    w.x=x+nx*stroke
    w.y=y+ny*stroke
    w.z=z+nz*stroke
  }
}
