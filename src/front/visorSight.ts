import {angle,clamp,sat,TAU} from '../math'
import type {View} from './panels'
import type {Campaign} from './gameplay'
import {flying,look,range,step} from './sides'
import {intercept,levelDrop,shells,target} from './ballistics'
import {transportId} from './airbridge'
import {distance} from './insignia'
import {warningBounds} from './visorSignals'
import {type Ink,paper,white,gold,warning,shadow,top,abs,min,max,cos,sin,hypot,round} from './visorInk'

/** Ink on the ocular belongs to the same perspective as the actual 3D
 * weapon. Keep the receiver's rim, blank the periphery and let the sight
 * settle before painting the graduations. */
function optic(i:Ink,c:Campaign){
  const {g,cx:x,cy:y,w,h,team,lens}=i
  const alpha=lens.scope
  if(!alpha)return
  const alien=c.p.side==='alien'
  const r=h*.352,bore=h*.268
  g.save();g.globalAlpha=alpha
  g.beginPath();g.rect(0,0,w,h);g.arc(x,y,r,0,TAU,true)
  g.fillStyle='#030709';g.fill('evenodd')
  const glass=g.createRadialGradient(x,y,bore*.28,x,y,r)
  glass.addColorStop(0,'#00000000')
  glass.addColorStop(.63,alien?'#3615290b':'#1630390b')
  glass.addColorStop(.91,'#050d1173')
  glass.addColorStop(1,'#030709')
  g.fillStyle=glass;g.fillRect(0,0,w,h)
  i.ring(x,y,r+1.5,'#272e33',3.3)
  i.ring(x,y,r+6,'#080d12',4)
  i.ring(x,y,r+9,'#354048',1)
  g.translate(x,y)
  g.beginPath()
  for(let n=0;n<120;n++){
    const a=TAU*n/120,d=r+(n%10===0?18.5:n%5===0?15:11.5)
    g.moveTo(sin(a)*(r+9),cos(a)*(r+9));g.lineTo(sin(a)*d,cos(a)*d)
  }
  i.path(alien?'#b1668d':'#7c898c',1.38)
  for(let n=0;n<4;n++){
    const a=TAU*n/4
    if(alien)i.ring(0,0,r+16,team+'9b',2.4,a+.26,a+1.15)
    g.save();g.rotate(a)
    g.beginPath()
    g.moveTo(0,bore*.77);g.lineTo(0,7)
    for(let k=1;k<=8;k++){
      const d=k*bore*.079,b=k%2===0?bore*.026:bore*.016
      g.moveTo(-b,d);g.lineTo(b,d)
    }
    // Keep a fine light edge over deep woodland and a dark core over sky.
    i.path('#f3f5d960',2.55)
    i.path('#081119e6',1.36)
    i.box(-2.2,bore*.69,4.4,bore*.345,'#060d10')
    if(n===0){
      for(let k=2;k<=8;k+=2){
        const d=k*bore*.079
        i.text(String(k),bore*.071,d,max(9,min(14,bore*.052)),paper,700,'center',true)
      }
    }
    g.restore()
  }
  i.dot(0,0,max(1.7,i.thin*1.65),alien?team:'#ff9d55',true)
  g.restore()
}

