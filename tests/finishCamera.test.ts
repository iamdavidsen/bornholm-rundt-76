import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three/webgpu'
import {Car} from '../src/drive/physics'
import {Career} from '../src/profile'
import {distSq} from '../src/math'
import type {Event as Race} from '../src/race/events'
import {sample} from '../src/race/line'
import {pinEvent} from '../src/race/pinCourse'
import {pinRoutes} from '../src/race/pinRace'
import {Session} from '../src/race/session'
import {RaceTape} from '../src/race/replay'
import {FinishCamera} from '../src/render/finishCamera'
import {stripeOnly} from '../src/render/raceDay'
import {VEHICLES} from '../src/render/vehicles'
import {skyAt,worldPlan} from '../src/world/conditions'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {events,island,network}=world()
const day=skyAt(worldPlan(14,'clear',0)),rain=skyAt(worldPlan(0,'squall',0))
const types=VEHICLES.filter((v,i)=>VEHICLES.findIndex(m=>m.body===v.body)===i)
function crossing(event:Race,id=0,offset=0,slip=0){
  const career=new Career({getItem:()=>null,setItem:()=>{}})
  career.data.current=id
  const scene=new Obstacles(),session=new Session(event,career,island,scene,[id])
  const player=session.player
  const place=(d:number)=>{
    const p=sample(event.line,event.length-d,offset)
    player.car.reset(p.x,p.z,p.heading+slip,island.ground,38)
    player.s=p.s
    player.next=event.gates.length-Number(d>0)
  }
  session.elapsed=84
  place(4.56)
  const tape=new RaceTape(session,island)
  session.elapsed+=.12
  place(0)
  player.finish=session.elapsed
  tape.record()
  const view=tape.sample(tape.end)
  const lens=new T.PerspectiveCamera(54,16/9,.085,3500)
  return {scene,tape,lens,car:view.car,view}
}
function screen(car:Car,lens:T.PerspectiveCamera){
  const spec=VEHICLES.find(v=>v.body===car.body)!
  const m=new T.Matrix4().makeRotationFromEuler(new T.Euler(car.pitch,-car.heading,car.roll,'YXZ'))
    .setPosition(car.x,car.y,car.z)
  const box=new T.Box3()
  for(const [x,y,z] of [...spec.lamps,...spec.wheels,[0,spec.height,0],
    ...spec.wheels.map(([x,_,z])=>[x,0,z]),
    ...[-1,1].map(s=>[s*spec.width*.37,.12,-spec.length*.469]),
    ...[-1,1].flatMap(d=>[-1,1].map(s=>[s*spec.width*.46,.46,d*spec.length*.48]))]){
    const p=new T.Vector3(x,y,z).applyMatrix4(m).project(lens)
    assert.ok(p.z<1&&p.z>0)
    box.expandByPoint(new T.Vector3(.5+p.x*.5,.5-p.y*.5,p.z))
  }
  return {...box.getCenter(new T.Vector3()),width:box.max.x-box.min.x,box}
}

test('Front three-quarter framing keeps all body families clear of results on road, off-road and custom routes',()=>{
  const road=network.roads.find(r=>r.kind==='main'&&r.length>1200)!
  const pin=pinRoutes(network,island,new Obstacles(),sample(road.line,144),sample(road.line,1100)).quick!
  for(const [i,event] of [...events,pinEvent(pin,2)].entries()){
    const {scene,tape,lens,car}=crossing(event,types[i%types.length].id,i%2?1.26:-1.45,i%3?.14:0)
    const photo=new FinishCamera(lens,island,scene)
    for(const aspect of [16/9,9/16,21/9,1,1.08,1.09,32/9]){
      const tall=aspect<1.09
      lens.aspect=aspect
      photo.shoot(event,tape,car,[car],i%2?day:rain)
      const {x,y,width,box}=screen(car,lens)
      assert.ok(Math.abs(x-(tall?.5:.7))<.055,event.id+' x '+x)
      assert.ok(Math.abs(y-(tall?.27:.53))<.07,event.id+' y '+y)
      const minWidth=aspect<.65?.63:tall?.37:aspect>3?.24:.35
      assert.ok(width>minWidth&&width<(tall?.87:.47),event.id+' width '+width)
      assert.ok(box.min.x>(tall?.025:.41)&&box.max.x<.98&&box.min.y>.05&&box.max.y<(tall?.43:.87))
      const p=lens.position,dx=p.x-car.x,dz=p.z-car.z
      assert.ok(dx*Math.sin(car.heading)-dz*Math.cos(car.heading)>2)
      assert.ok(p.y>island.height(p.x,p.z)+.75)
    }
  }
})

