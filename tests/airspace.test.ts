import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {gunzipSync} from 'node:zlib'
import * as T from 'three/webgpu'
import {FIXED_DT} from '../src/drive/physics'
import {Sortie} from '../src/front/flights'
import {distSq} from '../src/math'
import {Career} from '../src/profile'
import {Driver} from '../src/race/ai'
import {Airspace,flightLead,service,stations,type Listener} from '../src/race/airspace'
import {soloEvent} from '../src/race/ghost'
import {sample} from '../src/race/line'
import {Session} from '../src/race/session'
import {Hangar,readFlight} from '../src/render/hangar'
import {prepareAirfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {apronQueue,deckQueue} from '../src/world/taxi'
import {world} from './world'

const {events,island}=world()
prepareAirfield(island,new Obstacles(),new Map())
const tour=events.find(e=>e.id==='rundt')!
const dt=1/60
function onRoad(seconds:number):Listener{
  const speed=42,p=sample(tour.line,seconds*speed)
  return {x:p.x,y:island.height(p.x,p.z),z:p.z,heading:p.heading,
    vx:speed*Math.sin(p.heading),vz:-speed*Math.cos(p.heading)}
}

test('pilots lead upcoming bends but let go of an unplanned turn, shortcut or spin',()=>{
  const path=[
    {x:0,z:100,s:0,width:9,surface:'asphalt'},
    {x:0,z:0,s:100,width:9,surface:'asphalt'},
    {x:300,z:0,s:400,width:9,surface:'asphalt'}
  ] as const
  const p={x:0,z:50,heading:0,vx:0,vz:-45,y:10}
  const look=flightLead(p,path,50)
  assert.ok(look.vx>26&&look.vz<0&&look.heading>.8)
  assert.deepEqual([look.x,look.y,look.z],[0,10,50])
  for(const q of [{...p,vz:41},{...p,x:25},{...p,heading:Math.PI},{...p,vz:-5}])
    assert.equal(flightLead(q,path,50),q)
  const back={...p,x:40,z:0,vx:-42,vz:0,heading:-Math.PI/2}
  const reverse=flightLead(back,path,140,true)
  assert.ok(reverse.vz>10&&reverse.vx<0)
})

test('formations already airborne have a continuous slip trail before the first tick',()=>{
  const a=new Airspace(island),p=onRoad(0)
  a.advance(0,p,2)
  const f=a.aircraft[0]
  assert.equal(f.left.count,12)
  assert.equal(f.right.count,f.left.count)
  const w=f.left,old=w.at(11),latest=w.at(0)
  for(const [axis,v] of [f.vx,f.vy,f.vz].entries())
    assert.ok(Math.abs(w.data[latest+axis]-w.data[old+axis]-.55*v)<.002)
  assert.ok(w.data[latest+3]<0)
  assert.equal(a.time,0)
  a.advance(dt,p,2)
  assert.ok(w.data[w.at(0)+3]>0)
})

test('pause freezes the battle and switching modes clears targets, shots and wakes',()=>{
  const a=new Airspace(island),p=onRoad(0)
  a.advance(.75,p,2)
  assert.ok(a.targets.length>0)
  a.fire('sam',p,a.targets[0])
  a.advance(dt,p,2)
  assert.ok(a.shots.some(s=>s.live&&s.wake.count))
  const state=()=>structuredClone([a.time,a.stats,a.aircraft,a.shots,a.gate,a.ready,a.hits,a.cues])
  const frozen=state()
  a.advance(0,p,2)
  assert.deepEqual(state(),frozen)
  a.advance(dt,p,1)
  assert.ok(a.aircraft.some(f=>f.active))
  assert.ok(a.aircraft.every(f=>!f.alien||!f.active))
  assert.ok(a.shots.every(s=>!s.live&&!s.wake.count))
  assert.equal(a.targets.length,0)
  a.advance(dt,p,0)
  assert.ok(a.aircraft.every(f=>!f.active))
  assert.equal(a.time,0)
  assert.equal(a.hits.length+a.cues.length,0)
})

const packed=gunzipSync(readFileSync(new URL('../public/flight/squadron.bin.gz',import.meta.url)))
const frames=readFlight(Uint8Array.from(packed).buffer)
test('Island War reserves share the hangar and stow on return to a race',()=>{
  const race=new Airspace(island),war=new Sortie(island),p=onRoad(0)
  race.reset(p,2);war.reset(p,2)
  const camera=new T.PerspectiveCamera()
  camera.position.set(p.x,p.y+5,p.z)
  const h=new Hangar({frames,material:new T.MeshStandardNodeMaterial()},race)
  h.update(race,camera,false,1600)
  const count=h.group.children.length,first=race.aircraft.length
  h.update(war,camera,false,1600)
  const extra=h.group.children.slice(count)
  assert.ok(extra.length>0)
  assert.equal(extra.length,war.aircraft.length-first)
  for(const [i,o] of extra.entries()){
    const f=war.aircraft[first+i]
    assert.ok(o.visible&&distSq(o.position,f)<1e-6&&Math.abs(o.position.y-f.y)<1e-6)
  }
  h.update(race,camera,false,1600)
  assert.ok(extra.every(o=>!o.visible))
  h.update(war,camera,false,1600)
  assert.equal(h.group.children.length,count+extra.length)
  assert.ok(extra.every(o=>o.visible))
})

test('both jet liveries, landing gear, three alien hulls and rotating portal shells decode',()=>{
  for(const key of ['lark1','lark2','mako1','mako2','larkGear','makoGear','needle','talon','anvil'])
    assert.ok(frames.has(key),key)
  assert.ok([...frames].some(([name,f])=>name.startsWith('eclipse')&&f.rate!==0))
  for(const {geo} of frames.values()){
    const n=geo.getAttribute('position').count
    assert.ok(n>0&&geo.index!.count>0&&geo.index!.count%3===0)
    assert.ok(geo.index!.array.every(i=>i<n))
    for(const a of Object.values(geo.attributes))assert.ok(a.count===n&&a.array.every(Number.isFinite))
  }
})

for(const base of ['ronne','deck'] as const)test(base+' hands the queued jet to the launch without changing paint or pose',()=>{
  const a=new Airspace(island),site=stations[base],deck=base==='deck',kind=deck?'mako':'lark'
  const queue=(deck?deckQueue:apronQueue)(service[base])
  assert.ok(distSq(site,queue)<1e-8&&Math.abs(site.heading-queue.heading)<1e-8)
  const ground=deck?stations.deck.y:island.height(site.x,site.z)
  const gear=frames.get(kind+'Gear')!.geo
  gear.computeBoundingBox()
  assert.ok(Math.abs(gear.boundingBox!.min.y+site.stand)<.003)
  const p={...site,y:ground,vx:0,vz:0}
  const camera=new T.PerspectiveCamera()
  camera.position.set(p.x,p.y+5,p.z)
  const hangar=new Hangar({frames,material:new T.MeshStandardNodeMaterial()},a)
  function visible(number:1|2){
    const atStart=hangar.group.children.filter(o=>o.visible&&o instanceof T.Mesh&&distSq(o.position,p)<.0001)
    assert.equal(atStart.length,1)
    const mesh=atStart[0] as T.Mesh
    assert.ok(mesh.geometry===frames.get(kind+number)!.geo,'Queued livery changed at launch')
    assert.ok(Math.abs(mesh.position.y-ground-site.stand)<.001)
    assert.ok(Math.abs(mesh.rotation.y+site.heading)<.001)
  }
  a.reset(p,2)
  hangar.update(a,camera,deck,150)
  let clearAt=0
  for(let i=0;i<180/dt&&a.stats[base]<3;i++){
    const queued=a.standby(base),count=a.stats[base]
    a.advance(dt,p,2)
    const launched=a.stats[base]!==count
    if(launched){
      visible(queued) // previous frame, before the launch rig takes over
      const rolling=a.aircraft.filter(f=>f.origin===base&&f.phase==='launch')
      assert.equal(rolling.length,1)
      assert.equal(rolling[0].number,queued)
      assert.notEqual(a.standby(base),queued)
      assert.ok(a.time>=clearAt)
      clearAt=a.time+service[base]
    }
    hangar.update(a,camera,deck,150)
    if(launched)visible(queued)
  }
  assert.equal(a.stats[base],3)
})

test('Airstrip, deck and portal each serve the oldest ready flight first',()=>{
  const a=new Airspace(island),p=onRoad(0)
  a.reset(p,2)
  const origins=['ronne','deck','gate'] as const
  const queues=origins.map(origin=>a.aircraft.filter(f=>f.origin===origin))
  for(const queue of queues)for(let i=0;i<queue.length;i++){
    queue[i].phase='hangar'
    queue[i].respawn=i===queue.length-1?.05:.07
  }
  // Both jets set off before the incoming alien can use the aperture.
  a.ready.ronne=a.ready.deck=.5
  for(let i=0;i<2/dt;i++)a.advance(dt,p,2)
  for(const q of queues){
    assert.ok(q.at(-1)!.active)
    assert.ok(q.slice(0,-1).every(f=>!f.active))
  }
})

test('a rocket can intercept its target but cannot hit a new life in the same slot',()=>{
  for(const replaced of [false,true]){
    const a=new Airspace(island),p=onRoad(0)
    a.reset(p,2)
    const f=a.targets.find(f=>f.kind==='needle')!
    a.fire('sam',{x:f.x,y:f.y-3,z:f.z},f)
    const shot=a.shots.find(s=>s.live)!
    assert.equal(shot.target,f)
    assert.equal(shot.epoch,f.epoch)
    if(replaced)f.start('combat',a.time)
    a.advance(dt,p,2)
    assert.equal(shot.live,false)
    assert.equal(f.active,replaced)
    if(replaced)assert.equal(f.health,f.hpMax)
  }
})

test('three minutes of island driving keep all 15 aircraft and their effects bounded through repeated losses',()=>{
  const a=new Airspace(island)
  a.reset(onRoad(0),2)
  assert.equal(a.aircraft.length,15)
  const seen=new Set<number>(),epochs=a.aircraft.map(f=>f.epoch)
  const pool=a.shots.slice()
  let returned=0
  for(let tick=1;tick<=180/dt;tick++){
    a.advance(dt,onRoad(tick*dt),2)
    const g=a.gate
    assert.ok([g.x,g.y,g.z,g.heading,g.radius].every(Number.isFinite)&&g.radius>=0&&g.radius<=1)
    assert.ok(a.hits.length<=48&&a.cues.length<=48&&a.targets.every(f=>f.alien&&f.engaged))
    for(const f of a.aircraft){
      if(!f.active)continue
      assert.ok([f.x,f.y,f.z,f.vx,f.vy,f.vz,f.bank,f.pitch,f.heading,f.health].every(Number.isFinite))
      assert.ok(f.size>0&&f.size<=1&&f.left.count<=f.left.length&&f.right.count<=f.right.length)
      if(f.epoch!==epochs[f.id]){
        assert.equal(f.epoch,epochs[f.id]+1)
        if(f.alien){
          assert.equal(f.phase,'breach')
          assert.ok(!g.closing&&g.radius>=.999&&distSq(f,g)<36&&Math.abs(f.y-g.y)<.01)
          if(seen.has(f.id))returned++
        }else assert.equal(f.phase,'launch')
        epochs[f.id]=f.epoch
      }
      seen.add(f.id)
    }
    for(const s of a.shots)if(s.live){
      assert.ok([s.x,s.y,s.z,s.vx,s.vy,s.vz,s.end].every(Number.isFinite))
      assert.ok(s.wake.count<=s.wake.length&&s.epoch<=s.target.epoch)
    }
  }
  assert.equal(seen.size,15)
  assert.ok(returned>1&&a.stats.jetsLost>1&&a.stats.killed>1&&a.stats.rockets&&a.stats.bursts)
  assert.equal(a.shots.length,pool.length)
  assert.ok(a.shots.every((s,i)=>s===pool[i]))
})

test('passing a live car into the battle leaves solo physics, gate splits and clock identical',()=>{
  const event=soloEvent(events.find(e=>e.id==='fyr')!)
  const session=()=>new Session(event,new Career({getItem:()=>null,setItem:()=>{}}),island,new Obstacles())
  const control=session(),live=session(),a=new Airspace(island)
  const pilot=new Driver(event.line,0,.8,island.ground)
  for(let i=0;i<22/FIXED_DT;i++){
    const {car,s}=control.player
    const input=pilot.update(car,s,control.cars,s)
    control.tick(input)
    live.tick(input)
    if(i%2)a.advance(2*FIXED_DT,live.player.car,2)
  }
  assert.ok(a.stats.bursts>0&&control.player.next>0)
  assert.equal(live.elapsed,control.elapsed)
  assert.deepEqual(live.player,control.player)
})
