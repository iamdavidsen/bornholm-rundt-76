import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {gunzipSync} from 'node:zlib'
import {Vector3} from 'three/webgpu'
import {Battle,type BattlePlayer} from '../src/front/battle'
import {enemy,kit,mid} from '../src/front/armature'
import {Arsenal} from '../src/front/arsenal'
import {Ballistics} from '../src/front/ballistics'
import {member} from '../src/front/combat'
import {FootRig,POSE_WIDTH} from '../src/front/footRig'
import {Campaign} from '../src/front/gameplay'
import {readFootModels} from '../src/front/infantry'
import {bearing} from '../src/front/movement'
import {Operator} from '../src/front/operator'
import {still} from '../src/front/sides'
import {angle,clamp,distSq} from '../src/math'
import {airfield} from '../src/world/airfield'
import {Obstacles} from '../src/world/obstacles'
import {island,net,obstacles} from './defence-terrain'

const start=airfield.pos(220,-22)
const at=(distance:number,right=0)=>{
  const x=start.x+right,z=start.z-distance
  return {x,z,y:island.height(x,z)}
}

/** Leave one sentry on the runway so an unrelated unit cannot acquire
 * the player or hit a test vehicle from a different angle. */
function sentry(kind:'tank'|'skimmer'|'aa'|'rifle'|'hunter'){
  const b=new Battle(island,net,new Obstacles())
  const side=kind==='hunter'||kind==='skimmer'?'alien':'human'
  const p:BattlePlayer={...at(32),side:enemy(side),hp:100,heading:Math.PI,ride:'foot'}
  b.update(0,p)
  b.units.length=b.squads.length=0
  const u=member(0,kind,side,-1)
  Object.assign(u,at(0),{hp:u.maxHp,state:'idle'})
  b.units.push(u)
  const shots=()=>b.events.filter(e=>e.kind==='fire'&&e.target===-1&&e.source===u.id)
  return {b,p,u,shots}
}

function plant(b:Battle,index:number,metres:number,offset:number){
  const tree={...at(metres,offset),index,yaw:0,scale:1,warmth:.5}
  const key=(tree.x>>6)+(tree.z>>6)*128
  const walls=b.land.obstacles
  const trunk=index<7?walls.add('tree',tree.x,tree.y-.45,tree.z,.585,0,0,7.9):undefined
  walls.linkWild(island,new Map([[key,{...tree,items:[tree]}]]),[])
  return trunk
}

test('low boughs conceal infantry without stopping a round, and falling trees reopen sight',()=>{
  for(const kind of ['rifle','hunter','tank','skimmer'] as const){
    const {b,p,u,shots}=sentry(kind)
    const trunk=plant(b,5,16,1.4)!
    // The operator moves into the needles after the sentry last looked.
    u.target=-1;u.readAt=.14
    b.update(1.7,p)
    assert.equal(u.target,-2)
    assert.equal(shots().length,0)
    const hit=b.trace({...p,y:p.y+1.6},{...u,y:mid(u)})
    assert.ok(hit&&hit.target===u.id)
    assert.ok(b.impact(hit,10,'marksman')>0)
    assert.ok(b.land.obstacles.breakables.scatter(trunk,p,25))
    b.update(2,p)
    assert.ok(shots().length>0,kind)
    b.land.obstacles.breakables.restore()
    b.update(.35,p)
    assert.equal(u.target,-2)
  }
})

test('a high crown, a clear gap, close quarters and passing armour stay visible',()=>{
  for(const [index,offset,range,ride] of [
    [6,1.4,32,'foot'],[5,3.8,32,'foot'],[5,1.4,15,'foot'],[5,1.4,32,'tank']
  ] as const){
    const {b,p,u,shots}=sentry('hunter')
    Object.assign(p,at(range),{ride})
    plant(b,index,range*.5,offset)
    b.update(1.5,p)
    assert.ok(shots().length>0)
    assert.equal(u.target,-1)
  }
  const {b,p,u,shots}=sentry('rifle')
  plant(b,7,16,.22)
  b.update(1.5,p)
  assert.equal(u.target,-2)
  assert.equal(shots().length,0)
})

