/** Drive around Ibsker, rewind the decision and run the opposing road.
 * This steps a real renderer for route checks. It is not a timing run. */
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const env=process.env,out='artifacts/'+(env.OUT||'split')
const {browser,page,errors}=await openBrowser({width:+env.WIDTH||1920,height:+env.HEIGHT||1080})
const press=key=>page.keyboard.press(key)
const wait=name=>page.waitForFunction(mode=>window.game?.screen===mode,name,{timeout:85000})
const click=key=>page.locator('[data-action="'+key+'"]:visible').first().click({timeout:8000})
const paint=(dt=0,count=2)=>page.evaluate(async({dt,count})=>{
  const g=window.game
  for(let i=0;i<count;i++){
    g.render(dt);g.frameCounter++
    await new Promise(requestAnimationFrame)
  }
},{dt,count})
const shot=async label=>{
  await paint()
  await page.screenshot({path:out+'/'+label+'.jpg',quality:94})
}
mkdirSync(out,{recursive:true})
try{
  await page.routeWebSocket('**/*',()=>{})
  if(env.OFF)await page.addInitScript(()=>localStorage.setItem('bornholm.rundt.76.v1',JSON.stringify({options:{air:0}})))
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await wait('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  const backend=await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
    Object.assign(g.career.options,{quality:4,resolution:1})
    g.quality.apply()
    return g.stage.backend
  })
  console.log(backend)


  const via=env.TARMAC?'tarmac':'gravel',initial=via==='tarmac'?'gravel':'tarmac'
  await press('q');await wait('brief')
  assert.match(await page.locator('.split-second').innerText(),/gravel/i)
  await press('t');await wait('garage');await press('Escape');await wait('brief')
  await press('j');await wait('forecast');await press('Escape');await wait('brief')
  await shot('brief')
  await press('Enter');await wait('play')
  const road=await page.evaluate(async({via,view})=>{
    const g=window.game,d=g.drive,r=d.session,plan=r.split
    g.career.options.view=view
    const {Driver}=await import('/src/race/ai.ts')
    const {splitSide}=await import('/src/race/split.ts')
    const {project}=await import('/src/race/line.ts')
    window.pilot=way=>{
      const pace=new Driver(plan[way].line,4,.93,g.island.ground,r.player.id,true)
      pace.reset(r.player.s)
      g.inputOverride=()=>{
        // The driver knows which road it intends to take. Until the car has
        // cleared the junction, the timing system still permits either exit.
        const s=way==='gravel'&&r.player.way==='open'&&r.player.s>plan.fork-8?
          project(plan.gravel.line,d.car.x,d.car.z,plan.fork,42).s:r.player.s
        return pace.update(d.car,s,r.cars,s,1/120,splitSide(plan,way,s))
      }
    }
    window.mark=async(limit,time)=>{
      let n=0
      while(!r.result&&r.elapsed<230&&(time?r.elapsed<limit:r.player.s<limit)){
        const dt=1/10
        g.simulation(dt,g.controls.sample())
        g.render(dt);g.frameCounter++
        if(!r.result&&++n%2===0)await new Promise(requestAnimationFrame)
      }
      return {elapsed:r.elapsed,s:r.player.s,gate:r.player.next,resets:r.resets,through:r.player.way,
        finish:r.result,rank:r.position,speed:Math.round(d.car.speed*3.6),fraction:r.fraction(),
        gates:r.routeFor().gates.length,gap:r.remaining,grid:r.entrants.indexOf(r.player),count:r.entrants.length}
    }
    return {fork:plan.fork,merge:plan[via].merge,length:plan[via].length}
  },{via,view:+env.VIEW||0})
  const move=(s,time=false)=>page.evaluate(([s,time])=>window.mark(s,time),[s,time])
  const pick=way=>page.evaluate(way=>window.pilot(way),way)
  const grid=await move(-1.85,true)
  assert.equal(grid.count,6);assert.equal(grid.through,'open')
  await shot('grid')
  await page.keyboard.down('w')
  const launch=await move(2.1,true)
  await page.keyboard.up('w')
  assert.ok(launch.s>13&&launch.speed>22)
  await pick(env.FAST?via:initial)
  const free=await move(road.fork-145)
  await shot('choose')
  assert.equal(free.through,'open')
  assert.match(await page.locator('#nav').innerText(),/Tarmac/i)
  if(!env.FAST){
    const first=await move(road.fork+29)
    console.log('Before rewind',JSON.stringify(first))
    assert.equal(first.through,initial)
    await shot('first')
    await press('Backspace');await wait('retake')
    await page.locator('#tc-slider').evaluate(el=>{
      el.valueAsNumber=0
      el.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await paint(.1,10);await shot('retake')
    await press('Enter');await wait('play')
    const resume=await move(0)
    console.log('After rewind',JSON.stringify(resume))
    assert.equal(resume.through,'open')
    assert.ok(resume.elapsed<first.elapsed-7.3)
    await pick(via)
  }
  let entry,branch,join
  for(const [label,s] of [['brake',road.fork-72],['fork',road.fork-25],['exit',road.fork+22],
      ['control',road.fork+121],['sprint',road.fork+288],['hold',road.merge-240],
      ['approach',road.merge-98],['merge',road.merge-26],['joined',road.merge+85],
      ['charge',road.length-368],['line',road.length-37]]){
    const state=await move(s)
    console.log(label,JSON.stringify(state))
    if(label==='brake')entry=state.elapsed
    if(label==='sprint')branch=state.elapsed
    if(label==='joined')join=state.elapsed
    await shot(label)
    if(s>road.fork+70){
      assert.equal(state.through,via)
      assert.ok(Math.abs(state.gap+state.s-road.length)<.2)
    }
  }
  const done=await move(230,true)
  console.log('Result',JSON.stringify(done))
  assert.ok(done.finish)
  assert.equal(done.gate,done.gates)
  assert.equal(done.resets,0)
  assert.ok(done.fraction>.998)
  await wait('results');await shot('results')
  const stats=()=>page.evaluate(()=>{
    const c=window.game.career.data
    return {score:c.split.gt,cash:c.cash,record:c.records.split,visits:c.visited}
  })
  const award=await stats()
  assert.equal(award.score.best,done.finish.time)
  assert.equal(award.score[via],done.finish.time)
  assert.equal(award.score[initial],undefined)
  assert.equal(award.cash,3500+done.finish.total)
  assert.equal(done.finish.bonus,done.finish.place===1?1200:0)
  assert.equal(award.record,undefined)
  assert.ok(award.visits.includes('split'))
  await press('v');await wait('replay');await paint()
  for(const [name,time] of [['after',join],['before',entry],['arm',branch],['back',entry]]){
    await page.locator('#tc-slider').evaluate((el,time)=>{
      el.valueAsNumber=time;el.dispatchEvent(new Event('input',{bubbles:true}))
    },time)
    await paint(.016,3);await shot('review-'+name)
    const way=await page.evaluate(()=>{const g=window.game;return g.recording.tape.sample(g.playback.time).player.way})
    assert.equal(way,time===entry?'open':via)
  }
  await press('Escape');await wait('results')
  const match=await page.evaluate(()=>{
    const g=window.game,r=g.drive.session
    return {selected:g.onward.rival.id,expected:r.standings[r.position>1?r.position-2:1].id,
      target:g.onward.destination.id,road:g.onward.event.rival}
  })
  assert.equal(match.selected,match.expected)
  assert.equal(match.road,match.expected)
  assert.equal(match.target,'mill')
  await press('e');await page.locator('.rematch').waitFor({timeout:3000});await shot('rematch')
  await press('Escape');await wait('results')
  assert.deepEqual(await stats(),award)
  await press('t');await wait('brief');await shot('setup')
  const text=await page.locator('.seconds').innerText()
  assert.match(text,/\d+:\d+\.\d+/)
  await press('Enter');await wait('play')
  assert.equal(await page.evaluate(()=>window.game.drive.session.player.way),'open')
  await press('Escape');await wait('pause')
  await click('leave');await wait('play');await paint(.1,4);await shot('entry')
  assert.match(await page.locator('#invitation').innerText(),/split second/i)
  assert.deepEqual(await stats(),award)
  assert.deepEqual(errors,[])
  console.log('Driven',via,'and checked setup, replay, payment and return.')
}catch(e){
  await page.screenshot({path:out+'/error.jpg',quality:94})
  throw e
}finally{await browser.close()}
