import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,restore,challengePrizes} from '../src/profile'
import {exportCareer,readCareer} from '../src/careerFile'
import {Drive} from '../src/race/drive'
import {Obstacles} from '../src/world/obstacles'
import {distance} from '../src/math'
import {world} from './world'

const {network,island}=world()
const profile=()=>{
  let raw:string|null=null
  const store={getItem:()=>raw,setItem:(_:string,s:string)=>{raw=s}}
  const career=new Career(store)
  const d=new Drive(island,network,new Obstacles(),career)
  return {d,career,store}
}

test('stars are paid only once across vehicles, reloads and career transfers',()=>{
  const {d,career,store}=profile()
  const cash=career.data.cash
  for(const [i,site] of d.challenges.sites.entries()){
    const [one,two,three]=site.targets
    assert.deepEqual(career.recordChallenge(site,one-1),{best:true,bonus:0})
    assert.equal(career.recordChallenge(site,one).bonus,250)
    if(i%2)assert.equal(career.recordChallenge(site,two).bonus,450)
    assert.equal(career.recordChallenge(site,three).bonus,i%2?700:1150)
    assert.deepEqual(career.recordChallenge(site,three),{best:false,bonus:0})
    assert.deepEqual(career.recordChallenge(site,two),{best:false,bonus:0})
    assert.deepEqual(career.recordChallenge(site,three+1),{best:true,bonus:0})
    assert.deepEqual(career.recordChallenge(site,Infinity),{best:false,bonus:0})
    assert.deepEqual(career.recordChallenge(site,three+1.5),{best:false,bonus:0})
  }
  assert.equal(career.challengeStars,24)
  assert.equal(career.data.cash,cash+8*challengePrizes[3])
  assert.equal(career.data.total,11200)
  const other=new Career(store)
  assert.ok(other.select(1))
  assert.equal(other.challengeStars,24)
  assert.equal(other.recordChallenge(d.challenges.sites[0],380).bonus,0)
  const parsed=JSON.parse(exportCareer(other.data))
  assert.deepEqual(readCareer(JSON.stringify(parsed),d).challenges,other.data.challenges)
  for(const bogus of [[],null,7,{alien:2},{arnager:7.02},{arnager:2000},{paradis:-1}]){
    parsed.career.challenges=bogus
    assert.throws(()=>readCareer(JSON.stringify(parsed),d),/challenge/)
  }
  delete parsed.career.challenges
  assert.deepEqual(readCareer(JSON.stringify(parsed),d).challenges,{})
  assert.deepEqual(restore(JSON.stringify(parsed.career)).challenges,{})
})

test('all eight run-ups have a valid route, recovery resets scoring and race modes cannot teleport',()=>{
  const {d,career}=profile()
  for(const site of d.challenges.sites){
    const target=d.challengeTarget(site)
    assert.equal(target.challenge,site.id)
    d.setDestination(target)
    assert.ok(d.guide?.line.length)
    assert.equal(d.retryChallenge(site),false)
    career.recordChallenge(site,site.targets[0])
    assert.equal(d.retryChallenge(site),true)
    assert.ok(distance(d.car,site.approach)<2)
    assert.equal(d.guide?.target.name,site.name)
    assert.equal(d.guide?.target.runUp,undefined)
    assert.ok(distance(d.guide!.target,site)<.1)
    assert.ok(d.car.y>island.waterline(d.car.x,d.car.z))
    assert.ok(d.guide!.remaining>30)
    d.challenges.phase='live'
    d.reset()
    assert.equal(d.challenges.phase,'idle')
  }
  assert.ok(d.tryVehicle(1))
  assert.equal(d.retryChallenge(d.challenges.sites[0]),false)
  d.returnVehicle()
  d.travel(d.events[0])
  assert.ok(d.begin(d.events[0]))
  assert.equal(d.retryChallenge(d.challenges.sites[0]),false)
})
