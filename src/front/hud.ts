import type {Survey} from './chart'
import type {View} from './panels'
import type {Theatre} from './theatre'
import type {Campaign} from './gameplay'
import type {Ride} from './battleTypes'
import {crest,enemy,flying,title} from './sides'
import {arms} from './arsenal'
import {distance} from './insignia'
import {loadout} from './visorKit'
import {Ink,paper,white,ink,gold,warning,mist,pane,shadow,max,min,countdown} from './visorInk'
import {recovery} from './approach'
import {footHeight} from './deck'
import {Descent} from './visorLanding'
import {PilotAlerts} from './visorSignals'
import {aim,hurt} from './visorSight'
import {Tracks,instruments,scores} from './visorTracks'
import {sat,distSq,damp} from '../math'

type Tip=[pc:string,pad:string,verb:string]
const enter:Tip=['E','Y','Board'],exit:Tip=['E','Y','Exit'],view:Tip=['C','RS','View']
const fire:Tip=['LMB','RT','Fire'],aimKey:Tip=['RMB','LT','Aim'],boost:Tip=['SHIFT','LS','Boost']
const spot:Tip=['Q','RB','Spot / regroup'],order:Tip=['M','VIEW','Orders'],pause:Tip=['P','MENU','Pause']
const guided:Tip=['SPACE','A','Missile'],lead:Tip=['RMB','LT','Lead'],move:Tip=['WASD','L','Drive']
const flight:Tip[][]=[
  [['MOUSE','R','Fly'],['A / D','L','Bank'],['W / S','L','Thrust']],
  [fire,lead,guided],
  [['Q','RB','Decoy'],view,['E','Y','Eject']],
  [['G','LB','Approach or hover'],['W','L ↑','Launch']]
]
const departure:Tip[]=[['MOUSE','R','Fly'],['W','L ↑','Thrust'],boost]
const mobile:Tip[][]=[[move,fire,guided],[lead,boost,view],[spot,exit,order]]
const prompts:Record<Ride,Tip[][]>={
  foot:[
    [['WASD','L','Move'],aimKey,fire],
    [['1–3','D-PAD','Weapons'],['G','LB','Throw'],spot],
    [['SHIFT','LS','Sprint'],['C','B','Crouch'],enter],
    [order,['B','→','Vehicle drop'],pause]
  ],
  car:[
    [['W / S','RT / LT','Drive'],['A / D','L','Steer'],['SPACE','A','Handbrake']],
    [view,exit,order]
  ],
  tank:[[move,aimKey,fire],[boost,view,exit],[spot,order,pause]],
  aa:mobile,skimmer:mobile,jet:flight,fighter:flight
}
const glide:Tip[]=[['SHIFT + W','LS + ↑','Dive'],['S','L ↓','Brake']]
const launch:Tip[]=[['RMB','LT','Hold to lead'],guided]
const capWidth=(i:Ink,button:string,size:number)=>max(size*1.52,i.width(button,size-2,800)+12)
function strip(i:Ink,tips:Tip[],y:number,size:number,limit:number,col=paper){
  const g=i.g
  const gap=size*1.61
  let w=0
  for(const [pc,pad,label] of tips)w+=capWidth(i,i.key(pc,pad),size)+size*.58+i.width(label,size)+gap
  g.save()
  g.translate(i.cx,y)
  g.scale(min(1,limit/w),1)
  i.box(-w*.5,-size*1.09,w,size*2.18,pane,3)
  let x=(gap-w)*.5
  for(const [pc,pad,label] of tips){
    const button=i.key(pc,pad)
    const width=capWidth(i,button,size)
    i.box(x,-size*.72,width,size*1.39,col)
    i.text(button,x+width*.5,0,size-2,ink,800)
    x+=width+size*.58
    i.text(label,x,.2,size,col,700,'left')
    x+=i.width(label,size)+gap
  }
  g.restore()
}

/** A short briefing on first taking each kind of seat. Replace it with
 * the useful action while reloading, tracking or close to a vehicle. */
