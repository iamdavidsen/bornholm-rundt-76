import type {Shot} from '../race/airspace'
import {angle} from '../math'
import type {View} from './panels'
import type {Campaign} from './gameplay'
import {flying,range} from './sides'
import {type Ink,countdown,min,max,paper,gold,ink,sin,warning,white,shadow} from './visorInk'
import './visor.css'

/** The cue points to the nearest live round in the same engagement as
 * the player. A CPU decoy or recycled projectile must not redirect it. */
function inbound({air}:View['c']){
  const aircraft=air.pilot
  if(!aircraft||!air.danger)return
  let nearest:Shot|undefined,best=Infinity
  for(const s of air.shots){
    if(!s.live||s.target!==aircraft||s.epoch!==aircraft.epoch||!(s.guided||s.kind==='pulse'))continue
    const d=range(aircraft,s)
    if(d<best){best=d;nearest=s}
  }
  return nearest
}

function receiver(i:Ink,x:number,y:number,r:number,bearing?:number){
  const g=i.g
  g.save();g.translate(x,y)
  i.dot(0,0,r,ink)
  if(bearing==null){
    i.box(-r*.102,-r*.64,r*.204,r*.82,paper)
    i.dot(0,r*.483,r*.129,paper)
  }else{
    i.ring(0,0,r*.82,'#d7efff84',1.31)
    i.dot(0,0,r*.129,paper)
    g.rotate(bearing)
    g.beginPath()
    g.moveTo(0,-r*1.12);g.lineTo(-r*.396,-r*.37);g.lineTo(r*.396,-r*.37)
    g.closePath()
    g.fillStyle=gold;g.fill()
  }
  g.restore()
}

/** Keep the gun lock readout outside the incoming warning. Short
 * screens put the edge of the lock cone inside this row, so dock it
 * to the right while tracking and keep the lead pip unobstructed. */
export function warningBounds(i:Ink,c:Campaign){
  const {h,w,mobile}=i
  const short=h<569
  const y=short?max(139,h*.286):mobile?max(160,h*.227):h*.217
  const bw=min(w*.724,short?258:mobile?212:263),bh=short?35:mobile?56:69
  const dock=i.short&&w>694&&c.ball.tracker.progress>0
  const cx=dock?min(w-bw*.5-39,w*.799):i.cx
  return {cx,y,bw,bh}
}

/** One urgent instruction. The release key and "Decoy" touch button
 * use the same accent. Once spent, give the pilot the next useful action. */
function alarm(i:Ink,v:View,shot?:Shot){
  const {c}=v,{p,air}=c,{g,h,mobile,touch}=i
  const ready=air.flare<=0
  const short=h<569
  const tint=ready?warning:gold
  const pulse=(.5+.5*sin(c.time*10.53))*v.prefs.motion
  const label=air.pullUp?'PULL UP':short?'INCOMING':
    shot?.kind==='pulse'?'INCOMING PULSE':shot?'MISSILE INBOUND':'INCOMING'
  const action=ready?touch?'TAP DECOY':short?'DECOY':'DEPLOY DECOY':
    (short?'EVADE  ':'EVADE   /   DECOY  ')+countdown(air.flare)
  const key=ready?i.key('Q','RB'):''
  const {cx,y,bw,bh}=warningBounds(i,c)
  const left=cx-bw*.5,cy=y-bh*.5,r=short?12.4:mobile?15.6:20.8
  const mid=left+r*2.7
  const available=bw-2.7*r-10
  const heading=shot?angle(Math.atan2(shot.x-p.x,p.z-shot.z)-i.lens.heading):undefined
  g.save()
  i.box(left-1.6,cy-1.6,bw+3.2,bh+3.2,shadow,3.8)
  i.box(left,cy,bw,bh,ready?'#441811f5':'#221b11ef',3.8)
  i.box(left,cy,r*2.68,bh,tint,3.8)
  i.box(left,cy+bh-2.7,bw-3.8,2.7,tint)
  receiver(i,left+r*1.34,y,r,heading)
  const split=short?available*.431:0
  const sub=short?y:y-bh*.245
  i.text(label,mid+(short?split:available)*.5+3,sub,short?12.9:mobile?13:15.5,
    tint,800,'center',false,(short?split:available)-6)
  const py=short?y:y+bh*.183
  const size=short?14:mobile?14.8:19.1
  const kw=key?max(size*1.52,i.width(key,size,800)+12):0
  const group=available-split-6
  const tw=min(group-kw-8,i.width(action,size,800))
  const x=mid+split+(available-split-kw-tw)*.5-2
  if(key){
    i.box(x,py-size*.781,kw,size*1.562,tint,1.3)
    i.text(key,x+kw*.5,py,size,ink,800)
  }
  i.text(action,x+kw+(kw?8:4),py,size,white,800,'left',false,tw)
  // Small inward chevrons move without flashing the scene or the text.
  for(const side of [-1,1]){
    const x=cx+side*(bw*.5+10+(1-pulse)*5)
    for(let n=0;n<2;n++){
      const u=x+side*n*9
      g.globalAlpha=n?.48+.33*pulse:1
      g.beginPath();g.moveTo(u+side*7,y-r*.72);g.lineTo(u,y);g.lineTo(u+side*7,y+r*.72)
      i.path(tint,3.15,true)
    }
  }
  g.restore()
}

export class PilotAlerts {
  private flare=NaN
  private released=-100
  private button=''
  private set(i:Ink,state:string){
    if(state===this.button)return
    this.button=state
    if(state)i.canvas.dataset.decoy=state
    else delete i.canvas.dataset.decoy
  }
  clear(i:Ink){
    this.flare=NaN;this.released=-100;this.set(i,'')
  }
  draw(i:Ink,v:View){
    const c=v.c,{air}=c
    if(!flying(c.p.ride)){this.clear(i);return false}
    if(air.flare>this.flare+.2)this.released=c.time
    this.flare=air.flare
    const shot=inbound(c)
    const recent=c.time-this.released
    // Sortie holds the warning for 150 ms. A successful decoy invalidates
    // the incoming projectiles immediately, so acknowledge it on this frame.
    const threat=air.danger>0&&(!!shot||recent>.17)
    this.set(i,i.touch?air.flare?'spent':threat?'hot':'':'')
    if(threat){
      alarm(i,v,shot)
      return true
    }
    if(recent<.81&&!air.pullUp){
      i.prompt('Decoy released',i.cx,max(138,i.h*.218),i.w*.55,i.mobile?14:17,'',i.team)
      return true
    }
    return false
  }
}
