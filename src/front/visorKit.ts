import {sat} from '../math'
import type {Campaign} from './gameplay'
import type {View} from './panels'
import {arms} from './arsenal'
import {armour,flying,title} from './sides'
import {type Ink,pane,paper,white,gold,warning,mist,ink,countdown,ceil,min,max,round} from './visorInk'

function speed(v:View){
  const c=v.c,units=v.g.career.options.units
  const metres=flying(c.p.ride)?c.air.speed:c.p.speed
  return String(round(metres*(units==='mph'?2.236936:3.6)))
}
function ammo(c:Campaign){
  const foot=c.onFoot,w=c.weapons,t=c.turret
  const count=foot?w.mag.loaded:t.stock
  const reserve=foot?w.mag.reserve:Infinity
  const capacity=foot?w.mag.profile.clip:t.profile.mag
  const seconds=foot?w.loading:t.loading
  const progress=foot?w.reload:t.reload
  const color=seconds?gold:!count?warning:count/capacity<.25?gold:white
  return {count,reserve:Number.isFinite(reserve)?String(reserve):'∞',seconds,progress,color}
}
function charge(i:Ink,x:number,y:number,length:number,value:number,color:string,size=6,recent=0){
  const w=length/10
  i.box(x,y,length,size,'#c7e5df35')
  if(recent>value)i.box(x,y,length*sat(recent),size,warning)
  i.box(x,y,length*sat(value),size,color)
  for(let n=1;n<10;n++)i.box(x+n*w-1,y,2,size,pane)
}
function plus(i:Ink,x:number,y:number,color:string){
  i.box(x-7,y-2.33,14,4.66,color)
  i.box(x-2.33,y-7,4.66,14,color)
}
function shield(i:Ink,x:number,y:number,color:string){
  const g=i.g
  g.beginPath();g.moveTo(x-7,y-6)
  g.lineTo(x,y-8);g.lineTo(x+7,y-6);g.lineTo(x+7,y+1)
  g.lineTo(x,y+8);g.lineTo(x-7,y+1);g.closePath()
  i.path(color,2)
}
function health(i:Ink,c:Campaign,x:number,y:number,w:number,recent:number){
  const {p}=c
  const n=sat(p.hp/p.maxHp),band=n<=.284?warning:n<=.51?gold:i.team
  i.box(x,y,w,34,pane)
  if(c.onFoot)plus(i,x+20,y+17,band)
  else shield(i,x+20,y+17,band)
  i.text(String(ceil(p.hp)),x+37,y+17.5,19,white,800,'left')
  charge(i,x+87,y+13,w-101,n,band,8,recent)
}
function grenade(i:Ink,x:number,y:number,tint:string){
  const g=i.g
  i.dot(x,y+2,6,tint)
  g.beginPath();g.moveTo(x-2,y-6);g.lineTo(x+3,y-6);g.lineTo(x+9,y+1)
  i.path(tint,1.9)
  i.ring(x-4,y-5,2.4,tint,1.55)
}
function rocket(i:Ink,x:number,y:number,tint:string){
  const g=i.g
  g.save();g.translate(x,y);g.rotate(.66)
  g.beginPath();g.moveTo(0,-10);g.lineTo(2.5,-4)
  g.lineTo(2.5,2);g.lineTo(5,7);g.lineTo(2,7)
  g.lineTo(0,5);g.lineTo(-2,7);g.lineTo(-5,7)
  g.lineTo(-2.5,2);g.lineTo(-2.5,-4);g.closePath()
  g.fillStyle=tint;g.fill()
  g.restore()
}
const guided=(c:Campaign)=>!c.onFoot&&c.armed&&c.p.ride!=='tank'

/** One supply, multiple presentations. Never advertise a guided round in
 * the tank, or a spare rocket in the case of a pending magazine change. */
function weapon(i:Ink,c:Campaign,x:number,y:number,w:number){
  const a=ammo(c),t=c.turret,f=c.onFoot,hasPod=guided(c)
  const name=arms[c.p.side][c.gun].toUpperCase()
  i.box(x,y,w,79,pane)
  i.box(x,y,3,79,i.team)
  const icon=f?i.key(String(c.weapons.slot+1),'↕'):''
  if(icon){
    i.box(x+15,y+12,21,19,i.team)
    i.text(icon,x+25.5,y+22,13,ink,800)
  }
  i.text(name,x+(icon?45:15),y+22,15.1,paper,800,'left',false,w-(icon?131:106))
  const key=f?i.key('G','LB'):hasPod?i.key('SPACE','A'):''
  if(f||hasPod){
    const qty=f?c.weapons.grenades:t.missiles
    const tint=qty?(!f&&t.salvo>0?gold:paper):mist+'a8'
    const tag=!f&&!qty?countdown(t.refill):key
    i.text(tag,x+w-53,y+22,11.7,tint,800,'right')
    if(f)grenade(i,x+w-39,y+21,tint)
    else rocket(i,x+w-39,y+21,tint)
    i.text(String(qty),x+w-15,y+22,14.7,tint,800,'right')
    if(!f&&t.refill>0){
      const seconds=flying(c.p.ride)?6.6:8
      i.box(x+w-48,y+33,34*sat(1-t.refill/seconds),2,gold)
    }
  }
  i.text(String(a.count),x+14,y+55,40,a.color,900,'left')
  i.text('/  '+a.reserve,x+85,y+58,18,mist,700,'left',false,59)
  const action=f?c.weapons.mag.profile.auto?'AUTO':'SINGLE':t.weapon==='cannon'||t.weapon==='plasma'?
    t.next>0?countdown(t.next):'READY':'AUTO'
  const state=a.seconds?countdown(a.seconds):!a.count&&a.reserve==='0'?'EMPTY':action
  i.text(state,x+w-15,y+58,13.3,a.seconds?gold:a.color,800,'right')
  if(a.seconds){
    i.box(x+4,y+76,(w-4)*a.progress,3,gold)
  }
}

