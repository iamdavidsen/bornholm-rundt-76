import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {DataTexture,Group,Mesh,PerspectiveCamera,PointLight,Texture,TextureLoader,Vector3} from 'three/webgpu'
import type {BattleUnit,UnitKind} from '../src/front/battleTypes'
import type {Campaign} from '../src/front/gameplay'
import {Infantry,readFootModels} from '../src/front/infantry'
import {SurfaceWake} from '../src/front/surfaceWake'
import {Crossfire} from '../src/front/effects'
import type {GunRig} from '../src/front/gunrig'
import {carrier,deckHeight,shipMark} from '../src/world/flotilla'
import {PlumeBatch} from '../src/render/skyfire'
import type {SkyFrame} from '../src/world/conditions'

const sky:SkyFrame={hour:12,rain:0,cloud:0,mist:0,damp:0,wind:.5,night:0,time:0}
function setup(kind:UnitKind,surface='asphalt',damp=0,depth=-2,level=0,at={x:0,z:0}){
  const scene=new Group(),camera=new PerspectiveCamera(65,1.67,.01,350)
  const smoke=new PlumeBatch(scene,new Texture(),false),light=new PlumeBatch(scene,new Texture(),true)
  const u:BattleUnit={x:at.x,y:level+Math.max(0,-depth),z:at.z,heading:0,kind,id:0,epoch:1,side:'alien',
    squad:0,vehicle:kind==='tank'||kind==='aa'||kind==='skimmer',state:'moving',hp:100,maxHp:100,
    pitch:0,roll:0,vx:0,vy:0,vz:-16,aimHeading:0,aimPitch:0,crouch:0,gait:0,
    born:0,died:-1,hitAt:-1,lastShot:-1,reloadAt:-1,reloadEnd:-1,target:-2,carrier:-2}
  const island={height:()=>level-depth,waterline:()=>level,surface:()=>surface,damp}
  const war={units:[u],time:0}
  const p={...u,swim:false,airborne:false,speed:3.5,vz:-3.5}
  const game={island,time:0,war,road:{boosted:false},onFoot:false,alive:true,p,cut:0}
  const data=Uint8Array.from(gunzipSync(readFileSync(new URL('../public/front/infantry.bin.gz',import.meta.url)))).buffer
  const squad=new Infantry(island,readFootModels(data),new Texture())
  const wake=new SurfaceWake(smoke,light,squad)
  const frame=(tick:number,tier=3)=>{
    camera.position.set(at.x,u.y+4,at.z+12)
    camera.lookAt(at.x,u.y,at.z-4)
    camera.updateMatrixWorld()
    war.time=game.time=tick/60
    squad.update(war,camera,tier)
    smoke.clear();light.clear()
    wake.update(game as unknown as Campaign,camera,sky,tier,1)
  }
  const go=(n:number)=>{for(let i=0;i<=n;i++){u.z=u.vz*i/60;frame(i)}}
  const points=()=>Array.from({length:smoke.count*4},(_,i)=>
    new Vector3().fromBufferAttribute(smoke.quads.mesh.geometry.getAttribute('position'),i))
  return {scene,smoke,light,u,p,game,wake,squad,go,frame,points}
}

test('Tracks add water to wet roads and shallows without duplicating their dry cleats and dust',()=>{
  const dry=setup('tank','sand'),wet=setup('aa','asphalt',1),water=setup('tank','sand',0,.22)
  for(const s of [dry,wet,water])s.go(25)
  assert.equal(dry.smoke.count,0)
  assert.ok(wet.smoke.count>0)
  assert.ok(water.smoke.count>wet.smoke.count)
  assert.equal(wet.light.count,0)
  assert.equal(water.scene.children.length,2)
  assert.ok(water.points().every(p=>Number.isFinite(p.lengthSq())))
})

test('Manta lights match hull nozzles, water and loose ground react while clean pavement does not',()=>{
  const road=setup('skimmer'),shore=setup('skimmer','sand'),lake=setup('skimmer','sand',0,3.8,53)
  for(const s of [road,shore,lake])s.go(24)
  assert.equal(road.light.count,6)
  assert.equal(road.smoke.count,0)
  assert.ok(shore.smoke.count>0)
  assert.ok(lake.smoke.count>shore.smoke.count)
  const loc=road.light.quads.mesh.geometry.getAttribute('position')
  assert.ok(Math.abs((loc.getX(0)+loc.getX(3))*.5+1.177)<1e-4)
  assert.ok(Math.abs((loc.getZ(8)+loc.getZ(11))*.5-road.u.z-3.393)<1e-4)
  const p=lake.points()
  assert.ok(p.some(q=>Math.abs(q.y-53.054)<1e-4&&q.x>2))
  assert.ok(p.some(q=>Math.abs(q.y-53.054)<1e-4&&q.x< -2))
  assert.ok(p.every(q=>q.y>50&&q.y<59))
  // Sand underneath a water column is still wet in clear weather.
  // Tier zero retains the crests and mist but skips ballistic droplets.
  const lakeDetail=lake.smoke.count
  lake.frame(24,0)
  assert.ok(lake.smoke.count>0&&lake.smoke.count<lakeDetail)
})

