import type {Atlas} from '../ui/atlas'
import {WIDTH,DEPTH} from '../world/terrain'
import {TAU,clamp,sat,type XZ} from '../math'
import type {BattlePoint,Side} from './battleTypes'
import {crest,faction} from './sides'
import type {Campaign} from './gameplay'
import {stations} from '../race/airspace'
import {carrier,frigate,destroyer,shipMark} from '../world/flotilla'
import {sections} from './deck'
import {act,shape} from './insignia'
import {activity} from './intelligence'

type Pen=CanvasRenderingContext2D
const {min,max,cos,sin,abs}=Math
const cx=WIDTH*.492,cz=DEPTH*.496
const grain='#091a22'

/** Nearest post to each piece of land, clipped to Bornholm's actual
 * coastline. Control markers are local circles, much smaller than the
 * surrounding region the team holds on the overview. */
function jurisdiction(p:BattlePoint,points:BattlePoint[]){
  let poly:XZ[]=[{x:0,z:0},{x:WIDTH,z:0},{x:WIDTH,z:DEPTH},{x:0,z:DEPTH}]
  for(const a of points){
    if(a===p)continue
    const next:XZ[]=[],x0=(p.x+a.x)/2,z0=(p.z+a.z)/2
    const f=(v:XZ)=>(v.x-x0)*(a.x-p.x)+(v.z-z0)*(a.z-p.z)
    let u=poly.at(-1)!,s=f(u)
    for(const v of poly){
      const t=f(v)
      if(s*t<0){
        const d=s/(s-t)
        next.push({x:u.x+(v.x-u.x)*d,z:u.z+(v.z-u.z)*d})
      }
      if(t<=0)next.push(v)
      u=v;s=t
    }
    poly=next
  }
  const path=new Path2D()
  for(const a of poly)path.lineTo(a.x,a.z)
  path.closePath()
  return path
}

export const feet=(q:BattlePoint,side:Side)=>q[side]+(q[side]===1?' unit':' units')
export const status=(q:BattlePoint,side:Side)=>q.contested?'Contested':
  q.owner==='neutral'?(q[side]?'Capturing':'Neutral'):q.owner===side?'Held':'Hostile'
export const nearestPoint=(c:Campaign,p:XZ)=>{
  let best=Infinity,at=c.war.points[0]
  for(const a of c.war.points){
    const d=(p.x-a.x)**2+(p.z-a.z)**2
    if(d<best){at=a;best=d}
  }
  return at
}
export const available=(c:Campaign,side:Side,q:BattlePoint)=>c.war.canSpawn(side,q.id)

function dot(g:Pen,x:number,y:number,r:number,fill:string|CanvasGradient,stroke?:string,width=1){
  g.beginPath();g.arc(x,y,r,0,TAU)
  g.fillStyle=fill;g.fill()
  if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke()}
}
function arrow(g:Pen,p:XZ,h:number,s:number,fill:string){
  g.save();g.translate(p.x,p.z);g.rotate(h);g.scale(s,s)
  g.beginPath();g.moveTo(0,-1);g.lineTo(.636,.87);g.lineTo(0,.543);g.lineTo(-.636,.87)
  g.closePath()
  g.strokeStyle='#041420';g.lineWidth=.38;g.stroke()
  g.fillStyle=fill;g.fill();g.restore()
}
/** Unlike moving contacts a ready aircraft is shown as a gold planform. */
function stand(g:Pen,x:number,y:number,heading:number){
  g.save();g.translate(x,y);g.rotate(heading)
  g.fillStyle='#ffdc87';g.strokeStyle=grain;g.lineWidth=1.7;g.lineJoin='round'
  g.beginPath();g.moveTo(0,-8);g.lineTo(1.7,-2);g.lineTo(7,1);g.lineTo(7,3)
  g.lineTo(1.25,2);g.lineTo(1.25,4);g.lineTo(3.2,6);g.lineTo(0,5.5)
  g.lineTo(-3.2,6);g.lineTo(-1.25,4);g.lineTo(-1.25,2);g.lineTo(-7,3)
  g.lineTo(-7,1);g.lineTo(-1.7,-2);g.closePath();g.stroke();g.fill()
  g.restore()
}