function hints(i:Ink,v:View,age:number,full:boolean){
  if(!v.prefs.hints)return
  const {c}=v,{p,near,weapons:w,turret:t}=c,{g,cx,h,touch,w:width}=i
  const air=flying(p.ride),tracker=c.ball.tracker,lock=tracker.locked
  const narrow=i.mobile
  const at=touch||width<726?h-i.edge-74:h*.933
  const limit=width*(touch?.364:width<726?.73:.525)
  const size=narrow?13.5:15.5
  const hint=(text:string,pc:string,pad:string,color=paper)=>i.prompt(text,cx,at,limit,size,i.key(pc,pad),color)
  if(air&&c.air.rolling){hint('Automatic takeoff','','',i.team);return}
  if(air&&(c.air.danger>0||c.air.pullUp))return
  if(p.glide){
    const land=max(footHeight(c.island,p),c.island.waterline(p.x,p.z))
    const when=c.landing?countdown(c.landing.seconds):''
    const ground=distance(max(0,p.y-land))+' AGL'
    const height=when?ground+(narrow?'  ·  ':'   /   Touchdown  ')+when:ground
    const tint=c.landing?.water?warning:i.team
    const stage=p.sailTime%9.4
    if(touch){
      const move=stage<4.7?'Drag fully up to dive':'Drag back to brake'
      hint((i.short?ground+'   /   ':'')+move,'','')
      if(!i.short)i.prompt(height,cx,at-33,limit,13,'',tint)
    }else if(stage<4.7){
      strip(i,glide,at,size,limit)
      i.prompt(height,cx,at-39,limit,13.4,'',tint)
    }else hint('Gliding   /   '+height,'WASD','L')
    return
  }
  // Point to ammunition the player still carries.
  if(c.onFoot&&w.ready&&!w.mag.reserve&&!w.mag.loaded){
    const slot=w.belt.findIndex(m=>m.loaded>0||m.reserve>0)
    if(slot<0)hint('Resupply at a linked sector','','',gold)
    else{
      const next=slot===(w.slot+1)%w.belt.length
      const label=touch?(next?'Tap Swap':'Tap Swap twice'):'Switch to '+arms[p.side][w.belt[slot].weapon]
      hint(label,String(slot+1),next?'D-PAD ↑':'D-PAD ↓',gold)
    }
    return
  }
  if(p.ride==='aa'&&t.missiles&&t.salvo<=0&&tracker.progress>0&&!lock&&!tracker.jammed){
    hint(touch?'Centre for lock':'Keep the aircraft inside the ring for missile lock','','',gold)
    return
  }
  if(c.onFoot&&tracker.jammed&&tracker.launcherWindow(c.war,p.eye)==='decoy'){
    hint(touch?'Track through decoys':'Keep tracking through decoys','RMB','LT',warning)
    return
  }
  if(lock){
    const ready=c.onFoot||t.missiles&&t.salvo<=0
    if(c.onFoot){
      const chance=tracker.launcherWindow(c.war,p.eye)
      if(chance==='wait')hint(touch?'Wait for a pass':'Wait for a closing pass or spent decoys','','',gold)
      else if(chance==='spent')hint(touch?'Fire · Decoys spent':'Fire now   /   Decoys spent','LMB','RT',i.team)
      else if(chance==='pass')hint(touch?'Fire now':'Fire now   /   Closing pass','LMB','RT',i.team)
      else hint(touch?'Fire locked shot':'Fire on lock','LMB','RT',i.team)
    }else if(touch){
      hint(ready?width<720?'Missile ready':'Missile ready  ·  Hold aim for lead':'Hold aim for lead','','',i.team)
    }else if(ready){
      if(p.ads>.45)hint('Launch missile','SPACE','A',i.team)
      else strip(i,launch,at,size,limit,i.team)
    }else hint('Hold to lead','RMB','LT',i.team)
    return
  }
  if(p.ride==='jet'&&c.air.launchSite!=='front'&&age<4.2&&!c.inFight&&p.ads<.24){
    if(touch)hint('Drag fully up to boost','','',i.team)
    else strip(i,departure,at,size,limit,i.team)
    return
  }
  if(c.dispatch&&!c.dispatch.resolved){
    const sec=countdown(c.dispatch.eta-c.time)
    const d=Math.sqrt(distSq(p,c.dispatch)),close=d<7.5
    const name=touch?sec:title[c.dispatch.kind]+'   /   '+sec
    hint(close?'Back up   /   Stay 8 m clear':name+'   ·   '+distance(d),'','',close?warning:i.team)
    return
  }
  if(c.onFoot&&w.loading&&w.mag.profile.tube&&w.mag.loaded){
    hint(touch?'Tap fire to interrupt':'Interrupt reload','LMB','RT',gold)
    return
  }
  if(c.onFoot&&!w.drawn&&!w.loading){
    const m=w.mag
    if(w.hasSpace&&m.loaded/m.profile.clip<=.22&&c.time-w.shotAt>.38){hint('Reload','R','X',gold);return}
    if(w.weapon==='shotgun'&&p.ads<.22&&age>3&&age<9.5&&!c.inFight){
      hint(touch?'Tap aim to focus fire':'Aim to tighten spread','RMB','LT',i.team)
      return
    }
    if(w.weapon==='launcher'){
      const lift=c.contact?.kind==='landing'
      hint(touch?'Aim to lock':lift?'Target the troop carrier':'Hold to lock onto vehicles','RMB','LT');return
    }
    const rockets=w.belt[2]
    if((rockets.loaded||rockets.reserve)&&p.ads<.22&&age>4){
      const incoming=c.contact?.kind==='landing'&&c.contact.eta-c.time>2.7
      const threat=c.war.units.some(u=>u.vehicle&&u.side!==p.side&&u.hp>0&&u.target===-1&&distSq(u,p)<164**2)
      if(incoming||threat&&age%12<4){
        const label=incoming?'Intercept transport':'Counter armour'
        hint(touch?(w.slot===0?'Tap Swap twice':'Tap Swap')+' · Launcher':label+'   /   Launcher',
          '3',w.slot===0?'D-PAD ↓':'D-PAD ↑',gold)
        return
      }
    }
  }
  if(p.ads>.24||c.inFight&&!(c.onFoot&&near))return
  const stage=age<4.2?0:age<8.5?1:age<12.5?2:age<16?3:4
  const steps=prompts[p.ride]
  const row=touch||c.inFight||!full&&stage>0?undefined:steps[stage]
  if(c.onFoot&&near&&!p.glide){
    const name=near.kind==='car'?(narrow?title.car:v.g.career.car.model):title[near.kind]
    i.prompt('Board '+name,cx,at-(row?42:0),limit,size,i.key('E','Y'),i.team)
    if(!row)return
  }
  if(row){
    g.save()
    const end=stage===0?4.2:stage===1?8.5:stage===2?12.5:16
    g.globalAlpha=sat((end-age)*3.3)*.95
    strip(i,row,at,size,limit)
    g.restore()
    return
  }
  if(c.onFoot&&!near&&!c.quickPost&&!c.nextCommand&&!c.war.command&&age%15<5){
    const support=c.war.backup
    if(support){
      const what=support==='call'?'Call squad':'Join inbound squad'
      hint(touch?'Spot · '+what:what,'Q','RB',i.team)
      return
    }
  }
  if(c.onFoot&&!near&&c.waypoint&&distSq(p,c.waypoint)>377**2){
    let d=c.road.hasCar?distSq(c.car,p):Infinity,name=title.car
    for(const u of c.war.units){
      if(!u.vehicle||u.hp<=0||u.state==='mounted'||u.side!==p.side&&u.state!=='parked')continue
      const sq=distSq(p,u)
      if(sq<d){d=sq;name=c.name(u.id)}
    }
    if(d<61**2||d<120**2&&c.deliveryWait>0)hint(name+'   /   '+distance(Math.sqrt(d))+' away','','',gold)
    else if(!c.deliveryWait&&age%22<11&&!p.airborne&&!p.swim){
      if(!c.war.inRange(p.side,p))hint(touch?'Map · No supply route':'No supply route   /   Orders','M','VIEW',gold)
      else if(!c.deliveryIssue('car'))hint(touch?'Wheel icon · Vehicle drop':'Call a vehicle','B','→',i.team)
    }
    else if(age>18&&age%28<4&&!touch)hint('Redeploy from pause','P','MENU')
  }
}