function reticle(i:Ink,c:Campaign){
  const {g,ax:x,ay:y,lens,focal}=i
  const {p,weapons:w,turret:t}=c
  const hip=1-lens.aimAlpha,hand=c.onFoot,ring=hand&&w.weapon==='shotgun'
  const flight=flying(p.ride)
  const lock=hand?w.weapon==='launcher'&&lens.aimAlpha>.34&&w.ready&&w.mag.loaded>0:p.ride!=='tank'
  const load=hand?w.loading>0:t.loading>0
  const r=min(i.w,i.h)*.002
  const spread=focal*Math.tan(w.spread)
  const radius=max(4.5,min(ring?min(i.w,i.h)*.19:63,hand?spread+(ring?0:3):14+t.kick*7))
  const size=max(1.73,r)
  const tint=hand&&lens.aimAlpha<.7?white:i.team
  if(!c.armed||flight&&!c.air.canFire)return
  if(hand&&w.ready&&w.mag.loaded&&w.fireWait>0&&(ring||w.scoped)){
    // The arc follows the pump or bolt. On short screens, move it
    // above the crosshair to clear the first scope graduation.
    const r=max(25,min(i.w,i.h)*.035,ring?radius+8:0)
    const start=TAU*(i.short&&w.scoped?.634:.134),sweep=TAU*.232
    g.save()
    g.globalAlpha=.78*sat(w.fireWait*30)
    i.ring(x,y,r,shadow,3.8,start,start+sweep)
    i.ring(x,y,r,i.team,2.1,start,start+sweep*sat(1-w.fireWait/w.mag.profile.cycle))
    g.restore()
  }
  if(lens.scope>.5)return
  if(!hand&&(x<0||x>i.w||y<0||y>i.h||lens.cross.z>1||lens.cross.z< -1))return
  g.save()
  g.globalAlpha=load?.56:1
  if(lock){
    // Show the actual acquisition angle, independent of resolution, zoom
    // and aircraft speed. Light up only the four corners until contact.
    const cone=focal*Math.tan(hand?.106:flight?.2:.126)
    const extent=c.ball.tracker.progress>0?.48:.31
    for(let j=0;j<4;j++){
      const a=j*TAU*.25+TAU*.125
      i.ring(x,y,cone,'#0613226b',i.thin*3.1,a-extent,a+extent)
      i.ring(x,y,cone,i.team+'ce',i.thin*1.59,a-extent,a+extent)
    }
  }
  if(hand){
    if(lock&&lens.aimAlpha>.94&&!c.ball.tracker.progress&&!c.ball.tracker.jammed){
      // Unlocked rockets retain gravity. The two lower stadia are for
      // level shots at 200 and 400 metres, offset by the in-game drop.
      const step=focal*levelDrop('launcher',200)
      for(const n of [1,2]){
        const tick=y+n*step
        if(tick-y<6)continue
        i.box(x-5,tick-1.6,10,3.2,shadow)
        i.box(x-5,tick-.7,10,1.4,tint)
        if(step>=12||n===2)i.text(String(200*n),x+10,tick,10.5,paper,700,'left',true)
      }
    }
    const unsettled=lock?0:.39*sat((spread-4)/8)
    if((ring||hip>.015||unsettled)&&!load&&w.drawn<.12){
      g.globalAlpha=ring?.52+.43*hip:max(hip*.95,unsettled)
      if(ring){
        for(let j=0;j<4;j++){
          const a=j*TAU*.25
          i.ring(x,y,radius,tint,size,a-.441,a+.441,true)
        }
      }else{
        const len=max(6,r*4)
        g.beginPath()
        for(let j=0;j<4;j++){
          const a=j*TAU*.25,b=sin(a),d=cos(a)
          g.moveTo(x+b*radius,y+d*radius)
          g.lineTo(x+b*(radius+len),y+d*(radius+len))
        }
        i.path(white,size,true)
      }
      g.globalAlpha=1
    }
    i.dot(x,y,hip<.5?size*1.21:size*.88,tint,true)
  }else{
    // Segmented gun ring contracts as the breech returns to battery.
    const bore=radius+(flight?3:0)+max(0,t.next/t.profile.span)*4
    for(let k=0;k<4;k++){
      const a=k*TAU*.25
      i.ring(x,y,bore,tint,i.thin*1.65,a+.177,a+1.394,true)
    }
    g.beginPath()
    for(const s of [-1,1]){
      g.moveTo(x+s*(bore-4),y);g.lineTo(x+s*(bore+13),y)
    }
    g.moveTo(x,y+bore-4);g.lineTo(x,y+bore+9)
    i.path(paper,1.9,true)
    i.dot(x,y,2,white,true)
    if(t.weapon==='cannon'){
      // Sight ladder for the gravity in shells.cannon. Tick numbers
      // denote hundreds of metres along a level bore.
      g.beginPath()
      for(let n=2;n<=6;n++){
        const d=focal*levelDrop('cannon',n*100)
        if(d<=bore+11)continue
        const l=n%2===0?8:4
        g.moveTo(x-l,y+d);g.lineTo(x+l,y+d)
        if(n%2===0)i.text(String(n),x+15,y+d,11.5,tint,700,'left',true)
      }
      i.path(tint,i.thin*1.5,true)
    }
  }
  g.restore()
}