test('scoped shots follow the posed helmet through a stride and a crouch from either flank',()=>{
  const data=gunzipSync(readFileSync(new URL('../public/front/infantry.bin.gz',import.meta.url)))
  const rows=new Float32Array(POSE_WIDTH*4),rig=new FootRig(island),muzzle=new Vector3()
  const scenery=new Obstacles(),b=new Battle(island,net,scenery),p=new Operator()
  const gun=new Arsenal(),ball=new Ballistics()
  b.units.length=b.squads.length=0
  for(const {shape} of readFootModels(Uint8Array.from(data).buffer)){
    const kind=shape.name
    if(kind==='drone')continue
    const u=member(0,kind,kind==='rifle'||kind==='heavy'?'human':'alien',-1)
    b.units[0]=u
    p.deploy(enemy(u.side),'recon',{...at(32),heading:Math.PI})
    p.ads=1
    b.update(0,p)
    for(const heading of [0,Math.PI/2,-Math.PI/2,Math.PI])for(const turn of [0,1.1,-2.4]){
      for(const crouch of [0,1])for(const speed of [0,kit[kind].pace*(crouch?.43:1)]){
        Object.assign(u,at(0),{heading,aimHeading:heading+turn,state:'aiming',hp:u.maxHp,died:-1,
          crouch,vx:Math.sin(heading)*speed,vz:-Math.cos(heading)*speed,gait:.28})
        u.epoch++
        rig.pose(rows,0,u,shape,3,muzzle)
        // Joint two is the helmet in the palette sent to the renderer.
        const head={x:rows[27],y:rows[31],z:rows[35]}
        const chest=b.trace(p.eye,{x:u.x,y:mid(u),z:u.z})
        assert.ok(chest&&chest.target===u.id&&!chest.head)
        p.aimHeading=bearing(p,head)
        p.aimPitch=Math.atan2(head.y-p.eye.y,Math.sqrt(distSq(p,head)))
        gun.reset(p.side,'recon')
        gun.drawn=0
        gun.update(b,p,ball,{...still(),aim:true,fire:true},1/120)
        assert.equal(u.hp,Math.max(0,u.maxHp-gun.mag.profile.power*1.9),
          [kind,heading,turn,crouch,speed].join(' / '))
      }
    }
  }
  const wall=at(12)
  scenery.add('wall',wall.x,wall.y-.4,wall.z,6,.45,0,4)
  const u=b.units[0]
  u.hp=u.maxHp;u.state='aiming'
  assert.equal(b.trace(p.eye,{x:rows[27],y:rows[31],z:rows[35]})?.material,'wall')
})

test('foot optics leave the existing AI and vehicle shot volumes unchanged',()=>{
  const {b,p,u}=sentry('rifle')
  // An edge visible on the forward-leaning helmet when crossing the sight.
  u.heading=u.aimHeading=Math.PI/2
  u.crouch=1;u.vx=2.2
  const start={x:u.x+.28,y:u.y+1.09,z:u.z-6},end={...start,z:u.z+6}
  assert.ok(b.trace(start,end)?.head)
  assert.notEqual(b.trace(start,end,1)?.target,u.id)
  p.side=u.side
  assert.notEqual(b.trace(start,end)?.target,u.id)
  p.side=enemy(u.side)
  for(const ride of ['car','tank','aa','skimmer','jet','fighter'] as const){
    p.ride=ride
    assert.notEqual(b.trace(start,end)?.target,u.id)
    const chest=b.trace({...start,x:u.x,y:mid(u)},{...end,x:u.x,y:mid(u)})
    assert.ok(chest&&chest.target===u.id&&!chest.head)
  }
})

