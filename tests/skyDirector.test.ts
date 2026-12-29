import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {PerspectiveCamera,Quaternion,Vector3} from 'three/webgpu'
import {Airspace,localPoint,stations} from '../src/race/airspace'
import {SkyReplay} from '../src/race/skyReplay'
import {sample} from '../src/race/line'
import {SkyDirector} from '../src/render/skyDirector'
import {world} from './world'

const {events,island}=world()
const tour=events.find(e=>e.id==='rundt')!
const car={...tour.marker,y:island.height(tour.marker.x,tour.marker.z),vx:0,vz:0}
const dt=1/60

test('A detached sky edit stays above Bornholm, holds each shot and cuts cleanly on a seek',()=>{
  const tape=new SkyReplay(island),a=new Airspace(island)
  const lens=new PerspectiveCamera(49,16/9,.2,3300)
  const director=new SkyDirector(lens,island)
  const last=new Quaternion(),seen=new Set<string>()
  for(let i=0;i<60*64;i++){
    const p=sample(tour.line,103+i*dt*35)
    a.advance(dt,{...p,y:island.height(p.x,p.z)+1,vx:Math.sin(p.heading)*35,vz:-Math.cos(p.heading)*35},2)
    tape.record(i*dt,a)
    a.cues.length=0
  }
  let at=-1
  for(let i=0;i<60*64;i++){
    const air=tape.sample(i*dt,!i)!
    const edit=director.shoot(air,dt,!i,'director')
    if(edit){
      if(at>=0)assert.ok((i-at)*dt>=2.8&&(i-at)*dt<6.5)
      at=i
      seen.add(director.label)
      assert.equal(Math.hypot(director.mic.vx,director.mic.vy,director.mic.vz),0)
    }else{
      assert.ok(last.angleTo(lens.quaternion)<.075,'unannounced change of view')
    }
    last.copy(lens.quaternion)
    const {x,y,z}=lens.position
    assert.ok(y>Math.max(0,island.height(x,z))+1)
    assert.ok(lens.matrixWorld.elements.every(Number.isFinite))
    assert.equal(director.mic.x,x)
    assert.equal(director.mic.y,y)
    assert.equal(director.mic.z,z)
  }
  assert.ok(seen.has('The Eclipse'))
  assert.ok(seen.has('Lark')||seen.has('Mako'))
  assert.ok(seen.has('Anvil')||seen.has('Talon')||seen.has('Needle'))
  assert.ok(director.shoot(tape.sample(.8,true)!,0,true,'director'))
  assert.equal(director.mic.vy,0)
})

test('Photo operations can orbit a frozen subject without changing the combat state',()=>{
  const a=new Airspace(island),lens=new PerspectiveCamera(42,16/9,.2,3300)
  a.advance(.42,car,2)
  const director=new SkyDirector(lens,island)
  const copy=structuredClone({air:a.aircraft,shots:a.shots,gate:a.gate,stats:a.stats,cursors:a.cursors})
  for(const subject of ['visitor','portal','jet'] as const){
    lens.setViewOffset(640,360,0,1,640,360)
    assert.equal(director.shoot(a,0,false,subject),true)
    assert.equal(lens.view?.enabled,false)
    const from=lens.position.clone(),label=director.label,fov=lens.fov
    assert.equal(director.shoot(a,0,false,subject,.71,.18,1.43),false)
    assert.equal(director.label,label)
    assert.ok(lens.fov<fov&&from.distanceTo(lens.position)>6)
    if(subject==='portal'){
      const q=new Vector3(a.gate.x,a.gate.y,a.gate.z).project(lens)
      assert.ok(Math.abs(q.x)<.2&&Math.abs(q.y)<.2&&q.z<1)
    }else if(subject==='jet')assert.match(label,/^(Lark|Mako)$/)
    else assert.match(label,/^(Anvil|Talon|Needle)$/)
  }
  assert.deepEqual(copy,structuredClone({air:a.aircraft,shots:a.shots,gate:a.gate,stats:a.stats,cursors:a.cursors}))
})

test('Flypast always follows the jets, including when a requested portal is unavailable',()=>{
  const a=new Airspace(island),lens=new PerspectiveCamera(42,16/9,.2,3300)
  const director=new SkyDirector(lens,island)
  for(let i=0;i<60*24;i++){
    a.advance(dt,car,1)
    director.shoot(a,dt,false,i===0?'portal':i===1?'visitor':'director')
    assert.match(director.label,/^(Lark|Mako)$/)
  }
})

test('A nearby catapult or airstrip gets a camera pass as the pilot leaves the base',()=>{
  for(const origin of ['deck','ronne'] as const){
    const a=new Airspace(island),lens=new PerspectiveCamera(50,16/9,.2,3300)
    const director=new SkyDirector(lens,island)
    const base=stations[origin]
    const anchor={...base,y:'y' in base?base.y:island.height(base.x,base.z),vx:0,vz:0}
    let taxi=false,climb=false
    for(let i=0;i<60*11;i++){
      a.advance(dt,anchor,1)
      director.shoot(a,dt,!i,'director')
      for(const fighter of a.aircraft){
        if(fighter.origin!==origin||!fighter.active)continue
        const p=new Vector3(fighter.x,fighter.y,fighter.z)
        if(lens.position.distanceTo(p)>50)continue
        p.project(lens)
        if(Math.max(Math.abs(p.x),Math.abs(p.y))>.36||p.z>=1)continue
        if(fighter.phase==='launch')taxi=true
        if(taxi&&fighter.phase==='climb')climb=true
      }
    }
    assert.ok(taxi&&climb,origin)
  }
})

test('A guided shot and its target share the frame, then a respawn cannot pull the lens across the island',()=>{
  const a=new Airspace(island),lens=new PerspectiveCamera(50,16/9,.2,3300)
  const director=new SkyDirector(lens,island)
  a.reset(car,2)
  // Hold a formation in place to isolate the camera's cut timing.
  for(let i=0;i<60*12;i++){
    a.time=i*dt
    director.shoot(a,dt,!i,'director')
  }
  const target=a.aircraft.find(f=>f.kind==='talon'&&f.engaged)!
  a.fire('missile',localPoint(target,target.heading,0,-290,-31),target)
  const missile=a.shots.find(s=>s.live)!
  missile.spent=false
  a.time+=dt
  assert.ok(director.shoot(a,dt,false,'director'))
  assert.match(director.label,/Intercept/)
  for(const p of [target,missile]){
    const q=new Vector3(p.x,p.y,p.z).project(lens)
    assert.ok(Math.abs(q.x)<.88&&Math.abs(q.y)<.88&&q.z<1)
  }
  const start=lens.position.clone()
  missile.live=false
  target.phase='hangar'
  for(let i=0;i<90;i++){
    a.time+=dt
    if(i===35){
      target.start('breach',a.time)
      target.x+=2560
      missile.born=a.time
      missile.live=true
    }
    assert.equal(director.shoot(a,dt,false,'director'),false)
    assert.ok(start.distanceTo(lens.position)<130)
  }
})
