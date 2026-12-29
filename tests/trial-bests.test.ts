import {test,type TestContext} from 'node:test'
import {strict as assert} from 'node:assert'
import {Career} from '../src/profile'
import {Drive} from '../src/race/drive'
import {Driver} from '../src/race/ai'
import {readGhost,writeGhost,soloEvent,type GhostRun} from '../src/race/ghost'
import {Obstacles} from '../src/world/obstacles'
import {e,events,network,island,storage,tape} from './ghostFixture'
import {GhostStore} from '../src/race/ghostStore'
import {Trials} from '../src/ui/trials'

function fresh(){
  const c=new Career({getItem:()=>null,setItem:()=>{}})
  c.data.owned.push('arrow')
  const d=new Drive(island,network,new Obstacles(),c)
  const ui=new Trials(d,()=>{})
  return {d,ui}
}

async function setup(){
  const {ui,d}=fresh(),store=new GhostStore()
  const gt=tape('gt',180),arrow=tape('arrow',58)
  assert.ok(await store.keep(e,gt))
  assert.ok(await store.keep(e,arrow))
  ui.select(e)
  await ui.ready
  return {ui,d,store,gt,arrow}
}

function trial(d:Drive,ui:Trials){
  const course=soloEvent(ui.event)
  assert.ok(d.begin(course,ui.opponent,ui.guestActive))
  ui.invalidate()
  const s=d.session!
  const pilot=new Driver(course.line,0,.8,island.ground)
  while(!s.result&&s.elapsed<240)d.tick(pilot.update(d.car,s.player.s,s.cars,s.player.s))
  assert.ok(s.result)
  assert.ok(d.watch?.completed)
  assert.equal(s.entrants.length,1)
  assert.equal(s.result.total,0)
  return d.watch.completed
}

test('the time trial screen collapses matching records and defaults to this car after leaving the garage',async t=>{
  storage(t)
  const {ui,d,gt,arrow}=await setup()
  assert.deepEqual(ui.opponent,gt)
  const html=ui.view()
  assert.match(html,/data-action="opp-3" class="on"/)
  assert.match(html,/data-action="sendCar"/)
  assert.match(html,/data-action="sendBest"/)
  ui.action('opp-1')
  assert.deepEqual(ui.opponent,arrow)
  ui.action('opp-0')
  assert.equal(ui.opponent,null)
  assert.ok(d.switchVehicle(28))
  ui.view()
  await ui.ready
  assert.deepEqual(ui.opponent,arrow)
  assert.doesNotMatch(ui.view(),/data-action="(sendCar|opp-3)"/)
  assert.ok(d.switchVehicle(10))
  await ui.ready
  assert.deepEqual(ui.opponent,gt)
  assert.equal(d.career.car.number,8)
})

test('a slower overall result still improves this chassis, the podium and the next retry after reload',async t=>{
  storage(t)
  const {ui,d,gt,arrow}=await setup()
  const record=trial(d,ui)
  assert.ok(record.time>arrow.time&&record.time<gt.time)
  ui.finish()
  assert.match(ui.result(),/Saving your best run/)
  await ui.ready
  assert.match(ui.result(),/Car best/)
  assert.match(ui.result(),/vs car best/)
  assert.equal(ui.opponent,record)
  const reload=fresh()
  reload.ui.select(e)
  await reload.ui.ready
  assert.deepEqual(reload.ui.opponent,record)
  reload.ui.action('opp-1')
  assert.deepEqual(reload.ui.opponent,arrow)
  assert.deepEqual(d.career.data.records,{})
  assert.equal(d.career.data.cash,3500)
})

test('a delayed save or selection cannot put a different course or model on the current grid',async t=>{
  const db=storage(t)
  const {ui,d,arrow}=await setup()
  const run=trial(d,ui)
  db.lock()
  ui.finish()
  const pending=ui.ready
  d.end()
  ui.navigate(1)
  const switchCourse=ui.ready
  db.unlock()
  await Promise.all([pending,switchCourse])
  assert.equal(ui.event.id,events[1].id)
  assert.equal(ui.opponent,null)
  assert.doesNotMatch(ui.view(),/data-action="send(Car|Best)"/)
  db.lock()
  ui.select(e)
  const stale=ui.ready
  assert.ok(d.switchVehicle(28))
  const latest=ui.ready
  db.unlock()
  await Promise.all([stale,latest])
  assert.deepEqual(ui.opponent,arrow)
  assert.deepEqual(await new GhostStore().best(e,'gt'),run)
})

