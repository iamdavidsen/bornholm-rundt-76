import {angle,clamp,sat,distSq,TAU,type XYZ} from '../math'
import type {BattlePoint} from './battleTypes'
import type {View} from './panels'
import type {Campaign} from './gameplay'
import type {Survey} from './chart'
import type {Descent} from './visorLanding'
import {crest,enemy,flying,range,title} from './sides'
import {kit,mid,sign} from './armature'
import {openTo} from './lines'
import {distance,clock} from './insignia'
import {mission} from './intelligence'
import {countdown} from './victory'
import {type Ink,paper,white,ink,gold,mist,pane,line,shadow,top,
  abs,min,max,sin,atan2,hypot,floor,round} from './visorInk'

const compassPoints=['N','NE','E','SE','S','SW','W','NW']
const heading=(q:XYZ,p:XYZ)=>atan2(q.x-p.x,p.z-q.z)
const visible=(c:Campaign,q:BattlePoint)=>q===c.order||q===c.objective
const steer=(c:Campaign)=>c.objective&&!flying(c.p.ride)&&!c.p.airborne&&
    (c.objective.owner!==c.p.side||c.objective.contested||c.objective.supplied===false)?c.objective:c.waypoint

/** Each side always retains its colour. The player's number is on the
 * left and carries a second underline, including after a team change. */
export function scores(i:Ink,c:Campaign){
  const {cx,w,edge,slim,short,g,touch}=i
  const side=c.p.side,{points,score}=c.war
  const mini=slim||short||w<1390
  const span=min(mini?417:596,w*(touch?.503:.58))
  const y=edge*.76,h=mini?34:42
  const half=span*.5,tight=span<364
  const slot=tight?span*.041:mini?16:20,run=13*slot
  const inset=(span-run)*.5
  g.save()
  i.box(cx-half,y,span,h,pane,h*.094)
  for(const d of [-1,1]){
    const s=d===-1?side:enemy(side),col=crest[s]
    const x=cx+half*d
    const ratio=sat(score[s]/score.limit)
    const n=x-d*inset*.5
    i.box(x-d*inset-1.6,y+h-3,d*inset,3,col+'4c')
    i.box(x-d*inset-1.6,y+h-3,d*inset*ratio,3,col)
    if(d===-1)i.box(x+3,y,13,3,col)
    const delta=tight?0:mini?8:12
    const points=String(floor(score[s]))
    if(mini||score.winner){
      const label=score.winner===s&&!tight?'WIN':points
      i.text(label,n-d*delta,y+h*.51,tight?16:mini?21:25,col,900,'center',false,inset-delta*2-6)
    }else{
      const k=n-d*delta-24+min(4,points.length)*8
      i.text(points,k,y+h*.511,24,col,900,'right',false,68)
      i.text('+'+c.war.lines.income(s)+' / s',k+6,y+h*.55,12.1,mist,700,'left',false,47)
    }
    if(!tight){
      const a=x-d*(mini?14:20)
      const b=y+h*.5
      g.save();g.translate(a,b)
      if(mini)g.scale(.79,.79)
      g.beginPath()
      if(s==='human'){
        g.moveTo(-9,-7);g.lineTo(0,-11);g.lineTo(9,-7)
        g.lineTo(9,1);g.lineTo(5,7);g.lineTo(0,11);g.lineTo(-5,7);g.lineTo(-9,1)
        g.closePath()
        i.path(col,1.71)
        g.beginPath();g.moveTo(-6,-3);g.lineTo(0,0);g.lineTo(6,-3)
        g.moveTo(0,-7);g.lineTo(0,6);g.moveTo(-4,2);g.lineTo(0,4);g.lineTo(4,2)
        i.path(col,2.1)
      }else{
        g.moveTo(0,-11);g.quadraticCurveTo(8,-5,6,0)
        g.lineTo(11,-5);g.quadraticCurveTo(9,4,0,10)
        g.quadraticCurveTo(-9,4,-11,-5);g.lineTo(-6,0);g.quadraticCurveTo(-8,-5,0,-11)
        g.closePath()
        g.moveTo(0,-7);g.quadraticCurveTo(7,0,0,7);g.quadraticCurveTo(-7,0,0,-7)
        g.fillStyle=col;g.fill('evenodd')
        i.dot(0,0,1.62,col)
      }
      g.restore()
    }
  }
  for(const q of points){
    const x=cx+(q.id-6)*slot,y0=y+h*.47
    const lost=q.owner!=='neutral'&&q.supplied===false
    const active=visible(c,q),col=lost?'#b0a097':crest[q.owner]
    if(!tight){
      if(active)i.box(x-slot*.45,y0-10,slot*.9,20,col)
      i.text(q.label,x,y0+1,mini?11:13,active?ink:col,800)
    }
    const bar=active&&tight?10:3.3
    i.box(x-slot*.39,tight?y0+.6:y+h-7,slot*.78,bar,col)
    if(lost){
      i.box(x-slot*.135,tight?y0:y+h-7,slot*.27,bar+1,pane)
      if(!tight)i.box(x-slot*.42,y0-1,slot*.84,1.4,gold)
    }else if(q.base)i.box(x-slot*.33,y+2,slot*.66,1.75,col)
    if(active&&tight)i.text(q.label,x,y0-8,11.3,col,800)
    if(c.war.offensive?.point===q.id)i.box(x-slot*.42,y+h,slot*.84,3.8,gold)
    if(q.contested){
      g.globalAlpha=.72+.28*sin(c.time*6.2)
      i.box(x-slot*.31,y,slot*.62,3.8,gold)
      g.globalAlpha=1
    }
  }
  g.restore()
  const hold=score.control
  if(!hold||score.winner)return y+h
  const leader=hold.side===side,point=points[hold.point]
  const target=point?'  ·  '+(leader?'HOLD ':'PUSH ')+point.label:''
  const remaining=clock(countdown(score,c.time))
  const text=(leader?'WIN IN ':'DEFEAT IN ')+remaining+target
  const height=mini?18:22,box=min(span,tight?177:240)
  i.box(cx-box/2,y+h+2,box,height,pane,2)
  i.text(text,cx,y+h+2+height*.51,mini?11:13,leader?i.team:gold,850,'center',false,box-9)
  return y+h+height+2
}

