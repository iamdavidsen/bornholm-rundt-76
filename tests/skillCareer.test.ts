import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career,fresh,restore} from '../src/profile'
import {exportCareer,readCareer} from '../src/careerFile'
import {Drive} from '../src/race/drive'
import {Obstacles} from '../src/world/obstacles'
import {world} from './world'

const {network,island}=world()
function local(){
  const storage=new Map<string,string>()
  const load=()=>new Career({getItem:key=>storage.get(key)??null,setItem:(key,v)=>{storage.set(key,v)}})
  return load
}
test('crossing several tiers at once awards the same lifetime amount as improving slowly',()=>{
  const load=local(),c=load(),cash=c.data.cash
  assert.deepEqual(c.recordChain(390),{best:true,bonus:0})
  assert.deepEqual(c.recordChain(500),{best:true,bonus:250})
  assert.deepEqual(c.recordChain(525),{best:true,bonus:0})
  assert.deepEqual(c.recordChain(1500),{best:true,bonus:450})
  assert.deepEqual(load().recordChain(3000),{best:true,bonus:700})
  const restored=load()
  assert.equal(restored.data.chainBest,3000)
  assert.equal(restored.data.cash,cash+1400)
  assert.equal(restored.data.total,1400)
  for(const n of [0,500,700,2999,3000,3500.5,-1,NaN,Infinity,1e8+1])
    assert.deepEqual(restored.recordChain(n),{best:false,bonus:0})
  assert.deepEqual(restored.recordChain(3300),{best:true,bonus:0})
  const jump=local()()
  assert.deepEqual(jump.recordChain(3300),{best:true,bonus:1400})
  assert.deepEqual(restored.data,jump.data)
})
test('scores travel with the career, switches remain local, and earned tiers never pay twice',()=>{
  const old=local()(),load=local(),c=load()
  const d=new Drive(island,network,new Obstacles(),c)
  old.recordChain(1800)
  const file=exportCareer(old.data)
  assert.ok(!file.includes('"options"'))
  c.recordChain(250)
  c.options.skills=false
  c.save()
  assert.ok(c.replaceForReload(readCareer(file,d)))
  const next=load()
  assert.equal(next.options.skills,false)
  assert.equal(next.data.chainBest,1800)
  assert.equal(next.previous()?.chainBest,250)
  assert.equal(next.recordChain(1500).bonus,0)
  assert.equal(next.recordChain(3105).bonus,700)
  assert.equal(next.data.cash,fresh().cash+1400)
  const legacy=JSON.parse(file)
  delete legacy.career.chainBest
  assert.equal(readCareer(JSON.stringify(legacy),d).chainBest,0)
  assert.equal(restore(JSON.stringify(legacy.career)).options.skills,true)
  for(const invalid of [-1,1.3,1e8+3,'999',true,null,{}]){
    legacy.career.chainBest=invalid
    assert.throws(()=>readCareer(JSON.stringify(legacy),d),/Invalid skill record/)
    assert.equal(restore(JSON.stringify(legacy.career)).chainBest,0)
  }
})