function dropMarker(i:Ink,c:Campaign){
  const q=c.dispatch
  if(!q||!c.onFoot||c.p.glide||q.resolved&&!q.landed||c.p.ads>.27||i.lens.scope>.2)return
  const d=Math.sqrt(distSq(c.p,q)),eta=q.eta-c.time
  if(d<6||d>155||q.landed&&c.near)return
  const {g,cx,cy}=i
  const a=Math.atan2(q.x-c.p.x,c.p.z-q.z)-c.p.aimHeading
  const on=i.project(q,q.landed?3.5:1.55)
  const x=on?i.x:cx*(1+Math.sign(Math.sin(a))*.78)
  const y=on?Math.min(i.h*.78,Math.max(i.h*.25,i.y)):cy
  const tint=d<7.5&&!q.landed?warning:i.team
  g.save()
  g.globalAlpha=sat((4+eta)*2)*.92
  if(!on||q.landed){
    const text=distance(d)
    const dx=on?0:x>cx?1:-1
    i.prompt(text,x,y,76,13,'',tint)
    if(dx){
      g.beginPath();g.moveTo(x+dx*39,y-7);g.lineTo(x+dx*46,y);g.lineTo(x+dx*39,y+7)
      i.path(tint,2.4,true)
    }
  }else if(d>22||Math.abs(x-cx)>i.w*.1){
    const lift=7*Math.cos(c.time*5)
    g.beginPath();g.moveTo(x-9,y-14+lift);g.lineTo(x,y-7+lift);g.lineTo(x+9,y-14+lift)
    i.path(tint,2.5,true)
  }
  g.restore()
}