function seeker(i:Ink,c:Campaign){
  const t=c.ball.tracker
  if(!(t.progress||t.jammed&&c.onFoot)||t.id<0)return
  const body=target(c.war,t.id)
  if(!body||body.epoch!==t.epoch||!i.project(body))return
  const {g,x,y}=i
  const origin=c.centre,metres=range(origin,body)
  const r=clamp(i.focal*body.radius/max(1,metres)+6,16,min(i.w,i.h)*.137)
  const chance=c.onFoot?t.launcherWindow(c.war,origin,body):undefined
  const tint=t.jammed?warning:t.locked&&chance!=='wait'?i.team:gold
  g.save()
  g.beginPath()
  const k=t.locked?r*.5:r*.32
  for(const a of [-1,1])for(const b of [-1,1]){
    g.moveTo(x+a*k,y+b*r);g.lineTo(x+a*r,y+b*r);g.lineTo(x+a*r,y+b*k)
  }
  i.path(tint,2.1,true)
  if(!t.locked)i.ring(x,y,r+3,tint,2.5,top,top+TAU*t.progress,true)
  if(body.defence&&body.defence.hull<1){
    const w=clamp(r*1.6,32,64)
    i.box(x-w*.5-1,y+r+4,w+2,5,shadow)
    i.box(x-w*.5,y+r+5,w*body.defence.hull,3,body.defence.hull<.4?warning:paper)
  }
  const guide=t.locked&&!c.onFoot&&i.project(intercept(origin,body,shells[c.turret.weapon].speed))
  const dx=i.x-x,dy=i.y-y,d=hypot(dx,dy)
  // Try the closest free edge. A lock box and lead circle can coincide
  // in a head-on merge, and a call for decoys always takes precedence.
  const sky=flying(c.p.ride)
  const alert=sky&&c.air.danger>0?warningBounds(i,c):undefined
  const award=i.mobile&&c.awards[0]&&c.time-c.awards[0].time<2.65
  const edge=x<i.ax?-1:1,up=y-r-18,down=y+r+(body.defence&&body.defence.hull<1?25:18)
  for(let n=0;n<6;n++){
    const tx=clamp(x+(n<2?0:n%2?-edge:edge)*(r+85),68,i.w-68)
    const ty=n===0?up:n===1?down:n<=3?y:y<i.ay?down:up
    if(ty<max(i.mobile?122:0,i.h*.179)||ty>i.h*(sky&&i.lens.cockpit?.609:.811))continue
    if(abs(i.ax-tx)<101&&abs(i.ay-ty)<51)continue
    if(guide&&abs(i.x-tx)<81&&abs(ty-i.y)<27)continue
    if(alert&&abs(ty-alert.y)<alert.bh*.5+17&&abs(tx-alert.cx)<alert.bw*.5+93)continue
    if(award&&abs(ty-i.h*.653)<30&&abs(tx-i.cx)<min(i.w*.2,137)+68)continue
    if(i.touch&&ty>i.h*.49&&ty<i.h*.637&&tx<i.w*.32+61)continue
    if(c.time-c.lastHit<.52&&abs(tx-(i.ax+45))<90&&abs(i.ay-ty)<42)continue
    if(abs(tx-x)<r+52&&abs(ty-y)<r+14)continue
    const mode=t.jammed?'DECOY':chance==='wait'?'HOLD':chance?'FIRE':t.locked?'LOCK':'TRACK'
    const tag=t.id>=transportId?'LIFT   /   ':''
    i.prompt(tag+mode+'   '+distance(metres),tx,ty,tag?164:129,12.7,'',tint)
    break
  }
  if(guide&&d>11){
    if(d>r+15){
      g.setLineDash([3.5,4])
      g.beginPath();g.moveTo(x+dx*(r+3)/d,y+dy*(r+3)/d)
      g.lineTo(i.x-dx*10/d,i.y-dy*10/d)
      i.path(paper,1.4,true)
      g.setLineDash([])
    }
    i.ring(i.x,i.y,7.45,c.p.ads>.43?i.team:paper,1.9,top,top+TAU,true)
    i.dot(i.x,i.y,1.65,white,true)
  }
  g.restore()
}

