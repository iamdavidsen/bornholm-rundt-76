import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Campaign} from '../src/front/gameplay'
import {still} from '../src/front/sides'
import {parkedJet} from '../src/front/apron'
import {onDeck,clearDeck,footHeight} from '../src/front/deck'
import {shipMark,carrier,deckHeight,parked} from '../src/world/flotilla'
import {airfield} from '../src/world/airfield'
import {localPoint} from '../src/race/airspace'
import {FIXED_DT} from '../src/drive/spec'
import {net,island,obstacles} from './defence-terrain'

const deck=(right:number,along:number,up=0)=>shipMark(carrier,right,along,deckHeight+up)
const sea=(c:Campaign)=>island.waterline(c.p.x,c.p.z)
test('carrier footprint has a port overhang and a clear launch row without a hidden sea elevator',()=>{
  const edge=deck(-44,5),off=deck(44,5),tip=deck(0,170)
  assert.ok(onDeck(edge.x,edge.z))
  assert.ok(!onDeck(off.x,off.z))
  assert.ok(!onDeck(tip.x,tip.z))
  for(const p of parked)assert.ok(onDeck(p.x,p.z))
  assert.ok(!clearDeck(parked[0]))
  assert.ok(!clearDeck(deck(25,-6)))
  assert.ok(clearDeck(deck(9.4,53)))
  assert.equal(footHeight(island,edge),deckHeight)
  assert.ok(footHeight(island,deck(1,5,-20))<0)
})
test('a canopy can land on the rendered ship and the rifle hits its steel deck and tower',()=>{
  const c=new Campaign(island,net,obstacles)
  c.deploy({side:'human',ride:'foot',kit:'line'})
  c.p.dismount(deck(-12,-37,14),true)
  const a=still()
  c.tick(a)
  assert.equal(c.landing?.water,false)
  assert.equal(c.landing?.y,deckHeight)
  for(let n=0;n<6/FIXED_DT&&c.p.glide;n++)c.tick(a)
  assert.equal(c.p.y,deckHeight)
  assert.ok(!c.p.swim&&c.p.y>sea(c)+18)
  const impact=c.war.trace(deck(0,0,4),deck(0,0,-12))
  assert.equal(impact?.material,'deck')
  assert.ok(Math.abs((impact?.y??0)-20)<.001)
  assert.equal(c.war.trace(deck(6,-6,1.56),deck(36,-6,1.56))?.material,'wall')
  assert.match(c.deliveryIssue('tank'),/deck/)
})

function approach(site:'deck'|'ronne'|'ground'){
  const c=new Campaign(island,net,obstacles)
  const alien=site==='ground'
  c.deploy({side:alien?'alien':'human',kit:'line',ride:alien?'fighter':'jet',entry:'front'})
  const {p,air}=c,f=air.pilot!
  const xz=airfield.pos(alien?-15:airfield.left+64,airfield.center)
  const t=site==='deck'?shipMark(carrier,-7.2,-112,deckHeight,8.5):
    {...xz,y:island.height(xz.x,xz.z),heading:airfield.strip.heading}
  Object.assign(f,localPoint(t,t.heading,0,alien?0:-360,alien?56:1.947+360*.143))
  f.moving(alien?3:90,t.heading,alien?0:-.12)
  Object.assign(p,{x:f.x,y:f.y,z:f.z,vx:f.vx,vy:f.vy,vz:f.vz,pitch:f.pitch,heading:f.heading})
  air.reset(p,2)
  c.turret.missiles=0;c.turret.stock=2
  p.hp=130
  const a=still()
  let service=false
  for(let k=0;k<23/FIXED_DT&&p.living;k++){
    a.grenade=k===0
    a.forward=alien?-1:0
    a.fire=air.recovery.phase==='service'
    a.use=a.fire&&!service
    if(a.fire)service=true
    c.tick(a)
    if(air.recovery.phase==='ready')break
  }
  assert.ok(service&&p.living,'reach service without ejecting')
  assert.equal(air.recovery.phase,'ready')
  assert.equal(air.recovery.site,site)
  assert.equal(c.turret.missiles,2)
  assert.equal(c.turret.stock,c.turret.profile.mag)
  return c
}

for(const site of ['deck','ronne','ground'] as const){
  test(site+' pilot steps out, walks on solid ground, reboards a damaged hull and relaunches',()=>{
    const c=approach(site),{p,air,war}=c
    const a=still(),f=air.pilot!
    // The Talon is parked on a hostile airfield. Account for actual
    // incoming hits between dismount and reboarding on each tick.
    let remaining=p.hp
    const transfer=()=>{
      const last=war.events.at(-1)?.id??0
      c.tick(a)
      for(const e of war.events)if(e.id>last&&e.kind==='hit'&&
        (e.target===parkedJet||e.target===-1&&air.pilot===f))remaining-=e.damage
    }
    a.use=true;transfer()
    assert.equal(p.ride,'foot')
    assert.ok(!p.glide&&!p.airborne)
    assert.equal(air.parked,f)
    assert.equal(air.pilot,undefined)
    assert.ok(war.extra.some(q=>q.id===parkedJet&&q.radius>0))
    assert.ok(c.apron.body.hit(26)===false)
    remaining-=26
    a.use=false
    for(let n=0;n<110;n++)transfer()
    assert.equal(c.near?.id,parkedJet)
    if(site==='deck')assert.equal(p.y,deckHeight)
    a.use=true;transfer()
    assert.equal(air.pilot,f)
    assert.equal(air.parked,undefined)
    assert.ok(!war.extra.some(q=>q.id===parkedJet))
    assert.equal(p.hp,remaining)
    a.use=false;a.forward=1
    for(let n=0;n<12/FIXED_DT&&air.recovery.phase!=='flight';n++)c.tick(a)
    assert.equal(air.recovery.phase,'flight')
    assert.ok(p.living&&air.speed>20)
  })
}
