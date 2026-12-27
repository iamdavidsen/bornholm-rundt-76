import type { Car } from '../drive/physics'
import { handlingModes } from '../profile'
import { clamp, damp, sat, TAU } from '../math'

const ink='#071723ed', paper='#fff8e6', gold='#ffc34e', soft='#b7c9cf'
const aqua='#62ece2', hot='#ff6246', line='#edf7ff3a'
const deg=180/Math.PI

/** Live measurements, sampled independently of the speedometer. The front
 * axle is at the top. Wheel fill is load relative to rest, colour is scrub. */
export class Dynamics {
  readonly canvas=document.createElement('canvas')
  private ctx=this.canvas.getContext('2d')!
  private axle=[0,0,0,0]
  private tail=new Float32Array(40)
  private cursor=0
  private count=0
  private timer=0
  private last?:Car
  private gx=0
  private gy=0
  constructor(){
    const node=this.canvas
    node.width=480;node.height=432
    node.hidden=true
    node.id='dynamics'
    node.setAttribute('aria-label','Handling mode, load per tyre, body slip, G meter, throttle and brake')
    this.ctx.scale(2,2)
  }
  toggle(){
    this.canvas.hidden=!this.canvas.hidden
    this.last=undefined
  }
  private label(x:number,y:number,text:string,size:number,color=paper,align:CanvasTextAlign='left',bold=false){
    const c=this.ctx
    c.fillStyle=color
    c.textAlign=align
    c.font=`${bold?'italic 900':'750'} ${size}px Montserrat, sans-serif`
    c.fillText(text,x,y)
  }
  private line(x:number,y:number,u:number,v:number,tint=line,weight=1){
    const c=this.ctx
    c.lineWidth=weight;c.strokeStyle=tint
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
  }
  update(car:Car,handling:number,dt:number){
    if(this.canvas.hidden)return
    if(car!==this.last){
      this.last=car;this.timer=.05
      this.count=this.cursor=this.gx=this.gy=0
      this.axle=car.wheels.map(w=>w.load)
    }
    const c=this.ctx
    for(let i=0;i<4;i++)this.axle[i]=damp(this.axle[i],car.wheels[i].load,30,dt)
    this.gx=damp(this.gx,car.lateral/9.81,21,dt)
    this.gy=damp(this.gy,car.longitudinal/9.81,21,dt)
    if((this.timer+=dt)<1/31)return
    this.timer=0
    c.clearRect(0,0,240,216)
    c.fillStyle=ink;c.beginPath();c.roundRect(0,0,240,216,6);c.fill()
    this.label(14,22,'TELEMETRY',12,paper,'left',true)
    this.label(225,22,handlingModes[handling].name.toUpperCase(),11,gold,'right')
    this.line(14,33,226,33);this.line(119,44,119,164)
    this.label(61,52,'TYRE LOAD',10,soft,'center')
    this.label(176,52,Math.hypot(this.gx,this.gy).toFixed(2)+' G',11,paper,'center')
    this.line(61,72,61,132,soft,2)
    for(const z of [77,129])this.line(38,z,85,z,soft,2)
    const total=this.axle.reduce((s,n)=>s+n,0)
    for(let i=0;i<4;i++){
      const w=car.wheels[i],load=this.axle[i]
      const x=i%2===0?36:86,y=i<2?77:129
      c.save()
      c.translate(x,y);c.rotate(w.steer)
      c.beginPath();c.roundRect(-8,-15,16,30,3);c.clip()
      c.fillStyle='#445766';c.fillRect(-8,-15,16,30)
      const tint=!w.grounded?soft:w.slip>.49?hot:w.slip>.17?gold:aqua
      const h=30*sat(load/(2*w.rest))
      c.fillStyle=tint;c.fillRect(-8,15-h,16,h)
      this.line(-9,0,9,0,'#fffada99')
      c.restore()
      const val=w.grounded?Math.round(100*load/Math.max(1,total))+'%':'AIR'
      this.label(x,y+27,val,11,tint,'center')
    }
    const x=175,y=97
    for(const r of [16,32]){
      c.strokeStyle=line;c.lineWidth=1;c.beginPath();c.arc(x,y,r,0,TAU);c.stroke()
    }
    this.line(x-37,y,x+37,y);this.line(x,y-37,x,y+37)
    const gain=32/Math.max(1,Math.hypot(this.gx,this.gy)/1.16)
    this.tail[2*this.cursor]=x+this.gx*gain
    this.tail[2*this.cursor+1]=y-this.gy*gain
    this.count=Math.min(this.count+1,20)
    for(let i=this.count-1;i>=0;i--){
      const k=2*((this.cursor-i+20)%20)
      c.fillStyle=i?gold:paper;c.globalAlpha=1-i/20
      c.beginPath();c.arc(this.tail[k],this.tail[k+1],i?2.2:3.7,0,TAU);c.fill()
    }
    this.cursor=(this.cursor+1)%20
    const slip=car.speed>2?car.slip*deg:0
    this.label(x,156,'SLIP  '+Math.abs(slip).toFixed(1)+'°',12,Math.abs(slip)>8?gold:paper,'center')
    this.line(14,170,226,170)
    for(const brake of [false,true]){
      const x=brake?129:14
      const fraction=brake?Math.max(car.brake,car.handbrake):car.throttle
      this.label(x,189,brake?'BRAKE':'GAS',10,soft)
      this.label(x+96,189,Math.round(100*clamp(fraction,0,1))+'%',11,paper,'right')
      c.fillStyle=line;c.fillRect(x,196,96,6)
      c.fillStyle=brake?hot:aqua;c.fillRect(x,196,96*sat(fraction),6)
    }
  }
}
