import {strict as assert} from 'node:assert'
import {test,type TestContext} from 'node:test'
import {Mesh,PerspectiveCamera,Raycaster,Texture,Vector2,Vector3} from 'three/webgpu'
import {FIXED_DT as dt} from '../src/drive/spec'
import {mid} from '../src/front/armature'
import {levelDrop} from '../src/front/ballistics'
import {member} from '../src/front/combat'
import {BattleControls} from '../src/front/controls'
import {Campaign} from '../src/front/gameplay'
import {GunRig} from '../src/front/gunrig'
import {BattleLens} from '../src/front/lens'
import {KickAxis,tube} from '../src/front/handling'
import {still,enemy,look,step,type Kit,type Orders} from '../src/front/sides'
import type {Side} from '../src/front/battleTypes'
import {Wingman} from '../src/front/wings'
import {Craft} from '../src/race/airspace'
import {airfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {island,net} from './defence-terrain'

/** Isolate held input from AI decisions. Each trigger still uses the
 * real gun timers, tracers, runway terrain, hit volumes and damage. */
function range(side:Side='human',kit:Kit='line'){
  const c=new Campaign(island,net,new Obstacles())
  const {p,war,weapons:w,ball}=c
  const start=airfield.pos(135,airfield.center)
  p.deploy(side,kit,{...start,y:island.height(start.x,start.z),heading:airfield.strip.heading})
  war.update(0,p)
  war.units.length=0
  w.reset(side,kit);w.drawn=0
  function run(orders:Partial<Orders>,steps=1){
    const a={...still(),...orders}
    for(let i=0;i<steps;i++){
      w.steer(p,a,dt)
      w.update(war,p,ball,a,dt)
      war.time+=dt
    }
  }
  return {c,p,war,w,ball,run}
}

for(const side of ['human','alien'] as const){
  test(side+' opening burst groups at 150 m, sustained fire climbs and a short pause restores control',()=>{
    const {w,p,war,run}=range(side)
    const aim={aim:true},fire={...aim,fire:true}
    const foe=member(0,side==='human'?'hunter':'rifle',enemy(side),-1)
    const at=airfield.pos(285,airfield.center)
    Object.assign(foe,at,{state:'idle',hp:10000,y:island.height(at.x,at.z)})
    war.units.push(foe)
    p.aimPitch=Math.atan2(mid(foe)-p.eye.y,150)
    run(aim,30)
    const rested=w.spread,hits:boolean[]=[]
    for(let i=0;i<130&&hits.length<10;i++){
      const before=foe.hp,n=w.shotCount
      run(fire)
      if(n!==w.shotCount)hits.push(foe.hp<before)
    }
    assert.equal(hits.length,10)
    assert.ok(hits.slice(0,3).filter(Boolean).length>=2)
    assert.ok(hits.slice(-4).filter(Boolean).length<=1)
    assert.ok(w.recoil>.006&&w.spread>rested*2)
    run(aim,42)
    assert.ok(w.recoil<.0001&&Math.abs(w.recoilX)<.0001)
    assert.ok(w.spread<rested*1.21)
    const hp=foe.hp
    run(fire)
    assert.ok(foe.hp<hp)
    assert.equal(w.mag.loaded,w.mag.profile.clip-11)
  })

  test(side+' aim, crouch, movement and landing alter the actual cone. Reload lowers held sights',()=>{
    const {w,p,run}=range(side)
    run({})
    const hip=w.spread
    run({aim:true},25)
    const aimed=w.spread
    p.crouch=1;run({aim:true})
    assert.ok(w.spread<aimed&&aimed<hip*.15)
    p.crouch=0;p.stride=.68;run({aim:true})
    const moving=w.spread
    p.stride=0;p.land=.5;run({aim:true})
    assert.ok(moving>aimed&&w.spread>aimed)
    p.land=0;p.airborne=true;run({aim:true})
    assert.ok(w.spread>moving)
    p.airborne=false
    run({aim:true,fire:true})
    run({aim:true,reload:true})
    run({aim:true},36)
    assert.ok(w.loading>0)
    assert.equal(p.ads,0)
    run({aim:true,fire:true})
    run({aim:true},36)
    assert.equal(p.ads,1)
    assert.equal(w.shotCount,2)
    assert.equal(w.mag.reserve,w.mag.profile.stock)
    assert.equal(w.actions.filter(a=>a.kind==='cancel').length,1)
  })
}

test('countersteering removes spring travel without undoing player aim on release',()=>{
  const {w,p,run}=range()
  const h=p.aimHeading
  run({fire:true},3)
  const yaw=w.recoilX,rise=w.recoil
  assert.ok(yaw>0&&rise>0)
  run({yaw:-yaw,pitch:-rise-.02})
  run({},60)
  assert.equal(w.recoil,0)
  assert.equal(w.recoilX,0)
  assert.ok(Math.abs(p.aimPitch+.02)<1e-8&&Math.abs(p.aimHeading-h)<1e-8)
  const a=new KickAxis(),b=new KickAxis()
  a.impulse(.032,27);b.impulse(.032,27)
  a.settle(27,8*dt)
  for(let i=0;i<8;i++)b.settle(27,dt)
  assert.ok(Math.abs(a.offset-b.offset)<1e-10)
})

test('a fast sidearm press survives draw. A held press stays single until a separate edge',()=>{
  const {w,p,run}=range('alien')
  run({aim:true},32)
  run({slot:1,fire:true,aim:true})
  assert.equal(p.ads,0)
  run({fire:true},24)
  assert.equal(w.shotCount,1)
  run({fire:true,firePressed:true})
  run({fire:true},40)
  assert.equal(w.shotCount,2)
  run({slot:2,fire:true})
  run({fire:true},64)
  assert.equal(w.shotCount,2)
  assert.equal(w.mag.loaded,1)
})

test('a fresh press held across a long launcher draw fires once, releasing cancels it',()=>{
  for(const fire of [true,false]){
    const {w,run}=range()
    run({slot:2,fire:true})
    run({fire},66)
    assert.equal(w.shotCount,Number(fire))
  }
})

test('a launched rocket keeps its target but the empty launcher cannot reacquire it',()=>{
  const {w,p,war,run,ball}=range()
  w.slot=2;w.mag.reserve=0
  const foe=member(0,'skimmer','alien',-1)
  const at=airfield.pos(235,airfield.center)
  Object.assign(foe,at,{state:'idle',hp:foe.maxHp,y:island.height(at.x,at.z)})
  war.units.push(foe)
  p.aimPitch=Math.atan2(mid(foe)-p.eye.y,100)
  run({aim:true},85)
  assert.ok(ball.tracker.locked)
  assert.equal(ball.tracker.launcherWindow(war,p.eye),undefined)
  run({aim:true,fire:true})
  assert.equal(ball.rounds[0].lock?.id,0)
  assert.equal(ball.tracker.progress,0)
  run({aim:true},90)
  assert.equal(ball.tracker.progress,0)
})

test('the 200 and 400 m launcher marks place a level unguided shot at eye height',()=>{
  for(const distance of [200,400]){
    const {c,p,war,ball}=range()
    const at=step(p.eye,look(p.heading,0),distance)
    c.walls.add('wall',at.x,at.y-3,at.z,8,.1,-p.heading,6)
    const pitch=Math.atan(levelDrop('launcher',distance))
    const b=ball.launch(war,p.side,p.eye,look(p.heading,pitch),'launcher')
    for(let i=0;i<600&&ball.rounds.length;i++){
      ball.update(war,dt)
      war.time+=dt
    }
    assert.equal(ball.rounds.length,0)
    assert.ok(Math.hypot(b.x-at.x,b.z-at.z)<.1)
    assert.ok(Math.abs(b.y-at.y)<.04)
  }
})

test('launcher advice follows closing passes and real decoy cooldown, never a lost or recycled target',()=>{
  const {c,p,w,run,war,ball}=range()
  w.slot=2;p.aimPitch=.24
  const f=new Craft(8,'talon')
  f.start('combat',0)
  const defence=new Wingman(c.air,f)
  const d=w.aim(p),o=p.eye
  const body={id:10008,epoch:f.epoch,side:'alien' as const,airborne:true,radius:6.7,
    ...step(o,d,355),vx:-d.x*127,vy:-d.y*127,vz:-d.z*127,defence,hit(){}}
  war.extra.push(body)
  const cue=()=>ball.tracker.launcherWindow(war,o)
  run({aim:true},85)
  assert.equal(cue(),'wait')
  Object.assign(body,step(o,d,165))
  assert.equal(cue(),'pass')
  defence.warn(o,true)
  c.air.time=1.6
  assert.ok(defence.respond())
  // Tracking begins while the decoys are already burning.
  run({});run({aim:true},6)
  assert.equal(ball.tracker.progress,0)
  assert.equal(cue(),'decoy')
  c.air.time=2.3
  Object.assign(body,step(o,d,355))
  run({aim:true},85)
  assert.equal(cue(),'spent')
  body.epoch++
  assert.equal(cue(),undefined)
  body.epoch--
  c.air.time=8.5
  assert.equal(cue(),'wait')
  const wall=step(o,d,21)
  c.walls.add('wall',wall.x,wall.y-3,wall.z,8,.1,-p.heading,6)
  run({aim:true},9)
  assert.ok(ball.tracker.progress>0&&!ball.tracker.locked)
  assert.equal(cue(),undefined)
})

test('tube reload spends only seated rounds, including interrupted loads and last reserves',()=>{
  const {w,run}=range('human','breach')
  const m=w.mag
  m.loaded=2;m.reserve=3
  run({reload:true})
  assert.equal(tube.rounds(w.loadTime),3)
  run({},56)
  assert.equal(m.loaded,2)
  run({},8)
  assert.equal(m.loaded,3)
  assert.equal(m.reserve,2)
  run({fire:true});run({},16)
  assert.equal(w.shotCount,1)
  assert.equal(m.loaded,2)
  run({reload:true});run({},100)
  run({slot:1})
  assert.equal(m.loaded,3)
  assert.equal(m.reserve,1)
  run({slot:0});run({},40)
  run({reload:true});run({},112)
  assert.equal(m.loaded,4)
  assert.equal(m.reserve,0)
  assert.equal(w.hasSpace,false)
  assert.equal(w.actions.filter(a=>a.kind==='cancel').length,2)
})

test('holding through a dry pump feeds one shell, releasing before return preserves it',()=>{
  for(const fire of [true,false]){
    const {w,run}=range('human','breach')
    w.mag.loaded=0
    run({reload:true})
    run({fire:true},61)
    assert.equal(w.mag.loaded,1)
    assert.equal(w.loading,0)
    run({fire},19)
    assert.equal(w.shotCount,Number(fire))
    assert.equal(w.mag.loaded,Number(!fire))
    assert.equal(w.mag.reserve,w.mag.profile.stock-1)
  }
})

test('swapping out and back cannot bypass a pump stroke or a grenade throw',()=>{
  const {w,run}=range('human','breach')
  run({fire:true})
  run({slot:1});run({slot:0})
  run({fire:true},55)
  assert.equal(w.shotCount,1)
  run({fire:true},19)
  assert.equal(w.shotCount,2)
  run({grenade:true});run({slot:1})
  run({fire:true},45)
  assert.equal(w.shotCount,2)
  assert.equal(w.grenades,1)
})

/** Only the canvas drawing calls are stubbed. Projection, mesh transforms
 * and sight-line intersections use the same geometry as the game. */
function drawing(t:TestContext){
  const noop=()=>{}
  const ctx={translate:noop,rotate:noop,fillRect:noop,fillText:noop,beginPath:noop,
    moveTo:noop,lineTo:noop,fill:noop,createRadialGradient:()=>({addColorStop:noop})}
  Object.assign(globalThis,{document:{createElement:()=>({getContext:()=>ctx})}})
  t.after(()=>{Reflect.deleteProperty(globalThis,'document')})
}

test('the moving marksman optic is centred and clear whenever the reticle is visible',t=>{
  drawing(t)
  const rig=new GunRig(new Texture()),cam=new PerspectiveCamera(68,16/9,.017,100)
  const lens=new BattleLens(cam),sight=new Vector3(),centre=new Vector2()
  const ray=new Raycaster(undefined,undefined,cam.near,1)
  for(const side of ['human','alien'] as const){
    rig.clear()
    const {c,w,p,run}=range(side,'recon')
    const model=rig.prepare(w.weapon,side)
    const frame=(orders:Partial<Orders>)=>{
      run(orders)
      lens.update(c,undefined,dt)
      rig.update(c,cam,dt,3)
      if(!lens.scope)return
      sight.set(0,model.d.sight,-.244).applyMatrix4(model.root.matrixWorld).project(cam)
      assert.ok(Math.hypot(sight.x,sight.y)<1e-5,`${side} ring offset ${sight.x},${sight.y} at ${p.ads}`)
      ray.setFromCamera(centre,cam)
      const parts:Mesh[]=[]
      model.root.traverseVisible(o=>{if(o instanceof Mesh)parts.push(o)})
      const hit=ray.intersectObjects(parts,false)[0]
      assert.ok(!hit,`${side} closed by ${hit?.object.name} at ${p.ads}`)
    }
    for(let i=0;i<32;i++)frame({aim:true,yaw:.004,pitch:.003})
    assert.equal(lens.scope,1)
    frame({aim:true,fire:true})
    for(let i=0;i<14;i++)frame({reload:i===0})
    assert.equal(lens.scope,0)
    w.reset(side,'recon');w.drawn=0;p.ads=1
    frame({grenade:true,aim:true})
    assert.equal(lens.scope,0)
  }
})

test('both factions keep a clear sight line during kick, shell insertion and magazine changes',t=>{
  drawing(t)
  const {c,w,p,run}=range()
  const rig=new GunRig(new Texture()),cam=new PerspectiveCamera(68,16/9,.017,100)
  const ray=new Raycaster(new Vector3(),new Vector3(0,0,-1),cam.near,1)
  const cases=()=>rig.group.children.filter(o=>o instanceof Mesh&&o.visible)
  for(const side of ['human','alien'] as const){
    for(const [kit,slot] of [['line',0],['recon',0],['breach',0],['line',1],['line',2]] as const){
      rig.clear()
      p.side=side;p.ads=1
      w.reset(side,kit);w.slot=slot;w.drawn=0;c.cut++
      const model=rig.prepare(w.weapon,side)
      const clear=(phase:string)=>{
        rig.update(c,cam,dt,3)
        const parts:Mesh[]=[]
        model.root.traverseVisible(o=>{if(o instanceof Mesh)parts.push(o)})
        const hit=ray.intersectObjects(parts,false)[0]
        assert.ok(!hit,`${side} ${w.weapon} ${phase} blocked by ${hit?.object.name}`)
      }
      clear('aim')
      run({aim:true,fire:true})
      clear('shot')
      assert.equal(cases().length,0)
      const sight=new Vector3(0,model.d.sight,w.weapon==='pistol'?-.321:-.244)
      sight.applyMatrix4(model.root.matrixWorld).project(cam)
      assert.ok(Math.hypot(sight.x,sight.y)<1e-6)
      const indicator=model.root.getObjectByName('Magazine indicators')
      if(indicator instanceof Mesh){
        const count=indicator.geometry.drawRange.count
        model.rounds(1,w.mag.profile.clip)
        assert.ok(indicator.geometry.drawRange.count<count)
        if(w.weapon==='shotgun')assert.equal(indicator.geometry.drawRange.count*w.mag.loaded,count)
        model.rounds(0,w.mag.profile.clip)
        assert.equal(indicator.visible,false)
      }
      const stroke=w.scoped?28:w.weapon==='shotgun'?23:1
      run({aim:true},stroke)
      clear('cycle')
      const shells=cases()
      assert.equal(shells.length,Number(side==='human'&&w.weapon!=='launcher'))
      if(shells.length){
        const port=model.eject.getWorldPosition(new Vector3())
        assert.ok(shells[0].position.distanceTo(port)<1e-6)
      }
      run({},54-stroke)
      clear('hip')
      run({reload:true})
      assert.ok(w.loading)
      for(let i=0;w.loading&&i<400;i++){
        run({})
        if(i%8===0)clear('reload')
      }
      assert.equal(w.loading,0)
      run({fire:true})
      clear('hip shot')
    }
  }
  rig.clear()
  assert.equal(rig.group.visible,false)
})

test('trigger hysteresis retains a new edge between slices and pause cancels controller recoil',t=>{
  const win=new EventTarget(),doc=new EventTarget()
  let packets=0,stops=0
  const buttons=Array.from({length:16},()=>({value:0}))
  const pad={index:0,connected:true,mapping:'standard',id:'primary',axes:[0,0,0,0],buttons,
    vibrationActuator:{
      async playEffect(){packets++},
      async reset(){stops++}
    }}
  const surface={window:win,document:doc,navigator:{getGamepads:()=>[pad]},matchMedia:()=>({matches:false})}
  for(const [name,value] of Object.entries(surface)){
    const saved=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>{
      if(saved)Object.defineProperty(globalThis,name,saved)
      else Reflect.deleteProperty(globalThis,name)
    })
  }
  const controls=new BattleControls({} as HTMLCanvasElement,()=>{},()=>{},()=>{})
  const press=(value:number)=>{buttons[7].value=value;controls.poll('foot')}
  controls.set('play')
  press(0);press(.34)
  assert.equal(controls.sample(dt).firePressed,true)
  press(.8)
  assert.equal(controls.sample(dt).firePressed,false)
  press(.242)
  assert.equal(controls.sample(dt).fire,true)
  press(.12);press(.94)
  assert.equal(controls.sample(dt).firePressed,true)
  controls.recoil(.02,0)
  assert.equal(packets,0)
  controls.recoil(.02,.7)
  assert.equal(packets,1)
  controls.set('pause')
  assert.equal(stops,1)
  controls.recoil(.02,.7)
  assert.equal(packets,1)
  controls.set('play')
  controls.locked=true
  const mouse=(action:string,button:number,buttons:number)=>
    win.dispatchEvent(Object.assign(new Event(action),{button,buttons}))
  mouse('mousedown',2,2)
  mouse('mousedown',0,3)
  assert.equal(controls.sample(dt).firePressed,true)
  mouse('mouseup',0,2)
  mouse('mousedown',0,3)
  mouse('mouseup',0,2)
  const tap=controls.sample(dt)
  assert.ok(tap.aim&&tap.fire&&tap.firePressed)
  const after=controls.sample(dt)
  assert.ok(after.aim&&!after.fire&&!after.firePressed)
  controls.dispose()
})
