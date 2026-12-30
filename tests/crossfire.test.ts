import {test,type TestContext} from 'node:test'
import {strict as assert} from 'node:assert'
import {DataTexture,InstancedMesh,Mesh,MeshStandardNodeMaterial,PerspectiveCamera,PointLight,TextureLoader} from 'three/webgpu'
import type {BattleEvent,BattlePoint,BattleUnit} from '../src/front/battleTypes'
import type {Munition} from '../src/front/ballistics'
import {member} from '../src/front/combat'
import type {Infantry} from '../src/front/infantry'
import type {GunRig} from '../src/front/gunrig'
import type {Campaign} from '../src/front/gameplay'
import {Crossfire} from '../src/front/effects'
import {patterns} from '../src/world/conditions'
import {Obstacles} from '../src/world/obstacles'

/** Geometry, clocks and draw budgets can be checked without a canvas. */
function view(t:TestContext){
  t.mock.method(TextureLoader.prototype,'load',()=>new DataTexture(new Uint8Array(4),1,1))
  const camera=new PerspectiveCamera(65,1.67,.01,8000)
  camera.position.set(0,6,12)
  camera.lookAt(0,6,-36)
  camera.updateMatrixWorld()
  const war={units:[] as BattleUnit[],events:[] as BattleEvent[],shots:[],points:[] as BattlePoint[]}
  const ball={rounds:[] as Munition[],streaks:[]}
  const island={height:()=>0,waterline:()=>-1,surface:()=>'asphalt',shoulder:()=>4,damp:0}
  const game={time:0,island,war,ball,support:{trails:[]},walls:new Obstacles()}
  const sky={...patterns.clear,hour:14,night:0,time:0}
  const fire=new Crossfire({muzzle:()=>false} as unknown as Infantry,{} as GunRig,new MeshStandardNodeMaterial())
  const draw=(time:number,reach=1400,tier=3)=>{
    game.time=time
    fire.update(game as unknown as Campaign,camera,sky,reach,tier,new PointLight())
  }
  const mesh=(name:string)=>fire.group.getObjectByName(name) as Mesh
  const ash=mesh('Island War • windblown ash and dust')
  const plates=mesh('Island War • broken tracks and armour plate') as InstancedMesh
  const hull=mesh('Island War • broken motor pool') as InstancedMesh
  const light=mesh('Tracer fire and muzzle light'),vapour=mesh('Burnout and impact vapour')
  const marks=mesh('Island War • chipped stone and blast marks')
  return {island,war,ball,draw,fire,ash,plates,hull,light,vapour,marks,camera,walls:game.walls}
}
function vertices(mesh:Mesh){
  const pos=mesh.geometry.getAttribute('position')
  return Array.from({length:mesh.geometry.drawRange.count/6*4},(_,i)=>[pos.getX(i),pos.getY(i),pos.getZ(i)])
}

test('A Manta firing at full zoom keeps its muzzle flare inside the sight',t=>{
  const {camera,war,draw,light}=view(t)
  camera.fov=27.5
  camera.updateProjectionMatrix()
  war.events.push({kind:'fire',id:1,side:'alien',weapon:'plasma',x:0,y:6,z:8.9,time:0,size:1,
    source:-1,target:-2,point:-1,damage:0})
  draw(.018)
  assert.ok(light.visible)
  for(const [x,y] of vertices(light)){
    assert.ok(Math.abs(x)<.35)
    assert.ok(Math.abs(y-6)<.17)
  }
  draw(.21)
  assert.equal(light.visible,false)
})

test('A rotated facade sheds chips and retains the player’s strikes through a barrage',t=>{
  const {walls,war,draw,marks,plates}=view(t)
  const o=walls.add('building',0,0,-12,11.85,6.36,.41,7)
  const hit:BattleEvent={kind:'impact',id:1,side:'human',weapon:'rifle',material:'building',
    x:o.sin*o.hz,y:1.5,z:-12+o.cos*o.hz,time:0,size:1,source:-1,target:-2,point:-1,damage:0}
  war.events.push(hit,{...hit,id:2,y:4})
  draw(.06)
  assert.ok(marks.visible&&plates.visible)
  const pane=vertices(marks)
  assert.equal(pane.length,4)
  for(const [x,,z] of pane)assert.ok(Math.abs(x*o.sin+(z+12)*o.cos-3.204)<1e-5)
  for(let i=0;i<240;i++)war.events.push({...hit,id:i+3,source:8,x:i%5,y:0,z:-28,material:'terrain'})
  draw(2)
  assert.equal(plates.visible,false)
  assert.equal(marks.geometry.drawRange.count,129*6)
  draw(12)
  assert.deepEqual(vertices(marks),pane)
  draw(22)
  assert.equal(marks.visible,false)
})

