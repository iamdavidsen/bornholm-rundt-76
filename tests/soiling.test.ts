import {test} from 'node:test'
import assert from 'node:assert/strict'
import {type Surface,Car} from '../src/drive/physics'
import {roadFilm,type RoadFilm} from '../src/drive/soiling'
import {RenderPoses} from '../src/render/poses'

const clean={soil:0,dust:0}
type Options=Partial<{initial:RoadFilm,hz:number,rain:number,damp:number,speed:number,tread:number,
  contacts:number,loose:number}>
function simulate(surface:Surface,seconds:number,{initial=clean,hz=120,rain=0,damp=rain,
    speed=26,tread=speed,contacts=4,loose=4}:Options={}):RoadFilm {
  const wheels=Array.from({length:4},(_,i)=>({surface:i<loose?surface:'asphalt' as const,
    grounded:i<contacts,damp,rain,tread}))
  let state={...initial}
  for(let i=0;i<seconds*hz;i++){
    const film=roadFilm({...state,speed,wheels},1/hz)
    assert.ok(film.soil>=0&&film.soil<=1&&film.dust>=0&&film.dust<=1)
    state={soil:film.soil,dust:film.dust}
  }
  return state
}

test('only moving tyres in contact with loose surfaces throw dirt',()=>{
  assert.deepEqual(simulate('asphalt',19),clean)
  assert.deepEqual(simulate('grass',8,{speed:0}),clean)
  assert.deepEqual(simulate('gravel',7,{contacts:0}),clean)
  assert.ok(simulate('sand',5,{speed:0,tread:24,contacts:2}).soil>.14)
  assert.ok(simulate('grass',5,{loose:2}).soil<simulate('grass',5).soil)
})

test('a muddy verge stains, a dry one dusts, wet asphalt washes both',()=>{
  const mud=simulate('grass',10,{damp:1})
  const grit=simulate('gravel',20)
  assert.ok(mud.soil>.8&&mud.dust<.03&&grit.soil>.65&&grit.dust>.96)
  assert.ok(simulate('asphalt',35,{initial:mud}).dust>.59)
  const wet=simulate('asphalt',20,{initial:grit,rain:1})
  assert.ok(wet.soil<.13&&wet.dust<.01)
  const rain=simulate('asphalt',6,{speed:0,initial:grit,rain:1})
  assert.ok(rain.soil<grit.soil&&rain.dust<.04)
})

test('coating is time based under mixed weather, wheelspin and cutbacks',()=>{
  const run=(hz:number)=>{
    const initial=simulate('grass',4,{hz,rain:.91,speed:14,tread:40})
    return simulate('gravel',9,{hz,initial,damp:.35,speed:31,tread:-24,loose:3})
  }
  const a=run(30),b=run(120)
  assert.ok(Math.abs(a.soil-b.soil)<1e-8&&Math.abs(a.dust-b.dust)<.002)
})

test('coatings survive recovery and pooled render poses without entering the driving equations',()=>{
  const cleanCar=new Car(),usedCar=new Car(),poses=new RenderPoses()
  const field=()=>({height:0,surface:'grass' as const})
  usedCar.soil=.8;usedCar.dust=.6
  for(const car of [cleanCar,usedCar])car.reset(0,0,.4,field,21)
  assert.equal(usedCar.soil,.8)
  for(let i=0;i<150;i++){
    const input={steer:i/400,brake:0,handbrake:0,throttle:.67}
    for(const car of [cleanCar,usedCar])car.step(input,field)
  }
  assert.ok(cleanCar.soil>0&&usedCar.soil>cleanCar.soil)
  for(const key of ['x','z','heading','speed','rpm','roll','pitch'] as const)assert.equal(cleanCar[key],usedCar[key])
  poses.remember(cleanCar,[{car:usedCar}],1)
  poses.present(.7,1)
  const view=poses.view(usedCar)
  assert.equal(view.soil,usedCar.soil)
  view.soil=0
  assert.ok(usedCar.soil>.65)
  assert.equal(poses.view(new Car()).soil,0)
})