test('The timing image retains the actual pose and is restored after another camera borrows the lens',t=>{
  const event=events[0]
  const {scene,tape,lens,car,view}=crossing(event)
  const photo=new FinishCamera(lens,island,scene)
  t.mock.method(tape,'sample',()=>{throw Error('Sampling would overwrite the posed field')})
  const scout=t.mock.method(tape,'peek')
  const before=JSON.stringify(view)
  photo.shoot(event,tape,car,[car],day)
  const pose=lens.matrixWorld.clone(),projection=lens.projectionMatrix.clone()
  lens.position.set(-5,40,-18)
  lens.rotation.set(.1,.2,.3)
  lens.setViewOffset(1600,900,300,0,1600,900)
  lens.zoom=2
  photo.shoot(event,tape,car,[car],day)
  assert.ok(pose.equals(lens.matrixWorld)&&projection.equals(lens.projectionMatrix))
  assert.equal(lens.view?.enabled,false)
  assert.equal(scout.mock.callCount(),1)
  assert.equal(JSON.stringify(view),before)
})

test('A close rival shares the stripe without blocking the grille or filling the foreground',()=>{
  const event=events[0]
  for(const s of [-1,1]){
    const {scene,tape,lens,car}=crossing(event,0,s*1.42)
    const p=sample(event.line,event.length-.46,-s*1.42)
    const rival=new Car('rs').reset(p.x,p.z,p.heading,island.ground,37)
    new FinishCamera(lens,island,scene).shoot(event,tape,car,[car,rival],rain)
    const a=screen(car,lens),b=screen(rival,lens)
    assert.ok(b.x>.4&&b.x<.98&&(b.x-a.x)*s>.13)
    const visibleRival=Math.min(1,b.box.max.x)-Math.max(.41,b.box.min.x)
    assert.ok(visibleRival>.12&&a.width>visibleRival)
    assert.ok(a.box.min.x>.42&&a.box.max.x<.96)
    assert.ok(distSq(lens.position,car)<distSq(lens.position,rival))
  }
})

test('A rail across the normal sightline forces a different clear position, even on a narrow finish',()=>{
  const event=events[3]
  const {scene,tape,lens,car}=crossing(event)
  new FinishCamera(lens,island,scene).shoot(event,tape,car,[car],day)
  const eye=lens.position.clone()
  const focus=new T.Vector3(car.x,car.y+.73,car.z)
  const p=eye.clone().lerp(focus,.48)
  scene.add('rail',p.x,p.y-1,p.z,2.4,.29,.25,2.3)
  new FinishCamera(lens,island,scene).shoot(event,tape,car,[car],day)
  assert.ok(lens.position.distanceTo(eye)>1)
  for(let i=0;i<60;i++){
    const q=lens.position.clone().lerp(focus,i/60)
    const rail=scene.at(q.x,q.z,.08)
    assert.ok(!rail||q.y>rail.top)
  }
})


test('A roadside town board can spoil a clear shot even where the solver sees no solid obstruction',()=>{
  const event=events[1]
  const {scene,tape,lens,car}=crossing(event)
  new FinishCamera(lens,island,scene).shoot(event,tape,car,[car],rain)
  const eye=lens.position.clone()
  const p=eye.clone().lerp(new T.Vector3(car.x,car.y+.58,car.z),.37)
  const board={x:p.x,y:p.y-.66,z:p.z,road:0,s:33,h:car.heading,side:1,
    kind:'town' as const,name:'Nexø',arrow:0,w:2.55,height:.85,local:false}
  const survey={boards:[board],posts:[],strips:[]}
  new FinishCamera(lens,island,scene,survey).shoot(event,tape,car,[car],rain)
  assert.ok(lens.position.distanceTo(eye)>1)
  assert.equal(scene.bins.size,0)
})