function alerts(i:Ink,v:View,message:string){
  const {c}=v,{p,air}=c,{cx,h,w,short,touch}=i
  const sky=flying(p.ride)
  const y=short?max(142,h*.298):i.mobile?max(158,h*.232):h*.202
  const size=i.mobile?13.5:16
  const cap=touch?w*.57:w*.61
  const alert=(text:string,color:string,key='')=>i.prompt(text,cx,y,cap,size,key,color)
  if(p.glide&&c.landing?.water){
    const label=w<580?'Water':short?'Water landing  '+countdown(c.landing.seconds):'Water landing'
    alert(label+'   ·   Steer inland',warning)
  }
  else if(sky&&air.pullUp)alert('PULL UP',warning)
  else if(sky&&air.returning)alert('Returning to Bornholm',gold)
  else if(c.road.water>.36&&!c.onFoot&&!sky)alert('Flooding   /   Exit',warning,i.key('E','Y'))
  else if(c.promoted)alert('Promoted   /   '+c.level,gold)
  else if(c.announcement)alert(c.announcement,paper)
  else if(message)alert(message,paper)
  else if(c.p.swim)alert('Swimming',mist)
}

function feed(i:Ink,c:Campaign){
  if(i.mobile)return
  const {g,left,w,edge}=i
  const right=w-left
  let y=edge*.76
  g.save()
  for(let n=0;n<min(c.feed.length,4);n++){
    const e=c.feed[n],age=c.time-e.time
    if(age>4.8)break
    const mine=e.source===-1
    const by=c.name(e.source)
    const body=c.name(e.target)
    const action=mine?(arms[e.side][e.weapon as keyof typeof arms.human]||'Impact'):'›'
    const a=mine?gold:crest[e.side],b=e.target===-1?gold:crest[enemy(e.side)]
    const aw=i.width(by,13.4,800),bw=i.width(body,13.4,800)
    const mid=i.width(action,12.6)+22,width=aw+mid+bw+23
    g.globalAlpha=sat((4.8-age)*1.5)*(mine?1:.87)
    i.box(right-width,y,width,25,mine?pane:shadow,1.8)
    i.text(by,right-width+11,y+13,13.4,a,800,'left')
    i.text(action,right-12-bw-mid*.5,y+13,12.6,mist)
    i.text(body,right-12,y+13,13.4,b,800,'right')
    y+=28
  }
  g.restore()
}

