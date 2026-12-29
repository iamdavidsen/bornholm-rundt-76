import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,restore,showroom} from '../src/profile'
import {exportCareer,readCareer} from '../src/careerFile'
import {Drive} from '../src/race/drive'
import {championships,entrants,register,roundEvent} from '../src/race/championship'
import {tripDestination} from '../src/race/trips'
import {Obstacles} from '../src/world/obstacles'
import {VEHICLES} from '../src/render/vehicles'
import {cssColour,earned,finishes,paintFor,palette,prizePaint,type Paint} from '../src/paint'
import {PaintShop} from '../src/ui/paintShop'
import {world} from './world'

const {network,island,events}=world()
function garage(){
  const files=new Map<string,string>()
  const store={getItem:(k:string)=>files.get(k)??null,setItem:(k:string,v:string)=>files.set(k,v)}
  const career=new Career(store)
  return {c:career,d:new Drive(island,network,new Obstacles(),career),reload:()=>new Career(store)}
}

test('every racing number has its own paint, without a charge or change of setup or driver',()=>{
  const {c,d,reload}=garage()
  const stock=palette.filter(p=>!p.earn)
  assert.equal(stock.length,12)
  assert.equal(new Set(palette.map(p=>p.id)).size,palette.length)
  assert.equal(new Set(palette.map(p=>cssColour(p))).size,palette.length)
  assert.deepEqual(new Set(palette.map(p=>p.earn).filter(Boolean)),new Set([...d.trips.map(t=>t.id),'eclipse','mako','cup']))
  c.data.owned=showroom.slice()
  c.data.setups.gt='slide'
  const snapshot=structuredClone(c.data)
  for(const v of VEHICLES){
    const sample:Paint={colour:stock[v.id%stock.length].id,finish:finishes[v.id%3]}
    const copy={...sample}
    assert.ok(c.respray(v.id,sample))
    sample.colour='other'
    assert.deepEqual(c.data.paint[v.id],copy)
    assert.equal(paintFor(c.data.paint[v.id]),stock[v.id%stock.length])
  }
  assert.equal(Object.keys(c.data.paint).length,32)
  assert.deepEqual(reload().data.paint,c.data.paint)
  const file=exportCareer(c.data)
  assert.deepEqual(readCareer(file,d).paint,c.data.paint)
  for(const v of VEHICLES)assert.ok(c.respray(v.id))
  assert.deepEqual(c.data,snapshot)
  assert.deepEqual(reload().data.paint,{})
})

test('old saves keep the original team paint. Local recovery and file validation check ownership, finish and awards',()=>{
  const {c,d}=garage(),sample:Paint={colour:'rose',finish:'metallic'}
  const file=JSON.parse(exportCareer(c.data))
  delete file.career.paint
  assert.deepEqual(readCareer(JSON.stringify(file),d).paint,{})
  const guest=VEHICLES.find(v=>v.body!=='gt')!
  assert.equal(c.respray(guest.id,sample),false)
  assert.equal(c.respray(-1,sample),false)
  assert.equal(c.respray(99,sample),false)
  assert.equal(c.respray(0,{colour:'violet',finish:'metallic'}),false)
  assert.equal(c.respray(0,{colour:'alloy',finish:'gloss'}),false)
  const invalid:unknown[]=[null,'red',[sample],{0:null},{0:{}},{0:{...sample,finish:'oil'}},{0:{...sample,colour:'unknown'}},
    {0:{...sample,colour:'violet'}},{[guest.id]:sample},{'00':sample},{'-1':sample},{32:sample},{constructor:sample}]
  for(const paint of invalid){
    file.career.paint=paint
    assert.deepEqual(restore(JSON.stringify(file.career)).paint,{})
    assert.throws(()=>readCareer(JSON.stringify(file),d),/Invalid car paint/)
  }
  file.career.paint={0:{...sample,price:0}}
  assert.deepEqual(restore(JSON.stringify(file.career)).paint,{0:sample})
  assert.throws(()=>readCareer(JSON.stringify(file),d),/Invalid car paint/)
})