test('Contested columns appear across the extended flight horizon, move on battle time and clear after capture',t=>{
  const {draw,ash,war}=view(t)
  const point:BattlePoint={x:0,y:0,z:-2410,radius:66,id:0,links:[],contested:true,
    alien:1,human:1,owner:'neutral',label:'A',name:'A',capture:0}
  war.points.push(point)
  draw(.1)
  assert.equal(ash.visible,false)
  draw(.1,5300)
  const a=vertices(ash)
  assert.ok(a.length>32&&a.some(v=>v[1]>58))
  draw(.1,5300)
  assert.deepEqual(vertices(ash),a)
  draw(2.4,5300)
  assert.notDeepEqual(vertices(ash),a)
  point.contested=false
  draw(26,5300)
  assert.equal(ash.visible,false)
})
test('Recognition flares follow a capture over the skyline, survive a camera cut and burn out',t=>{
  const {draw,light,war,fire,vapour}=view(t)
  const q:BattlePoint={x:0,y:0,z:-1310,radius:66,id:0,links:[],contested:false,
    alien:0,human:4,owner:'human',label:'F',name:'Rø',capture:1,changedAt:12,supplied:true}
  war.points.push(q)
  const stars=()=>vertices(light).flatMap(([,y],i)=>{
    const ink=light.geometry.getAttribute('ink')
    return y>73&&i%4===0?[ink.getY(i)-ink.getX(i)]:[]
  })
  draw(17,3400)
  const before=vertices(light)
  assert.ok(stars().filter(g=>g>1).length>=2)
  assert.ok(vertices(vapour).some(([,y])=>y>90))
  fire.clear()
  draw(17,3400)
  assert.deepEqual(vertices(light),before)
  q.owner='alien';q.capture=-1;q.human=0;q.alien=4
  draw(17,3400)
  assert.ok(stars().filter(g=>g< -1).length>=2)
  draw(17,320)
  assert.equal(light.visible,false)
  draw(37,3400)
  // The vapour batch can still hold the smouldering contact burns.
  assert.ok(!stars().length&&vertices(vapour).every(([,y])=>y<5))
})
test('Quiet isolated districts signal in amber until the last cloud disperses after relief',t=>{
  const {draw,ash,light,war}=view(t)
  const q:BattlePoint={x:0,y:0,z:-327,radius:64,id:0,links:[],contested:false,
    alien:0,human:3,owner:'human',label:'B',name:'Hasle',capture:1,supplied:true}
  war.points.push(q)
  draw(1)
  assert.ok(!ash.visible&&!light.visible)
  q.supplied=false
  draw(2);draw(15)
  assert.ok(ash.visible&&!light.visible)
  const ink=ash.geometry.getAttribute('ink')
  assert.ok(vertices(ash).every(([,y],i)=>y<90&&ink.getX(i)>ink.getY(i)*3))
  q.supplied=true
  draw(16);draw(21)
  assert.ok(ash.visible&&vertices(ash).every(([,y])=>y>9))
  draw(30)
  assert.equal(ash.visible,false)
  q.owner='neutral';q.supplied=false
  draw(31);draw(46)
  assert.equal(ash.visible,false)
})
test('A brief incursion cancels its pending distress flare and a sustained assault launches one',t=>{
  const {draw,light,war}=view(t)
  const q:BattlePoint={x:0,y:0,z:-530,radius:61,id:0,links:[],contested:true,
    alien:1,human:3,owner:'human',label:'B',name:'Hasle',capture:1,supplied:true}
  war.points.push(q)
  const high=()=>vertices(light).flatMap(([,y],i)=>y>60?[i]:[])
  draw(1)
  q.alien=0;q.contested=false
  draw(1.6);draw(5)
  assert.deepEqual(high(),[])
  q.alien=4;q.contested=true
  draw(6);draw(11)
  const ink=light.geometry.getAttribute('ink')
  assert.ok(high().some(i=>ink.getX(i)>ink.getY(i)*3&&ink.getY(i)>ink.getZ(i)*3))
  draw(26)
  assert.deepEqual(high(),[])
})
test('Burning armour leaves a low hull through slot reuse, then loses flame, scrap and ash',t=>{
  const {war,fire,draw,ash,hull,plates,light}=view(t)
  const tank=member(0,'tank','human',0)
  Object.assign(tank,{x:6,z:-29,died:1})
  war.units.push(tank)
  draw(1.7)
  assert.ok(plates.visible&&plates.count>0)
  assert.equal(hull.visible,false)
  Object.assign(tank,{hp:600,x:5400,epoch:2,died:-1,state:'moving'})
  draw(9.4)
  assert.equal(hull.count,1)
  assert.equal(hull.instanceMatrix.getX(0),1)
  assert.equal(hull.instanceMatrix.array[12],6)
  assert.ok(light.visible&&ash.visible)
  assert.ok(vertices(ash).flat().every(Number.isFinite))
  draw(32)
  assert.ok(hull.visible&&ash.visible&&!light.visible)
  draw(47)
  assert.ok(!hull.visible&&!plates.visible&&!ash.visible)
  Object.assign(tank,{hp:0,x:5,died:48,state:'dead'})
  draw(57)
  assert.ok(hull.visible)
  fire.clear()
  assert.ok(!hull.visible&&!plates.visible&&!ash.visible)
})
test('Only sustained opposing ground impacts produce a roadside column',t=>{
  const {war,draw,fire,ash,island}=view(t)
  const hit=(id:number,side:'human'|'alien',y=0):BattleEvent=>({
    id,side,y,x:1,z:-95,time:0,kind:'impact',material:'terrain',target:-2,point:-1,
    size:1,source:0,weapon:'rifle',damage:0})
  for(let i=1;i<=9;i++)war.events.push(hit(i,'human'))
  draw(.03);draw(3.2)
  assert.equal(ash.visible,false)
  fire.clear()
  war.events.push(hit(10,'alien'))
  draw(.03);draw(3.2)
  assert.ok(ash.visible)
  for(let i=11;i<=20;i++)war.events.push({...hit(i,'human'),time:14})
  draw(14.03);draw(20)
  assert.equal(ash.visible,false)
  fire.clear()
  war.events.length=10
  for(const e of war.events)e.y=75
  draw(.03);draw(3.2)
  assert.equal(ash.visible,false)
  fire.clear()
  island.waterline=()=>1
  for(const e of war.events){e.y=1;e.material='water'}
  draw(.03);draw(3.2)
  assert.equal(ash.visible,false)
})
test('Rocket exhaust follows a bend, lingers at impact and disappears on a rewind',t=>{
  const {ball,vapour,draw}=view(t)
  const rocket:Munition={kind:'launcher',side:'human',born:0,serial:4,origin:{x:1,y:5,z:-5},
    x:8,y:5,z:-10,vx:90,vy:0,vz:-40,bounces:0,life:2,v:99,rest:false}
  ball.rounds.push(rocket)
  draw(.1)
  Object.assign(rocket,{x:9,z:-20,vx:0,vz:-99})
  draw(.2)
  ball.rounds.length=0
  draw(.39)
  const trail=vertices(vapour)
  assert.ok(trail.some(([x,,z])=>x<4&&z> -8))
  assert.ok(trail.some(([x,,z])=>x>7&&z< -17))
  draw(.39)
  assert.deepEqual(vertices(vapour),trail)
  draw(2)
  assert.equal(vapour.visible,false)
  draw(.39)
  assert.equal(vapour.visible,false)
})
test('Damaged engines leave exhaust at old positions, even after repair',t=>{
  const {draw,war,ash}=view(t)
  const tank=member(0,'tank','human',0)
  Object.assign(tank,{x:-8,z:-22,hp:93,state:'moving'})
  war.units.push(tank)
  draw(.1)
  tank.x=8
  draw(.46)
  tank.hp=tank.maxHp
  draw(.81)
  const trail=vertices(ash)
  assert.ok(trail.some(([x])=>x< -4)&&trail.some(([x])=>x>5))
  draw(3)
  assert.equal(ash.visible,false)
})

