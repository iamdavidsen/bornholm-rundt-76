import {PinPlanner} from '../race/pinCourse'
import {starsFor} from '../race/challenges'
import {challengePin} from './challenges'
import {destination} from '../race/sights'
import {TravelMap} from './trips'
import type {Trip} from '../race/trips'
import type {Drive} from '../race/drive'
import type {Event as RaceEvent,Category} from '../race/events'
import {categories} from '../race/events'
import {lineIndex, type RouteSample} from '../race/line'
import type {Car} from '../drive/physics'
import {playground} from '../world/playground'
import {airfield} from '../world/airfield'
import {WIDTH,DEPTH,PITCH,STRIDE} from '../world/terrain'
import type {Road} from '../world/network'
import type {Entry} from '../render/fleet'
import {distance,type XZ,clamp,ease} from '../math'

type Pen=CanvasRenderingContext2D
const PAD_ID=-1000,CHALLENGE_ID=-2000,VIA_ID=-3000
const field=['#194553','#768359','#a39b68','#375647','#dab782','#7f7368','#ad8570','#899767','#756d5d','#b6a777'].map(s=>parseInt(s.slice(1),16))
// In the same order as LAND in world/terrain, water through winter wheat.
// Terrain stays subdued enough for a road, checkpoint or car to read at a glance.
const relief=[0x1b5367,0x4d634b,0x746e43,0x233f36,0x9b835f,0x545754,0x4b5255,0x61714b,0x735e4d,0x867748]
const arms={gravel:'#65e8dc',tarmac:'#ffc35a'}
const colours={
  paper:'#fff6de',ink:'#0b2330',amber:'#ffc641',water:'#143844',track:'#7defee',dark:'#0a222d'
}
function path(line:readonly XZ[]){
  const p=new Path2D()
  if(!line.length)return p
  p.moveTo(line[0].x,line[0].z)
  for(let i=1;i<line.length;i++)p.lineTo(line[i].x,line[i].z)
  return p
}
function stroke(c:Pen,p:Path2D,color:string,w:number){
  c.strokeStyle=color;c.lineWidth=w;c.stroke(p)
}
function circle(c:Pen,x:number,y:number,r:number,fill:string){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill()
}
export function flagMark(c:Pen,kind:Category|'eclipse'|'split'){
  c.lineWidth=2;c.fillStyle=c.strokeStyle=colours.ink;c.lineJoin=c.lineCap='round'
  if(kind==='split'){
    c.stroke(new Path2D('M0 9V7C0 1 -3 -3 -9 -3M-5 -7 -9 -3 -5 1M4 9V-8M0 -4 4 -8 8 -4'))
  }else if(kind==='eclipse'){
    circle(c,0,0,5.25,colours.ink)
    c.stroke(new Path2D('M8 -2A8 8 0 1 1 4 -7 M6 -9v4 M4 -7h4'))
  }else if(kind==='rally'){
    c.stroke(new Path2D('M-9 5 -3 -6 3 5H-9M0 -1 4 -5 9 5H3'))
  }else if(kind==='cross'){
    circle(c,-5,-6,3,colours.ink)
    c.stroke(new Path2D('M-10 2c6 0 7-5 13-5q4 0 7 3M-10 7c6 0 7-5 13-5q4 0 7 3'))
  }else if(kind==='tour'){
    c.fill(new Path2D('M-9 -5 -4 -2 0 -7 4 -2 9 -5 6 4H-6ZM-6 5H6V7H-6Z'))
  }else if(kind==='circuit'){
    c.stroke(new Path2D('M-3 -5C4 -11 11 -3 5 2L0 6C-7 11 -12 3 -6 -2Z M-6 -4 -2 0'))
  }else if(kind==='duel'){
    c.stroke(new Path2D('M-6 6 6 -6 M-6 -6 6 6 M-7 2 -2 7 M2 7 7 2'))
  }else{
    c.stroke(new Path2D('M-5 7V-7H7L5 -3 7 2H-5'))
    for(let i=0;i<3;i++)c.fillRect(-5+i*4,-7+(i%2)*4.5,4,4.5)
  }
}
function star(c:Pen,x:number,y:number,r:number,fill:string){
  c.save();c.translate(x,y)
  c.beginPath()
  for(let i=0;i<10;i++){
    const t=i*Math.PI/5,d=i%2?r*.48:r
    c.lineTo(d*Math.sin(t),-d*Math.cos(t))
  }
  c.closePath();c.fillStyle=fill;c.fill()
  c.restore()
}
function marker(c:Pen,x:number,y:number,angle:number,r:number){
  c.save();c.translate(x,y);c.rotate(angle);c.scale(r,r)
  c.beginPath();c.moveTo(0,-1.23);c.lineTo(.79,1);c.lineTo(0,.62);c.lineTo(-.79,1);c.closePath()
  c.lineJoin='round';c.lineWidth=.39;c.strokeStyle='#0a1c29';c.stroke()
  c.lineWidth=.18;c.strokeStyle=colours.paper;c.stroke()
  c.fillStyle='#ff4b24';c.fill()
  c.restore()
}
type Label=[number,number,number]
const townGuide:Record<string,Label>={
  'Svaneke':[1,1,1],'Rønne':[-1,-1,1],'Nexø':[1,0,1],'Gudhjem':[1,-1,1],
  'Tejn':[1,-1,2],'Sandvig':[1,0,2],'Vang':[-1,0,2],'Allinge':[1,1,3],
  'Østerlars':[-1,-1,2],'Hasle':[-1,0,1],'Klemensker':[-1,-1,2],'Rø':[1,-1,3],
  'Almindingen':[1,-1,2],'Aakirkeby':[1,1,1],'Årsdale':[1,1,2],'Østermarie':[-1,1,2],
  'Nyker':[-1,1,2],'Boderne':[-1,1,2],'Dueodde':[-1,1,1],'Hammershus':[-1,-1,1]
}
class Model {
  map=document.createElement('canvas')
  private ground=document.createElement('canvas')
  private groundPixels?:ImageData
  roads:{p:Path2D,r:Road}[]=[]
  coast:Path2D
  eventPaths:Path2D[]
  // Only the road between the two junctions is different. Cache its
  // centreline once for the map and for the rotating instrument.
  branches={tarmac:new Path2D(),gravel:new Path2D()}
  constructor(readonly drive:Drive){
    this.roads=drive.net.roads.map(r=>({p:path(r.line),r}))
    this.coast=path(drive.net.coast);this.coast.closePath()
    const show=drive.split.special
    if(show?.kind==='split')for(const way of ['gravel','tarmac'] as const){
      const road=show.plan[way]
      const a=lineIndex(road.line,show.plan.fork+.01),b=lineIndex(road.line,road.merge+.01)
      this.branches[way]=path(road.line.slice(a,b+1))
    }
    this.eventPaths=drive.starts.map(e=>path(e.line.slice(0,1+lineIndex(e.line,e.lapLength))))
  }
  bake(){
    if(this.map.width===WIDTH/4)return
    const w=this.map.width=WIDTH/4,h=this.map.height=DEPTH/4
    const c=this.map.getContext('2d')!
    const {cover,elevation}=this.drive.island
    const image=c.createImageData(w,h),data=image.data
    for(let j=2;j<h-2;j++)for(let i=2;i<w-2;i++){
      const n=(j*STRIDE+i)*2,k=(j*w+i)*4
      const type=cover[n]
      if(!type)continue
      const rgb=field[type]
      const e=elevation[n]
      const dx=elevation[n+3]-elevation[n-3]
      const dy=elevation[n+3*STRIDE]-elevation[n-3*STRIDE]
      const slope=clamp((dx+dy)*.047,-47,43)
      const contour=e>250&&((e/1670|0)!==(elevation[n+STRIDE*2]/1670|0))?-12:0
      const light=e*.00091+slope+contour+((n*717%193)/193-.5)*8
      data[k]=(rgb>>16)+light;data[k+1]=((rgb>>8)&255)+light
      data[k+2]=(rgb&255)+light;data[k+3]=255
    }
    c.putImageData(image,0,0)
  }
  /** Draw just the cached radar square. Quantise samples to the actual
   * terrain grid so a cache refresh doesn't shift the field boundaries. */
  private relief(c:Pen,cx:number,cz:number,half:number){
    const {cover,elevation,shade}=this.drive.island
    const side=288
    const stride=Math.ceil((2*half)/(PITCH*(side-2)))
    const step=PITCH*stride
    const size=2*Math.ceil(half/step+.5)
    const left=Math.round(cx/step)*step-size*step/2
    const top=Math.round(cz/step)*step-size*step/2
    if(this.ground.width!==side)this.ground.width=this.ground.height=side
    const g=this.ground.getContext('2d')!
    const image=this.groundPixels??=g.createImageData(side,side),pixels=image.data
    for(let j=0;j<size;j++){
      const z=top+j*step
      let n=(left+STRIDE*z)/PITCH,k=j*side*4
      for(let i=0;i<size;i++,n+=stride,k+=4){
        const x=left+i*step
        const land=(x>6&&z>6&&x<WIDTH-6&&z<DEPTH-6)?cover[n]:0
        const base=relief[land]
        let tone=0
        if(land){
          const dx=elevation[n+3]-elevation[n-3]
          const dz=elevation[n+STRIDE*3]-elevation[n-STRIDE*3]
          const contour=elevation[n]>120&&((elevation[n]/1000|0)!==(elevation[n+STRIDE*stride]/1000|0))
          tone=clamp((dx+dz)*.056,-32,29)-shade[n]*.061-(contour?14:0)
        }
        pixels[k]=(base>>16)+tone;pixels[k+1]=((base>>8)&255)+tone
        pixels[k+2]=(base&255)+tone;pixels[k+3]=255
      }
    }
    g.putImageData(image,0,0,0,0,size,size)
    c.drawImage(this.ground,0,0,size,size,left-step*.5,top-step*.5,size*step,size*step)
  }
  /** The collision footprints include the farmsteads, harbour streets,
   * landmarks and hangars. A building can occupy several spatial bins. */
  private buildings(c:Pen,cx:number,cz:number,half:number){
    const seen=new Set<number>()
    c.beginPath()
    for(let z=(cz-half)>>5;z<=(cz+half)>>5;z++)for(let x=(cx-half)>>5;x<=(cx+half)>>5;x++){
      const bin=this.drive.obstacles.bins.get(x+z*1024)
      if(!bin)continue
      for(const b of bin){
        if(b.kind!=='building'||seen.has(b.id))continue
        seen.add(b.id)
        if(!b.hz){
          c.moveTo(b.x+b.hx,b.z);c.arc(b.x,b.z,b.hx,0,Math.PI*2);continue
        }
        const a=b.cos*b.hx,d=-b.sin*b.hx,u=b.sin*b.hz,v=b.cos*b.hz
        c.moveTo(b.x-a-u,b.z-d-v);c.lineTo(b.x+a-u,b.z+d-v)
        c.lineTo(b.x+a+u,b.z+d+v);c.lineTo(b.x-a+u,b.z-d+v);c.closePath()
      }
    }
    if(!seen.size)return
    c.fillStyle='#84918a';c.fill()
    c.strokeStyle='#233234';c.lineWidth=1.35;c.stroke()
  }
  draw(c:Pen,cx:number,cz:number,width:number,height:number,k:number,mini=false){
    const half=width/(2*k)
    const r=Math.hypot(width,height)*.5/k
    c.save()
    c.lineJoin=c.lineCap='round'
    if(mini){
      this.relief(c,cx,cz,half)
      k*=.53 // thicker lines on the small dial
    }else{
      this.bake()
      for(const [w,a] of [[43,.05],[27,.071],[13,.11],[4,.25]]){
        c.globalAlpha=a;stroke(c,this.coast,'#b2f3df',w/k)
      }
      c.globalAlpha=1
      c.drawImage(this.map,0,0,WIDTH,DEPTH)
      c.fillStyle='rgba(8,29,39,.32)';c.fill(this.coast)
    }
    stroke(c,this.coast,mini?'#659597':'#b8c5a4',(mini?1:1.35)/k)
    // The apron, runway and access ramp are continuous with the coast road.
    const a=airfield, p=a.pos(0,0)
    if(Math.hypot(p.x-cx,p.z-cz)<r+540){
      c.save();c.translate(p.x,p.z);c.rotate(a.angle)
      c.fillStyle=mini?'#758789':'#4c6870'
      c.beginPath()
      c.roundRect(a.apron-138,a.center-96,276,192,33)
      c.roundRect(a.left,a.center-20,a.right-a.left,40,6)
      c.rect(-192,-81,320,48)
      c.rect(a.lane-8,-167,16,112)
      c.fill()
      c.beginPath();c.moveTo(a.left,a.center);c.lineTo(a.right,a.center)
      c.strokeStyle='#c1d7de';c.lineWidth=1.6/k;c.setLineDash([12/k,9/k]);c.stroke()
      c.setLineDash([]);c.lineWidth=1/k
      c.beginPath();c.arc(a.apron,a.center,a.radius*.76,0,Math.PI*2);c.stroke()
      const j=playground
      c.beginPath()
      c.roundRect(j.west-j.radius,j.main,j.east-j.west+2*j.radius,2*j.radius,j.radius)
      c.moveTo(j.launch,j.main);c.lineTo(j.runout,j.main)
      c.moveTo(j.launch+3,j.high);c.lineTo(j.east+62,j.high)
      c.strokeStyle='#edb769';c.lineWidth=(mini?1.64:1.04)/k+(mini?4.7:0)
      c.stroke()
      if(mini||k>.24){
        c.lineWidth=1.77/k;c.strokeStyle='#ffe2a8'
        c.beginPath()
        for(const u of [j.first,j.second])for(const v of [j.main,j.high]){
          c.moveTo(u-3,v-4.9);c.lineTo(u+3,v);c.lineTo(u-3,v+4.9)
        }
        c.stroke()
      }
      c.restore()
    }
    if(mini)this.buildings(c,cx,cz,half)
    const roads=this.roads.filter(({r:a})=>a.xmax>=cx-r&&a.xmin<=cx+r&&a.zmin<=cz+r&&a.zmax>=cz-r)
    for(const {p,r} of roads){
      const size=r.kind==='gravel'?1.3:r.kind==='coast'||r.kind==='main'?2.8:1.86
      stroke(c,p,'rgba(9,24,28,.69)',(mini?4.7:size+1.32)/k+(mini?r.width*.6:0))
    }
    for(const {p,r} of roads){
      const dirt=r.kind==='gravel',artery=r.kind==='coast'||r.kind==='main'
      const size=mini?(dirt?1.86:3.3):dirt?1.22:artery?2.36:1.4
      if(dirt)c.setLineDash([4/k,3/k])
      stroke(c,p,dirt?'#fec577':artery?'#fff5d8':'#d6dbcd',size/k+(mini?r.width*.6:0))
      if(dirt)c.setLineDash([])
    }
    c.restore()
  }
}
export class Atlas {
  private model:Model
  private miniBase=document.createElement('canvas')
  private lastX=-1000
  private lastZ=-1000
  private lastK=0
  private radarRange=0
  private lastPlayer=-1
  constructor(readonly drive:Drive){
    this.model=new Model(drive)
    this.miniBase.width=this.miniBase.height=800
  }
  /** Share the base geography with sectors, leaving all racing markers,
   * pins, map focus and zoom in their own state. Coordinates are metres. */
  base(c:Pen,x:number,z:number,width:number,height:number,k:number,near=false){
    this.model.draw(c,x,z,width,height,k,near)
  }
  /** Fit the duel between two printed markers. Rotate the map to keep
   * the start at the left of the card. The compass stays true to north.
   * This view has no effect on the player's map, zoom or route. */
  sprint(canvas:HTMLCanvasElement,event:RaceEvent){
    const bounds=canvas.getBoundingClientRect()
    if(!bounds.width||!bounds.height)return
    const w=590,h=w*bounds.height/bounds.width
    const scale=clamp(bounds.width*devicePixelRatio/w,1,3)
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
    const c=canvas.getContext('2d')!
    const {line}=event,first=line[0],last=line.at(-1)!
    const yaw=-Math.atan2(last.z-first.z,last.x-first.x)
    let k=0,angle=yaw,cx=0,cz=0,score=0
    // A long coastal curve can fit the wide page much better at a
    // slight angle. Include every point, even when the path doubles back.
    for(let i=-16;i<=16;i++){
      const a=yaw+i*Math.PI/70,x=Math.cos(a),y=Math.sin(a)
      let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
      for(const p of line){
        const u=p.x*x-p.z*y,v=p.x*y+p.z*x
        left=Math.min(left,u);top=Math.min(top,v)
        right=Math.max(right,u);bottom=Math.max(bottom,v)
      }
      const fit=Math.min((w-98)/(right-left),(h-56)/(bottom-top))
      const weight=fit*(1-.00048*i*i)
      if(weight<=score)continue
      k=fit;score=weight;angle=a
      cx=((left+right)*x+(top+bottom)*y)*.5
      cz=((top+bottom)*x-(left+right)*y)*.5
    }
    c.scale(scale,scale)
    c.fillStyle=colours.water;c.fillRect(0,0,w,h)
    c.save()
    c.translate(w*.5,h*.5);c.rotate(angle);c.scale(k,k);c.translate(-cx,-cz)
    this.model.draw(c,cx,cz,w,h,k)
    c.fillStyle='rgba(6,23,36,.26)'
    c.fillRect(cx-w/k,cz-w/k,2*w/k,2*w/k)
    c.lineJoin=c.lineCap='round'
    const road=path(line)
    stroke(c,road,'#081b2cba',11/k)
    stroke(c,road,colours.amber,6/k)
    circle(c,first.x,first.z,13/k,colours.dark)
    circle(c,first.x,first.z,9/k,colours.amber)
    circle(c,first.x,first.z,3/k,colours.dark)
    c.translate(last.x,last.z);c.rotate(-angle);c.scale(1/k,1/k)
    circle(c,0,0,22,colours.dark)
    circle(c,0,0,18,colours.track)
    c.scale(1.37,1.37);flagMark(c,'sprint')
    c.restore()
    c.translate(25,27)
    circle(c,0,0,20,'#041728b8')
    c.fillStyle=colours.paper;c.font='800 13px Montserrat, sans-serif';c.textAlign='center'
    c.fillText('N',0,4)
    c.rotate(angle)
    c.fill(new Path2D('M0 -18L5 -9H-5Z'))
  }
  radar(canvas:HTMLCanvasElement,runners:readonly Entry[]){
    const c=canvas.getContext('2d')!
    const d=this.drive,car=d.car
    const r=190,density=canvas.width/(r*2)
    if(this.miniBase.width!==800*density){
      this.miniBase.width=this.miniBase.height=800*density
      this.lastK=0
    }
    c.setTransform(density,0,0,density,0,0)
    // At road speeds, give the next bend more room. Across open country
    // widen the view enough to retain a road even when it is behind us.
    const roadRange=198+56*ease((car.speed-19)/19)
    const open=!d.session&&!d.atAirfield
    const range=open?Math.max(roadRange,distance(car,d.snap)*1.36+55):roadRange
    if(this.lastPlayer!==d.playerChanged){
      this.radarRange=range
      this.lastPlayer=d.playerChanged
    }else this.radarRange+=(range-this.radarRange)*.14
    const k=r/this.radarRange
    const offset=r*.17
    c.save()
    c.translate(r,r+offset)
    c.rotate(-car.heading)
    c.fillStyle='#1b5367';c.fillRect(-r*2,-r*2,4*r,4*r)
    // Translate, rotate and gently zoom the cache each HUD frame. The
    // extra border covers the offset of the car plus a 24% zoom out.
    const zoom=k/this.lastK
    if(zoom<.76||zoom>1.31||Math.hypot(car.x-this.lastX,car.z-this.lastZ)*this.lastK>96){
      const b=this.miniBase.getContext('2d')!
      b.setTransform(density,0,0,density,0,0)
      b.clearRect(0,0,800,800)
      b.save();b.translate(400,400);b.scale(k,k);b.translate(-car.x,-car.z)
      this.model.draw(b,car.x,car.z,800,800,k,true)
      b.restore()
      this.lastK=k;this.lastX=car.x;this.lastZ=car.z
    }
    const half=400*k/this.lastK
    c.drawImage(this.miniBase,(this.lastX-car.x)*k-half,(this.lastZ-car.z)*k-half,2*half,2*half)
    c.scale(k,k);c.translate(-car.x,-car.z)
    const race=d.session,guide=d.guide
    if(race||guide){
      const route=race?.guidance??guide!.line
      const s=race?.player.s??guide!.s
      if(route.length>1){
        const horizon=s+Math.max(700,this.radarRange*1.35)
        const start=lineIndex(route,s-5),end=lineIndex(route,horizon)+2
        const tail=!race&&guide&&guide.roadEnd<route[route.length-1].s
        const road=tail?lineIndex(route,guide.roadEnd)+1:end
        c.lineCap=c.lineJoin='round'
        const split=race?.split,way=race?.player.way
        const current=way==='gravel'?'gravel':'tarmac'
        if(split&&s<split[current].merge+20&&horizon>split.fork){
          // Keep the joining road in view as its cars come around the
          // bend. The thinner line is the route we chose against.
          const other=current==='gravel'?'tarmac':'gravel'
          const p=this.model.branches[other]
          stroke(c,p,'#18262d',(way==='open'?15:10)/k)
          stroke(c,p,arms[other],(way==='open'?9:5)/k)
        }
        if(start+1<road){
          const p=path(route.slice(start,Math.min(end,road)))
          stroke(c,p,'#18262d',15/k)
          stroke(c,p,split&&s<split[current].merge?arms[current]:race?colours.track:colours.amber,9/k)
        }
        // After the public road ends, show the bearing over open terrain
        // as a dashed line. It follows the driver if they detour round a wood.
        if(tail&&guide.roadEnd<horizon){
          const from=s>=guide.roadEnd?car:route[road-1]
          const p=path([from,guide.target])
          c.setLineDash([9/k,15/k])
          stroke(c,p,'#18262d',10/k)
          stroke(c,p,colours.amber,6/k)
          c.setLineDash([])
        }
      }
      if(race){
        const split=race.split
        if(split&&race.player.way==='open'&&race.player.next===split.first){
          for(const way of ['gravel','tarmac'] as const){
            const g=split[way].gates[split.first]
            circle(c,g.x,g.z,11/k,colours.dark);circle(c,g.x,g.z,7/k,arms[way])
          }
        }else{
          const g=race.gateMarker
          circle(c,g.x,g.z,10/k,colours.dark);circle(c,g.x,g.z,6/k,'#d9fc4e')
        }
      }
    }
    for(const other of runners){
      const a=other.car
      if(a===car||other.finish||distance(a,car)>r/k*1.35)continue
      circle(c,a.x,a.z,7.6/k,'#192126');circle(c,a.x,a.z,5.3/k,race?'#fff9e2':'#a9ccd1')
    }
    if(!race)for(const p of d.places){
      const selected=guide?.target.spot===p.id
      if(!selected&&d.career.data.spots.includes(p.id)||distance(car,p)>r/k*1.1)continue
      if(!selected&&d.starts.some(e=>distance(e.marker,p)*k<37))continue
      const size=selected?20:15
      circle(c,p.x,p.z,size/k,colours.dark)
      c.save();c.translate(p.x,p.z);c.rotate(car.heading)
      star(c,0,0,(size-3)/k,selected?colours.amber:colours.paper);c.restore()
    }
    if(!race&&!d.trial)for(const site of d.challenges.sites){
      if(distance(car,site)>r/k*1.25)continue
      const selected=guide?.target.challenge===site.id
      if(site.kind==='drift'){
        const zone=path(site.line)
        stroke(c,zone,colours.dark,11/k)
        stroke(c,zone,'#66ebe0',6/k)
      }
      c.save();c.translate(site.x,site.z);c.rotate(car.heading);c.scale(1/k,1/k)
      challengePin(c,site,0,0,selected?20:16,starsFor(site,d.career.data.challenges[site.id]??0),selected)
      c.restore()
    }
    if(!race)for(const e of d.atAirfield&&!d.trial?[d.crossring,d.exhibition]:d.starts){
      const {x,z}=e.marker
      if(distance(car,e.marker)>r/k*1.26)continue
      circle(c,x,z,23/k,colours.dark)
      circle(c,x,z,18/k,e===d.split?arms.gravel:e===d.eclipse?'#ff9579':categories[e.kind].color)
      c.save();c.translate(x,z);c.rotate(car.heading);c.scale(1.48/k,1.48/k);flagMark(c,e===d.split?'split':e===d.eclipse?'eclipse':e.kind);c.restore()
    }
    if(guide){
      const target=guide.target
      const scale=Math.min(1,(r*.78/k)/distance(car,target))
      const x=car.x+scale*(target.x-car.x),z=car.z+scale*(target.z-car.z)
      circle(c,x,z,12/k,colours.ink);circle(c,x,z,8/k,colours.amber)
    }
    c.restore()
    marker(c,r,r+offset,0,18)
    const x=r-Math.sin(car.heading)*(r-28),y=r-Math.cos(car.heading)*(r-28)
    circle(c,x,y,18,'#102632')
    c.fillStyle=colours.paper;c.textAlign='center';c.font='800 23px Montserrat';c.fillText('N',x,y+8)
  }
  private drawWater(c:Pen,w:number,h:number,k:number,density:number){
    const g=c.createLinearGradient(0,0,w,h)
    g.addColorStop(0,'#1c4b57');g.addColorStop(1,'#0e2939')
    c.fillStyle=g;c.fillRect(0,0,w,h)
    c.lineWidth=1;c.strokeStyle='rgba(204,231,218,.07)'
    const unit=1000*k
    c.beginPath()
    for(let i=this.sx(0)/density%unit;i<w;i+=unit){c.moveTo(i,0);c.lineTo(i,h)}
    for(let j=this.sy(0)/density%unit;j<h;j+=unit){c.moveTo(0,j);c.lineTo(w,j)}
    c.stroke()
  }
  private ox=0
  private oy=0
  private cx=4165
  private cz=4580
  private k=1
  zoom=1
  pin=new PinPlanner()
  shared(pin:PinPlanner){
    this.select(this.selected)
    this.centre()
    this.pin=pin
  }
  togglePin(){
    const d=this.drive,pin=this.pin
    if(pin.active){pin.active=false;return}
    const race=d.starts[this.selected]
    const point=d.places[this.selectedSpot]?.approach??this.custom??(distance(d.car,race.marker)>500?race.marker:undefined)
    this.selectedSpot=this.selectedChallenge=-1
    this.custom=null
    this.travel=undefined
    pin.start(d,point)
    if(this.zoom>1.1)this.centre()
  }
  selected=0
  custom:XZ|null=null
  travel?:TravelMap
  private fitTrip=false
  selectedSpot=-1
  selectedChallenge=-1
  private icons:{x:number,y:number,r:number,id:number}[]=[]
  private sx(x:number){return (x-this.cx)*this.k+this.ox}
  private sy(z:number){return (z-this.cz)*this.k+this.oy}
  get practice(){return this.custom===airfield.entrance}
  selectPractice(){
    this.travel=undefined
    this.pin.active=false
    this.selectedChallenge=-1
    this.custom=airfield.entrance
    this.selectedSpot=-1
    if(this.zoom>1.1){this.cx=airfield.pad.x;this.cz=airfield.pad.z}
  }
  get challenging(){return this.selectedChallenge>=0}
  selectChallenge(i:number){
    this.travel=undefined
    this.pin.active=false
    const sites=this.drive.challenges.sites
    this.selectedChallenge=(i+sites.length)%sites.length
    this.selectedSpot=-1
    const site=sites[this.selectedChallenge]
    this.custom=this.drive.challengeTarget(site)
    if(this.zoom>1.1){this.cx=site.x;this.cz=site.z}
  }
  challenges(){
    if(this.challenging){this.select(this.selected);return}
    const d=this.drive
    let best=Infinity,index=0
    d.challenges.sites.forEach((s,i)=>{
      const value=distance(d.car,s)+(starsFor(s,d.career.data.challenges[s.id]??0)===3?16000:0)
      if(value<best){best=value;index=i}
    })
    this.selectChallenge(index)
  }
  get exploring(){return this.selectedSpot>=0}
  selectSpot(i:number){
    this.travel=undefined
    this.pin.active=false
    this.selectedChallenge=-1
    const list=this.drive.places
    this.selectedSpot=(i+list.length)%list.length
    const p=list[this.selectedSpot]
    this.custom=destination(p)
    if(this.zoom>1.1){this.cx=p.x;this.cz=p.z}
  }
  selectTrip(trip:Trip){
    const t=new TravelMap(this.drive,trip)
    this.selectSpot(this.drive.places.indexOf(trip.stops[t.next]))
    this.travel=t
    this.fitTrip=true
  }
  inspectStop(index:number){
    const p=this.travel?.trip.stops[index]
    if(!p)return
    this.selectedSpot=this.drive.places.indexOf(p)
    this.custom=destination(p)
    // Keep an inspected street zoom until a list selection leaves the view.
    const pin=this.icons.find(q=>q.id===-this.selectedSpot-1)
    this.fitTrip=!pin||pin.x<22||pin.x>this.ox*2-20||pin.y<56||pin.y>this.oy*2-58
  }
  browse(){
    if(this.travel){this.selectSpot(this.selectedSpot);return}
    if(this.exploring){this.select(this.selected);return}
    const d=this.drive
    let best=Infinity,index=0
    d.places.forEach((s,i)=>{
      const value=distance(d.car,s)+(d.career.data.spots.includes(s.id)?16000:0)
      if(value<best){best=value;index=i}
    })
    this.selectSpot(index)
  }
  select(i:number){
    this.travel=undefined
    this.pin.active=false
    const list=this.drive.starts
    this.selected=(i+list.length)%list.length;this.selectedSpot=this.selectedChallenge=-1;this.custom=null
    if(this.zoom>1.1){const m=list[this.selected].marker;this.cx=m.x;this.cz=m.z}
  }
  centre(car=false){
    this.cx=car?this.drive.car.x:4165;this.cz=car?this.drive.car.z:4580;this.zoom=car?3:1
  }
  move(dx:number,dz:number){
    this.cx=clamp(this.cx-dx/this.k,0,8192);this.cz=clamp(this.cz-dz/this.k,0,9216)
  }
  scale(multiplier:number,px=this.ox,py=this.oy){
    const old=this.zoom
    this.zoom=clamp(this.zoom*multiplier,1,7)
    if(this.zoom===1){this.centre();return}
    const z=old/this.zoom-1
    this.move((px-this.ox)*z,(py-this.oy)*z)
  }
  label(id:number){
    if(id<=VIA_ID)return 'Remove stop '+(VIA_ID-id+1)
    if(id===PAD_ID)return airfield.name
    if(id<=CHALLENGE_ID)return this.drive.challenges.sites[CHALLENGE_ID-id].name
    return id>=0?this.drive.starts[id].name:this.drive.places[-id-1].name
  }
  hit(x:number,y:number){
    return this.icons.filter(i=>Math.hypot(i.x-x,i.y-y)<i.r+6)
      .sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y))[0]?.id
  }
  choose(x:number,y:number){
    const id=this.hit(x,y)
    if(id!==undefined){
      if(id<=VIA_ID)return this.pin.remove(this.drive,VIA_ID-id)
      if(id===PAD_ID)this.selectPractice()
      else if(id<=CHALLENGE_ID)this.selectChallenge(CHALLENGE_ID-id)
      else if(id>=0)this.select(id)
      else if(this.travel)this.inspectStop(this.travel.trip.stops.indexOf(this.drive.places[-id-1]))
      else this.selectSpot(-id-1)
      return true
    }
    const p={x:this.cx+(x-this.ox)/this.k,z:this.cz+(y-this.oy)/this.k}
    if(this.drive.island.height(p.x,p.z)<this.drive.island.waterline(p.x,p.z)+.25)return false
    if(this.pin.active){this.pin.pick(this.drive,p);return true}
    this.travel=undefined
    this.custom=p;this.selectedSpot=this.selectedChallenge=-1
    return true
  }
  render(canvas:HTMLCanvasElement){
    const d=this.drive,q=Math.min(2,devicePixelRatio)
    // Keep pan, zoom and hit testing in CSS pixels. On large displays,
    // draw routes, symbols and labels in the same units as the menu text.
    const density=Math.max(1,parseFloat(getComputedStyle(document.documentElement).fontSize)/20)
    const w=canvas.clientWidth/density,h=canvas.clientHeight/density
    if(!w||!h)return
    // On small displays a fit-to-island view must leave the coast clickable.
    // Share the fitted origin with the pointer and wheel zoom transforms.
    const menu=canvas.parentElement?.querySelector<HTMLElement>('.map-modes')
    const top=Math.max(0,(menu?(menu.offsetTop+menu.offsetHeight)/density:0)+19-h*.076)
    const bottom=Math.max(0,46-h*.077),right=Math.max(0,66-w*.074)
    const ox=(w-right)*.5,oy=(h+top-bottom)*.5
    const unitScale=Math.max(.011,Math.min((w-right)/9090,(h-top-bottom)/9950))
    const travel=this.travel
    if(travel&&(this.fitTrip||this.ox!==ox*density||this.oy!==oy*density)){
      // Frame all the stops together. The orange approach can begin anywhere.
      const fit=travel.fit(w-right,h-top-bottom,unitScale)
      this.cx=fit.cx;this.cz=fit.cz;this.zoom=fit.zoom
      this.fitTrip=false
    }
    const k=unitScale*this.zoom
    this.ox=ox*density;this.oy=oy*density;this.k=k*density
    const sx=(x:number)=>this.sx(x)/density,sy=(z:number)=>this.sy(z)/density
    canvas.width=canvas.clientWidth*q;canvas.height=canvas.clientHeight*q
    const c=canvas.getContext('2d')!
    c.scale(q*density,q*density)
    this.drawWater(c,w,h,k,density)
    c.save()
    c.translate(ox,oy);c.scale(k,k);c.translate(-this.cx,-this.cz)
    this.model.draw(c,this.cx,this.cz,w,h,k)
    const race=d.starts[this.selected]
    const sight=d.places[this.selectedSpot]
    const planning=this.pin.active,plan=planning?this.pin.route:undefined
    const road=travel?path(travel.approach):planning?path(plan?.line??[]):this.custom?path(d.net.navigate(d.car,sight?.approach??this.custom)):this.model.eventPaths[this.selected]
    const selected=d.challenges.sites[this.selectedChallenge]
    if(selected&&this.custom&&distance(this.custom,selected)>5){
      const inroad=d.net.navigate(this.custom,selected)
      for(const q of inroad)road.lineTo(q.x,q.z)
    }
    if(!travel&&sight?.end)road.lineTo(sight.end[0],sight.end[1])
    c.lineJoin=c.lineCap='round'
    if(planning&&this.pin.alternate){
      const second=path(this.pin.alternate.line)
      stroke(c,second,colours.dark,6/k)
      stroke(c,second,colours.track,3.55/k)
    }
    if(travel){
      travel.trip.legs.forEach((line,i)=>{
        const leg=path(line)
        stroke(c,leg,colours.dark,9/k)
        stroke(c,leg,i<travel.next?'#89a5ac':colours.track,5.6/k)
      })
      // A broken approach leaves the full tour visible if the car has to
      // double back over a later leg on the way to its next stop.
      c.setLineDash([6/k,8/k])
      stroke(c,road,colours.dark,5.9/k)
      stroke(c,road,colours.amber,3.8/k)
      c.setLineDash([])
    }else{
      stroke(c,road,colours.dark,8/k)
      stroke(c,road,planning||this.custom?colours.amber:race===d.split?colours.paper:categories[race.kind].color,5/k)
      if(!planning&&!this.custom&&race===d.split)for(const way of ['tarmac','gravel'] as const){
        const p=this.model.branches[way]
        stroke(c,p,colours.dark,8/k)
        stroke(c,p,arms[way],5/k)
      }
    }
    if(plan){
      // Small direction cuts read at island scale and stay the same size on zoom.
      c.strokeStyle=colours.ink;c.lineWidth=1.75/k
      let last=0
      for(let i=1;i<plan.line.length;i++){
        const a=plan.line[i-1],b=plan.line[i]
        if((b.s-last)*k<62||(plan.length-b.s)*k<28)continue
        const dx=b.x-a.x,dz=b.z-a.z,n=k*Math.hypot(dx,dz)
        if(n<.002)continue
        const ux=3*dx/n,uz=3*dz/n
        c.beginPath();c.moveTo(b.x-ux-uz,b.z-uz+ux)
        c.lineTo(b.x,b.z);c.lineTo(b.x-ux+uz,b.z-uz-ux);c.stroke()
        last=b.s
      }
    }
    if(this.challenging)for(const site of d.challenges.sites){
      const line=path(site.line)
      stroke(c,line,colours.dark,10/k)
      stroke(c,line,site.kind==='speed'?colours.amber:'#66ebe0',6/k)
    }
    c.restore()
    const size=clamp(k*180,Math.min(w,h)<460?9:11,18)
    const taken=this.icons=[] as {x:number,y:number,r:number,id:number}[]
    if(this.challenging){
      d.challenges.sites.forEach((site,i)=>{
        const x=sx(site.x),y=sy(site.z)
        const r=i===this.selectedChallenge?size+5:size+1
        taken.push({x,y,r,id:CHALLENGE_ID-i})
        challengePin(c,site,x,y,r,starsFor(site,d.career.data.challenges[site.id]??0),i===this.selectedChallenge)
      })
    }else if(!planning&&!this.exploring)d.starts.forEach((e,id)=>{
      const x=sx(e.marker.x),y=sy(e.marker.z)
      const r=this.selected===id&&!this.custom?size+4:size
      taken.push({x,y,r,id})
    })
    const fx=sx(airfield.pad.x),fy=sy(airfield.pad.z),ar=size+(this.practice?4:0)
    if(!planning&&!this.exploring&&!this.challenging){
    taken.push({x:fx,y:fy,r:ar,id:PAD_ID})
    c.save();c.translate(fx,fy);c.scale(ar/14,ar/14)
    if(this.practice)circle(c,0,0,19,colours.paper)
    circle(c,0,0,16,colours.dark);circle(c,0,0,14,'#89e8da')
    c.lineWidth=1.9;c.strokeStyle=colours.ink;c.beginPath();c.arc(0,0,8.4,0,Math.PI*2);c.stroke()
    c.stroke(new Path2D('M-8 -2 Q0 -5 8 -2 M-8 1 Q-1 1 -1 8 M8 1 Q1 1 1 8'))
    circle(c,0,0,1.8,colours.dark);c.restore()
    }
    // At island scale several landmarks share a few pixels. Keep the current
    // pin fixed, nudge its neighbours and draw a short stem to the true site.
    const order=travel?travel.trip.stops.map(p=>d.places.indexOf(p)):planning||this.challenging?[]:d.places.map((_,i)=>i)
    if(this.exploring&&!travel)order.unshift(...order.splice(this.selectedSpot,1))
    for(const i of order){
      const p=d.places[i]
      const u=sx(p.x),v=sy(p.z)
      const active=i===this.selectedSpot
      const r=travel?Math.min(size,Math.min(w,h)<460?11:16):active?size+3:this.exploring?size-1:9
      let x=u,y=v
      const blocked=()=>taken.some(q=>(q.x-x)**2+(q.y-y)**2<(q.r+r+4)**2)
      if(blocked()){
        if(!this.exploring&&this.zoom<2.8)continue
        const base=Math.atan2(v-oy,u-ox)
        for(let a=0;a<42;a++){
          const theta=base+(a%2?1:-1)*Math.ceil((a%14)*.5)*Math.PI/7
          const length=(r+8)*(1.26+Math.floor(a/14)*.84)
          x=u+Math.cos(theta)*length;y=v+Math.sin(theta)*length
          if(!blocked()&&y>r+4&&y<h-r-4&&x>r+4&&x<w-r-4)break
        }
        c.beginPath();c.moveTo(u,v);c.lineTo(x,y)
        c.lineWidth=1.5;c.strokeStyle=colours.paper;c.stroke()
        circle(c,u,v,2.1,colours.paper)
      }
      taken.push({x,y,r,id:-1-i})
      if(travel){
        const index=travel.trip.stops.indexOf(p)
        if(active)circle(c,x,y,r+5,colours.paper)
        circle(c,x,y,r+2,colours.ink)
        circle(c,x,y,r,index===travel.next?colours.amber:index<travel.next?'#aac3c9':colours.track)
        c.fillStyle=colours.ink;c.textAlign='center'
        c.font=`800 ${Math.round(1.05*r)}px Montserrat, sans-serif`
        c.fillText(String(index+1),x,y+.354*r)
        continue
      }
      if(active)circle(c,x,y,r+6,colours.amber)
      circle(c,x,y,r+2,colours.ink)
      circle(c,x,y,r,d.career.data.spots.includes(p.id)?'#f2b74c':colours.paper)
      star(c,x,y+.12,r*.77,colours.ink)
    }
    const occupied:number[][]=[]
    if(planning){
      const target=plan?.finish??this.pin.target!
      const x=sx(target.x),y=sy(target.z)
      const px=sx(d.car.x),py=sy(d.car.z)
      occupied.push([x,y,28],[px,py,22])
      if(plan){
        const ax=sx(plan.marker.x),ay=sy(plan.marker.z)
        const local=distance(this.pin.origin??d.car,d.car)<1
        if(!local||Math.hypot(ax-px,ay-py)>15){
          if(local){
            c.beginPath();c.moveTo(px,py);c.lineTo(ax,ay)
            c.strokeStyle=colours.paper;c.setLineDash([2,4]);c.lineWidth=2;c.stroke();c.setLineDash([])
          }
          if(!this.pin.loop){
            circle(c,ax,ay,local?6:13,colours.ink);circle(c,ax,ay,local?4:10.5,colours.amber)
            if(!local){
              c.save();c.translate(ax,ay);c.rotate(plan.marker.heading)
              c.fillStyle=colours.ink
              c.fill(new Path2D('M0 -7L6 5L0 2L-6 5Z'));c.restore()
            }
            occupied.push([ax,ay,28])
          }
        }
        circle(c,x,y,17,colours.ink);circle(c,x,y,14.7,colours.amber)
      }else if(this.pin.routes.reason!=='finish'){
        circle(c,x,y,11,colours.dark);circle(c,x,y,8,'#ff8368');circle(c,x,y,4,colours.dark)
      }
      const stops=[...(plan?.via??this.pin.via)]
      if(plan?.turnaround)stops.push(plan.turnaround)
      const r=Math.min(w,h)<460?10:13
      stops.forEach((s,i)=>{
        const u=sx(s.x),v=sy(s.z)
        let a=u,b=v
        // Displace only the number when nearby roads meet at map scale.
        // Leave the actual control and line at the chosen point.
        for(let j=0;j<24;j++){
          if((!plan||Math.hypot(a-x,b-y)>r+18)&&Math.hypot(a-px,b-py)>r+11&&
             taken.every(q=>Math.hypot(a-q.x,b-q.y)>q.r+r+3))break
          const t=j*Math.PI/4,length=(r+8)*(1+Math.floor(j/8))
          a=u+Math.sin(t)*length;b=v-Math.cos(t)*length
        }
        if(a!==u||b!==v){
          c.beginPath();c.moveTo(a,b);c.lineTo(u,v)
          c.strokeStyle=colours.paper;c.lineWidth=1.6;c.stroke();circle(c,u,v,2.4,colours.paper)
        }
        circle(c,a,b,r+2,colours.ink)
        circle(c,a,b,r,i===this.pin.via.length?colours.amber:colours.track)
        c.fillStyle=colours.ink;c.textAlign='center'
        c.font=`800 ${Math.round(1.11*r)}px Montserrat,sans-serif`
        c.fillText(String(i+1),a,b+.38*r)
        if(i<this.pin.via.length)taken.push({x:a,y:b,r,id:VIA_ID-i})
        occupied.push([a,b,r*2])
      })
    }
    // Never pin a town from the other side of the island to the edge of a
    // zoomed view. Also keep labels clear of the compass and floating tools.
    const blockedText=[[0,0,36,60],[0,h-51,218,h]]
    for(const el of canvas.parentElement!.querySelectorAll<HTMLElement>('.map-modes,.map-tools,.legend,.source,.map-hint')){
      if(!el.offsetWidth)continue
      const x=el.offsetLeft/density-(el.classList.contains('map-hint')?el.offsetWidth*.5/density:0),y=el.offsetTop/density
      blockedText.push([x-3,y-3,x+el.offsetWidth/density+3,y+el.offsetHeight/density+3])
    }
    for(const {x,z,name} of d.net.towns){
      if(sx(x)<0||sx(x)>w||sy(z)<0||sy(z)>h)continue
      const [u,v,level]=townGuide[name]??[1,0,3]
      if(level===3&&this.zoom<1.6)continue
      let tx=sx(x)+u*(size+9),ty=sy(z)+v*(size+3)
      const main=level===1
      c.font='800 '+(main?clamp(w/61,10,14):clamp(w/74,9,12))+'px Montserrat'
      const label=main?name.toUpperCase():name
      const span=c.measureText(label).width+8
      tx=clamp(tx+(u===1?.5:-.5)*span,span*.5+3,w-span*.5-3)
      if(ty<9||ty>h-9||blockedText.some(([l,t,r,b])=>tx+span*.5>l&&tx-span*.5<r&&ty+9>t&&ty-9<b))continue
      if(occupied.some(([xx,yy,s])=>Math.abs(xx-tx)<(span+s)*.5&&Math.abs(ty-yy)<17))continue
      if(taken.some(m=>Math.abs(m.x-tx)<span/2+m.r&&Math.abs(m.y-ty)<m.r+7))continue
      occupied.push([tx,ty,span])
      c.textAlign='center'
      c.lineJoin='round';c.lineWidth=3.5;c.strokeStyle='#122a32'
      c.strokeText(label,tx,ty+4)
      c.fillStyle=main?'#fff9e3':'#d6e0d3';c.fillText(label,tx,ty+4)
    }
    if(plan||(!planning&&!this.custom&&!race.laps)){
      const end=plan?.finish??race.gates.at(-1)!
      let x=sx(end.x),y=sy(end.z)
      // At island scale the Dueodde and Svaneke finishes sit under other pins.
      // Move only the checkerboard, keeping the route and hit areas fixed.
      const pin=(race.kind==='cross'||race===d.split)&&taken.find(p=>p.id>=0&&Math.hypot(p.x-x,p.y-y)<p.r+14)
      if(pin&&x>=0&&x<w&&y>=0&&y<h){
        c.beginPath();c.moveTo(x,y)
        x=pin.x+(pin.x+pin.r+35<w?1:-1)*(pin.r+22)
        y=clamp(y+12,12,h-12)
        c.lineTo(x,y);c.lineWidth=2;c.strokeStyle=colours.paper;c.stroke()
      }
      c.fillStyle=colours.ink;c.fillRect(x-9,y-9,18,18)
      c.fillStyle=colours.paper
      for(let j=0;j<4;j++)for(let i=0;i<4;i++)if((i+j)%2===0)c.fillRect(x-8+i*4,y-8+j*4,4,4)
    }
    for(const {id,x,y,r} of taken){
      if(id<0)continue
      const e=d.starts[id]
      const active=!this.custom&&id===this.selected
      const completed=e===d.eclipse||e===d.split?Object.values(e===d.eclipse?d.career.data.eclipse:d.career.data.split).sort((a,b)=>b.medal-a.medal)[0]:d.career.data.records[e.id]
      if(active){circle(c,x,y,r+6,'#fffae5');circle(c,x,y,r+4,'#0e2131')}
      circle(c,x,y,r+2,'#0a1f2c')
      circle(c,x,y,r,e===d.split?arms.gravel:e===d.eclipse?'#ff9579':categories[e.kind].color)
      c.save();c.translate(x,y);c.scale(r/14,r/14);flagMark(c,e===d.split?'split':e===d.eclipse?'eclipse':e.kind);c.restore()
      if(completed){
        circle(c,x+r*.67,y-r*.69,7,'#10212c')
        c.font='bold 11px sans-serif';c.fillStyle=('medal' in completed?completed.medal:completed.place===1)?'#ffc844':'#f9fdea'
        c.fillText('✓',x+r*.67,y-r*.69+4)
      }
    }
    if(this.custom&&!this.practice&&!this.exploring&&(!selected||distance(selected,this.custom)>size*2/k)){
      const x=sx(this.custom.x),y=sy(this.custom.z)
      circle(c,x,y,12,colours.ink);circle(c,x,y,9,colours.amber);circle(c,x,y,4,colours.ink)
    }
    const px=sx(d.car.x),py=sy(d.car.z)
    const home=plan&&Math.hypot(sx(plan.finish.x)-px,sy(plan.finish.z)-py)<24
    if(home||taken.some(t=>Math.hypot(t.x-px,t.y-py)<t.r+7)){
      c.strokeStyle='#fff3db';c.setLineDash([3,3]);c.lineWidth=1.5
      const ofs=py>h*.87?-1:1
      const start=home?19:size
      c.beginPath();c.moveTo(px,py+ofs*start);c.lineTo(px,py+ofs*(start+16));c.stroke();c.setLineDash([])
      marker(c,px,py+ofs*(start+19),d.car.heading,8)
    }else marker(c,px,py,d.car.heading,10)
    const unit=k<.19?1000:k<.36?500:250
    const len=unit*k
    c.fillStyle='#fff5de';c.fillRect(22,h-19,len,2)
    c.fillRect(22,h-23,2,6);c.fillRect(20+len,h-23,2,6)
    c.textAlign='left';c.font='700 10px Montserrat'
    c.fillText(unit>=1000?'1 km':unit+' m',22,h-28)
    c.textAlign='center';c.font='800 12px Montserrat';c.fillText('N',19,28)
    c.fill(new Path2D('M19 33L12 52L19 48L26 52Z'))
    if(density!==1)for(const p of taken){p.x*=density;p.y*=density;p.r*=density}
  }
}
