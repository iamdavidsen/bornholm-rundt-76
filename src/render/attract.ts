import type {Director} from './camera'
import type {Car} from '../drive/physics'
import type {Controls} from '../input'
import type {PerspectiveCamera} from 'three/webgpu'
import type {VehicleSpec} from './vehicles'
import {ease,mix} from '../math'

type Parked={x:number,y:number,z:number,heading:number}
// Seconds per lens, with a dip over the last .41s of each. The opening
// view remains untouched until the player has been idle for 15 seconds.
const lengths=[15.45,8.5,8,7.8,9.3]
const total=lengths.reduce((a,b)=>a+b,0)
function reel(t:number,lens:PerspectiveCamera,car:Parked,v:VehicleSpec,motion:number){
  let local=t%total,i=0
  while(i<lengths.length-1&&local>=lengths[i])local-=lengths[i++]
  const duration=lengths[i]
  const d=Math.min(i||t>=total?local:1,duration-local)
  const opacity=ease((d-.04)/.37)
  if(!i)return opacity
  const phase=local/duration
  const p=.5+(ease(phase)*.75+.25*phase-.5)*Math.min(1,motion/.65)
  const aspect=innerWidth/innerHeight
  const tall=aspect<=1.09
  let x=0,y=0,z=0,eye=0,radius=0,height=0,scale=0,x0=.714,y0=.464
  if(i===1){
    // Headlamp, enamel grille and front tyre.
    const lamp=v.lamps.reduce((a,b)=>a[0]>b[0]?a:b)
    x=lamp[0]*mix(.972,.691,p)
    y=lamp[1]*.82+.108
    z=lamp[2]+.057
    eye=mix(-3.064,-2.431,p)
    height=Math.max(.381,lamp[1]+.045)+.31*p
    radius=mix(2.51,2.38,p)
    scale=mix(2.33,3.456,p)*(v.width/2.034)
    x0=.692
  }else if(i===2){
    // Move past the front rim, revealing the lighthouse across the harbour.
    const [wx,wy,wz]=v.wheels[0]
    x=wx-.174
    y=wy*1.11+.073
    z=wz+mix(.013,.19,p)
    eye=mix(1.485,1.184,p)
    height=wy+mix(.374,.076,p)
    radius=mix(2.84,3.18,p)
    scale=mix(2.97,3.373,p)*(v.radius/.332)
    x0=.771
  }else if(i===3){
    // Rising detail of rear lamps, deck, louvres and race number.
    x=v.width*mix(.074,.042,p)
    y=v.height*mix(.398,.514,p)
    z=v.length*mix(.467,.386,p)
    eye=mix(-.253,-.369,p)
    height=mix(.591,1.982,p)*(.15*v.height+.81)
    radius=mix(3.031,3.32,p)
    scale=mix(4.489,5.68,p)*(v.width/2.034)
    x0=.718
    y0=.472-.022*p
  }else{
    // Full rear three-quarter portrait.
    y=v.height*.43
    eye=mix(-.569,-1.02,p)
    height=mix(.784,1.778,p)
    radius=mix(6.99,6.18,p)
    scale=(v.length*.761+v.width*.619)*mix(2.094,2.26,p)
    x0=.748
  }
  // Orbit the detail rather than the vehicle origin. Scale is the visible
  // width in metres at the focus plane. Solve for vertical FOV as the
  // camera moves to give each shot a gentle push or pull.
  const theta=car.heading+eye
  const a=Math.sin(car.heading),b=Math.cos(car.heading)
  const targetX=car.x+b*x-a*z,targetZ=car.z+a*x+b*z
  let width=scale*Math.max(1,aspect/2.063)
  if(tall){
    // The title and controls move above and below the car on portrait
    // screens. Reserve the central band even for the pickup and dune car.
    const tablet=ease((aspect-.46)/.51)
    const extent=i===1?v.height*.76+.15:i===2?v.radius*2.89:i===3?v.height+.31*p:v.height+.266*p
    const vertical=extent*mix(2.788,3.746,tablet)
    width=Math.max(scale*.539,aspect*vertical)
    radius=Math.min(8.27,Math.max(radius,width/(aspect*1.878)))
    x0=.5
    y0=.498+.068*tablet+(i===2?-.016:i===3?.014:0)
  }
  const pitch=Math.atan2(height-y,radius)
  lens.position.set(targetX-radius*Math.sin(theta),car.y+height,targetZ+radius*Math.cos(theta))
  lens.rotation.set(-pitch,-theta,0,'YXZ')
  lens.near=.066
  lens.fov=Math.atan(width*Math.cos(pitch)/(2*radius*aspect))*360/Math.PI
  lens.setViewOffset(innerWidth,innerHeight,(.5-x0)*innerWidth,(.5-y0)*innerHeight,innerWidth,innerHeight)
  lens.updateMatrixWorld()
  return opacity
}

/** The parked hero stays in its original Svaneke pose throughout. Only the
 * view and opacity of the world canvas change. Menu controls are separate,
 * so neither the dip between shots nor an interrupted cut can block input. */
export class Attract {
  private idle=0
  private returning=-1
  private opacity=1
  constructor(private canvas:Pick<HTMLCanvasElement,'style'>,
    private preference:Pick<MediaQueryList,'matches'>=window.matchMedia('(prefers-reduced-motion: reduce)')){}

  private fade(value:number){
    if(value===this.opacity)return
    this.canvas.style.opacity=value===1?'':String(value)
    this.opacity=value
  }

  /** A screen change is immediate, including navigation during a dip. */
  reset(){
    this.returning=-1
    this.idle=0
    this.fade(1)
  }

  /** If the pointer moves without leaving home, ease back to the original
   * view. Subsequent motion must not keep restarting this transition. */
  wake(){
    if(this.returning>=0)return
    if(this.idle%total>=lengths[0])this.returning=0
    else this.idle=0
  }

  show(director:Director,car:Car,spec:VehicleSpec,time:number,dt:number,input:Controls,motion:number){
    if(!motion||this.preference.matches){
      this.reset()
      director.showroom(car,0,0,input)
      return
    }
    const step=Math.min(.09,Math.max(0,dt))
    if(input.stickX||input.stickY)this.wake()
    if(this.returning<0)this.idle+=step
    else if((this.returning+=step)>=.27){
      this.returning=-1
      this.idle=0
    }
    // A paused or hidden tab cannot skip forward into another shot.
    // The original camera owns the title's hold and the lens at every exit.
    if(this.idle%total<lengths[0])director.showroom(car,time,dt,input)
    let alpha=reel(this.idle,director.camera,car,spec,motion)
    if(this.returning>=0)alpha*=1-ease(this.returning/.228)
    this.fade(Math.min(alpha,this.opacity+step*4))
  }
}
