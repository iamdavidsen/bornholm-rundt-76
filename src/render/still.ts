import type {Node} from 'three/webgpu'
import {Fn,positionPrevious} from 'three/tsl'

/** These instancing buffers are resorted around the current camera. The
 * preceding occupant of a slot is unrelated to the thing in it now.
 * Reproject scenery from its actual location, retaining camera movement. */
export function worldLocked(point:Node<'vec3'>){
  return Fn(()=>{
    const p=point.toVar()
    positionPrevious.assign(p)
    return p
  })()
}