function chassis(i:Ink,v:View,x:number,y:number,w:number){
  const c=v.c,p=c.p
  const jet=flying(p.ride),unit=v.g.career.options.units.toUpperCase()
  const boost=jet?c.air.boost:c.road.turbo
  const hot=jet?c.air.boosting:c.road.boosted
  i.box(x,y,w,60,pane)
  i.text(speed(v),x+13,y+20,25,white,900,'left')
  i.text(unit,x+77,y+22,11.9,mist,800,'left')
  if(jet){
    const agl=String(max(0,round(c.air.recovery.altitude)))+' m AGL'
    i.text(agl,x+w-14,y+21,13.6,c.air.pullUp?warning:paper,800,'right')
  }else{
    i.text(title[p.ride].toUpperCase(),x+w-13,y+21,14.3,paper,800,'right',false,96)
  }
  const tone=hot?gold:i.team
  i.text('BOOST',x+14,y+46,11.5,tone,800,'left')
  charge(i,x+68,y+42,jet?w-169:w-82,boost,tone)
  if(jet){
    const ready=c.air.flare===0
    const tag=ready?'DECOY':countdown(c.air.flare)
    i.text(i.key('Q','RB')+'   '+tag,x+w-13,y+46,11.9,ready?paper:gold,800,'right')
  }
}

function drive(i:Ink,v:View,x:number,y:number,w:number){
  const car=v.c.car,rev=sat(car.rpm/car.spec.redline)
  i.box(x,y,w,94,pane)
  i.text(v.g.career.car.model.toUpperCase(),x+14,y+20,13.6,paper,800,'left',false,w-52)
  i.text(speed(v),x+12,y+59,47,white,900,'left')
  i.text(v.g.career.options.units.toUpperCase(),x+123,y+66,13.6,mist,800,'left')
  i.box(x+w-53,y+37,40,37,i.team,3)
  i.text(car.gear<0?'R':String(car.gear),x+w-33,y+56,25,ink,900)
  charge(i,x+13,y+82,w-26,rev,rev>.924?warning:i.team,5.6)
}

function portable(i:Ink,v:View){
  const c=v.c,p=c.p
  const flight=flying(p.ride),ground=armour(p.ride)
  const across=i.touch||i.w<726
  const w=across?min(284,i.w*(i.touch?.34:.53)):221,brief=w<195
  const x=across?i.cx-w*.5:i.w-i.left-w
  const y=i.h-i.edge-52
  const hp=sat(p.hp/p.maxHp),tint=hp<.28?warning:i.team
  i.box(x,y,w,52,pane)
  i.box(x,y+48,w*hp,4,tint)
  const a=ammo(c)
  if(c.armed){
    const val=String(a.count)+' / '+a.reserve
    i.text(a.seconds?countdown(a.seconds):val,x+9,y+14,brief?14.5:17,a.color,800,'left',false,w*.53)
    if(a.seconds)i.box(x,y,w*a.progress,2,gold)
    const n=c.onFoot?c.weapons.grenades:c.turret.missiles
    if(c.onFoot||guided(c)){
      if(c.onFoot)grenade(i,x+w-38,y+13,paper)
      else rocket(i,x+w-38,y+13,paper)
      i.text(String(n),x+w-13,y+14,14.4,white,800,'right')
    }
  }else{
    i.text(speed(v)+' '+v.g.career.options.units,x+9,y+14,16.3,white,800,'left')
    i.text(c.car.gear<0?'R':String(c.car.gear),x+w-12,y+14,15,i.team,800,'right')
  }
  const label=flight?speed(v)+'  ·  '+round(c.air.agl)+' m':ground?speed(v)+' '+v.g.career.options.units:
    c.onFoot?arms[p.side][c.gun]:title.car
  i.text(label,x+9,y+35,12.8,paper,700,'left',false,w-76)
  i.text('+ '+String(ceil(p.hp)),x+w-10,y+35,14.7,tint,800,'right')
}

export function loadout(i:Ink,v:View,recent:number){
  const c=v.c
  if(i.mobile){portable(i,v);return}
  const w=min(251,i.w*.202),x=i.w-i.left-w,b=i.h-i.edge
  health(i,c,x,b-34,w,recent)
  if(c.armed){
    weapon(i,c,x,b-116,w)
    if(!c.onFoot)chassis(i,v,x,b-179,w)
  }else drive(i,v,x,b-131,w)
  if(c.healingNow||c.p.invulnerable){
    const label=c.healingNow?c.onFoot?'Healing':'Repairing':'Protected   '+countdown(c.p.protectedFor)
    const y=b-(c.onFoot?132:c.armed?195:147)
    i.text(label,x+w,y,13.2,i.team,800,'right',true)
  }
}
