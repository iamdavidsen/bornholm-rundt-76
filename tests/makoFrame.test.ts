import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {DataTexture,MeshStandardNodeMaterial,PerspectiveCamera,Scene,TextureLoader,Vector3} from 'three/webgpu'
import {vec3} from 'three/tsl'
import {makoEvent} from '../src/race/mako'
import {sample} from '../src/race/line'
import {MakoFlight,makoPlan} from '../src/race/makoFlight'
import {MakoFrame} from '../src/render/makoFrame'
import {MakoVisual} from '../src/render/makoVisual'
import {readFlight} from '../src/render/hangar'
import {SkyDirector} from '../src/render/skyDirector'
import {AirShow} from '../src/render/airshow'
import type {Stage} from '../src/render/stage'
import type {Drive} from '../src/race/drive'
import {patterns} from '../src/world/conditions'
import {world} from './world'

const {network,island}=world()
const course=makoEvent(network)
function make(){
  const route=new MakoFlight(course.line,island,makoPlan('gt','factory',1,0,0))
  return new MakoFrame(route,island)
}

test('Exhibition seeks recover both independent tip trails and one stable jet',()=>{
  const a=make(),f=a.aircraft[0]
  assert.equal(a.aircraft.length,1)
  assert.equal(a.shots.length,0)
  assert.equal(f.origin,'ronne')
  assert.equal(f.phase,'launch')
  assert.equal(f.gear,1)
  assert.equal(f.left.count,0)
  assert.equal(a.sample(.12).cues[0].kind,'takeoff')
  assert.equal(a.sample(2).cues.length,0)
  const t=a.route.crossings[1]
  a.sample(t)
  assert.equal(f.left.count,28)
  const first=new Float32Array(f.left.data),right=new Float32Array(f.right.data)
  assert.notDeepEqual(first,right)
  const {x,y,z}=f
  // The audio engine can request an earlier pose without moving the camera.
  a.route.sample(t-.28)
  assert.deepEqual([f.x,f.y,f.z],[x,y,z])
  a.sample(a.route.finish)
  a.sample(-1)
  assert.equal(f.left.count,0)
  assert.equal(f.right.count,0)
  assert.equal(a.cues.length,0)
  a.sample(t)
  assert.equal(a.aircraft[0],f)
  assert.deepEqual(f.left.data,first)
  assert.deepEqual(f.right.data,right)
  assert.deepEqual([f.x,f.y,f.z],[x,y,z])
})

test('The race livery is isolated from ambient Mako jets and gear casts only when deployed',()=>{
  const bytes=gunzipSync(readFileSync(new URL('../public/flight/squadron.bin.gz',import.meta.url)))
  const frames=readFlight(Uint8Array.from(bytes).buffer),material=new MeshStandardNodeMaterial()
  const stock=material.colorNode=vec3(1)
  const visual=new MakoVisual({frames,material}),o=visual.jet
  assert.equal(o.visible,false)
  assert.equal(o.geometry,frames.get('mako1')!.geo)
  assert.notEqual(o.material,material)
  assert.equal(material.colorNode,stock)
  const a=make(),camera=new PerspectiveCamera()
  camera.position.copy(a.aircraft[0])
  visual.update(a,camera,900)
  assert.ok(o.visible&&o.castShadow&&o.children[0].visible&&o.children[0].castShadow)
  a.sample(a.route.roll+3)
  camera.position.copy(a.aircraft[0])
  visual.update(a,camera,900)
  assert.equal(o.children[0].visible,false)
  camera.position.x+=970
  visual.update(a,camera,900)
  assert.ok(!o.visible&&!o.castShadow)
})

test('Replay and photo cameras hold the Mako through the roll, crossings and finish',()=>{
  const a=make()
  for(const aspect of [16/9,9/16]){
    const lens=new PerspectiveCamera(50,aspect,.1,3300)
    const director=new SkyDirector(lens,island),p=new Vector3()
    assert.deepEqual(director.subjects(a),['mako'])
    for(const t of [-2,1.2,a.route.roll,...a.route.crossings]){
      a.sample(t)
      for(const subject of ['director','mako'] as const){
        assert.equal(director.shoot(a,0,true,subject),true)
        assert.equal(director.label,'Mako')
        p.copy(a.aircraft[0]).project(lens)
        assert.ok(Math.abs(p.x)<.45&&Math.abs(p.y)<.45&&p.z>0&&p.z<1)
      }
    }
  }
})

