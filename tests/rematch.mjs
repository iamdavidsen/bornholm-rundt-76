/** Drive a race and the offered duel with real physics, then try the newly
 * reached start. Serve with Vite. TEST=night or TEST=jet changes the opener. */
import {openBrowser} from './browser.mjs'
import {strict as assert} from 'node:assert'
import {mkdirSync} from 'node:fs'

const env=process.env,out='artifacts/'+(env.OUT||'rematch'),night=env.TEST==='night',jet=env.TEST==='jet'
mkdirSync(out,{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080})
const key=k=>page.keyboard.press(k)
const click=k=>page.locator('[data-action="'+k+'"]:visible').first().click({timeout:3800})
const wait=s=>page.waitForFunction(t=>window.game?.screen===t&&!window.game.inProgress,s,{timeout:85000})
const snap=async label=>{
  await page.evaluate(async()=>{
    const g=window.game
    for(let i=0;i<5;i++){
      await new Promise(requestAnimationFrame)
      g.render(0);g.frameCounter++
    }
  })
  await page.screenshot({path:out+'/'+label+'.jpg',quality:94})
}
const state=()=>page.evaluate(()=>{
  const g=window.game,d=g.drive,s=d.session,c=g.career,l=g.onward
  return {screen:g.screen,clock:g.clock.live,free:g.clock.free,duel:l?.event?.id,target:l?.destination.id,
     invite:l?.rival?.id,preview:g.inspecting,near:d.nearby?.id,session:s?.event.id,event:g.event?.id,
     time:s?.elapsed,place:s?.result?.place,ids:s?.ids,tape:g.recording?.tape.end,won:s?.result?.total,
     resets:s?.resets,visited:c.data.visited,cash:c.data.cash,records:Object.keys(c.data.records)}
})
const run=async()=>{
  await wait('play')
  await page.evaluate(async()=>{
    const g=window.game,s=g.drive.session,p=s.player
    const {Driver}=await import('/src/race/ai.ts')
    const pace=new Driver(s.event.line,1,.9,g.island.ground,p.id,true)
    pace.reset(p.s)
    g.inputOverride=()=>pace.update(p.car,p.s,s.cars,p.s,1/120)
    let step=0
    while(!s.result&&s.elapsed<250){
      g.simulation(.125,g.controls.sample())
      if(pace.needsReset){s.recover();pace.reset(p.s)}
      if(step%6===0||s.result){g.render(.125);g.frameCounter++}
      if(++step%18===0)await new Promise(requestAnimationFrame)
    }
    g.inputOverride=undefined
  })
  await wait('results')
  return state()
}
const layouts=async(label)=>{
  const failures=[]
  for(const [w,h] of [[3840,2160],[1920,1080],[1366,768],[1280,720],[1024,612],[910,690],[844,390],[740,360],[680,1000],[600,900],[390,844],[360,740],[320,640],[3440,1440],[2560,1080]]){
    await page.setViewportSize({width:w,height:h})
    const errors=await page.evaluate(async()=>{
      await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame)
      const leaves=[...document.querySelectorAll('.plate button,.plate h2,.plate .plate-list,.plate .purse,.plate p,#duel-map,.plate .leg-data,.plate-stamp button')].filter(n=>n.offsetWidth)
      const over=[]
      for(let i=0;i<leaves.length;i++){
        const a=leaves[i],k=a.dataset.action||a.id||a.className||a.nodeName,r=a.getBoundingClientRect()
        if(r.left< -2||r.right>innerWidth+2||r.top< -2||r.bottom>innerHeight+2||a.scrollWidth>a.clientWidth+3)over.push(k)
        if(a.classList.contains('plate-list')&&r.height<28)over.push('results hidden')
        for(const b of leaves.slice(i+1)){
          const q=b.getBoundingClientRect()
          if(Math.min(q.bottom,r.bottom)-Math.max(q.top,r.top)>3&&Math.min(q.right,r.right)-Math.max(q.left,r.left)>3)
            over.push(k+' / '+(b.dataset.action||b.id||b.className||b.nodeName))
        }
      }
      return over
    })
    if(errors.length)failures.push([w,errors])
    if([1920,844,320,390].includes(w))await snap(label+'-'+w)
  }
  await page.setViewportSize({width:1920,height:1080})
  console.log('Layout',label,JSON.stringify(failures))
  return failures
}
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:'+(env.PORT||5173)+'/?test&'+(env.FILM||''))
  await wait('home')
  await page.locator('#loading').waitFor({state:'hidden',timeout:85000})
  const mode=await page.evaluate(async()=>{
    const g=window.game
    g.pacer.draw=()=>false
    await Promise.all([g.airshow.loading,g.airshow.patrols])
    return g.stage.backend
  })
  if(night)await key('b')
  else if(jet)await key('x')
  else{await key('Enter');await wait('play');await key('e')}
  await wait('brief')
  await key('Enter')
  const first=await run()
  console.log(mode,first.session,first.invite,first.duel,first.target,first.time,first.cash)
  assert.ok(first.duel)
  assert.ok(!first.visited.includes(first.target))
  assert.equal(first.target,night?'harbour':jet?'tide':'kirke')
  await snap('results')
  const issues=env.SIZES?await layouts('result'):[]
  await key('e')
  assert.equal((await state()).preview,true)
  await snap('card')
  if(env.SIZES)issues.push(...await layouts('preview'))
  await key('Escape')
  assert.deepEqual(await state(),first)
  await key('v');await wait('replay');await snap('watch')
  await key('Escape');await wait('results')
  assert.deepEqual(await state(),first)
  await click('invite')
  await key('ArrowRight');await key('Enter')
  assert.deepEqual(await state(),first)
  await page.evaluate(()=>window.game.action('rightBumper',true))
  assert.equal((await state()).preview,true)
  if(jet)await click('rematch')
  else await key('Enter')
  await wait('play')
  const second=await state()
  assert.equal(second.session,first.duel)
  assert.deepEqual(second.ids,[first.invite,0])
  assert.deepEqual(second.clock,first.clock)
  assert.deepEqual(second.free,first.free)
  assert.equal(second.cash,first.cash)
  await snap('grid')
  const arrival=await run()
  assert.equal(arrival.resets,0)
  assert.equal(arrival.target,first.target)
  assert.equal(arrival.duel,undefined)
  assert.equal(arrival.cash,first.cash+arrival.won)
  assert.ok(arrival.visited.includes(first.target))
  assert.deepEqual(arrival.records,first.records)
  await snap('arrival')
  await key('e');await wait('brief')
  const next=await state()
  assert.equal(next.session,undefined)
  assert.equal(next.event,first.target)
  assert.equal(next.near,first.target)
  assert.deepEqual(next.clock,first.free)
  await snap('next')
  await key('Escape');await wait('play')
  assert.equal((await state()).cash,arrival.cash)
  await key('Enter');await wait('brief');await key('Enter');await wait('play')
  assert.equal((await state()).session,first.target)
  await snap('ready')
  console.log('Race, invitation, cancel, replay, duel, payout, travel and next grid passed',arrival.time,arrival.won)
  assert.deepEqual(errors,[])
  assert.deepEqual(issues,[])
}finally{await browser.close()}