test('Dust and glare fade at the road, and a later airburst reuses clean geometry',t=>{
  const {draw,war,ash,light,vapour,marks}=view(t)
  const blast:BattleEvent={id:1,side:'human',weapon:'tank',kind:'explosion',size:5,
    x:0,y:.1,z:-23,time:0,source:0,target:-2,point:-1,damage:0}
  war.events.push(blast)
  draw(.19)
  assert.ok(marks.visible)
  for(const mesh of [ash,light,vapour]){
    const coords=vertices(mesh)
    const edge=(i:number)=>mesh===ash?mesh.geometry.getAttribute('sunward').getW(i)
      :mesh.geometry.getAttribute('clearance').getX(i)
    assert.ok(coords.some(([,y],i)=>y<0&&edge(i)<0))
    assert.ok(coords.some(([,y],i)=>y>0&&edge(i)>0))
  }
  war.events.push({...blast,id:2,y:14,time:30})
  draw(30.19)
  assert.equal(marks.visible,false)
  for(const mesh of [light,vapour]){
    const attr=mesh.geometry.getAttribute('clearance')
    assert.ok(vertices(mesh).every((_,i)=>attr.getX(i)===1))
  }
})

test('Simultaneous detonations exhaust fixed geometry pools without growing the scene',t=>{
  const {draw,fire,war,ash,light,vapour,plates}=view(t)
  const objects=fire.group.children.slice()
  for(let id=1;id<=384;id++){
    war.events.push({id,side:id%2?'human':'alien',weapon:'tank',kind:'explosion',size:5,
      x:Math.sin(id)*23,y:.1,z:-41+Math.cos(id)*9,time:0,source:0,target:-2,point:-1,damage:0})
  }
  draw(.21)
  assert.equal(plates.count,plates.instanceMatrix.count)
  for(const mesh of [ash,light,vapour]){
    assert.equal(mesh.geometry.drawRange.count,mesh.geometry.index!.count)
    assert.ok(vertices(mesh).flat().every(Number.isFinite))
  }
  war.events.length=0
  draw(50)
  // The smoke and flame have dissipated. Cold, persistent damage remains
  // until the terrain has weathered, using the original geometry pools.
  assert.ok(!ash.visible&&!light.visible&&!vapour.visible)
  assert.ok(fire.group.getObjectByName('Island War • scorched verges and broken tarmac')!.visible)
  draw(390)
  assert.ok(fire.group.children.every((o,i)=>o===objects[i]&&!o.visible))
  assert.equal(fire.group.children.length,objects.length)
})