test('Air show Off stays dark outside the event and a failed exhibition load can retry',async t=>{
  const bytes=readFileSync(new URL('../public/flight/squadron.bin.gz',import.meta.url))
  const mockMap=()=>new DataTexture(new Uint8Array(4),1,1)
  t.mock.method(TextureLoader.prototype,'load',mockMap)
  t.mock.method(TextureLoader.prototype,'loadAsync',async()=>mockMap())
  let tries=0
  t.mock.method(globalThis,'fetch',async()=>++tries===1?new Response(null,{status:503}):new Response(bytes))
  const scene=new Scene(),lens=new PerspectiveCamera()
  let doors=-1
  const stage={scene,field:{doors:(open:number)=>{doors=open}},sky:{visibility:900},film:{distance:1}} as unknown as Stage
  const drive={island,career:{options:{air:0}}} as Drive
  const show=new AirShow(stage,drive),a=make().sample(1)
  const weather={...patterns.rain,time:0,hour:21,night:1}
  const car={...course.marker,y:island.height(course.marker.x,course.marker.z),vx:0,vz:0}
  lens.position.copy(car)
  lens.lookAt(new Vector3().copy(a.aircraft[0]))
  show.update(0,car,weather,lens,0,false,3)
  assert.equal(tries,0)
  await assert.rejects(show.exhibit(),/503/)
  await Promise.all([show.exhibit(),show.exhibit()])
  assert.equal(tries,2)
  const jets=scene.children.filter(m=>m.name==='Rønne • Mako')
  assert.equal(jets.length,1)
  assert.equal(jets[0].visible,false)
  show.update(.1,car,weather,lens,2,false,3,a)
  assert.equal(jets[0].visible,true)
  assert.equal(show.air.time,0)
  assert.equal(show.air.mode,0)
  assert.equal(show.hangar,undefined)
  assert.equal(show.defence,undefined)
  assert.ok(show.spill.intensity>0)
  show.update(0,car,weather,lens,0,false,3)
  assert.equal(jets[0].visible,false)
  assert.equal(show.spill.intensity,0)
  assert.equal(tries,2)
  // Enabling Flypast later must reuse the effects without a double launch.
  t.mock.method(show.flotilla,'update',()=>false)
  show.preload(1)
  await new Promise<void>(done=>setImmediate(done))
  const fleet=scene.getObjectByName('Third Light • squadron')!
  show.update(.1,car,weather,lens,1,false,3)
  assert.ok(fleet.visible&&!jets[0].visible)
  const before=show.air.time
  show.update(.1,car,weather,lens,1,false,3,a)
  assert.ok(!fleet.visible&&jets[0].visible)
  assert.equal(show.air.time,before)
  assert.equal(doors,0)
  show.update(.1,car,weather,lens,1,false,3)
  assert.ok(fleet.visible&&!jets[0].visible)
  assert.ok(show.air.time>before)
  assert.equal(tries,2)
})

test('Exhibition replay opens on both vehicles and delivers each low pass without a cut',()=>{
  const a=make(),f=a.aircraft[0]
  const [first,second,last]=a.route.crossings
  const windows=[0,first,second,last]
  const dt=1/60
  for(const aspect of [16/9,.47]){
    const lens=new PerspectiveCamera(50,aspect,.1,3300)
    const director=new SkyDirector(lens,island),p=new Vector3()
    let lastCut=-Infinity
    for(let i=0;i<=(last+3.1)/dt;i++){
      const time=i*dt-3
      const mark=windows.findIndex(u=>Math.abs(u-time)<.05)
      const s=Math.max(3,course.length*(Math.max(0,time)/last)**1.25)
      const {x,z}=sample(course.line,s),car={x,y:island.height(x,z)+.1,z}
      a.sample(time,car)
      if(director.shoot(a,dt,!i,'director')){
        assert.ok(time-lastCut>2.8)
        lastCut=time
        assert.equal(mark,-1)
      }
      p.copy(f).project(lens)
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.y))<.8&&p.z>0&&p.z<1)
      if(!i){
        const jetX=p.x
        p.copy(car).project(lens)
        assert.ok(p.x>-.92&&p.x<-.19&&jetX>.13)
      }
    }
    a.sample(first,{x:0,y:0,z:0})
    director.shoot(a,0,true,'mako')
    const photo=lens.matrixWorld.clone()
    director.shoot(a.sample(first),0,true,'mako')
    assert.deepEqual(lens.matrixWorld.elements,photo.elements)
  }
})