function rewards(i:Ink,c:Campaign){
  if(!c.awards.length)return
  const {g,w,h,cx,mobile,left}=i
  const right=w-left
  const at=mobile?h*.653:h*.276
  g.save()
  for(let n=0;n<min(c.awards.length,mobile?1:3);n++){
    const a=c.awards[n],age=c.time-a.time
    if(age>2.65)break
    const text=a.text+(a.count>1?' ×'+a.count:'')
    const xp='+'+a.points
    g.globalAlpha=sat((2.65-age)*2.1)*sat(age*16+.3)
    const y=at+n*26
    if(mobile)i.prompt(text+'   '+xp,cx,y,w*.395,12.5,'',gold)
    else{
      i.text(text,right-72,y,15.2,paper,700,'right',true)
      i.text(xp,right,y,19.5,gold,900,'right',true,68)
    }
  }
  g.restore()
}

function radio(i:Ink,v:View){
  const words=v.subtitle
  if(!words)return
  const {w,h,cx,mobile,short,touch}=i
  const size=mobile?13.5:16.5
  const width=max(146,min(w*(touch?.48:mobile?.72:.57),623))
  const rows=[words],full=i.width(words,size)
  if(full>width-45){
    let gap=words.indexOf(' ')
    for(let n=gap;n>0;n=words.indexOf(' ',n+1))if(Math.abs(n-words.length/2)<Math.abs(gap-words.length/2))gap=n
    if(gap>0)rows.splice(0,1,words.slice(0,gap),words.slice(gap+1))
  }
  const span=min(width,Math.max(...rows.map(s=>i.width(s,size)))+46)
  const dy=size*1.36
  const y=short?h*.648:mobile?h*.712:h*.788
  i.box(cx-span*.5,y-7-dy*rows.length*.5,span,dy*rows.length+14,pane,3)
  for(let n=0;n<5;n++){
    const length=[4,11,16,8,5][n]
    i.box(cx-span*.5+10+n*3.1,y-.5*length,1.9,length,i.team)
  }
  for(let k=0;k<rows.length;k++)
    i.text(rows[k],cx+8,y+(k-(rows.length-1)*.5)*dy,size,paper,700,'center',false,width-42)
}