test('Paused wakes remain in world space with no duplicates, teleports, recycled units or rewind streaks',()=>{
  const s=setup('skimmer','sand',0,1.8)
  s.go(17)
  const before=s.points()
  s.frame(17)
  assert.deepEqual(s.points(),before)
  s.u.z=-58;s.frame(18)
  assert.ok(s.points().every(p=>p.z> -15))
  s.u.epoch++;s.frame(20)
  assert.ok(s.points().every(p=>p.z> -15))
  s.frame(2)
  assert.equal(s.smoke.count,0)
  s.go(29)
  s.wake.clear()
  s.frame(30)
  assert.equal(s.smoke.count,0)
  s.u.x=845
  s.frame(36)
  assert.equal(s.light.count,0)
})

test('A steady pass samples the same wake at 20, 30, 60 and 120 frames per second',()=>{
  let base:Vector3[]=[]
  for(const fps of [20,30,60,120]){
    const pass=setup('skimmer','sand',0,2)
    for(let i=0;i<=fps;i++){
      pass.u.z=pass.u.vz*i/fps
      pass.frame(i*60/fps)
    }
    const p=pass.points()
    if(!base.length)base=p
    assert.ok(base.length>100)
    assert.equal(p.length,base.length)
    assert.ok(p.every((point,i)=>point.distanceTo(base[i])<1e-4))
  }
})

test('Only solved, weight-bearing boots shed sand on alternating step contacts',()=>{
  const s=setup('rifle','sand'),sole=new Vector3()
  s.u.vz=-3.6
  s.frame(0)
  assert.equal(s.squad.plant(s.u,sole),0)
  assert.ok(sole.x<0)
  assert.equal(s.smoke.count,0)
  s.u.gait=1.19
  s.frame(1);s.frame(2)
  assert.equal(s.squad.plant(s.u,sole),1)
  assert.ok(sole.x>0)
  assert.equal(s.smoke.count,1)
  s.frame(3)
  assert.equal(s.smoke.count,1)
  s.u.state='aboard';s.u.gait=2.23;s.frame(4)
  assert.equal(s.squad.plant(s.u,sole),-1)
  assert.equal(s.smoke.count,1)
  const drone=setup('drone','sand')
  drone.frame(0);drone.u.gait=2.3;drone.frame(3)
  assert.equal(drone.squad.plant(drone.u,sole),-1)
  assert.equal(drone.smoke.count,0)
})

test('A water landing emits one splash and strokes alternate without generating a continuous sheet',()=>{
  const s=setup('rifle','sand',0,7)
  s.u.hp=0;s.game.onFoot=true;s.p.airborne=true
  s.frame(0)
  s.p.swim=true;s.p.airborne=false
  s.frame(1);s.frame(4)
  assert.ok(s.smoke.count>12)
  for(let i=5;i<121;i++)s.frame(i)
  assert.ok(s.smoke.count>0&&s.smoke.count<30)
  s.p.speed=0
  for(let i=121;i<200;i++)s.frame(i)
  assert.equal(s.smoke.count,0)
})

test('The carrier separates wet steel from the water below at exactly the same chart position',()=>{
  const at=shipMark(carrier,-9,36,deckHeight)
  function land(damp:number,swim:boolean){
    const s=setup('rifle','sand',damp,12,0,at)
    s.u.y=swim?0:deckHeight
    s.u.hp=0;s.game.onFoot=true;s.p.airborne=true
    s.p.y=s.u.y+.27;s.frame(0)
    s.p.swim=swim;s.p.airborne=false;s.p.y=s.u.y;s.frame(2);s.frame(4)
    return s.points()
  }
  assert.equal(land(0,false).length,0)
  const wet=land(1,false),sea=land(0,true)
  assert.ok(wet.length>0&&wet.every(v=>v.y>deckHeight-1))
  assert.ok(sea.length>0&&sea.every(v=>v.y<2))
  const manta=setup('skimmer','sand',0,12,0,at)
  manta.u.y=deckHeight
  manta.frame(0);manta.u.z-=1.1;manta.frame(4)
  assert.equal(manta.smoke.count,0)
})

test('Hits spark on the flight deck and leave a burn above the steel, never on the seabed',t=>{
  t.mock.method(TextureLoader.prototype,'load',()=>new DataTexture(new Uint8Array(4),1,1))
  const s=setup('rifle')
  const fire=new Crossfire(s.squad,{} as GunRig)
  const camera=new PerspectiveCamera(65,1.67,.01,350)
  const at=shipMark(carrier,-9,36,deckHeight)
  camera.position.set(at.x,at.y+4,at.z+12)
  camera.lookAt(at.x,at.y,at.z)
  camera.updateMatrixWorld()
  const event={...at,side:'human',source:-1,target:-2,id:1,time:0,kind:'impact',material:'deck',size:4}
  const game={time:.038,island:s.game.island,war:{events:[event],shots:[],units:[]},
    ball:{rounds:[],streaks:[]},support:{trails:[]}}
  const draw=()=>fire.update(game as unknown as Campaign,camera,sky,1200,4,new PointLight())
  draw()
  const light=fire.group.getObjectByName('Tracer fire and muzzle light') as Mesh
  assert.ok(light.geometry.drawRange.count>12)
  game.war.events.push({...event,id:2,kind:'explosion'})
  game.time=.16;draw()
  game.time=5;draw()
  const smoke=fire.group.getObjectByName('Burnout and impact vapour') as Mesh
  assert.equal(smoke.geometry.drawRange.count,6)
  const points=smoke.geometry.getAttribute('position')
  for(let i=0;i<4;i++)assert.ok(Math.abs(points.getY(i)-deckHeight-.044)<.001)
})
