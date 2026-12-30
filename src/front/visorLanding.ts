import {angle,clamp,distSq,sat,TAU} from '../math'
import type {Campaign} from './gameplay'
import type {Touchdown} from './glide'
import {range} from './sides'
import {type Ink,cos,sin,atan2,hypot,min,max,top,warning} from './visorInk'

/** One shared landing point for the sight and the rotating map. Ease
 * between estimates, but never interpolate across a shoreline or a cut. */
export class Descent {
  private point?:Touchdown
  private rim={x:0,y:0,z:0}
  clear(){this.point=undefined}
  update(c:Campaign,dt:number){
    const q=c.landing,p=this.point
    if(!q||!c.p.glide){this.clear();return}
    if(!p){this.point={...q};return}
    if(dt<=0||dt>.15||q.water!==p.water||q.seconds<.72||distSq(q,p)>72**2){
      Object.assign(p,q)
      return
    }
    const a=1-Math.exp(-27*dt)
    p.x+=a*(q.x-p.x);p.y+=a*(q.y-p.y);p.z+=a*(q.z-p.z)
    p.seconds=q.seconds
  }
  /** Hollow brackets leave the pilot, objective letter and contacts
   * visible when they converge. The rim arrow means "beyond map". */
  radar(i:Ink,c:Campaign,radius:number,span:number){
    const q=this.point
    if(!q)return
    const {g}=i
    const tint=q.water?warning:i.team
    const dx=q.x-c.p.x,dz=q.z-c.p.z
    const a=angle(atan2(dx,-dz)-i.lens.heading)
    const length=hypot(dx,dz)*radius/span
    const d=min(radius-7,length),end=length>=radius-7
    g.save()
    g.rotate(a)
    if(d>22){
      g.setLineDash([3.5,3])
      g.beginPath();g.moveTo(0,-11);g.lineTo(0,8-d)
      i.path(tint,1.9,true)
      g.setLineDash([])
    }
    g.translate(0,-d)
    if(end){
      g.beginPath()
      g.moveTo(-5.1,-3.3);g.lineTo(0,-8);g.lineTo(5.1,-3.3)
      i.path(tint,2.1,true)
    }
    const r=d<8?12:d<18?8.7:7.7
    for(let k=0;k<4;k++){
      const turn=k*TAU*.25
      i.ring(0,0,r,tint,2,turn+.23,turn+1.34,true)
    }
    g.restore()
  }
  /** Conformal broken circle on the horizontal plane of the projected
   * impact. Its pixel size stays useful until the canopy levels off. */
  ground(i:Ink){
    const q=this.point
    if(!q||!i.project(q,.12))return
    const {x,y,g,w,h}=i
    if(x<33||x>w-33||y<h*.188||y>h*.895)return
    const tint=q.water?warning:i.team
    const eye=i.lens.camera.position
    const d=range(eye,q)
    const r=clamp(d*(i.mobile?19:27)/i.focal,.22,10)
    const half=TAU*.25
    g.save()
    g.globalAlpha=sat((d-2)*.41)
    g.beginPath()
    for(let k=0;k<4;k++){
      for(let n=0;n<=6;n++){
        const a=half*(k+.088+n*.137)
        this.rim.x=q.x+sin(a)*r;this.rim.y=q.y+.12;this.rim.z=q.z+cos(a)*r
        i.project(this.rim)
        if(n)g.lineTo(i.x,i.y);else g.moveTo(i.x,i.y)
      }
    }
    i.path(tint,max(2,i.thin*1.89),true)
    if(hypot(x-i.ax,y-i.ay)>47){
      // A low canopy glyph points straight down to the centre, with
      // paired wave crests replacing it for a projected splashdown.
      if(q.water){
        g.beginPath()
        for(const py of [y-4,y+2]){
          g.moveTo(x-10,py)
          for(const k of [-10,0])g.bezierCurveTo(x+k+3,py-5,x+k+7,py+5,x+k+10,py)
        }
        i.path(tint,2.2,true)
      }else{
        const y0=y-9
        g.beginPath();g.arc(x,y0,7.5,top*2,0)
        g.lineTo(x-7.5,y0);g.closePath()
        g.moveTo(x-7.5,y0);g.lineTo(x,y);g.lineTo(x+7.5,y0)
        g.moveTo(x,y);g.lineTo(x,y0)
        i.path(tint,1.86,true)
        i.dot(x,y,2.4,tint,true)
      }
    }
    g.restore()
  }
}
