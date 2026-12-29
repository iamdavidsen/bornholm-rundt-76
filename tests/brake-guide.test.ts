import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,FIXED_DT,type Ground} from '../src/drive/physics'
import {setups,setupSpec} from '../src/drive/setups'
import {handlingModes} from '../src/profile'
import {BrakeGuide,brakeCue,brakeLimit} from '../src/race/brakeGuide'
import {Directions} from '../src/race/directions'
import {sample} from '../src/race/line'
import {pacePlan} from '../src/race/pace'
import {world} from './world'

const {events}=world()
const road=(id:string)=>events.find(e=>e.id===id)!.line
const first=road('fyr')

test('First Light finish kink gets a useful high-speed cue even without a permanent bend sign',()=>{
  const plan=pacePlan(first)
  const v=190/3.6
  assert.equal(plan.next(3830,v),undefined)
  for(const s of [3830,3870,3910,3930]){
    const note=brakeCue(first,plan,s,v)
    assert.ok(note.brake&&note.bend)
    assert.equal(note.bend.direction,1)
    assert.ok(Math.abs(note.bend.s-3932)<6)
    assert.ok(note.bend.speed*3.6>114&&note.bend.speed*3.6<124)
    assert.ok(brakeLimit(plan,s,v)<v)
  }
  assert.equal(brakeCue(first,plan,3939,v).brake,false)
  assert.equal(brakeCue(first,plan,3910,105/3.6).bend,undefined)
})

test('after braking, the direction stays until the apex but survives neither a rewind nor a route change',()=>{
  const display=new BrakeGuide(),plan=pacePlan(first)
  const approach=()=>display.update(first,plan,3830,190/3.6)
  assert.equal(approach().brake,true)
  const slow=display.update(first,plan,3895,112/3.6)
  assert.equal(slow.brake,false)
  assert.equal(slow.bend?.direction,1)
  assert.equal(display.update(first,plan,3930,111/3.6).held,true)
  assert.equal(display.update(first,plan,3938,112/3.6).bend,undefined)
  approach()
  assert.equal(display.update(first,plan,3780,105/3.6).bend,undefined)
  approach()
  const other=road('express')
  assert.equal(display.update(other,pacePlan(other),3895,112/3.6).held,undefined)
})

test('a late driver sees the linked gravel turn while the first direction is still relevant',()=>{
  const line=road('hammer'),wet=pacePlan(line,1,1)
  const v=123/3.6
  const pair=brakeCue(line,wet,1208,v)
  assert.equal(pair.first?.direction,-1)
  assert.equal(pair.bend?.direction,1)
  assert.ok(pair.brake&&pair.bend&&pair.bend.speed*3.6<31)
  for(const s of [1217,1242,1274,1294]){
    const at=brakeCue(line,wet,s,v)
    assert.ok(at.brake)
    assert.equal(at.first,undefined)
    assert.equal(at.bend?.s,pair.bend.s)
  }
  assert.equal(brakeCue(line,wet,1311,v).brake,false)
})

test('a driver accelerating out of a bend gets a clear interval before the next brake zone',()=>{
  const plan=pacePlan(first),v=125/3.6
  assert.equal(brakeCue(first,plan,186,v).brake,true)
  const exit=brakeCue(first,plan,205,v)
  assert.equal(exit.bend?.direction,1)
  assert.equal(exit.brake,false)
  assert.equal(brakeCue(first,plan,285,v).brake,true)
  // Sweep a fixed speed past consecutive bends. Short ripples in the
  // geometry should not flick a different advisory onto the screen.
  for(const id of ['fyr','harbour','hammer','town']){
    const line=road(id),p=pacePlan(line)
    for(const kmh of [125,170,208]){
      let previous=0,start=0
      for(let s=0;s<line.at(-1)!.s;s+=2){
        const note=brakeCue(line,p,s,kmh/3.6)
        const target=note.brake?note.bend!.s:0
        if(previous===target)continue
        if(previous&&start>0)assert.ok((s-start)*3.6/kmh>=.28,`${id} ${kmh} km/h at ${s} m`)
        previous=target;start=s
      }
    }
  }
})

test('the setup changes advice on sealed and loose roads, leaving the GT signs intact',()=>{
  const stock=pacePlan(first),beach=road('tide')
  const tarmac=setupSpec('gt','tarmac'),gravel=setupSpec('gt','gravel')
  const factory=setupSpec('gt','factory')
  assert.equal(pacePlan(first,0,0,factory),stock)
  const track=pacePlan(first,0,0,tarmac)
  assert.equal(pacePlan(first,0,0,tarmac),track)
  assert.ok(track.limit(188)>stock.limit(188))
  assert.ok(stock.limit(188)>pacePlan(first,0,0,gravel).limit(188))
  const damp=pacePlan(first,.5,0,factory).limit(188)
  assert.ok(pacePlan(first,1,0,factory).limit(188)<damp&&damp<stock.limit(188))
  assert.equal(pacePlan(first),stock)
  const loose=pacePlan(beach,0,0,gravel),v=90/3.6
  assert.ok(loose.limit(496)>pacePlan(beach).limit(496))
  assert.ok(pacePlan(beach).limit(496)>pacePlan(beach,0,0,tarmac).limit(496))
  assert.equal(brakeCue(beach,loose,493,v).brake,false)
  assert.equal(brakeCue(beach,pacePlan(beach),493,v).brake,true)
})

test('GPS keeps its quiet mode, destination approach and off-road suppression',()=>{
  const s=3850,target={...first.at(-1)!,name:'Finish'}
  const g={target,line:first,s,remaining:target.s-s,roadEnd:target.s}
  const c={...sample(first,s),speed:190/3.6},d=new Directions()
  assert.equal(d.update(g,c,.105).brake,true)
  assert.equal(d.update(g,c,.105,0,0,false).bend,undefined)
  assert.equal(d.update({...g,roadEnd:s+15},c,.105).brake,false)
  assert.equal(d.update(g,{...c,x:c.x+24*Math.cos(c.heading),z:c.z+24*Math.sin(c.heading)},.105).brake,false)
})

test('delayed keyboard braking reaches the first target with room to turn, even in rain',()=>{
  const gas={...handlingModes[1],throttle:1,brake:0,steer:0,handbrake:false}
  const brake={...gas,throttle:0,brake:1}
  // Isolate longitudinal reserve on an asphalt strip. The car, drivetrain
  // and tyre contacts run at their normal rates. No steering or corner help.
  for(const setup of setups)for(const wet of [0,1]){
    const ground:Ground=()=>({surface:'asphalt',height:0,damp:wet,rain:wet})
    const spec=setupSpec('gt',setup),plan=pacePlan(first,wet,wet,spec)
    const v=124/3.6
    let s=40
    while(s<188&&!brakeCue(first,plan,s,v).brake)s++
    const bend=brakeCue(first,plan,s,v).bend!
    assert.equal(bend.direction,-1)
    const car=new Car('gt',spec).reset(0,0,0,ground,v)
    for(let i=0;i<5/FIXED_DT&&car.speed>bend.speed;i++)car.step(i*FIXED_DT<.47?gas:brake,ground)
    const left=bend.s-s+car.z
    assert.ok(car.speed<=bend.speed&&left>4&&left<32,`${setup} wet ${wet} leaves ${left.toFixed(1)} m`)
  }
})
