import {prizePaint,cssColour} from '../paint'
import type {PerspectiveCamera} from 'three/webgpu'
import {Vector3} from 'three/webgpu'
import {type Drive,testAreas} from '../race/drive'
import {signed} from '../race/ghost'
import {sharedSplit} from '../race/invitation'
import type {Entry} from '../render/fleet'
import {VEHICLES} from '../render/vehicles'
import type {Car} from '../drive/physics'
import type {Controls} from '../input'
import {categories} from '../race/events'
import {ChallengeHUD} from './challenges'
import type {Atlas} from './atlas'
import {project} from '../race/line'
import {Spotter} from '../race/spotter'
import {Directions} from '../race/directions'
import {timeText,type SkyPlan} from '../world/conditions'
import {weatherMark} from './forecast'
import {airfield} from '../world/airfield'
import {playgroundSpawn} from '../world/playground'
import {Dynamics} from './dynamics'
import {pacePlan} from '../race/pace'
import {BRAKE_RATIO,brakeLimit,BrakeGuide} from '../race/brakeGuide'
import {sat,clamp,formatTime,credits,distance,TAU} from '../math'
import {$,el,setText,kbd,bars,roundel,icon,jumpDistance,optDistance,optSpeed,tool} from './elements'

export function driverHint(d:Drive,pad:boolean,touch:boolean){
  const c=d.car,o=d.career.options
  if(d.trial){
    if(touch)return 'Garage to return'
    if(!d.notice||!c.controls.parked)return pad?'B    Return to garage     /     X    Reset':'Esc   Return to garage     /     R   Reset'
  }
  if(!touch&&c.speed<3){
    // The race returns to the opposite straight, facing away from the ramps.
    if(d.atJumps&&distance(c,playgroundSpawn)<12&&Math.cos(c.heading-playgroundSpawn.heading)>.85)
      return pad?'RT   Launch    /    Left for the high jump':'W   Launch    /    Left for the high jump'
    if(d.trial){
      if(d.trial.area===1){
        if(o.manual)return pad?'RT   Launch    /    D-pad ↑   Shift up':'W   Launch    /    E   Shift up'
        const m=airfield.sprint.length
        return (pad?'Hold RT':'Hold W')+'    /    Timed '+(o.units==='mph'?Math.floor(m/.9144)+' yd':m+' m')
      }
      if(d.trial.area===0){
        if(o.handling===2)return pad?'Hold the turn for corner braking':'Hold A or D for corner braking'
        if(c.spec.drive==='FWD')return pad?'Turn, tap RB, then accelerate out':'Turn, tap Space, then W to pull out'
        if(c.spec.drive==='AWD'||o.handling===0)return pad?'Turn in first, then squeeze RT':'Turn in first, then press W'
        if(d.trial.setup==='tarmac')return pad?'Power slide   ·   Steer and squeeze RT':'Power slide   ·   Hold W + A or D'
      }
    }
    if(d.atAirfield&&c.spec.drive==='RWD'&&o.handling===1&&distance(c,airfield.pad)<156)
      return pad?'Donut    ·    Hold RT and steer hard':'Donut   ·   Hold W + A or D     /     T  Telemetry'
    if(d.atAirfield)return pad?'X   Restart':'R  Restart     ·     T  Telemetry'
  }
  if(d.snap.distance<=19||c.speed>=1.6||touch)return ''
  // Rewind is a race control. Free roam can only reset to the road.
  return pad?'X to reset':'R to reset'
}

