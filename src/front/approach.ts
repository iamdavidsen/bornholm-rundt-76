import type {Campaign} from './gameplay'
import {angle,clamp,sat,TAU} from '../math'
import {distance} from './insignia'
import {approachSpeed} from './recovery'
import {flying} from './sides'
import {type Ink,cos,sin,atan2,round,min,max,abs,paper,ink,pane,warning,gold} from './visorInk'

const locations={deck:'CARRIER',ronne:'RØNNE',ground:'HOVER',portal:'GATEWAY'}
const runway=(h:number)=>String(round((h/TAU+1)*360)%360).padStart(3,'0')+'°'
const point={x:0,y:0,z:0}

/** A gate in world space marks the entry to the glideslope, with
 * progressively closer rungs painted along the runway heading. No
 * projected line runs across the frame when the mark is behind us. */
function corridor(i:Ink,c:Campaign,accent:string){
  const {p,air}=c,r=air.recovery,t=r.touchdown
  const {g,cx,h,w}=i
  const armed=r.phase==='armed'
  if(r.site==='portal'||r.distance<8)return
  const s=sin(r.heading),a=cos(r.heading)
  g.save()
  g.beginPath();g.rect(w*.1,h*.14,w*.8,h*.59);g.clip()
  for(let n=0;n<8;n++){
    const metres=n*45
    point.x=t.x-metres*s;point.z=t.z+metres*a
    point.y=t.y+1.94+metres*.143
    if(!i.project(point))continue
    const d=Math.hypot(point.x-p.x,point.y-p.y,point.z-p.z)
    if(d<32||d>2700)continue
    const width=clamp(16*i.focal/d,3,68)
    g.globalAlpha=(n===0?.89:.54)*sat((d-32)/64)
    g.beginPath()
    for(const dir of [-1,1]){
      g.moveTo(i.x+dir*width,i.y-width*.36)
      g.lineTo(i.x+dir*width,i.y+width*.2)
      g.lineTo(i.x+dir*width*.58,i.y+width*.2)
    }
    i.path(accent,max(i.thin,1.52),true)
  }
  g.restore()
  if(!armed||r.distance<21)return
  const inside=i.project(r)&&i.x>w*.17&&i.x<w*.83&&i.y>h*.17&&i.y<h*.71
  const turn=angle(atan2(r.x-p.x,p.z-r.z)-p.heading)
  const x=inside?i.x:cx+Math.sign(turn)*w*(i.touch?.219:.307)
  const y=inside?i.y:i.cy*.967
  const width=inside?clamp(22*i.focal/(r.distance+8),14,i.mobile?36:54):12
  const height=width*.65
  g.save()
  g.translate(x,y)
  g.beginPath()
  if(inside){
    for(const left of [-1,1])for(const down of [-1,1]){
      g.moveTo(left*width,down*height*.42)
      g.lineTo(left*width,down*height)
      g.lineTo(left*width*.57,down*height)
    }
  }else{
    const dir=turn>=0?1:-1
    for(const j of [0,10]){
      g.moveTo(-j*dir,-9)
      g.lineTo((9-j)*dir,0)
      g.lineTo(-j*dir,9)
    }
  }
  i.path(accent,2.52,true)
  const target=r.aligning?r.site==='deck'?'DECK':'STRIP':'ENTRY'
  const label=target+(inside?'':turn<0?' LEFT':' RIGHT')+'   '+distance(r.distance)
  i.text(label,0,-height-17,i.mobile?11.8:13.6,paper,800,'center',true)
  g.restore()
}

/** Replaces the tutorial tips while landing. Throttle is the same
 * input that relaunches, so show the pilot when the crew is finished. */
export function recovery(i:Ink,c:Campaign,units:'km/h'|'mph'){
  const {air,p}=c,r=air.recovery,phase=r.phase
  if(!flying(p.ride)||phase==='flight'||air.rolling)return false
  const {cx,w,h,touch,short,mobile}=i
  const armed=phase==='armed',vertical=phase==='hover'||phase==='descent'
  const ready=phase==='ready',service=phase==='service'
  const bad=armed&&r.hint!=='Fly to approach'||vertical&&r.hint!=='Hover'&&r.hint!=='Descending'
  const tone=bad?gold:i.team
  if(armed||phase==='final')corridor(i,c,tone)
  const compact=short||touch||w<840
  const width=min(w*(touch?.43:mobile?.52:.43),compact?330:448)
  const size=compact?12:14.5,high=compact?45:59
  const x=cx-.5*width,y=h-(compact?max(25,h*.11):h*.06)-high*.5
  const button=(pc:string,pad:string,swipe:string)=>touch?swipe:i.key(pc,pad)
  let right='',note=r.hint
  if(armed||phase==='final'){
    if(r.site!=='portal')right=runway(r.heading)+'   /   '+distance(r.distance)
    const abort=button('G','LB',r.site==='portal'?'Hover':'Land')
    const limit=approachSpeed(units)
    if(armed&&r.hint==='Fly to approach')note=r.aligning?'Turn onto final':'Approach below '+limit
    if(armed&&r.hint==='Reduce thrust')note='Slow to '+limit
    if(armed&&r.hint==='Above glide')note='Descend '+distance(abs(r.slope))
    if(armed&&r.hint==='Below glide')note='Climb '+distance(abs(r.slope))
    if(width>271)note+='   ·   '+abort+' cancel'
  }else if(vertical){
    right=round(r.altitude)+' m   /   '+round(Math.abs(p.vy))+' m/s'
    if(!bad)note=(phase==='hover'?button('S','L ↓','Drag back')+' descend':'Descending')+
      (width>251?'   ·   '+button('W','L ↑','Forward')+' resume':'')
  }else if(ready){
    right='READY'
    note=button('W','L ↑','Forward')+' launch'
    if(r.grounded)note+='   ·   '+button('E','Y','Exit')+(touch?'':' exit')
  }else if(service)right=round(100*r.progress)+'%'
  const title=locations[r.site]
  i.box(x,y-high*.5,width,high,pane,4)
  i.text(title,x+13,y-size*.77,size-1,tone,800,'left',false,width*.38)
  i.text(right,x+width-13,y-size*.77,size-1,paper,800,'right',false,width*.55)
  i.text(note,cx,y+size*.7,size,paper,700,'center',false,width-20)
  if(service||ready)i.box(x-4,y+high*.5-2.7,width*r.progress,2.7,i.team)
  else if(armed||phase==='final'&&r.site!=='portal'){
    const midpoint=cx,at=y+high*.5
    i.box(x-4,at-2,width,2,ink)
    i.box(midpoint-width*.072,at-2,width*.144,2,i.team)
    i.dot(midpoint+clamp(r.cross/160,-.47,.47)*width,at-1,3.8,Math.abs(r.cross)>74?warning:paper,true)
  }
  return true
}