test('A distant explosion leaves one ground scar, with no marks from water, deck or air',t=>{
  const {draw,war,camera,fire}=view(t)
  const ground=fire.group.getObjectByName('Island War • scorched verges and broken tarmac') as Mesh
  const blast:BattleEvent={id:1,side:'human',weapon:'tank',kind:'explosion',size:4.7,
    x:2300,y:.1,z:-23,time:0,source:0,target:-2,point:-1,damage:0}
  war.events.push(blast,{...blast,id:2,x:2300.3},{...blast,id:3,x:2313,y:7},
    {...blast,id:4,x:2289,material:'deck'},{...blast,id:5,x:2311,material:'water'})
  draw(.2)
  assert.ok(!ground.visible)
  camera.position.x=2300
  camera.updateMatrixWorld()
  draw(42)
  assert.ok(ground.visible)
  assert.equal(ground.geometry.drawRange.count,4*4*6)
  assert.ok(vertices(ground).every(([x,y])=>Math.abs(x-2300)<8&&Math.abs(y-.025)<1e-5))
  draw(239)
  assert.ok(!ground.visible)
})

test('An active supply front smoulders after capture, then clears on battle time',t=>{
  const {draw,war,ash,fire}=view(t)
  const ground=fire.group.getObjectByName('Island War • scorched verges and broken tarmac') as Mesh
  const point:BattlePoint={x:0,y:0,z:-135,radius:36,id:0,links:[],contested:false,alien:0,human:0,
    owner:'neutral',label:'A',name:'A',capture:0,attackable:{human:true,alien:true}}
  war.points.push(point)
  draw(.3)
  assert.ok(ash.visible&&ground.visible)
  point.owner='human';point.attackable!.alien=false;point.changedAt=2
  draw(2.4);draw(7);draw(11);draw(16);draw(20);draw(24);draw(29);draw(33)
  assert.ok(ash.visible)
  draw(105)
  assert.ok(!ash.visible&&ground.visible)
  draw(230)
  assert.ok(!ash.visible&&!ground.visible)
})