for(const kind of ['tank','skimmer'] as const){
  test(kind+' returns fire at opposing armour but still reacts to an exposed close flank',()=>{
    const {b,p,u}=sentry(kind)
    const other=member(1,kind==='tank'?'skimmer':'tank',p.side,-1)
    Object.assign(other,at(42,14),{hp:other.maxHp,state:'idle',readAt:10})
    b.units.push(other)
    u.target=-1
    b.update(.2,p)
    assert.equal(u.target,-1,'a distant hull alone should not distract the crew')
    other.target=u.id
    b.update(.3,p)
    assert.equal(u.target,other.id,'the opposing gun is actively targeting this crew')
    other.target=-2;u.target=-1
    b.hit(u.id,42,other.kind,other.id)
    b.update(.2,p)
    assert.equal(u.target,other.id,'the crew should counter recent heavy fire')
    Object.assign(p,at(12))
    b.update(.3,p)
    assert.equal(u.target,-1,'an immediate threat takes precedence')
  })

  test(kind+' respects empty armoured cover for sight, firing and splash',()=>{
    const {b,p,u,shots}=sentry(kind)
    const hull=b.spawnVehicle(kind==='tank'?'skimmer':'tank',p.side,{...at(28.85),heading:Math.PI/2})
    // Cover arrives between scans, while the gun is already on target.
    u.target=-1;u.readAt=.16
    b.update(2,p)
    assert.equal(u.target,-2)
    assert.equal(shots().length,0)
    assert.equal(hull.hp,hull.maxHp)
    const burst=at(26.9)
    burst.y+=1.2
    b.blast(burst,8,35,kind,u.id)
    assert.ok(hull.hp<hull.maxHp)
    assert.equal(p.hp,100)
    hull.x+=10
    b.update(2,p)
    assert.ok(shots().length>0,'clearing cover restores the target')
  })

  test(kind+' gives a newly exposed soldier a moment to move without delaying repeated shots',()=>{
    const {b,p,shots}=sentry(kind)
    b.update(.96,p)
    assert.equal(shots().length,0)
    b.update(.58,p)
    assert.equal(shots().length,1)
    b.update(kit[kind].interval+.1,p)
    assert.ok(shots().length>=2)
  })

  test(kind+' critical hurts a full-health soldier without removing the whole first life',()=>{
    const {b,p,u}=sentry(kind)
    const eye={x:p.x,y:p.y+1.6,z:p.z}
    const face=b.trace({...eye,z:eye.z+1},eye,u.id)!
    assert.ok(face.head&&face.target===-1)
    const damage=b.impact(face,kit[kind].power,kind,u.id)
    assert.ok(damage>75&&damage<80)
    assert.ok(p.hp>0)
    b.impact(face,kit[kind].power,kind,u.id)
    assert.equal(p.hp,0)
  })
}

for(const side of ['alien','human'] as const){
  test(side+' squad keeps up on the sprint to the first blind corner at Rø',()=>{
    const c=new Campaign(island,net,obstacles,undefined,76)
    c.deploy({side,point:5,kit:'line',ride:'foot'})
    const {p,war}=c,point=war.points[5]
    const squad=war.squads.find(g=>g.side===side&&g.point===point.id&&distSq(g,p)<30**2)!
    const input={...still(),forward:1,sprint:true}
    for(let i=0;i<6*120;i++){
      input.yaw=clamp(angle(bearing(p,point)-p.heading)*.16,-.02,.02)
      c.tick(input)
    }
    assert.ok(distSq(p,point)<36**2)
    assert.equal(squad.order,'assist')
    const crew=squad.members.map(id=>war.units[id])
    assert.ok(crew.some(u=>u.hp>0&&!u.vehicle&&distSq(u,p)<17**2),'missing foot support')
    const d=distSq(war.units[squad.transport],p)
    assert.ok(d>5**2&&d<25**2,'road support should follow at a safe distance')
  })
}

test('a parked car hides a crouching player from both factions',()=>{
  for(const kind of ['rifle','hunter'] as const){
    const {b,p,u,shots}=sentry(kind)
    p.crouch=1
    const q=at(29)
    const car={...q,y:q.y+.87,id:11000,side:p.side,radius:1.55,
      box:{width:1.9,length:4.36,height:1.34,heading:Math.PI/2},hit:()=>false}
    b.extra=[car]
    b.update(2,p)
    assert.equal(u.target,-2)
    assert.equal(shots().length,0)
    car.radius=0
    b.update(1.34,p)
    assert.ok(shots().length>0)
  }
})

test('an offset flak barrel cannot fire through a vehicle beside a clear sight line',()=>{
  const {b,p,u,shots}=sentry('aa')
  const q=at(4,1.1)
  b.extra=[{...q,y:q.y+2.18,id:11000,side:u.side,radius:1.55,
    box:{width:.6,length:1,height:1.4,heading:0},hit:()=>false}]
  b.update(2,p)
  assert.equal(u.target,-1)
  assert.equal(shots().length,0)
  b.extra.length=0
  b.update(.6,p)
  assert.ok(shots().length>0)
})

test('a passing soldier can block a direct shot without absorbing all nearby splash',()=>{
  const {b,p,u}=sentry('hunter')
  const ally=member(1,'rifle',p.side,-1)
  Object.assign(ally,at(30),{hp:ally.maxHp,state:'idle'})
  b.units.push(ally)
  const burst={...at(28),y:mid(p)}
  assert.equal(b.trace(burst,{...p,y:mid(p)},u.id)?.target,ally.id)
  b.blast(burst,8,35,'grenade',u.id)
  assert.ok(p.hp<100&&ally.hp<ally.maxHp)
})
