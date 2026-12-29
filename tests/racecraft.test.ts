import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {Car,collideCars,FIXED_DT as dt,type Ground} from '../src/drive/physics'
import {Career,showroom} from '../src/profile'
import {Driver} from '../src/race/ai'
import {championships,register,roundEvent} from '../src/race/championship'
import {project,sample,type RouteSample} from '../src/race/line'
import {Session} from '../src/race/session'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {events,island}=world()
const career=()=>new Career({getItem:()=>null,setItem:()=>{}})
const road:RouteSample[]=Array.from({length:400},(_,i)=>
  ({x:0,z:-2*i,s:2*i,width:11,surface:'asphalt'}))
const dry:Ground=()=>({height:0,surface:'asphalt'})
const wet:Ground=()=>({height:0,surface:'asphalt',damp:1,rain:1})

// Brake, steer and accelerate with ordinary controls. Both cars have live
// tyre contacts, gear changes and inertia for the entire pass.
for(const ground of [dry,wet]){
  const surface=ground===dry?'dry':'wet'
  for(const rotated of [false,true])test(surface+(rotated?
    ' drivers leave room for the entire length of a sideways car':
    ' drivers complete a pass from a small speed advantage'),()=>{
    for(const body of showroom){
      const car=new Car(body).reset(0,-35,0,ground,rotated?48:37)
      const other=new Car('gt').reset(0,rotated?-155:-50,rotated?Math.PI/2:0,ground,rotated?0:35)
      const pack=[car,other],driver=new Driver(road,2,.81,ground,11)
      let outer=0
      for(let i=0;i<(rotated?7:11)/dt;i++){
        car.step(driver.update(car,-car.z,pack,-car.z),ground)
        const throttle=rotated?0:Math.min(1,Math.max(0,.12+(35-other.speed)*.5))
        other.step({steer:0,throttle,brake:0,handbrake:rotated},ground)
        assert.equal(collideCars(car,other),0,body+' contacted the other driver')
        outer=Math.max(outer,Math.abs(car.x)+.5*(car.spec.width*Math.abs(Math.cos(car.heading))+
          car.spec.length*Math.abs(Math.sin(car.heading))))
      }
      assert.ok(outer<5.5,body+' crossed the road edge by '+(outer-5.5).toFixed(2)+' m')
      assert.ok(!driver.needsReset&&car.z<other.z-5,body+' failed to clear the slower car')
    }
  })
}

function sweeper(radius:number) {
  const line:RouteSample[]=[]
  let x=0,z=0,yaw=0
  for(let s=0;s<=700;s+=2){
    line.push({x,z,s,width:10.8,surface:'asphalt'})
    if(s>=130&&s<=130+Math.abs(radius)*1.6)yaw+=2/radius
    x+=Math.sin(yaw)*2
    z-=Math.cos(yaw)*2
  }
  return line
}

test('drivers can share both the inside and outside of a fast bend under load',()=>{
  for(const ground of [dry,wet])for(const radius of [92,-92,48,-48]){
    const line=sweeper(radius),exit=130+Math.abs(radius)*1.6
    let alongside=0
    // Test both level noses and a car three metres up the road. An inside
    // line can make a clean pass before full turn-in from the level start.
    for(const body of showroom)for(const headStart of [0,3]){
      const pack=[new Car(body),new Car('gt')]
      const drivers=[new Driver(line,2,.81,ground,11),new Driver(line,1,.71,ground,1)]
      const progress=[35,35+headStart]
      pack[0].reset(-1.65,-progress[0],0,ground,26)
      pack[1].reset(1.65,-progress[1],0,ground,26)
      let together=0
      for(let tick=0;tick<18/dt&&Math.min(...progress)<exit+35;tick++){
        const a=drivers[0].update(pack[0],progress[0],pack,progress[0])
        const b=drivers[1].update(pack[1],progress[1],pack,progress[1])
        pack[0].step(a,ground)
        pack[1].step(b,ground)
        assert.equal(collideCars(pack[0],pack[1]),0,body+' clipped a rival in the bend')
        for(let i=0;i<2;i++){
          const car=pack[i],p=project(line,car.x,car.z,progress[i])
          progress[i]=p.s
          assert.ok(Math.abs(p.offset)+car.spec.width*.5<5.4,body+' left the road')
        }
        // Include turn-in. The tyres are under load before the axle
        // reaches the point where the road's centreline starts curving.
        if(progress[0]>110&&progress[0]<exit&&Math.abs(progress[0]-progress[1])<4.2&&
           Math.abs(pack[0].lateral)>2)together+=dt
      }
      assert.ok(Math.min(...progress)>=exit+35&&drivers.every(d=>!d.needsReset))
      if(together>.55)alongside++
    }
    assert.ok(alongside>=showroom.length,'cars fell into single file before the apex at radius '+radius)
  }
})

test('the 20-car island tour launches a racing field without a chain reaction',()=>{
  const event=events.find(e=>e.id==='rundt')!
  for(const level of [0,1,2]){
    const profile=career()
    profile.options.difficulty=level
    const race=new Session(event,profile,island,new Obstacles())
    const me=race.player
    const pilot=new Driver(event.line,race.entrants.indexOf(me),.72,island.ground)
    let maxContact=0
    while(race.elapsed<12){
      race.tick(pilot.update(me.car,me.s,race.cars,me.s))
      for(const row of race.entrants)maxContact=Math.max(maxContact,row.car.impact)
    }
    assert.equal(race.cars.length,20)
    assert.ok(maxContact<1.5,'launch impact '+maxContact.toFixed(2)+' m/s')
    assert.ok(race.entrants.every(row=>!row.resets&&row.s>160&&row.car.speed>18))
    // At least one car at the back must have overcome both the starting
    // stagger and a car length. Swapping the order of level noses is not a pass.
    assert.ok(race.entrants.some((a,i)=>race.entrants.slice(i+1).some(b=>b.s>a.s+5)))
  }
})