class Tach {
  private cache=document.createElement('canvas')
  private lastLine=0
  private start=.784*Math.PI
  private end=2.2*Math.PI
  private a(n:number){return this.start+(this.end-this.start)*n}
  private marks(line:number,size:number){
    const c=this.cache.getContext('2d')!
    this.cache.width=this.cache.height=size
    c.scale(size/500,size/500)
    c.translate(250,250)
    const b=c.createRadialGradient(0,0,45,0,0,247)
    b.addColorStop(0,'rgba(8,21,32,.48)');b.addColorStop(.63,'rgba(7,21,31,.56)');b.addColorStop(.88,'rgba(5,14,24,.34)');b.addColorStop(1,'rgba(5,15,28,0)')
    c.fillStyle=b;c.fillRect(-250,-250,500,500)
    c.lineCap='butt'
    c.beginPath();c.arc(0,0,192,this.start,this.end);c.strokeStyle='#f9f1dc66';c.lineWidth=11;c.stroke()
    c.beginPath();c.arc(0,0,192,this.a(.915),this.end);c.strokeStyle='#f74222';c.lineWidth=12;c.stroke()
    c.textAlign='center';c.textBaseline='middle'
    c.font='italic 900 23px Montserrat'
    const limit=line*1.065
    for(let i=0;i<limit/200;i++){
      const n=i*200/limit
      const a=this.a(n),co=Math.cos(a),si=Math.sin(a)
      const main=i%5===0
      const outer=main?221:209
      c.beginPath();c.moveTo(co*201,si*201);c.lineTo(co*outer,si*outer)
      c.lineWidth=main?4:2;c.strokeStyle=n>.9?'#ff633b':main?'#fff6df':'#fff6dfac';c.stroke()
      if(main){
        c.fillStyle=n>.91?'#ff633b':'#fff7e2'
        c.fillText(String(i/5),co*239,si*239)
      }
    }
    this.lastLine=line
  }
  draw(canvas:HTMLCanvasElement,car:Car){
    const line=car.spec.redline
    const size=canvas.width,scale=size/500
    if(line!==this.lastLine||size!==this.cache.width)this.marks(line,size)
    const c=canvas.getContext('2d')!
    c.clearRect(0,0,size,size);c.drawImage(this.cache,0,0)
    const rpm=this.a(sat(car.rpm/(line*1.065)))
    c.save();c.scale(scale,scale);c.translate(250,250)
    c.lineCap='butt';c.lineWidth=13
    c.beginPath();c.arc(0,0,192,this.start,rpm)
    c.strokeStyle=car.rpm>line*.93?'#ff643a':'#ffe6a0'
    c.shadowBlur=10*scale;c.shadowColor='#ffbe49';c.stroke();c.shadowBlur=0
    c.rotate(rpm)
    c.fillStyle='#ff4b29';c.fill(new Path2D('M150 -5 L228 -2 228 3 150 6Z'))
    c.restore()
  }
}
export class Hud {
  readonly dynamics=new Dynamics()
  private tach=new Tach()
  private root=el('hud')
  private vector=new Vector3()
  private node:Record<string,HTMLElement>={}
  private promptId=''
  rival?:number
  private clock=0
  private lastRadar=-1
  private lastTach=-1
  private race=false
  private intro=0
  private positionTick=0
  private directions=new Directions()
  private brakeGuide=new BrakeGuide()
  private spotter=new Spotter()
  private rewind!:HTMLButtonElement
  private challenges:ChallengeHUD
  constructor(private drive:Drive,private atlas:Atlas,private controls:Controls){
    this.root.innerHTML=`
    <div class="top-shade"></div>
    <div id="statistics" hidden></div>
    <div class="hud-top">
      <div id="area" class="location"><div class="hud-title">${bars}<b id="town"></b></div><div id="roadname"></div></div>
      <div id="timing" class="timing"><div id="rank"><strong id="place"></strong><small id="field"></small></div>
        <div id="pace-clock" hidden><small id="pace-title"></small><b id="pace-delta"></b></div>
        <div class="race-progress"><div class="race-row"><b id="progress"></b><span id="race-time"></span></div>
        <div class="race-strip"><i id="travelled"></i></div><div class="race-row"><span id="lap"></span><span id="splits"></span></div></div>
      </div>
      <div class="hud-buttons"><div class="bank" id="cash"></div>
        <button id="sky-readout" class="tool" data-action="forecast" aria-label="Time and weather" title="Time and weather"></button>
        ${tool('nextZone','travel','Change test area','K')}${tool('map','map','Island map','M')}${tool('garage','garage','Garage','G')}
        ${tool('rewind','rewind','Rewind race','⌫')}${tool('camera','cameraView','Change camera','C')}${tool('pause','pause','Pause','Esc')}
      </div>
    </div>
    <div class="nav" id="nav"></div>
    <div id="blind" hidden aria-hidden="true"><i id="port"></i><i id="starboard"></i></div>
    <div id="marker"></div><div id="checkpoint"></div>
    <div class="radar"><canvas width="380" height="380" id="radar"></canvas></div>
    <div class="dash"><canvas width="500" height="500" id="tach"></canvas>
      <div id="dial-gear"></div><span id="speed">0</span><small id="units">km/h</small>
      <span class="surface" id="surface"></span>
    </div>
    <div class="assist"><div id="instruction"></div><button id="invitation" data-action="race"></button>
      <div class="hints" id="hints"></div></div>
    <div class="banner" id="announcement" role="status"><img alt="" id="postcard" hidden decoding="async"><div id="note"></div><span id="detail"></span><b hidden class="new-colour" id="tripPaint"></b></div>
    <div id="jump" hidden><div class="jump-mark"><small id="jump-caption"></small><b id="jump-length"></b></div>
      <span id="jump-time"></span><strong id="jump-bonus"></strong></div>
    <div id="countdown"></div><div id="alert"></div>
    <div class="touch-controls">
      <div class="touch-steer" data-wheel>${icon('left')}<i></i>${icon('right')}</div>
      <div class="pedals"><button data-pedal="handbrake">Slide</button><button data-pedal="brake">Brake</button><button data-pedal="throttle">Gas</button></div>
      <div class="mobile-fns"><button class="tool" aria-label="Shift down" data-action="gearDown">−</button><button class="tool" aria-label="Shift up" data-action="gearUp">+</button>${tool('reset','reset','Reset car')}<button class="tool" aria-label="Look behind" data-pedal="back">${icon('eye')}</button></div>
    </div>`
    for(const n of this.root.querySelectorAll<HTMLElement>('[id]'))this.node[n.id]=n
    this.rewind=this.root.querySelector<HTMLButtonElement>('[data-action=rewind]')!
    this.root.appendChild(this.dynamics.canvas)
    this.challenges=new ChallengeHUD(this.root)
    controls.bindTouch(this.root)
    const instruments=()=>{
      // Keep high-density instruments crisp without scaling the 3D framebuffer.
      const k=innerWidth*devicePixelRatio>3000&&innerHeight*devicePixelRatio>1500?1.5:1
      const tach=this.node.tach as HTMLCanvasElement,radar=this.node.radar as HTMLCanvasElement
      if(tach.width===500*k)return
      tach.width=tach.height=500*k
      radar.width=radar.height=380*k
      this.lastRadar=this.lastTach=-1
    }
    instruments()
    window.addEventListener('resize',instruments)
  }
  warm(){
    this.tach.draw(this.node.tach as HTMLCanvasElement,this.drive.car)
    this.atlas.radar(this.node.radar as HTMLCanvasElement,[])
  }
  toggleStats(){
    this.node.statistics.hidden=!this.node.statistics.hidden
  }
  stats(backend:string,fps:number,quality:string){
    this.text('statistics',backend+'   ·   '+Math.round(fps)+' FPS   ·   '+quality)
  }
  get showStats(){return !this.node.statistics.hidden}
  enter(){
    const d=this.drive,r=d.session
    this.race=!!r
    this.spotter.clear()
    this.node.blind.hidden=true
    this.rewind.hidden=!r||!!d.watch
    this.rewind.disabled=!r||r.elapsed<.75
    this.root.classList.toggle('race',this.race)
    this.root.classList.toggle('trying',!!d.trial)
    this.root.classList.toggle('manual',d.career.options.manual)
    this.node.area.hidden=!!r;this.node.timing.hidden=!r
    this.node.nav.hidden=true
    this.node.cash.hidden=!!r||!!d.trial
    this.node.rank.hidden=!!(d.watch||r?.mako)
    this.node['pace-clock'].hidden=!d.watch&&!r?.mako
    if(r){
      this.node.field.textContent='/ '+r.entrants.length
      this.node.lap.textContent=(r.event.special?.kind==='cup'?'R'+(r.event.special.round+1)+' · ':'')+r.event.name
    }
    if(!this.intro&&d.career.data.mileage<550)this.intro=this.clock+.001
    this.promptId=''
    this.rival=undefined
    this.node.invitation.hidden=true
    this.node.units.textContent=d.career.options.units
    this.root.hidden=false
  }
  leave(){this.root.hidden=true}
  private text(id:string,s:string){setText(this.node[id],s)}
  private target(camera:PerspectiveCamera){
    const d=this.drive,r=d.session
    const a=this.node.marker
    const dist=distance(d.car,d.closest.marker)
    const runway=d.atAirfield&&!d.atJumps&&!d.atExhibition&&d.car.speed<32&&distance(d.car,d.exhibition.marker)<240
    const ring=d.atJumps&&!d.atCrossring&&d.car.speed<15&&distance(d.car,d.crossring.marker)<106
    const event=!r&&!d.trial&&!d.nearby?(ring?d.crossring:runway?d.exhibition:dist<285?d.closest:null):null
    // The second gate lies directly under the Mako's climb. Put distance
    // beside the clock on the launch straight, leaving the sky clear.
    // Restore the overhead marker immediately if the driver needs recovery.
    const roll=r?.mako&&r.player.next<2&&!r.missed&&r.wrongWay<.2&&r.offCourse<.3
    if(r?.mako)this.text('lap',roll&&!r.grid&&!r.go?
      'Gate '+(r.player.next+1)+' · '+optDistance(distance(d.car,r.gate),d.career):r.event.name)
    // Do not float a single checkpoint over the default route while
    // both timing beams are valid. The driver decides on the road.
    const choice=r?.split&&r.player.way==='open'&&!r.missed&&r.wrongWay<.35&&r.offCourse<.4&&(
      r.player.next===r.split.first||r.player.next===r.split.first-1&&r.player.s>=r.split.fork-248)
    const point=r?.grid||r?.go||roll||choice?undefined:r?.gateMarker??event?.marker
    a.hidden=!point
    if(!point)return
    const x=point.x,z=point.z
    this.vector.set(x,d.island.height(x,z)+6.7,z).project(camera)
    const v=this.vector
    const gap=distance(d.car,point)
    // On approach the real overhead sign takes over from the distant
    // label. Keep the much smaller roadside checkpoint flags annotated.
    const arch=r&&(r.gate.finish||Math.abs(r.gate.s-r.gate.lap*r.event.lapLength)<.001)
    const fade=arch?41:13
    if(v.z>1||v.z<0||Math.abs(v.x)>.97||gap<fade){a.hidden=true;return}
    // A checkpoint behind the harbour frontage should not invite the
    // driver to cut through a building. Cast to the base of its flag.
    const eye=camera.position,dx=x-eye.x,dz=z-eye.z,dy=d.island.height(x,z)+3-eye.y
    const steps=Math.ceil(Math.hypot(dx,dz)/2.1)
    for(let i=1;i<steps;i++){
      const u=i/steps,px=eye.x+dx*u,pz=eye.z+dz*u,h=eye.y+dy*u
      const obstacle=d.obstacles.at(px,pz,.04,true)
      if(d.island.height(px,pz)>.1+h||obstacle&&obstacle.top>h&&obstacle.y<h){
        a.hidden=true
        return
      }
    }
    const left=clamp((v.x+1)*50,8,92)
    const top=clamp((1-v.y)*50,25,48)
    a.style.left=left.toFixed(2)+'%'
    a.style.top=top.toFixed(2)+'%'
    a.style.opacity=String(Math.min(sat((gap-fade)/16),1-sat((Math.abs(v.x)-.81)/.16)))
    const label=event?event.name:r?.gate.finish?'Finish':'Checkpoint'
    const c=event===d.split?'#65e8dc':event?categories[event.kind].color:r?.gate.finish?'#fff3d4':'#e2fe5f'
    const html=`<span style="color:${c}">${label}</span>${optDistance(gap,d.career)}<i style="border-top-color:${c}"></i>`
    if(a.dataset.html!==html){a.innerHTML=html;a.dataset.html=html}
  }
  private arrows(){
    const d=this.drive,g=d.guide,r=d.session
    const nav=this.node.nav
    nav.hidden=true
    // The first coastal bend tightens behind the houses. Give a new
    // driver the same braking reference in free roam as in First Light.
    const intro=!g&&!r&&!d.trial&&d.career.options.racingLine&&d.career.data.mileage<3000&&
      d.closest.id==='fyr'&&d.car.speed>10&&distance(d.car,d.closest.marker)<225
    const line=r?.guidance??g?.line??(intro?d.closest.line:null)
    if(!line||line.length<2||r?.grid||r?.go)return
    const nearby=intro?project(line,d.car.x,d.car.z,100,202):null
    if(nearby&&(nearby.s>198||nearby.distance>8||Math.cos(nearby.heading-d.car.heading)<.64))return
    const s=r?.player.s??g?.s??nearby!.s
    if(r?.split&&r.player.way==='open'&&!r.missed&&r.wrongWay<.35&&s>=r.split.fork-190){
      const road=r.split.gravel.line,dist=r.split.fork-s
      const plan=pacePlan(road,d.island.damp,d.island.rain,d.car.spec)
      const bend=plan.next(r.split.fork-36,d.car.speed,76)
      const limit=Math.round(optSpeed(bend?.speed??35/3.6,d.career)/5)*5
      const guided=d.career.options.racingLine
      const brake=guided&&dist>0&&d.car.speed>brakeLimit(plan,s,d.car.speed)*BRAKE_RATIO
      const left=guided?limit+' '+d.career.options.units:'Shortcut'
      const html=`<div class="loose${brake?' slow':''}">${icon('bendLeft')}<span><small>${brake?'Brake':'Gravel'}</small><b>${left}</b></span></div>
        <strong>${dist<5?'Now':optDistance(5*Math.round(dist/5),d.career)}</strong>
        <div class="paved">${icon('arrow')}<span><small>Tarmac</small><b>Straight</b></span></div>`
      if(nav.dataset.html!==html){nav.innerHTML=html;nav.dataset.html=html}
      nav.className='nav choice'
      nav.hidden=false
      return
    }
    if(g&&g.remaining<14)return
    if((r||intro)&&d.career.options.racingLine){
      if(r&&(r.wrongWay>.35||r.missed))return
      const plan=pacePlan(line,d.island.damp,d.island.rain,d.car.spec)
      const field=r&&!d.watch&&!r.mako&&d.career.options.spotter?r:undefined
      const {bend:cue,brake:urgent,first,traffic}=this.brakeGuide.update(line,plan,s,d.car.speed,field)
      // The outside jump merges straight into a right hairpin. Keep
      // that target through the short kink at the bottom of the ramp.
      const bank=line===r?.outside&&urgent?plan.next(s,d.car.speed,222):undefined
      const bend=cue&&bank&&bank.angle>1.8&&bank.s>cue.s&&bank.direction===cue.direction?bank:cue
      if(!bend||intro&&bend.s>225)return
      const away=Math.round((bend.s-s)/5)*5
      const limit=Math.round(optSpeed(bend.speed,d.career)/5)*5
      const now=first??bend
      const direction=now.direction<0?(now.angle>1.8?'hairLeft':'bendLeft'):(now.angle>1.8?'hairRight':'bendRight')
      const turn=bend.angle>1.8?'Hairpin':bend.direction<0?'Left':'Right'
      const action=first?(bend.direction<0?'Brake · then left':'Brake · then right'):traffic?'Brake · traffic':urgent?'Brake':turn
      const html=`${icon(direction)}<div><small>${action}</small><b>${limit} ${d.career.options.units}</b></div><strong>${away<=0?'Apex':optDistance(away,d.career)}</strong>`
      if(nav.dataset.html!==html){nav.innerHTML=html;nav.dataset.html=html}
      nav.className=urgent?'nav pace brake':'nav pace'
      nav.hidden=false
      return
    }
    nav.className='nav'
    if(!g){
      const bend=pacePlan(line,d.island.damp,d.island.rain).next(s,d.car.speed)
      if(!bend||bend.angle<.65||r?.missed||r&&r.wrongWay>.35)return
      const html=`${icon(bend.direction<0?'left':'right')}<span>${bend.angle>1.25?'Sharp bend':'Bend'}</span>`
      if(nav.dataset.html!==html){nav.innerHTML=html;nav.dataset.html=html}
      nav.hidden=false
      return
    }
    const {wrongWay,bend,brake,relative,s:along,remaining}=this.directions.update(g,d.car,this.positionTick,d.island.damp,d.island.rain,d.career.options.racingLine)
    const tour=g.target.trip&&d.trip
    const name=tour?`<em class="trip-count">${d.tripNext+1}/${tour.stops.length}</em>${g.target.name}`:g.target.name
    let html:string
    if(wrongWay)html=`${icon('reset')}<span>Turn around</span>`
    else if(bend){
      const left=bend.direction<0,sharp=bend.angle>1.91
      const symbol=left?(sharp?'hairLeft':'bendLeft'):(sharp?'hairRight':'bendRight')
      const ahead=Math.round((bend.s-along)/5)*5
      const warn=brake&&d.career.options.racingLine
      const instruction=(warn?'Brake · ':'')+(left?'Left':'Right')+(ahead>0?' · '+optDistance(ahead,d.career):' now')
      nav.className=warn?'nav pace touring brake':'nav pace touring'
      html=`${icon(symbol)}<div><small>${instruction}</small><b>${name}</b></div><strong>${optDistance(remaining,d.career)}</strong>`
    }else{
      html=`${icon('guide')}<span>${name}</span><strong>${optDistance(remaining,d.career)}</strong>`
    }
    if(nav.dataset.html!==html){nav.innerHTML=html;nav.dataset.html=html}
    if(!wrongWay&&!bend)nav.querySelector('svg')!.style.transform='rotate('+relative.toFixed(2)+'rad)'
    nav.hidden=false
  }
  readout(p:SkyPlan){
    const button=this.node['sky-readout']
    const tick=timeText(p.hour),shape=weatherMark(p),key=tick+shape
    if(button.dataset.at===key)return
    button.dataset.at=key
    button.innerHTML=icon(shape)+'<span>'+tick+'</span>'+kbd('J')
  }
  update(dt:number,camera:PerspectiveCamera,runners:readonly Entry[],rival?:number){
    this.rival=rival
    this.clock+=dt
    const d=this.drive,r=d.session,c=d.car,n=this.node
    const pad=this.controls.gamepad
    const manual=d.career.options.manual
    const up=pad?'A':this.controls.touch?'Tap':manual?'Enter':'E'
    if(this.lastTach+1/50<this.clock){
      this.tach.draw(n.tach as HTMLCanvasElement,c)
      this.lastTach=this.clock
    }
    if(this.lastRadar+1/30<this.clock){
      this.atlas.radar(n.radar as HTMLCanvasElement,runners)
      this.lastRadar=this.clock
    }
    this.dynamics.update(c,d.career.options.handling,dt)
    this.challenges.update(d,!r&&!d.trial)
    this.text('speed',String(optSpeed(c.speed,d.career)))
    this.text('dial-gear',c.gear<0?'R':(manual?'M':'')+String(c.gear))
    n['dial-gear'].classList.toggle('redline',c.rpm>c.spec.redline*.94)
    const q=this.spotter
    if(r&&!r.grid&&!d.watch&&!r.mako&&d.career.options.spotter){
      q.update(dt,r.player,r.entrants,-camera.rotation.y)
      n.blind.hidden=q.left<.05&&q.right<.05
      if(!n.blind.hidden){
        n.port.style.opacity=q.left.toFixed(2)
        n.starboard.style.opacity=q.right.toFixed(2)
        n.port.classList.toggle('overlap',q.left>.7)
        n.starboard.classList.toggle('overlap',q.right>.7)
      }
    }else if(!n.blind.hidden||q.slipstream){n.blind.hidden=true;q.clear()}
    n.surface.classList.toggle('tow',q.slipstream)
    this.text('surface',c.airTime>.13?'Airborne':q.slipstream?'Slipstream':c.surface==='asphalt'?'':c.surface)
    if(r){
      if(r.mako){
        const until=r.mako.finish-Math.max(0,r.elapsed)
        this.text('pace-title',until>0?'Jet arrives in':'Mako finished')
        this.text('pace-delta',until>0?formatTime(until,1):'+'+(-until).toFixed(1)+' s')
        n['pace-delta'].className=until>10?'':until>0?'closing':'slower'
      }else if(d.watch){
        const diff=d.watch.delta(r),target=d.watch.opponent
        const label=d.watch.guest?'Guest':target&&VEHICLES[target.driver].body===d.car.body?'Car best':'Overall'
        this.text('pace-title',target?label+' '+formatTime(target.time):'Time trial')
        this.text('pace-delta',diff===null?(target?'—':'Solo'):signed(diff))
        n['pace-delta'].className=diff===null?'':diff<=0?'quicker':'slower'
      }else this.text('place',String(r.position))
      if(this.rewind.disabled!==(r.elapsed<.75))this.rewind.disabled=r.elapsed<.75
      const pct=sat(r.fraction())
      n.travelled.style.transform='scaleX('+pct+')'
      const laps=r.event.laps??1
      this.text('progress',laps>1?'Lap '+r.lap+' / '+laps:Math.floor(pct*100)+'%')
      this.text('race-time',formatTime(Math.max(0,r.elapsed)))
      const way=r.player.way
      if(r.split&&way){
        this.text('lap',way==='open'?'Road choice':way==='gravel'?'Gravel':'Tarmac')
        this.text('splits',way==='open'?
          optDistance(Math.max(0,5*Math.round((r.split.fork-r.player.s)/5)),d.career):optDistance(r.remaining,d.career))
      }else this.text('splits',optDistance(r.remaining,d.career))
      const count=r.grid?String(Math.min(3,Math.ceil(-r.elapsed))):r.go?'GO!':''
      if(count!==n.countdown.textContent){
        this.text('countdown',count)
        n.countdown.classList.remove('pop')
        if(count){void n.countdown.offsetWidth;n.countdown.classList.add('pop')}
      }
      n.countdown.classList.toggle('go',r.go)
      const benchmark=r.event.special?.kind==='pin'?r.event.special.benchmark:undefined
      const delta=benchmark?sharedSplit(benchmark,r.player.gateTimes):d.watch?d.watch.split(r):r.checkpointDelta
      const split=delta!==null?'   '+(benchmark?'Target   ':r.mako?'Mako   ':'')+signed(delta,benchmark?3:2)+' s':!d.watch&&!r.mako&&r.position===1?'   Leading':''
      const alert=r.missed?(r.gate.finish?'Missed finish':'Missed checkpoint'):r.wrongWay>.68?'Wrong way':r.offCourse>.76?'Off course':''
      let call=''
      if(r.split&&way&&way!=='open'){
        const {merge}=r.split[way]
        const to=merge-r.player.s,side=way==='gravel'?'right':'left'
        if(to<154&&to>8){
          const traffic=d.career.options.spotter&&r.entrants.some(a=>a.way&&a.way!=='open'&&a.way!==way&&
            !a.finish&&!a.hiddenFor&&Math.abs(r.split![a.way].merge-a.s-to)<65&&a.s<r.split![a.way].merge+8)
          call=traffic?'Cars joining from '+side:'Ibsker  ·  Merge'
        }else if(r.player.next===r.split.first+1&&r.gateFlash>0)
          call=way==='gravel'?'Gravel shortcut':'Tarmac'
      }
      this.text('checkpoint',alert?'':call||(r.gateFlash>0?'✓   '+r.player.next+' / '+r.event.gates.length+split:''))
      this.text('alert',alert)
      const instruction=r.grid?(pad?'Hold RT to launch':this.controls.touch?'Hold gas to launch':'Hold W to launch')
        :r.missed?(d.watch||r.elapsed<.75?'Auto reset':pad?'LB to rewind    /    Auto reset':this.controls.touch?'Rewind    /    Auto reset':'Backspace to rewind    /    Auto reset')
        :r.wrongWay>.68||r.offCourse>.76?(d.watch?(pad?'X to reset':'R to reset'):pad?'LB to rewind     /     X to reset':this.controls.touch?'Rewind or reset':'Backspace to rewind     /     R to reset'):''
      this.text('instruction',instruction)
      n.invitation.hidden=n.hints.hidden=true
    }else{
      for(const k of ['countdown','alert','checkpoint'])this.text(k,'')
      this.text('town',d.trial?'Test drive  ·  '+testAreas[d.trial.area].name:d.town)
      this.text('roadname',d.trial?Math.floor(Math.ceil(d.trial.time)/60)+':'+String(Math.ceil(d.trial.time)%60).padStart(2,'0')+'   /   '+(pad?'View    Next area':'K    Next area'):d.atAirfield?(d.atJumps?'Dirt jumps':distance(c,airfield.pad)<156?'Skidpad':'Runway 11 / 29'):d.snap.distance>d.snap.road.width*.5+4?'Off road':d.snap.road.name)
      this.text('cash',credits(d.career.data.cash)+' kr')
      const e=d.atCrossring?d.crossring:d.atExhibition?d.exhibition:d.nearby
      const foe=e||rival===undefined?undefined:VEHICLES[rival]
      n.invitation.hidden=foe?false:!e||c.speed>19.5
      const key=(foe?'foe-'+rival:e?.id)+up
      if(foe&&key!==this.promptId){
        this.promptId=key
        n.invitation.classList.add('duel')
        n.invitation.style.setProperty('--cat','#91e4d7')
        n.invitation.innerHTML=`${roundel(foe)}<div><small>Head to head</small><b>${foe.driver}</b></div>${kbd(up)}<em>Challenge</em>`
      }else if(e&&key!==this.promptId){
        n.invitation.classList.remove('duel')
        this.promptId=key
        const exhibition=e.special?.kind==='mako'
        const light=e.special?.kind==='eclipse'
        const roads=e.special?.kind==='split'?e.special.plan:null
        const category=roads?{name:'Exhibition',color:'#65e8dc'}:e.special?.kind==='crossring'?{name:'2 laps',color:'#ffb564'}:light?{name:'Exhibition',color:'#ff9579'}:exhibition?{name:'Race the Mako',color:'#87e3db'}:categories[e.kind]
        n.invitation.style.setProperty('--cat',category.color)
        n.invitation.innerHTML=`<i>${icon(roads?'split':light?'eclipse':exhibition?'aircraft':e.kind)}</i><div><small>${category.name} &nbsp; / &nbsp; ${roads?optDistance(roads.gravel.length,d.career)+' or ':''}${optDistance(e.length,d.career)}</small><b>${e.name}</b></div>${kbd(up)}<em>${manual?'Race':'Enter'}</em>`
      }
      // After a confident launch keep the road clear for passes and
      // awards. Braking at the first corner should not bring hints back.
      if(c.speed>25&&!d.trial&&this.intro>0)this.intro=-1
      const show=!foe&&!d.trial&&!d.atAirfield&&this.intro>0&&this.clock<this.intro+18&&!this.controls.touch&&d.career.data.mileage<420
      n.hints.hidden=!show
      if(show&&n.hints.dataset.pad!==String(pad)){
        n.hints.dataset.pad=String(pad)
        n.hints.innerHTML=pad?'RT &nbsp; Gas &nbsp; • &nbsp; LT &nbsp; Brake / reverse &nbsp; • &nbsp; RB &nbsp; Handbrake':
          `${kbd('W')} Gas ${kbd('S')} Brake / reverse ${kbd('A D')} Steer ${kbd('Space')} Handbrake`
      }
      this.text('instruction',driverHint(d,pad,this.controls.touch))
    }
    this.target(camera)
    if((this.positionTick+=dt)>.1){this.arrows();this.positionTick=0}
    const note=d.notice
    const j=d.jumps,p=d.meters,chain=d.chain
    const skill=chain.visible>0&&j.visible<=0&&p.visible<=0&&d.challenges.phase==='idle'
    n.jump.hidden=!!r||!!note||!skill&&j.visible<=0&&p.visible<=0
    const live=skill&&chain.state==='live',lost=skill&&chain.state==='lost'
    n.jump.classList.toggle('chain',live)
    n.jump.classList.toggle('lost',lost)
    if(!n.jump.hidden&&skill){
      const award=d.chainAward
      this.text('jump-caption',live?'Skill chain':lost?'Chain lost':award.best?'New best':'Banked')
      this.text('jump-length',chain.points+' pts')
      this.text('jump-time',live||lost?chain.name:award.bonus?'+'+credits(award.bonus)+' kr':'Skill chain')
      this.text('jump-bonus',!live||chain.multiplier===1?'':'×'+chain.multiplier)
      n.jump.classList.toggle('scored',!live&&!lost&&award.best)
      if(live)n.jump.style.setProperty('--remaining',String(Math.round(chain.remaining*40)/200))
      n.jump.style.opacity=String(sat(chain.visible*5))
    }else if(!n.jump.hidden&&j.visible<=0){
      const sprintLength=airfield.sprint.length
      const spun=p.state==='spin'||p.state==='result',done=p.state==='finish'
      const metric=d.career.options.units==='km/h'
      const dist=(metres:number)=>metric?Math.floor(metres)+' m':Math.floor(metres/.9144)+' yd'
      const velocity=optSpeed(p.speed,d.career)+' '+d.career.options.units
      const title=metric?'0–100':'0–62'
      this.text('jump-caption',spun?'Donuts':done?dist(sprintLength)+' sprint':'Runway 11')
      this.text('jump-length',spun?(Math.floor(10*p.turns)/10).toFixed(1)+' ×':p.seconds.toFixed(2)+' s')
      this.text('jump-time',spun?'Peak slide':done?velocity:dist(Math.max(0,p.metres))+' / '+dist(sprintLength))
      this.text('jump-bonus',spun?Math.round(p.peak*180/Math.PI)+'°':p.split?title+'   '+p.split.toFixed(2)+' s':'')
      n.jump.classList.toggle('scored',spun?p.turns>=1:done)
      n.jump.style.opacity=String(sat(p.visible*5))
    }else if(!n.jump.hidden){
      const inAir=j.status==='flight'||j.status==='landing'
      const label=inAir?'Airborne':j.status==='best'?'Personal best':j.status==='car'?'Car best':j.status==='test'?'Test jump':'Jump'
      this.text('jump-caption',label)
      this.text('jump-length',jumpDistance(j.metres,d.career))
      this.text('jump-time',j.seconds.toFixed(2)+' s')
      this.text('jump-bonus',j.bonus?'+'+credits(j.bonus)+' kr':'')
      n.jump.classList.toggle('scored',j.status==='best'||j.status==='car')
      n.jump.style.opacity=String(sat(j.visible*5))
    }
    n.announcement.hidden=!note
    if(note){
      const visit=note.visit,card=n.postcard as HTMLImageElement
      n.announcement.classList.toggle('trip-toast',!!visit)
      card.hidden=!visit
      if(visit){
        const p=d.trips.find(t=>t.id===visit.trip)?.stops[visit.index]
        if(p&&card.dataset.stop!==p.id){
          card.src='./sights/'+p.id+'.webp'
          card.dataset.stop=p.id
        }
      }
      const paint=note.paintAward&&prizePaint(note.paintAward)
      n.tripPaint.hidden=!paint
      if(paint&&n.tripPaint.dataset.type!==paint.id){
        n.tripPaint.dataset.type=paint.id
        n.tripPaint.style.setProperty('--pigment',cssColour(paint))
        this.text('tripPaint',paint.name+' paint unlocked')
      }
      this.text('note',note.label);this.text('detail',note.detail)
      n.announcement.style.opacity=String(sat(note.time*3))
    }
  }
}