function grid(g:Pen,w:number,h:number,unit:number){
  const gap=max(25,unit)
  g.save()
  g.beginPath()
  for(let i=0;i<w+gap*2;i+=gap){
    const x=(w*.5)%gap+i+.5
    g.moveTo(x,0);g.lineTo(x,h)
  }
  for(let i=0;i<h+gap*2;i+=gap){
    const y=(h*.5)%gap+i+.5
    g.moveTo(0,y);g.lineTo(w,y)
  }
  g.strokeStyle='#b9e8ef13';g.lineWidth=1;g.stroke()
  g.restore()
}
const outline=sections.map(([y,,right])=>shipMark(carrier,right,y,0)).concat(
  sections.map(([y,left])=>shipMark(carrier,-left,y,0)).reverse())

/** The coastline chart has no moving objects. Add the actual vessels,
 * launch line and the pilot's selected approach in the rotating layer. */
function fleet(g:Pen,c:Campaign,span:number,k:number){
  const {p,air}=c,r=air.recovery
  const dx=(v:XZ)=>k*(v.x-p.x),dy=(v:XZ)=>k*(v.z-p.z)
  const near=(v:XZ,pad:number)=>Math.abs(v.x-p.x)<span+pad&&Math.abs(v.z-p.z)<span+pad
  if(near(carrier,185)){
    g.beginPath()
    for(const q of outline)g.lineTo(dx(q),dy(q))
    g.closePath()
    g.fillStyle='#496878';g.fill()
    g.strokeStyle='#acc9d6';g.lineWidth=1.2;g.stroke()
    g.save()
    g.translate(dx(carrier),dy(carrier));g.rotate(carrier.heading)
    g.lineWidth=1;g.strokeStyle='#efe2b6cc'
    g.beginPath();g.moveTo(-2*k,148*k);g.lineTo(-34*k,-60*k);g.stroke()
    g.fillStyle='#d5e0dc'
    g.fillRect(18*k,-7*k,14*k,26*k)
    for(const x of [9.4,-10.2])g.fillRect(k*x,-152*k,max(.85,k*1.7),102*k)
    g.restore()
  }
  for(const ship of [destroyer,frigate])if(near(ship,100)){
    g.save()
    g.translate(dx(ship),dy(ship));g.rotate(ship.heading)
    g.fillStyle='#7d9ba4'
    const size=k*(ship===frigate?69:78)
    g.beginPath();g.moveTo(0,-size);g.lineTo(-size*.13,-size*.54)
    g.lineTo(-size*.12,size);g.lineTo(size*.12,size);g.lineTo(size*.13,-size*.54)
    g.fill();g.restore()
  }
  if(air.parked&&near(air.parked,8)){
    dot(g,dx(air.parked),dy(air.parked),min(11,max(5,9*k)),'#f8da7938','#ffedb9',1.45)
  }
  if(p.ride==='jet'&&(r.phase==='armed'||r.phase==='final')){
    g.save()
    const {heading:h,touchdown:t}=r
    g.strokeStyle='#b8fff0';g.lineWidth=1.62
    g.beginPath();g.moveTo(dx(t),dy(t))
    g.lineTo(dx(t)-k*950*sin(h),dy(t)+k*950*cos(h))
    g.setLineDash([5,4]);g.stroke();g.restore()
    dot(g,dx(r),dy(r),r.aligning||r.phase==='final'?8.1:4.4,'#47ecbc78','#bafff7',1.8)
    arrow(g,{x:dx(t),z:dy(t)},h,6.2,'#bafff7')
  }
}

/** The two scales share a cartographic source with racing. The radar
 * caches a larger neighbourhood and rotates the already drawn tiles. */