function compass(i:Ink,c:Campaign,y:number){
  const {g,cx,w,short,lens}=i
  const px=angle(lens.heading)*360/TAU
  const at=round(px/5)*5,mark=Math.round(px+360)%360
  const width=min(404,w*.457)
  const scale=width/130
  const aim=c.waypoint
  const dest=aim?angle(heading(aim,c.p)-lens.heading):undefined
  const font=width>330?12.4:11
  const y0=y+(short?14:20)
  g.save()
  if(!short||width>250){
    g.beginPath()
    for(let n=at-65;n<=at+65;n+=5){
      const x=(n-px)*scale
      const major=n%45===0
      if(abs(x)>width*.5-(major?8:0)||abs(x)<(major?36:29))continue
      if(major)i.text(compassPoints[((n/45)%8+8)%8],cx+x,y0+1,font,white,800,'center',true)
      else{
        const h=n%15===0?5.8:2.9
        g.moveTo(cx+x,y0-h*.58);g.lineTo(cx+x,y0+h*.58)
      }
    }
    i.path('#fffee8c9',1.45,true)
  }
  i.box(cx-22,y0-9.5,44,19,shadow,1.8)
  i.text(String(mark).padStart(3,'0')+'°',cx,y0+.3,12.5,white,800)
  if(dest!==undefined){
    const edge=abs(dest)>TAU*65/360
    const x=cx+clamp(dest*360/TAU*scale,-width*.5,width*.5)
    g.translate(x,y0+(edge?0:11))
    if(edge)g.rotate(Math.sign(dest)*TAU*.25)
    g.beginPath();g.moveTo(-5,5);g.lineTo(0,0);g.lineTo(5,5)
    i.path(gold,2.4,true)
  }
  g.restore()
}