test('a stopped car at a fork is an obstacle, not a stationary queue to follow',()=>{
  const rain:Ground=(x,z)=>({...island.ground(x,z),damp:1,rain:1})
  for(const [event,fork] of [['town',534],['rundt',15415],['hammer',1297]] as const){
    const line=events.find(e=>e.id===event)!.line
    for(const parked of [-25,0,9])for(const body of ['gt','pickup'] as const){
      let s=fork-130
      const start=sample(line,s),stop=sample(line,fork+parked)
      const car=new Car(body).reset(start.x,start.z,start.heading,rain,26)
      const other=new Car('gt').reset(stop.x,stop.z,stop.heading,rain)
      const pack=[car,other],driver=new Driver(line,2,.81,rain,11)
      for(let tick=0;tick<30/dt&&s<fork+55;tick++){
        car.step(driver.update(car,s,pack,s),rain)
        other.step({steer:0,throttle:0,brake:0,handbrake:true},rain)
        assert.equal(collideCars(car,other),0,event+' '+body+' hit a stationary car')
        s=project(line,car.x,car.z,s).s
      }
      assert.ok(s>=fork+55&&!driver.needsReset,event+' '+body+' failed to get round the blockage')
    }
  }
})

test('a same-tick finish uses the order through the beam, even if the second starter wins',()=>{
  const event=events.find(e=>e.id==='duel')!
  for(const ahead of [true,false]){
    const race=new Session(event,career(),island,new Obstacles())
    race.elapsed=130
    for(const entry of race.entrants){
      const closer=(entry===race.player)===ahead
      entry.next=event.gates.length-1
      entry.s=event.length-(closer?.04:.14)
      const p=sample(event.line,entry.s,entry===race.player?1.8:-1.8)
      entry.car.reset(p.x,p.z,p.heading,island.ground,21)
    }
    race.tick({steer:0,brake:0,throttle:1,handbrake:false})
    const [winner,runnerUp]=race.standings
    assert.ok(winner.finish>130&&winner.finish<runnerUp.finish&&runnerUp.finish<=race.elapsed)
    assert.equal(race.result?.place,ahead?1:2)
    assert.equal(race.result?.time,race.player.finish)
    for(const entry of race.entrants)assert.equal(entry.gateTimes.at(-1),entry.finish)
  }
})

test('a recovery stays non-contact while a faster car passes through the return point',()=>{
  const event=events.find(e=>e.id==='duel')!
  const race=new Session(event,career(),island,new Obstacles())
  race.elapsed=32
  const other=race.entrants[0]
  race.recover()
  const c=race.player.car
  other.s=race.player.s
  other.car.reset(c.x,c.z,c.heading,island.ground,23)
  race.player.hiddenFor=dt
  const hold={steer:0,throttle:0,brake:0,handbrake:true}
  race.tick(hold)
  assert.ok(race.player.hiddenFor>0)
  for(let i=0;i<120;i++)race.tick(hold)
  assert.equal(race.player.hiddenFor,0)
  assert.equal(c.impactStamp,0)
  assert.ok(other.s>race.player.s+10)
})

test('a rival still on the same steep slope keeps recovery protection until its bumper clears',()=>{
  const event=events.find(e=>e.id==='duel')!
  const race=new Session(event,career(),island,new Obstacles())
  race.elapsed=32
  const me=race.player,other=race.entrants.find(e=>e!==me)!
  const gap=(me.car.spec.length+other.car.spec.length)*.5-.04
  me.s=100
  other.s=me.s-gap
  const p=sample(event.line,me.s),sin=Math.sin(p.heading),cos=Math.cos(p.heading)
  const base=island.height(p.x,p.z)
  const slope:Ground=(x,z)=>({height:base+.36*((x-p.x)*sin-(z-p.z)*cos),surface:'grass'})
  me.car.reset(p.x,p.z,p.heading,slope)
  other.car.reset(p.x-gap*sin,p.z+gap*cos,p.heading,slope,23)
  assert.ok(Math.abs(me.car.y-other.car.y)>1.16)
  me.hiddenFor=dt
  race.tick({steer:0,throttle:0,brake:0,handbrake:true})
  assert.ok(me.hiddenFor>0)
  assert.equal(me.car.impactStamp,0)
})

test('a reversed cup grid preserves driver pace and the registered difficulty',()=>{
  const profile=career()
  profile.options.difficulty=0
  for(const cup of championships){
    const run=register(profile.data.season,cup,0,2)
    const first=roundEvent(cup,run,events)
    const opening=new Session(first,profile,island,new Obstacles())
    profile.record(first,opening.position,111,opening.ids)
    const next=new Session(roundEvent(cup,run,events),profile,island,new Obstacles())
    assert.deepEqual(next.ids,opening.ids.toReversed())
    for(const row of opening.entrants)if(row.pace){
      const again=next.entrants.find(t=>t.id===row.id)!.pace!
      assert.equal(again.difficulty,1)
      assert.equal(again.skill,row.pace.skill)
    }
    assert.ok(new Set(opening.entrants.map(t=>t.pace?.skill)).size===6)
  }
})