test('A toppled lamp is checked at its visible pose without disturbing it',()=>{
  const event=events[0]
  const {scene,tape,lens,car}=crossing(event)
  new FinishCamera(lens,island,scene).shoot(event,tape,car,[car],day)
  const eye=lens.position.clone()
  const p=eye.clone().lerp(new T.Vector3(car.x,car.y+.58,car.z),.59)
  const lamp=scene.furniture.add('lamp',car.x+8,car.y,car.z,0,()=>assert.fail('Moved a lamp'))
  lamp.rotation.setFromAxisAngle(new T.Vector3(1,0,0),Math.PI*.5)
  lamp.position.copy(p)
  scene.furniture.tick(0)
  new FinishCamera(lens,island,scene).shoot(event,tape,car,[car],day)
  assert.ok(lens.position.distanceTo(eye)>1)
  assert.ok(lamp.position.equals(p))
})

test('Night fill is scoped to a single exposure, preserves active lights and cleans up on errors',()=>{
  const event=events[6]
  const {scene,tape,lens,car}=crossing(event)
  const photo=new FinishCamera(lens,island,scene)
  photo.shoot(event,tape,car,[car],rain)
  const lamp=new T.PointLight(0xffcd86,0,85,2)
  lamp.position.set(1,2,3)
  const initial=lamp.clone()
  photo.expose(lamp,car,day,()=>assert.equal(lamp.intensity,0))
  assert.throws(()=>photo.expose(lamp,car,rain,()=>{
    assert.ok(lamp.intensity>0&&lamp.distance<16)
    assert.ok(distSq(lamp.position,car)<lamp.distance**2)
    assert.ok(lamp.position.y>car.y+2)
    throw Error('Capture interrupted')
  }),/Capture interrupted/)
  assert.equal(lamp.intensity,0)
  assert.equal(lamp.distance,initial.distance)
  assert.ok(lamp.position.equals(initial.position)&&lamp.color.equals(initial.color))
  lamp.intensity=92
  lamp.position.set(car.x+6,car.y+7,car.z+9)
  const flare=lamp.position.clone()
  photo.expose(lamp,car,rain,()=>{
    assert.equal(lamp.intensity,92)
    assert.ok(lamp.position.equals(flare)&&lamp.color.equals(initial.color))
  })
  // Third Light can leave a receding blast over 138 m above the finish.
  // It barely reaches the car and must not suppress the photograph.
  lamp.distance=141
  lamp.intensity=79.53
  lamp.position.set(car.x,car.y+138.53,car.z)
  const far=lamp.clone()
  photo.expose(lamp,car,rain,()=>{
    assert.ok(lamp.intensity>0&&lamp.distance<16)
    assert.ok(lamp.position.y<car.y+5)
  })
  assert.equal(lamp.intensity,far.intensity)
  assert.equal(lamp.distance,far.distance)
  assert.ok(lamp.position.equals(far.position)&&lamp.color.equals(far.color))
  // Wet 2:11 finish in Third Light, before the gate collapses.
  lamp.distance=423
  lamp.intensity=7031.73
  lamp.position.set(car.x+141.62,car.y+64.59,car.z+68.31)
  const gate=lamp.clone()
  photo.expose(lamp,car,{...rain,night:1},()=>{
    assert.equal(lamp.intensity,60)
    assert.ok(lamp.distance<16)
  })
  assert.equal(lamp.distance,gate.distance)
  assert.equal(lamp.intensity,gate.intensity)
  assert.ok(lamp.position.equals(gate.position)&&lamp.color.equals(gate.color))
})

test('A legal crossing on a finish post keeps the driver in place and the line clear on either shoulder',()=>{
  for(const id of ['fyr','tide']){
    const event=events.find(e=>e.id===id)!,gate=event.gates.at(-1)!
    assert.equal(stripeOnly(gate,crossing(event).car),false)
    for(const s of [-1,1]){
      const arm=gate.width*.5+(gate.offRoad?1.2:.81)
      assert.ok(arm<gate.radius)
      const {car,tape,lens,scene}=crossing(event,id==='tide'?20:0,s*arm,-s*.2)
      const pose=[car.x,car.y,car.z,car.heading]
      assert.equal(stripeOnly(gate,car),true)
      new FinishCamera(lens,island,scene).shoot(event,tape,car,[car],day)
      const {box}=screen(car,lens)
      assert.ok(box.min.x>.42&&box.max.x<.97&&box.min.y>.1&&box.max.y<.85)
      assert.deepEqual([car.x,car.y,car.z,car.heading],pose)
    }
  }
})