function disposition(c:Campaign,q:BattlePoint){
  const side=c.p.side,here=c.objective===q&&!c.p.airborne
  if(q.base)return q.owner===side?'HEADQUARTERS':'HQ LOCKED'
  if(q.owner===side&&q.supplied===false)return 'CUT OFF'
  if(!openTo(q,side))return 'NO LINK'
  if(flying(c.p.ride))return q.owner===side?'COVER':'SUPPORT'
  if(here){
    if(q.contested)return 'CONTESTED'
    if(q.owner===side)return 'HELD'
    if(q.owner==='neutral')return 'CAPTURING'
    return 'NEUTRALISING'
  }
  if(q.owner===side)return 'DEFEND'
  if(q.owner==='neutral')return 'CAPTURE'
  return 'ATTACK'
}

function objective(i:Ink,c:Campaign,q:BattlePoint,y:number,hints:boolean){
  const {g,cx,w,touch,slim,short,left,team,edge}=i
  const here=c.objective===q&&!flying(c.p.ride)&&!c.p.airborne
  const locked=q.base||!openTo(q,c.p.side)
  const next=locked&&!q.base?c.war.lines.next(c.p.side,q.id):undefined
  const road='source' in q
  const action=disposition(c,q),col=(q.contested||locked)&&here?gold:team
  const rate=sign(c.p.side)*(q.captureRate??0)
  const remaining=q.owner===enemy(c.p.side)?Math.abs(q.capture):1-sign(c.p.side)*q.capture
  const clockHint=rate>.001&&remaining>.001?Math.ceil(remaining/rate)+' s':''
  const d=distance(Math.sqrt(distSq(q,c.p)))
  const squad=c.war.command
  const directive=c.war.directive
  const flight=c.war.reliefFlight
  const follow=squad&&squad.side===c.p.side&&squad.until>c.time?c.war.squads[squad.squad]:undefined
  const tiny=touch||slim||short
  const push=mission(c.war,c.p.side)
  if(tiny){
    const width=min(w*.516,308),y0=y+(short?41:55)
    if(!i.lens.scope){
      i.box(cx-width*.5,y0-12,width,25,shadow,2.4)
      const lead=push?.q===q?push.action.toUpperCase()+' '+q.label+'   ·   '+push.clock:
        q.label+'   '+q.name+'   ·   '+(here?action:d)
      i.text(lead,cx,y0+.4,13.3,push?.q===q?gold:col,800,'center',false,width-15)
    }
  }else{
    const x=left
    let b=edge*.76
    const width=min(301,w*.222)
    const tone=crest[q.owner]
    const center=b+31
    g.save()
    i.box(x,b,width,62,pane)
    i.box(x+1.5,b,3.2,62,tone)
    i.ring(x+35,center,19.5,tone,1.7)
    i.text(q.label,x+35,center+.5,20,tone,800)
    const align=width-80
    const intent=action+'    /    '+(here?next?'TAKE '+next.label:clockHint||'IN SECTOR':d)
    i.text(intent,x+69,b+18,12.7,col,800,'left',false,align)
    i.text(q.name,x+68,b+40,19.6,white,800,'left',false,align)
    const outlook=c.war.lines.outlook(q,c.p.side)
    if(outlook){
      const what=outlook.action==='defend'?'Protect supply to':outlook.action==='isolate'?'Keep isolated':
        outlook.action==='cut'?'Cut supply to':'Reconnect'
      i.box(x,b+62,width,25,pane)
      i.box(x+1.5,b+62,3.2,25,tone)
      i.text(what,x+15,b+72,12.7,paper,680,'left',false,width*.52)
      i.text(outlook.labels,x+width-13,b+72,13.3,gold,800,'right',false,width*.40)
      b+=25
    }
    if(directive&&directive.heldSince!==undefined){
      i.box(x,b+64,width,28,shadow)
      i.text('Hold '+c.war.points[directive.goal].name,x+13,b+78,13.7,paper,700,'left',false,width-69)
      i.text(max(1,Math.ceil(directive.heldSince+12-c.time))+'s',x+width-13,b+78,13.1,gold,800,'right')
    }else if(flight){
      i.box(x,b+64,width,28,shadow)
      i.text('Relief inbound  ·  '+(directive?.road!==undefined?'◆':c.war.points[flight.point].label),x+13,b+78,13.4,paper,700,'left',false,width-68)
      i.text(Math.ceil(flight.eta-c.time)+'s',x+width-13,b+78,13.1,gold,800,'right')
    }else if(follow&&squad){
      const lift=c.war.squadLift
      const order=lift?'Inbound':squad.mode==='assist'?'Regroup':squad.mode==='advance'?'Advance':'Defend'
      const tail=squad.road!==undefined?' ◆':squad.point>=0?' '+c.war.points[squad.point].label+
        (squad.goal!==undefined&&squad.goal!==squad.point?' → '+c.war.points[squad.goal].label:''):''
      const status=follow.name+'   ·   '+order+tail
      i.box(x,b+64,width,28,shadow)
      i.text(status,x+13,b+78,13.7,paper,700,'left',false,width-80)
      i.text(clock(Math.ceil((lift?.eta??squad.until)-c.time)),x+width-13,b+78,13.1,gold,800,'right')
    }else if(directive){
      i.box(x,b+64,width,28,shadow)
      const holding=c.war.guardedPost
      const next=c.war.orderedRelay(directive.side)??c.war.priority(directive.side)??c.war.points[directive.goal]
      i.text((holding?'Holding   ·   ':'Reforming   ·   ')+next.name,x+13,b+78,13.3,paper,700,'left',false,width-26)
    }else if(!push&&road){
      i.box(x,b+64,width,28,shadow)
      i.text('Secure for forward reinforcements',x+13,b+78,12.75,gold,750,'left',false,width-26)
    }else if(!push&&hints&&!c.inFight&&c.onFoot&&!c.p.glide&&!c.spot&&c.quickPost===q){
      const label=q.owner===c.p.side?'Call defenders':'Send squad'
      i.prompt(label,x+width*.5,b+80,width,13.5,i.key('Q','RB'),gold)
    }
    if(push){
      const offset=b+(follow||directive?94:64)
      const phase=push.overtime?'OVERTIME':push.hold?'CONTROL':push.inbound?
        push.plan==='armour'?'ARMOUR':push.plan==='siege'?'SIEGE':push.plan==='flank'?'FLANK':'INBOUND':'ASSAULT'
      const text=push.action.toUpperCase()+' '+push.q.label+'    /    '+phase
      i.box(x,offset,width,29,pane)
      i.box(x+1.5,offset,3.2,29,crest[push.side])
      i.text(text,x+13,offset+14,12.5,gold,800,'left',false,width-65)
      i.text(push.clock,x+width-12,offset+14,14,white,800,'right')
    }
    g.restore()
  }
  if(!here||i.lens.scope>.36)return
  const at=tiny?y+(short?68:84):y+69
  const width=clamp(w*.186,149,264),a=cx-width*.5
  if(locked){
    if(q.base===c.p.side)return
    const note=next?'TAKE '+next.label+' · '+next.name:'ENEMY HQ  /  LOCKED'
    i.box(a-8,at-13,width+16,29,pane,2.6)
    i.text(note,cx,at+1.6,13,gold,800,'center',false,width)
    return
  }
  const heat=q.contested||q.owner!==c.p.side||abs(q.capture)<.999
  if(!heat)return
  g.save()
  i.box(a-8,at-(short?11:13),width+16,short?25:31,pane,2.6)
  const friend=c.p.side,foe=enemy(friend)
  i.text(String(q[friend]),a+11,at+1.9,14.4,crest[friend],800)
  i.text(String(q[foe]),a+width-11,at+1.9,14.4,crest[foe],800)
  const len=width*.5-29
  i.box(cx-len,at-1.4,len*2,7,'#6c7378')
  i.box(cx,at-1.4,len*q.capture*(friend==='human'?-1:1),7,q.capture>=0?crest.human:crest.alien)
  i.box(cx-.7,at-4.1,1.4,12.5,white)
  g.restore()
}

