import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,fresh,restore} from '../src/profile'
import {exportCareer,readCareer} from '../src/careerFile'
import {setupSpec,setups,type Setup} from '../src/drive/setups'
import {SPECS} from '../src/drive/spec'
import {Drive} from '../src/race/drive'
import {Obstacles} from '../src/world/obstacles'
import {VEHICLES} from '../src/render/vehicles'
import {world} from './world'

const {network,island}=world()
function start(){
  let stored=''
  const store={getItem(){return stored||null},setItem(_k:string,v:string){stored=v}}
  const reload=()=>new Drive(island,network,new Obstacles(),new Career(store))
  return {d:reload(),reload}
}
test('fit, cancel a test, change team colours and reload without losing setup or buying twice',()=>{
  const {d,reload}=start(),c=d.career
  const souvenir=JSON.stringify(c.data)
  assert.ok(!d.switchVehicle(1,'slide'))
  assert.ok(!d.switchVehicle(0,'drift' as Setup))
  assert.equal(JSON.stringify(c.data),souvenir)
  const gt=VEHICLES.find(v=>v.body==='gt'&&v.id!==0)!
  const earned=c.data.cash
  assert.ok(d.switchVehicle(0,'slide'))
  assert.equal(c.data.cash,earned)
  const before=JSON.stringify(c.data)
  const original=d.car
  assert.ok(d.tryVehicle(1,1,'gravel'))
  assert.equal(d.car.spec,setupSpec('rs','gravel'))
  assert.ok(!d.switchVehicle(0,'tarmac'))
  assert.equal(d.returnVehicle(),1)
  assert.equal(JSON.stringify(c.data),before)
  assert.equal(d.car,original)
  assert.equal(d.car.spec,setupSpec('gt','slide'))
  assert.ok(d.switchVehicle(gt.id))
  assert.equal(d.car.spec,setupSpec('gt','slide'))
  assert.ok(d.switchVehicle(20,'tarmac'))
  assert.equal(c.data.cash,earned-3200)
  assert.equal(c.tune(),'tarmac')
  const after=reload()
  assert.equal(after.car.spec,setupSpec('dune','tarmac'))
  assert.ok(after.switchVehicle(21,'gravel'))
  assert.equal(after.career.data.cash,earned-3200)
  assert.ok(after.switchVehicle(0))
  assert.equal(after.career.tune(),'slide')
  assert.ok(after.switchVehicle(0,'factory'))
  assert.equal(after.career.tune(),'factory')
  assert.deepEqual(reload().career.data.setups,{dune:'gravel'})
})

test('personal setups affect the player, keep opponent hardware stock and stay out of time trials',()=>{
  const {d}=start()
  for(const name of setups){
    assert.ok(d.switchVehicle(0,name))
    const e=d.events[0]
    assert.ok(d.begin(e))
    assert.equal(d.car.spec,setupSpec('gt',name))
    for(const entry of d.session!.entrants)if(entry!==d.session!.player)assert.equal(entry.car.spec,SPECS[entry.car.body])
    assert.ok(!d.switchVehicle(0,'gravel'))
    d.end()
    assert.ok(d.begin({...e,field:1,special:{kind:'solo'}}))
    assert.equal(d.car.spec,SPECS.gt)
    d.end()
    assert.deepEqual(d.car.spec,setupSpec('gt',name))
  }
})

test('old saves keep stock cars, edited names and unowned kits are rejected for import',()=>{
  const {d}=start(),base=JSON.parse(exportCareer(fresh()))
  delete base.career.setups
  assert.deepEqual(readCareer(JSON.stringify(base),d).setups,{})
  assert.ok(d.switchVehicle(0,'tarmac'))
  const copy=readCareer(exportCareer(d.career.data),d)
  assert.deepEqual(copy.setups,{gt:'tarmac'})
  for(const setups of [{gt:'turbo'},{gt:9},{rs:'slide'},{missing:'tarmac'},['factory'],null]){
    base.career.setups=setups
    assert.throws(()=>readCareer(JSON.stringify(base),d))
    assert.deepEqual(restore(JSON.stringify(base.career)).setups,{})
  }
})