export class Survey {
  private neighbourhood=document.createElement('canvas')
  private lastX=-1e4
  private lastZ=-1e4
  private lastK=0
  private coast=new Path2D()
  private regions:Path2D[]=[]
  private links=new Map<number,Path2D>()
  private width=0
  private height=0
  private scale=0
  private key=''
  private print=document.createElement('canvas')
  constructor(private atlas:Atlas){
    for(const a of atlas.drive.net.coast)this.coast.lineTo(a.x,a.z)
    this.coast.closePath()
    this.neighbourhood.width=this.neighbourhood.height=692
  }
  private physical(w:number,h:number,k:number,dpr:number){
    const id=[w,h,k,dpr].join()
    if(this.key===id)return
    this.key=id
    this.print.width=Math.round(w*dpr);this.print.height=Math.round(h*dpr)
    const g=this.print.getContext('2d')!
    g.scale(dpr,dpr)
    const sea=g.createRadialGradient(w*.52,h*.54,4,w*.52,h*.54,Math.max(w,h)*.69)
    sea.addColorStop(0,'#1c4351');sea.addColorStop(.71,'#0e2936');sea.addColorStop(1,'#081822')
    g.fillStyle=sea;g.fillRect(0,0,w,h)
    g.save()
    g.translate(w/2,h/2);g.scale(k,k);g.translate(-cx,-cz)
    this.atlas.base(g,cx,cz,w,h,k)
    g.restore()
    grid(g,w,h,1000*k)
    g.textAlign='center';g.fillStyle='#beedf667';g.font='800 '+clamp(w*.0118,9,13)+'px Montserrat'
    if(w>380){
      g.fillText('B A L T I C   S E A',w*.211,h*.825)
      g.fillText('Ø S T E R S Ø E N',w*.812,h*.196)
    }
  }
  loc(p:XZ){
    return {x:(p.x-cx)*this.scale+this.width*.5,y:(p.z-cz)*this.scale+this.height*.5}
  }
  /** Button centres and all painted routes are in the same CSS units. */
  map(node:HTMLElement,c:Campaign,side:Side,focus:number,orders:boolean,deck=false){
    const canvas=node.querySelector('canvas')!,box=node.getBoundingClientRect()
    const w=this.width=box.width,h=this.height=box.height
    if(!w||!h)return
    const dpr=min(2,max(1,devicePixelRatio)),g=canvas.getContext('2d')!
    if(canvas.width!==Math.round(w*dpr))canvas.width=Math.round(w*dpr)
    if(canvas.height!==Math.round(h*dpr))canvas.height=Math.round(h*dpr)
    const k=this.scale=min(w*.933/WIDTH,h*.96/DEPTH)
    const points=c.war.points,active=points[focus]
    this.physical(w,h,k,dpr)
    g.setTransform(1,0,0,1,0,0);g.drawImage(this.print,0,0)
    g.setTransform(dpr,0,0,dpr,0,0)
    g.save();g.translate(w/2,h/2);g.scale(k,k);g.translate(-cx,-cz)
    if(!this.regions.length)this.regions=points.map(p=>jurisdiction(p,points))
    g.save()
    g.clip(this.coast)
    g.fillStyle='#091422';g.globalAlpha=.36;g.fill(this.coast)
    for(const a of points){
      const tone=crest[a.owner]
      g.globalAlpha=a===active?.354:a.owner==='neutral'?.049:.17
      g.fillStyle=tone;g.fill(this.regions[a.id])
      g.globalAlpha=a===active?.88:.48
      g.lineWidth=(a===active?1.38:.64)/k;g.strokeStyle=tone;g.stroke(this.regions[a.id])
    }
    g.restore()
    g.lineCap='round'
    for(const a of points)for(const id of a.links){
      if(a.id>=id)continue
      const b=points[id],chosen=a===active||b===active
      const key=a.id*100+b.id
      let path=this.links.get(key)
      if(!path){
        path=new Path2D()
        path.moveTo(a.x,a.z)
        for(const v of c.war.land.path(a.id,b.id))path.lineTo(v.x,v.z)
        path.lineTo(b.x,b.z)
        this.links.set(key,path)
      }
      g.lineWidth=(chosen?3.4:2.3)/k;g.strokeStyle='#00192391';g.stroke(path)
      g.setLineDash([4/k,4/k])
      g.lineWidth=(chosen?1.85:.95)/k
      g.strokeStyle=chosen?'#fdf6cfca':'#def9ff75';g.stroke(path)
      g.setLineDash([])
    }
    // Indicate the intensity on both approaches, not just boots already
    // inside the capture radius. Keep the centre clear for the map pins.
    const areas=points.map(a=>activity(c.war,a))
    for(const a of points){
      const f=areas[a.id],push=c.war.offensive?.point===a.id
      if(!push&&!(f.alien&&f.human))continue
      const r=clamp(min(w,h)*.041,16,30)
      const size=r+min(19,(f.alien+f.human)*.6)
      const light=g.createRadialGradient(a.x,a.z,r*.65/k,a.x,a.z,size*1.63/k)
      light.addColorStop(0,push?'#ffba3ee5':f.firing?'#ff954599':'#ffc16560')
      light.addColorStop(1,'#c7590500')
      dot(g,a.x,a.z,size*1.63/k,light)
      if(push){
        g.lineWidth=2.2/k;g.strokeStyle='#ffdc7f'
        for(let i=0;i<4;i++){
          g.beginPath();g.arc(a.x,a.z,(r+10)/k,TAU*i/4-.44,TAU*i/4+.44);g.stroke()
        }
      }
    }
    for(const flight of c.war.drops){
      g.beginPath();g.moveTo(flight.x,flight.z);g.lineTo(flight.destination.x,flight.destination.z)
      g.strokeStyle=crest[flight.side]+'a8';g.lineWidth=1/k;g.setLineDash([8/k,4/k]);g.stroke()
      g.setLineDash([])
      arrow(g,flight,flight.heading,7/k,crest[flight.side])
    }
    for(const group of c.war.squads){
      if(!group.alive||group.order==='reserve')continue
      const col=crest[group.side],to=points[group.point],target=c.war.command?.squad===group.id
      if(target){
        g.strokeStyle='#fff5cb';g.lineWidth=1.6/k;g.setLineDash([4/k,3/k])
        g.beginPath();g.moveTo(group.x,group.z);g.lineTo(to.x,to.z);g.stroke();g.setLineDash([])
      }
      const dx=to.x-group.x,dz=to.z-group.z
      if((dx*dx+dz*dz)*k*k<18**2)continue
      if(target)dot(g,group.x,group.z,10/k,'#23485980','#f8dea0',1.5/k)
      if(group.order==='patrol'){
        dot(g,group.x,group.z,3.16/k,col,grain,.95/k)
      }else arrow(g,group,Math.atan2(dx,-dz),5.35/k,col)
    }
    if(!orders&&active&&active.owner===side&&!active.contested){
      const front=c.frontFor({x:active.x,z:active.z,side},active)
      if(front!==active){
        g.lineWidth=1.75/k;g.strokeStyle='#ffda8d'
        g.setLineDash([6/k,4/k]);g.beginPath();g.moveTo(active.x,active.z);g.lineTo(front.x,front.z);g.stroke();g.setLineDash([])
      }
    }
    if(c.alive&&orders){
      const pos=c.p
      for(const q of c.air.aircraft)if(q.engaged)
        arrow(g,q,q.heading,6.42/k,q.alien?'#f69ebfab':'#5cf1ddc2')
      if(active){
        g.strokeStyle='#fff';g.globalAlpha=.78;g.lineWidth=1.65/k
        g.setLineDash([5/k,5/k]);g.beginPath();g.moveTo(pos.x,pos.z);g.lineTo(active.x,active.z);g.stroke()
        g.setLineDash([]);g.globalAlpha=1
      }
      dot(g,pos.x,pos.z,15/k,'#b3c5fc57','#fff',1/k)
      arrow(g,pos,pos.aimHeading,9.3/k,'#fff')
    }
    g.restore()
    const tiny=w<416||h<430
    const el=node.querySelector<HTMLElement>('.iw-dots')!
    el.innerHTML=points.map(q=>{
      const pos=this.loc(q),held=available(c,side,q)
      const owner=faction[q.owner],pick=q.id===focus
      const pe=!tiny,align=pos.x>w*.71||q.id===4||q.id===1||q.id===3||q.id===5||q.id===12
      const base=pe&&q.id===(side==='human'?3:10)&&(!orders||c.apron.stands[side==='human'?0:2].available)
      const plane=base?shape(side==='human'?'jet':'fighter'):''
      const sector=areas[q.id],hot=!!(sector.human&&sector.alien)
      const label=pe?`<span class="iw-pin-name${align?' west':''}">${q.name}${plane}${hot?' <i class="iw-force">'+(sector.human+sector.alien)+'</i>':''}</span>`:''
      const pin=act('post-'+q.id,`<b>${q.label}</b>${label}`,
        'iw-pin'+(held||orders?' available':'')+(q.contested?' hot':''),pick,
        q.name+' · '+owner+(q.contested?' · Contested':'')+' · '+sector.human+' Guard, '+sector.alien+' Choir within 220 m')
      return `<span class="iw-post" style="--post:${crest[q.owner]};left:${pos.x.toFixed(2)}px;top:${pos.y.toFixed(2)}px">${pin}</span>`
    }).join('')
    const width=1000*k
    if(width>29){
      g.lineWidth=1.5;g.strokeStyle='#e7eede9c'
      g.beginPath();g.moveTo(22,h-20);g.lineTo(22,h-16);g.lineTo(22+width,h-16);g.lineTo(22+width,h-20);g.stroke()
      g.font='700 10px Montserrat';g.textAlign='left';g.fillStyle='#d5e4d7b3';g.fillText('1 km',22,h-26)
    }
    if(w>381&&h>368){
      const d=this.loc(stations.deck)
      if(d.x>26&&d.y>25){
        if(!orders&&side==='human'){
          const tag=act('map-ship',shape('jet'),'iw-ship',deck,'Carrier deck')
          el.insertAdjacentHTML('beforeend',`<span class="iw-post" style="left:${d.x}px;top:${d.y}px">${tag}</span>`)
          return
        }
        g.fillStyle='#9abdc5';g.textAlign='center';g.font='700 10px Montserrat'
        g.fillText('CV',d.x,d.y+17)
        g.save();g.translate(d.x,d.y);g.rotate(stations.deck.heading)
        g.beginPath();g.moveTo(0,-11);g.lineTo(-3,-6);g.lineTo(-3,6);g.lineTo(3,6);g.lineTo(3,-6)
        g.closePath();g.fill();g.restore()
      }
    }
  }
  radar(g:Pen,c:Campaign,x:number,y:number,radius:number,heading:number,span:number){
    const p=c.p,ctx=this.neighbourhood
    const k=radius/span,ratio=ctx.width*.241/span
    if(!this.lastK||ratio/this.lastK>1.3||ratio/this.lastK<.77||
      Math.hypot(p.x-this.lastX,p.z-this.lastZ)*this.lastK>87){
      const u=ctx.getContext('2d')!
      u.setTransform(1,0,0,1,0,0)
      u.fillStyle='#102d3a';u.fillRect(0,0,ctx.width,ctx.height)
      u.save()
      u.translate(ctx.width/2,ctx.height/2);u.scale(ratio,ratio);u.translate(-p.x,-p.z)
      this.atlas.base(u,p.x,p.z,ctx.width,ctx.height,ratio,true)
      u.restore()
      this.lastK=ratio;this.lastX=p.x;this.lastZ=p.z
    }
    g.save()
    g.translate(x,y)
    g.beginPath();g.arc(0,0,radius,0,TAU);g.clip()
    g.rotate(-heading)
    const r=ctx.width*.5*k/this.lastK
    g.drawImage(ctx,(this.lastX-p.x)*k-r,(this.lastZ-p.z)*k-r,2*r,2*r)
    g.fillStyle='#0718257e';g.fillRect(-radius,-radius,2*radius,2*radius)
    fleet(g,c,span,k)
    dot(g,0,0,radius*.549,'transparent','#d4e5e92b')
    g.beginPath();g.moveTo(0,0);g.arc(0,0,radius,-2.16,-.98)
    g.fillStyle='#d4ecfa22';g.fill()
    for(const q of c.war.points){
      const dx=k*(q.x-p.x),dy=k*(q.z-p.z),t=crest[q.owner]
      if(Math.hypot(dx,dy)>radius+k*q.radius)continue
      dot(g,dx,dy,q.radius*k,t+'26',t+'c8',1.4)
      dot(g,dx,dy,5.1,t,grain,1.3)
    }
    for(const d of c.war.drops){
      if(d.eta-c.time>8)continue
      const x=(d.destination.x-p.x)*k,y=(d.destination.z-p.z)*k
      if(x*x+y*y>radius*radius)continue
      const col=crest[d.side]
      if(c.war.command?.squad===d.squad)dot(g,x,y,11,'#23180833','#f8dea0',1.3)
      const r=6+3*((d.eta-c.time)%1)
      dot(g,x,y,r,col+'1a',col,1.3)
      dot(g,x,y,2.4,col)
    }
    for(const u of c.war.units){
      if(!u.hp||u.state==='aboard'||u.state==='mounted')continue
      const dx=(u.x-p.x)*k,dy=(u.z-p.z)*k
      if(abs(dx)>radius||abs(dy)>radius)continue
      const a=u.side===p.side,lit=a||u.state==='parked'||c.spot?.target===u.id||
        c.time-u.lastShot<2.1||(dx*dx+dy*dy)<(52*k)**2
      if(!lit)continue
      const t=u.state==='parked'?'#f9d996':crest[u.side]
      if(a&&u.squad===c.war.command?.squad)dot(g,dx,dy,u.vehicle?7.4:4.7,'#23180833','#f8dea0',1.26)
      if(u.vehicle)arrow(g,{x:dx,z:dy},u.heading,5.71,t)
      else dot(g,dx,dy,a?2.36:2.67,t,'#111a22',1.03)
    }
    for(const slot of c.apron.stands){
      if(!slot.available||slot.side!==p.side)continue
      const dx=(slot.x-p.x)*k,dy=(slot.z-p.z)*k
      if(dx*dx+dy*dy>(span>260?radius**2:(radius*2.35)**2))continue
      const scale=min(1,(radius-8.8)/(Math.hypot(dx,dy)||1))
      stand(g,dx*scale,dy*scale,slot.heading)
    }
    if(c.air.parked){
      const f=c.air.parked
      stand(g,(f.x-p.x)*k,(f.z-p.z)*k,f.heading)
    }
    if(c.road.hasCar)arrow(g,{x:(c.car.x-p.x)*k,z:(c.car.z-p.z)*k},c.car.heading,5.57,'#ffec9e')
    if(span>335)for(const u of c.air.aircraft){
      if(!u.engaged)continue
      arrow(g,{x:(u.x-p.x)*k,z:(u.z-p.z)*k},u.heading,4.52,crest[u.alien?'alien':'human'])
    }
    arrow(g,{x:0,z:0},p.heading,8.75,'#fff')
    g.restore()
    dot(g,x,y,radius,'transparent','#d8e5e488',1.5)
    if(c.order){
      const a=Math.atan2(c.order.x-p.x,p.z-c.order.z)-heading
      const s=min(radius-1,k*Math.hypot(c.order.x-p.x,c.order.z-p.z))
      const x0=x+sin(a)*s,y0=y-cos(a)*s
      dot(g,x0,y0,7.63,grain,'#ffe5a0',1.6)
      g.font='800 10px Montserrat';g.fillStyle='#ffe5a0';g.textAlign='center'
      g.fillText(c.order.label,x0,y0+3.25)
    }
    g.fillStyle='#fff';g.textAlign='center';g.font='700 10px Montserrat'
    g.fillText('N',x-sin(heading)*(radius+7),y-cos(heading)*(radius+7)+3)
  }
}