/** One bearing below the compass, never a target through a wall.
 * The capture meter takes this space when a flag is changing hands. */
function report(i:Ink,c:Campaign,y:number,a:number,d:number,tint:string,label:string){
  const q=c.objective
  if(i.mobile||c.inFight||d>390||c.p.airborne||i.lens.aimAlpha>.2||
      q&&(q.contested||q.owner!==c.p.side||abs(q.capture)<.999))return false
  const g=i.g,at=y+57
  const width=label.length>9?207:165,stem=i.cx-width*.5
  g.save()
  i.box(stem,at-13,width,26,pane,2.4)
  i.ring(stem+16,at,9,tint+'70',1.25)
  g.save()
  g.translate(stem+16,at)
  g.rotate(a)
  g.beginPath()
  g.moveTo(0,-7.2);g.lineTo(5,5);g.lineTo(0,2.39);g.lineTo(-5,5);g.closePath()
  g.fillStyle=tint;g.fill()
  g.restore()
  i.text(label,stem+32,at+.55,12.4,tint,800,'left',false,width-89)
  i.text(distance(round(d/10)*10),stem+width-10,at+.55,12.4,paper,800,'right')
  g.restore()
  return true
}

function radar(i:Ink,c:Campaign,survey:Survey,descent:Descent,markers:boolean,bar:number){
  const {g,w,h,left,edge,slim,touch,short,team,lens}=i
  const flight=flying(c.p.ride),tiny=touch||slim||short
  const radius=tiny?max(28,min(w*.092,h*.106,77)):min(96,h*.105,w*.077)
  const x=left+radius+7,y=touch?edge+radius+8:h-edge-radius-(tiny?7:35)
  const high=c.p.ride==='aa'||c.onFoot&&c.weapons.weapon==='launcher'&&c.p.ads>.54
  const span=flight?(c.air.recovery.grounded?217:810):high?605:c.onFoot?c.p.glide?225:112:c.p.ride==='car'?271:210
  const scale=max(.69,min(1,radius/74))
  g.save()
  g.globalAlpha=.96-.25*lens.aimAlpha
  i.dot(x,y,radius+8.1,pane)
  i.ring(x,y,radius+8.5,line,1.5)
  g.translate(x,y);g.scale(scale,scale);g.textBaseline='alphabetic'
  survey.radar(g,c,0,0,radius/scale,lens.heading,span)
  if(c.p.glide)descent.radar(i,c,radius/scale,span)
  g.restore()
  g.save()
  for(let n=0;n<4;n++){
    const a=top+n*TAU*.25
    i.ring(x,y,radius+8,n?'#f3f5e5bb':team,n?1.86:2.8,a-.116,a+.116)
  }
  const signal=markers&&!flight&&!c.p.glide&&c.contact
  if(signal&&lens.aimAlpha<.52){
    const landing=signal.kind==='landing'
    const d=Math.hypot(signal.x-c.p.x,signal.z-c.p.z)
    const a=atan2(signal.x-c.p.x,c.p.z-signal.z)-lens.heading
    if(landing||signal.kind==='contact'||d>span*.85||!tiny&&!c.inFight){
      const tint=landing?gold:crest[enemy(c.p.side)]
      g.save()
      g.translate(x,y)
      g.rotate(a)
      i.ring(0,0,radius+4,tint,4.4,top-.25,top+.25)
      g.beginPath();g.moveTo(-5.4,-radius-10);g.lineTo(0,-radius-16);g.lineTo(5.4,-radius-10)
      i.path(tint,2.1,true)
      g.restore()
      if(!tiny&&!c.inFight){
        const label=landing?'ENEMY DROP   '+max(1,Math.ceil(signal.eta-c.time))+'s':
          signal.kind==='contact'?'CONTACT':'GUNFIRE'
        if(!report(i,c,bar,a,d,tint,label)&&signal.kind!=='contact'){
          const text=landing?'ENEMY DROP   /   '+max(1,Math.ceil(signal.eta-c.time))+'s':
            'GUNFIRE   /   '+distance(d)
          i.prompt(text,x,y-radius-33,201,12.2,'',tint)
        }
      }
    }
  }
  if(!tiny){
    const region=c.district
    const age=c.time-c.crossedAt
    if(region&&!signal&&lens.aimAlpha<.28&&!c.p.glide&&age<5.4&&age>.12){
      const what=region.owner==='neutral'?'NEUTRAL':region.owner!==c.p.side?'HOSTILE':
        !region.supplied?'CUT OFF':region.contested?'CONTESTED':'FRIENDLY'
      const span=radius*2.15,tint=crest[region.owner]
      const at=y-radius-37
      g.save()
      g.globalAlpha=sat((5.4-age)*2)*sat((age-.12)*4.7)
      i.box(x-span*.5,at-20,span,39,shadow,2)
      i.text(what,x,at-9,10.1,tint,800)
      i.text(region.label+' · '+region.name,x,at+7,13.4,white,800,'center',false,span-13)
      g.restore()
    }
    const label='Squad orders'
    i.prompt(label,x,y+radius+29,218,13.6,i.key('M','VIEW'),paper)
  }
  g.restore()
}