function down(i:Ink,c:Campaign,markers:boolean){
  const {w,h,g,cx,lens}=i,s=c.lastShot,team=crest[enemy(c.p.side)]
  const incoming=s.range>0
  g.save()
  const tone=g.createLinearGradient(0,h*.36,0,h)
  tone.addColorStop(0,'#06131e00')
  tone.addColorStop(.64,'#04101cb8')
  tone.addColorStop(1,'#04101cf2')
  g.fillStyle=tone;g.fillRect(0,h*.36,w,h*.64)
  if(markers&&lens.threatVisible&&i.project(lens.threat)&&i.y>82&&i.y<h*.62){
    const {x,y}=i,r=min(58,max(17,(s.heavy?3:1.04)*i.focal/max(5,s.range)))
    // Corner marks leave the actual shooter unobscured, even at distance.
    g.beginPath()
    for(const a of [-1,1])for(const b of [-1,1]){
      g.moveTo(x+a*r,y+b*(r-8));g.lineTo(x+a*r,y+b*r);g.lineTo(x+a*(r-8),y+b*r)
    }
    i.path(team,1.9,true)
  }
  g.globalAlpha=sat((c.time-c.died-.19)/.29)
  const short=i.short||h<532
  const w0=min(w-30,448),x=cx-w0/2
  const y=min(h-(short?104:146),h*.715)
  const label=incoming?'ELIMINATED BY':c.onFoot?'DOWN':'VEHICLE LOST'
  const ribbon=incoming?label+'   /   '+distance(s.range):label
  const col=incoming?team:i.team
  i.text(ribbon,cx,y,short?13:15,col,800,'center',true,w0)
  i.text(c.damageCause,cx,y+(short?23:34),short?23:32,white,900,'center',true,w0)
  if(incoming&&s.hitsTaken){
    const strikes=s.hitsTaken+(s.hitsTaken===1?' hit':' hits')+'   ·   '+s.damage+' damage'
    const detail=s.attackers>1?'   /   '+s.attackers+' attackers':''
    i.text(strikes+detail,cx,y+(short?45:64),short?13:16,paper,700,'center',true,w0)
  }
  const at=y+(short?71:101)
  const t=sat(1-c.respawnIn/3.1)
  i.box(x,at-13,w0,29,pane)
  i.text('Redeploy',x+12,at,14,i.team,800,'left')
  i.text(countdown(c.respawnIn),x+w0-12,at,14,white,800,'right')
  i.box(x,at+16,w0,3,'#ffffff3b')
  i.box(x,at+16,t*w0,3,i.team)
  g.restore()
}
export class Visor {
  private ink:Ink
  private tracks=new Tracks()
  private pilot=new PilotAlerts()
  private descent=new Descent()
  private cut=-1
  private ride?:Ride
  private since=0
  private seen=new Set<Ride>()
  private full=false
  private health=1
  constructor(canvas:HTMLCanvasElement,private survey:Survey){this.ink=new Ink(canvas)}
  clear(){this.ink.clear();this.tracks.clear();this.pilot.clear(this.ink);this.descent.clear()}
  draw(v:View,art:Theatre,dt:number,message:string,performanceText:string){
    const c=v.c,i=this.ink
    if(this.cut!==c.cut){
      this.tracks.clear();this.descent.clear()
      this.cut=c.cut
    }
    if(this.ride!==c.p.ride||c.lastDeployAt>this.since||c.time<this.since){
      this.pilot.clear(i);this.descent.clear()
      this.health=c.p.hp/c.p.maxHp
      this.since=c.time;this.ride=c.p.ride
      this.full=!this.seen.has(this.ride)
      this.seen.add(this.ride)
    }
    if(flying(c.p.ride)&&c.air.rolling)this.since=c.time
    i.begin(v,art.lens)
    if(v.phase==='down'){
      this.pilot.clear(i)
      scores(i,c)
      down(i,c,v.prefs.markers)
      feed(i,c)
    }else{
      this.tracks.draw(i,v)
      if(v.prefs.markers&&c.dispatch)dropMarker(i,c)
      this.descent.update(c,dt)
      if(v.prefs.markers&&c.p.glide)this.descent.ground(i)
      aim(i,c)
      hurt(i,v)
      instruments(i,v,this.survey,this.descent)
      if(performanceText&&(i.touch||i.w<726))i.edge=max(i.edge,25)
      const hp=c.p.hp/c.p.maxHp
      if(hp>this.health)this.health=hp
      else if(c.time-c.p.lastDamage>.26)this.health=damp(this.health,hp,5.2,dt)
      loadout(i,v,this.health)
      if(!recovery(i,c,v.g.career.options.units))hints(i,v,c.time-this.since,this.full)
      if(!this.pilot.draw(i,v))alerts(i,v,message)
      feed(i,c)
      if(v.subtitle)radio(i,v)
      if(!v.subtitle||!i.mobile)rewards(i,c)
    }
    if(performanceText)i.text(performanceText,i.cx,i.h-12,13,paper,700,'center',true,i.w*.63)
  }
}