test('island paint rewards each first trip even if every landmark is already paid',()=>{
  const {c,d,reload}=garage()
  c.data.spots=d.places.map(p=>p.id)
  const cash=c.data.cash
  for(const trip of d.trips){
    const coat={colour:prizePaint(trip.id)!.id,finish:'satin'} as const
    assert.equal(c.respray(0,coat),false)
    for(const replay of [false,true]){
      assert.equal(d.startTrip(trip),true)
      for(let j=0;j<trip.stops.length;j++){
        const point=tripDestination(trip,j)
        d.car.reset(point.x,point.z,0,island.ground)
        d.car.controls.parked=true
        for(let i=0;i<32;i++)d.tick({throttle:0,brake:0,steer:0,handbrake:false})
        assert.equal(d.notice?.visit?.paid,false)
        assert.equal(d.notice?.paintAward,!replay&&j===trip.stops.length-1?trip.id:undefined)
        assert.equal(earned(c.data,trip.id),replay||j===trip.stops.length-1)
      }
      assert.equal(c.respray(0,coat),true)
      assert.deepEqual(reload().data.paint[0],coat)
    }
  }
  assert.equal(c.data.cash,cash)
  assert.deepEqual(readCareer(exportCareer(c.data),d).paint,c.data.paint)
})

test('a finish at any difficulty earns the exhibition or cup colour once, independent of podium and car',()=>{
  const {d,c,reload}=garage()
  for(const race of [d.eclipse,d.exhibition]){
    const id=race.id
    assert.ok(!earned(c.data,id))
    assert.equal(c.record(race,2,133).paintAward,id)
    assert.ok(earned(c.data,id))
    assert.equal(c.record(race,1,122).paintAward,undefined)
    assert.ok(c.respray(c.car.teammate,{colour:prizePaint(id)!.id,finish:'gloss'}))
    assert.deepEqual(reload().data.paint,c.data.paint)
  }
  const cup=championships[0]
  assert.equal(earned(c.data,'cup'),false)
  for(const repeat of [false,true]){
    register(c.data.season,cup,0,0)
    for(let i=0;i<cup.events.length;i++){
      const e=roundEvent(cup,c.data.season[cup.id]!.entry!,events)
      const order=[...entrants(cup,0).filter(id=>id!==0),0]
      const prize=c.record(e,6,131,order)
      assert.equal(prize.paintAward,!repeat&&i===cup.events.length-1?'cup':undefined)
      assert.equal(earned(c.data,'cup'),repeat||i===cup.events.length-1)
    }
  }
  assert.ok(c.respray(0,{colour:'gold',finish:'metallic'}))
  assert.deepEqual(readCareer(exportCareer(c.data),d).paint,c.data.paint)
  assert.deepEqual(reload().data.paint,c.data.paint)
})

test('previewing a swatch, original paint or another finish makes no permanent changes',()=>{
  const {d,c}=garage(),booth=new PaintShop(d,0)
  assert.equal(booth.choice,undefined)
  const start=structuredClone(c.data)
  assert.ok(booth.change('previous'))
  assert.equal(booth.locked,'cup')
  assert.ok(booth.change('next'))
  assert.equal(booth.locked,undefined)
  assert.equal(paintFor(booth.choice)?.id,'signal')
  for(const p of palette){
    assert.ok(booth.change('sample-'+p.id))
    assert.equal(booth.locked,p.earn)
    assert.match(booth.view(),new RegExp(p.name))
    for(const finish of finishes){
      assert.ok(booth.change('coat-'+finish))
      assert.deepEqual(booth.choice,{colour:p.id,finish})
    }
  }
  assert.ok(booth.change('stock'))
  assert.equal(booth.choice,undefined)
  assert.equal(booth.change('sample-999'),false)
  assert.deepEqual(c.data,start)
})