function transfers(t:TestContext){
  type FileStub={arrayBuffer:()=>Promise<ArrayBuffer>,size:number}
  let control:{files?:FileStub[],onchange?:()=>Promise<void>,click:()=>void}
  const owner=Object.getOwnPropertyDescriptor(globalThis,'document')
  const files:Blob[]=[]
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>control={click(){}}}})
  t.after(()=>{if(owner)Object.defineProperty(globalThis,'document',owner);else Reflect.deleteProperty(globalThis,'document')})
  t.mock.method(URL,'createObjectURL',(file:Blob)=>{files.push(file);return 'blob:trial'})
  const later=globalThis.setTimeout
  t.mock.method(globalThis,'setTimeout',(fn:()=>void,delay=0)=>later(fn,delay).unref())
  return {
    upload(ui:Trials,run:GhostRun){
      ui.action('guest')
      const data=writeGhost(run,events.find(v=>v.id===run.course)!)
      control.files=[{size:data.byteLength,arrayBuffer:async()=>data}]
      return control.onchange!()
    },
    async download(ui:Trials,key:string){
      ui.action(key)
      return readGhost(await files.pop()!.arrayBuffer(),events)
    }
  }
}

test('both exports retain the .br76 format, guest files never become model records and stay separate through garage changes',async t=>{
  storage(t)
  const {ui,d,gt,arrow}=await setup()
  const {upload,download}=transfers(t)
  assert.deepEqual(await download(ui,'sendBest'),arrow)
  assert.deepEqual(await download(ui,'sendCar'),gt)
  const guest=tape('gt',40)
  await upload(ui,guest)
  await ui.ready
  assert.equal(ui.guestActive,true)
  assert.deepEqual(ui.opponent,guest)
  assert.match(ui.view(),/data-action="opp-2" class="on"/)
  assert.ok(d.switchVehicle(28))
  await ui.ready
  assert.deepEqual(ui.opponent,guest)
  assert.deepEqual(await new GhostStore().board(e,'gt'),{overall:arrow,current:gt})
  const delayed=upload(ui,guest)
  ui.navigate(1)
  await delayed
  await ui.ready
  assert.equal(ui.event.id,events[1].id)
  assert.equal(ui.guestActive,false)
  assert.equal(ui.opponent,null)
})

test('a rival tab can set a faster car best before the flag without the local podium claiming it',async t=>{
  storage(t)
  const {ui,d}=await setup()
  const run=trial(d,ui)
  const other=tape('gt',Math.floor(run.time)-2,e,10)
  assert.ok(await new GhostStore().keep(e,other))
  ui.finish()
  await ui.ready
  assert.deepEqual(ui.opponent,other)
  assert.doesNotMatch(ui.result(),/<h2>Car best<\/h2>/)
})

test('when the browser rejects a save, the faster run is offered in memory and the previous file survives',async t=>{
  const db=storage(t)
  const {ui,d,gt}=await setup()
  const run=trial(d,ui)
  db.fail()
  ui.finish()
  await ui.ready
  assert.equal(ui.opponent,run)
  assert.match(ui.result(),/Export your run/)
  assert.match(ui.result(),/data-action="sendRun"/)
  assert.deepEqual(await new GhostStore().best(e,'gt'),gt)
})

test('a late file chooser cannot replace a newer guest or change anything after driving',async t=>{
  storage(t)
  const {ui,d,gt}=await setup()
  const {upload}=transfers(t)
  const older=upload(ui,tape('arrow',44))
  const guest=tape('gt',42)
  await Promise.all([older,upload(ui,guest)])
  await ui.ready
  assert.deepEqual(ui.opponent,guest)
  ui.select(e)
  await ui.ready
  const late=upload(ui,tape('arrow',45,events[1]))
  assert.ok(d.begin(soloEvent(e)))
  d.end()
  await late
  await ui.ready
  assert.equal(ui.event.id,e.id)
  assert.equal(ui.guestActive,false)
  assert.deepEqual(ui.opponent,gt)
})