export function instruments(i:Ink,v:View,s:Survey,descent:Descent){
  const c=v.c
  const y=scores(i,c)
  compass(i,c,y)
  const q=steer(c)
  if(q)objective(i,c,q,y,v.prefs.hints&&v.prefs.markers)
  radar(i,c,s,descent,v.prefs.markers,y)
}

interface Seen {epoch:number;next:number;clear:boolean}

/** Tactical contacts are a cue to look in the right place. Check cover
 * before classifying a hostile, expire that test quickly and never carry
 * an old result to the next life of the same AI slot. Only the player's
 * own explicit spot can persist behind cover. */
export class Tracks {
  private cache=new Map<number,Seen>()
  private ray={x:0,y:0,z:0}
  private used=new Float32Array(40)
  private count=0
  private visible(c:Campaign,id:number,epoch:number,p:XYZ,eye:XYZ,raise=0){
    let record=this.cache.get(id)
    if(!record)this.cache.set(id,record={epoch,next:-1,clear:false})
    if(record.epoch===epoch&&record.next>c.time)return record.clear
    const to=this.ray
    to.x=p.x;to.y=p.y+raise;to.z=p.z
    const hit=c.war.trace(eye,to)
    record.next=c.time+.094+(id%7)*.009
    record.epoch=epoch
    return record.clear=!hit||hit.target===id
  }
  clear(){this.cache.clear()}
  private occupied(x:number,y:number,d=18){
    const used=this.used
    if(this.count>=used.length)return true
    for(let n=0;n<this.count;n+=2){
      if(abs(x-used[n])<d&&abs(y-used[n+1])<d)return true
    }
    used[this.count++]=x;used[this.count++]=y
    return false
  }
  private waypoint(i:Ink,c:Campaign,q:BattlePoint){
    if(c.objective===q||c.ball.tracker.progress>0||i.lens.scope>.01)return
    const {w,h,lens,ax,ay,g}=i
    const front=i.project(q,7.26)
    const span=hypot(q.x-c.p.x,q.z-c.p.z)
    if(span<9)return
    const edge=i.touch?.147:.11
    const on=front&&i.x>w*edge&&i.x<w*(1-edge)&&i.y>h*.246&&i.y<h*.702
    let x=i.x,y=i.y
    const bearing=angle(heading(q,c.p)-lens.heading)
    if(!on){
      if(abs(bearing)<.18)return
      x=w*(bearing>0?1-edge:edge)
      y=h*.432
    }
    if(abs(x-ax)<55&&abs(y-ay)<74)y=max(i.h*.256,ay-74)
    if(lens.cockpit&&flying(c.p.ride))y=min(i.h*.585,y)
    const dist=hypot(x-ax,y-ay)
    const opacity=(1-lens.aimAlpha*.81)*sat((dist-22)/48)
    if(opacity<.12)return
    const radius=i.mobile?12.4:15.5
    g.save()
    g.globalAlpha=opacity
    i.dot(x,y,radius,pane)
    i.ring(x,y,radius,gold,1.9)
    i.text(q.label,x,y+.5,i.mobile?13:15,gold,800)
    if(on){
      g.beginPath();g.moveTo(x-3.5,y+radius+2.6)
      g.lineTo(x,y+radius+6.8);g.lineTo(x+3.5,y+radius+2.6)
      i.path(gold,1.94,true)
    }else{
      const a=Math.sign(bearing)
      g.beginPath()
      g.moveTo(x+a*(radius+6),y-6);g.lineTo(x+a*(radius+11),y)
      g.lineTo(x+a*(radius+6),y+6)
      i.path(gold,2.1,true)
    }
    g.restore()
    this.occupied(x,y,28)
  }
  /** A lone contact cue is more legible than stacking every hostile on
   * the edge. Only direct sight within the combat radar can earn it. */
  private airCue(i:Ink,c:Campaign,az:number,el:number,metres:number){
    const {w,h,cx,g}=i
    const x=abs(az)<.23?cx:w*(az<0?.231:.769)
    const y=clamp(.431-el*.168,.277,.588)*h
    const side=crest[enemy(c.p.side)]
    g.save()
    g.globalAlpha=.89
    g.translate(x,y)
    g.save()
    g.rotate(atan2(-el,az));g.beginPath()
    g.moveTo(-2,-6);g.lineTo(8,0);g.lineTo(-2,6)
    i.path(side,i.thin*2.7,true)
    g.restore()
    i.text(distance(metres),0,19,i.mobile?12.3:13.6,side,800,'center',true)
    g.restore()
  }
  private mark(i:Ink,x:number,y:number,tint:string,hostile:boolean,empty:boolean,big:boolean){
    const {g}=i
    if(x<12||x>i.w-12||y<i.h*.142||y>i.h*.81||this.occupied(x,y))return
    if(i.mobile&&y<max(i.h*.195,128)&&abs(x-i.cx)<min(i.w*.28,172))return
    const r=big?6.6:4.7
    if(empty){
      i.ring(x,y,r,tint,2.1,top,top+TAU,true)
      return
    }
    g.beginPath();g.moveTo(x-r,y-r*.39)
    g.lineTo(x,y+r*.53);g.lineTo(x+r,y-r*.39)
    if(hostile){
      g.lineTo(x,y-r*1.25);g.closePath()
    }
    i.path(tint,big?2.36:2.08,true)
  }
  draw(i:Ink,v:View){
    if(!v.prefs.markers)return
    const {c}=v,{p,war}=c,{g,lens}=i
    const sea=flying(p.ride),eye=lens.camera.position
    const scope=lens.scope>.21
    const flight=sea||p.ride==='aa'||p.ride==='skimmer'
    const track=c.ball.tracker.id
    this.count=0
    g.save()
    const waypoint=c.waypoint
    if(waypoint)this.waypoint(i,c,waypoint)
    const spot=c.spot
    if(spot&&spot.target!==track&&i.project(spot,.9)){
      const {x,y}=i
      const color=crest[enemy(p.side)]
      i.ring(x,y,10.4,color,1.9,top,top+TAU*sat((spot.end-c.time)/8.8),true)
      i.text(spot.name+'   '+distance(range(spot,p)),x,y-23,13.2,paper,800,'center',true)
      this.occupied(x,y,35)
    }
    if(!scope){
      if(!sea&&!c.inFight&&p.ads<.12)for(const slot of c.apron.stands){
        if(!slot.active||slot.side!==p.side||distSq(p,slot)>278**2||!i.project(slot,4.83))continue
        const {x,y}=i,d=range(p,slot)
        if(x<57||x>i.w-57||y<i.h*.231||y>=i.h*.81||this.occupied(x,y,31))continue
        i.ring(x,y,6.65,gold,2.1,top,top+TAU,true)
        if(d>11)i.text(title[slot.kind]+'   '+distance(d),x,y-20,13.3,gold,800,'center',true)
      }
      if(c.onFoot&&c.air.parked&&distSq(p,c.air.parked)<250**2&&i.project(c.air.parked,3.6)){
        this.mark(i,i.x,i.y,gold,false,true,true)
      }
      if(c.onFoot&&c.road.hasCar&&distSq(p,c.car)<125**2&&i.project(c.car,1.96)){
        this.mark(i,i.x,i.y,gold,false,true,true)
      }
      for(const u of war.units){
        if(!u.hp||u.state==='aboard'||u.state==='mounted'||u.id===spot?.target||u.id===track)continue
        const hostile=u.side!==p.side,empty=u.state==='parked',d=distSq(p,u)
        const limit=u.vehicle?flight?635:257:sea?0:hostile?110:145
        if(d>limit*limit||empty&&(!c.onFoot||d>125**2))continue
        const seen=c.time-u.lastShot<1.46||u.id===c.lastTarget&&c.time-c.lastHit<1.67
        if(hostile&&!empty&&!u.vehicle&&!seen&&p.ads<.47)continue
        const model=kit[u.kind]
        const height=model.height-u.crouch*model.duck+(u.vehicle?.56:.19)
        if(!i.project(u,height)||sea&&lens.cockpit&&i.y>i.h*.61)continue
        const {x,y}=i
        const nearSight=hypot(x-i.ax,y-i.ay)<35
        if(nearSight&&!seen&&hostile)continue
        if(!this.visible(c,u.id,u.epoch,u,eye,mid(u)-u.y))continue
        g.globalAlpha=(nearSight?.5:.91)*sat(2.42*(1-d/(limit*limit)))
        this.mark(i,x,y-6,empty?gold:crest[u.side],hostile,empty,u.vehicle)
      }
      if(flight||c.onFoot&&c.weapons.weapon==='launcher'){
        // Close to the entry gate the runway direction takes the same
        // space as the offscreen contact hint. Keep visible contacts,
        // existing locks and the independent incoming warning active.
        const nav=c.air.recovery
        const landing=sea&&nav.phase==='armed'&&nav.distance<820
        const sight=(sea&&c.air.canFire&&!landing||p.ride==='aa')&&track<0&&!i.lens.scope
        let lookout=false,nearest=Infinity,az=0,el=0
        for(const a of war.extra){
          if(!a.airborne||!a.radius||a.id===track||a.id===spot?.target)continue
          const d=range(a,p)
          if(d>(sea?1110:821))continue
          const inView=i.project(a)&&(!sea||!lens.cockpit||i.y<i.h*.609)
          const {x,y}=i
          if(!inView&&(!sight||lookout||a.side===p.side||d>=(sea?810:605)||d>=nearest))continue
          if(!this.visible(c,a.id,a.epoch??0,a,eye))continue
          if(!inView){
            nearest=d
            az=angle(heading(a,p)-lens.heading)
            el=Math.asin(clamp((a.y-p.y)/max(1,d),-1,1))-p.aimPitch
            continue
          }
          if(a.side!==p.side)lookout=true
          g.globalAlpha=(p.side===a.side?.68:.97)*sat(3-2*d/(sea?1110:821))
          this.mark(i,x,y-clamp(i.focal*a.radius/max(1,d)+8,13,70),crest[a.side],a.side!==p.side,false,true)
        }
        if(sight&&!lookout&&nearest!==Infinity)this.airCue(i,c,az,el,nearest)
      }
    }
    g.restore()
  }
}