function director(i:Ink,c:Campaign){
  const {air,p}=c
  if(!flying(p.ride)||!air.canFire)return
  const {g,ax:x,ay:y,cx,cy}=i
  const h=air.headingError,v=air.pitchError
  if(abs(h)+abs(v)<.021)return
  const guide=look(p.heading+clamp(h,-.48,.48),p.pitch+clamp(v,-.31,.31))
  i.project(step(p,guide,496))
  const dx=i.x-x,dy=i.y-y,d=hypot(dx,dy)
  if(d<34)return
  const t=min(1,cx*.55/d,cy*.54/d)
  const px=x+dx*t,py=y+dy*t
  g.save()
  g.globalAlpha=.72*sat((d-34)/57)
  g.beginPath();g.moveTo(x+dx*28/d,y+dy*28/d);g.lineTo(px-dx*7/d,py-dy*7/d)
  i.path(white,i.thin*.88,true)
  i.ring(px,py,6.1,white,1.35,top,top+TAU,true)
  g.restore()
}

/** A short, local confirmation at the sight. Longer-lived awards appear
 * at the screen edge so successive hits never hide the next target. */
function contact(i:Ink,c:Campaign){
  const age=c.time-c.lastHit
  if(age<0||age>.51||!c.armed)return
  const {g,ax:x,ay:y}=i
  const lethal=c.lastKill===c.lastHit
  const punch=1-sat(age/.23),tint=lethal?gold:c.headshot?warning:paper
  g.save()
  g.globalAlpha=sat((.51-age)*5.5)
  const r=lethal?7.3:5.7,length=lethal?9.3:5.7
  g.beginPath()
  for(const a of [-1,1])for(const b of [-1,1]){
    g.moveTo(x+a*r,y+b*r);g.lineTo(x+a*(r+length+punch*3.1),y+b*(r+length+punch*3.1))
  }
  i.path(tint,lethal?3.7:2.1,true)
  const n=round(c.lastDamage)
  if(n>0)i.text(String(n),x+29,i.short||y<i.h*.36?y+31-punch*7:y-25+punch*8,lethal?17:15,tint,800,'left',true)
  g.restore()
}

export function hurt(i:Ink,v:View){
  const c=v.c,p=c.p
  const danger=sat((.29-p.hp/p.maxHp)*6)
  const age=c.time-p.lastDamage,hit=p.damagePulse
  if(!danger&&!hit&&age>=1.55)return
  const {g,cx,cy,w,h}=i
  const spin=v.prefs.motion
  g.save()
  if(danger||hit){
    g.save()
    g.translate(cx,cy);g.scale(cx,cy)
    const edge=g.createRadialGradient(0,0,.47,0,0,1.26)
    edge.addColorStop(0,'#2d061300');edge.addColorStop(.58,'#6a00172d')
    edge.addColorStop(.84,'#7405188a');edge.addColorStop(1,'#6b041aca')
    g.fillStyle=edge
    g.globalAlpha=sat((.53+.081*spin*sin(c.time*4.77))*danger+.8*hit)
    g.fillRect(-1,-1,2,2)
    g.restore()
  }
  if(age<1.55&&p.damageFrom){
    const d=p.damageFrom
    const a=top+angle(Math.atan2(d.x-p.x,p.z-d.z)-i.lens.heading)
    const r=clamp(min(w,h)*.154,54,143)
    const mid=r+8.1+hit*spin*5
    g.globalAlpha=sat((1.55-age)*1.48)
    i.ring(cx,cy,r,'#f94e32',3.3, a-.31,a+.31,true)
    g.translate(cx,cy);g.rotate(a)
    g.beginPath()
    g.moveTo(mid+9,0);g.lineTo(mid-2,-7)
    g.lineTo(mid,0);g.lineTo(mid-2,7);g.closePath()
    g.strokeStyle=shadow;g.lineWidth=2;g.stroke()
    g.fillStyle=warning;g.fill()
  }
  g.restore()
}

export function aim(i:Ink,c:Campaign){
  optic(i,c)
  director(i,c)
  reticle(i,c)
  seeker(i,c)
  contact(i,c)
}
