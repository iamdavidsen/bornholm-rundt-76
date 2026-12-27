/**
 * Full field and checkpoint judge. Run separately from the fast unit tests
 * with node --import tsx tests/wet-calendar.ts [dry|wet|storm|fog|night|forecast]
 * The optional final argument selects one tier, e.g. forecast Club.
 */
import {strict as assert} from 'node:assert'
import {Career,difficulty} from '../src/profile'
import {FIXED_DT} from '../src/drive/physics'
import {Driver} from '../src/race/ai'
import {Session} from '../src/race/session'
import {IslandClock} from '../src/race/sky'
import {surveyRoadside} from '../src/render/roadside'
import {prepareAirfield} from '../src/world/airfield'
import {shapeBeaches} from '../src/world/beach'
import {makeFarmsteads} from '../src/world/farmsteads'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {makeHarbours} from '../src/world/harbours'
import {makeNorth} from '../src/world/north'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {makeUplands} from '../src/world/uplands'
import {simulateField} from './ai-course'
import {world} from './world'

// Use the same heightfield edits and surface maps as the rendered island.
const {island,network,events}=world()
const solid=new Obstacles()
const towns=makeTowns(island,network,solid)
const geology=makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
makeHarbours(island,network,towns,solid,flora,geology)
makeUplands(island,network,solid,flora,geology)
makeNorth(island,network,towns,solid,flora,geology)
makeFarmsteads(island,network,towns,solid,flora,geology)
shapeBeaches(island,network)
prepareAirfield(island,solid,flora)
const skies={
  dry:{damp:0,rain:0,mist:0,night:0},
  wet:{damp:1,rain:0,mist:0,night:0},
  storm:{damp:1,rain:1,mist:0,night:0},
  fog:{damp:.65,rain:0,mist:1,night:0},
  night:{damp:1,rain:1,mist:.5,night:1}
}
const weather=(process.argv[2]??'wet') as keyof typeof skies|'forecast'
const tiers=difficulty.filter(t=>!process.argv[3]||t.name===process.argv[3])
assert.ok(tiers.length,'unknown difficulty')
if(weather==='forecast')surveyRoadside(island,network,solid)
else{
  assert.ok(Object.hasOwn(skies,weather),'unknown weather')
  island.setConditions(skies[weather])
}

let finished=0,crossings=0
for(const tier of tiers)for(const e of events){
  if(weather==='forecast'){
    // A real race stops when the human slot finishes. Exercise its event
    // clock, gate planes, grid, scenery impacts and the full rival field.
    const career=new Career({getItem:()=>null,setItem:()=>{}})
    career.options.difficulty=difficulty.indexOf(tier)
    const clock=new IslandClock(career)
    island.setConditions(clock.start(e.id))
    const race=new Session(e,career,island,solid),me=race.player
    const driver=new Driver(e.line,race.entrants.indexOf(me),.72,island.ground)
    const who=tier.name+' '+e.id
    for(let i=0;i<e.length*18+5000&&!me.finish;i++){
      island.setConditions(clock.tick(FIXED_DT))
      const cmd=driver.update(me.car,me.s,race.cars,me.s)
      race.tick(cmd)
      if(driver.needsReset)assert.fail(who+' stalled at '+me.s)
    }
    assert.ok(me.finish>0,who+' short of finish')
    assert.equal(me.next,e.gates.length,who+' missed gate')
    for(const entry of race.entrants)assert.equal(entry.resets,0,who+' recovery #'+entry.id)
    finished++
    crossings+=me.next
    console.log(who,me.finish.toFixed(1),'s')
    continue
  }
  const crossSurface=e.kind==='cross'?e.terrain:undefined
  const field=simulateField(e.line,e.field,tier.value,{terrain:island.ground,gates:e.gates,crossSurface})
  for(const [i,t] of field.entries()){
    const who=tier.name+' '+e.id+' #'+i+' '+t.body
    assert.ok(t.metres>=e.length-.01,who+' short of finish')
    assert.equal(t.missed,0,who+' missed gate')
    assert.deepEqual(t.resets,[],who+' needed recovery')
    assert.ok(t.wrongSurface<=t.seconds*(crossSurface ? .25 : .02),who+' lost intended surface')
    if(crossSurface)assert.ok(t.offTime<=t.seconds*.02,who+' left course')
    finished++
    crossings+=e.gates.length
  }
  console.log(tier.name,e.id,field.length,'finished')
}
console.log(finished,'finishes,',crossings,'checkpoint crossings')
