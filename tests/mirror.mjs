/** Live 20-car test. Sample the cockpit driver, read back the independent
 * rear camera, and compare the same view with and without actual rivals. */
import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'

const width=+(process.env.WIDTH||1920),height=+(process.env.HEIGHT||1080)
const out=process.env.OUT||'mirror',webgl=!!process.env.WEBGL
const {page,browser,errors}=await openBrowser({width,height,backend:process.env.BACKEND||'vulkan'})
const root='http://127.0.0.1:'+(process.env.PORT||5173)+'/'
const shot=async label=>page.screenshot({path:'artifacts/'+out+'-'+label+'.png'})
try{
  await page.goto(root+'?test&'+(webgl?'webgl':''))
  await page.locator('#loading').waitFor({state:'hidden',timeout:45000})
  await page.keyboard.press('Enter')
  await page.evaluate(async({id,hour,weather})=>{
    const g=window.game,d=g.drive
    const event=d.events.find(e=>e.id===id)
    const {Driver}=await import('/src/race/ai.ts')
    d.career.data.visited.push(id)
    if(!d.travel(event))throw Error('Travel failed')
    Object.assign(d.career.options,{view:3,quality:4,resolution:1})
    g.quality.apply()
    d.career.data.skies[event.id]={hour,weather,cycle:0,phase:0}
    g.event=event
    g.screenTo('brief')
    await g.begin()
    const race=d.session,pace=new Driver(event.line,4,.72,g.island.ground)
    g.inputOverride=()=>pace.update(d.car,race.player.s,race.cars,race.player.s)
    const {mirror,renderer}=g.stage,render=mirror.render.bind(mirror)
    const reads=window.rearSamples=[]
    mirror.render=()=>{
      const frame=mirror.frames,target=renderer.getRenderTarget(),mrt=renderer.getMRT(),flags=renderer.shadowMap.enabled
      const rig=g.fleet.hero,visible=rig.root.visible,body=rig.lod
      const before=performance.now()
      render()
      if(renderer.getRenderTarget()!==target||renderer.getMRT()!==mrt||renderer.shadowMap.enabled!==flags||
        rig.root.visible!==visible||rig.lod!==body)throw Error('Rear camera changed the main view')
      if(mirror.frames!==frame)reads.push([g.time,performance.now()-before,mirror.cars])
    }
  },{id:process.env.EVENT||'rundt',hour:+(process.env.HOUR??[14,19,20.75,0,5.75,9][+process.env.LIGHT||0]),
      weather:process.env.WEATHER||'clear'})
  await page.waitForFunction(()=>window.game.drive.session?.elapsed>.58,null,{timeout:30000})
  await shot('grid')
  const result=await page.evaluate(async()=>{
    const g=window.game,{mirror,renderer,backend}=g.stage
    const hero=g.fleet.hero
    const live=!!hero.body.getObjectByName('Live rear view')
    const samples=window.rearSamples
    const fps=samples.length>1?(samples.length-1)/(samples.at(-1)[0]-samples[0][0]):0
    const report={live,backend,samples:samples.length,opponents:mirror.cars,fps:+fps.toFixed(2)}
    if(!live)return report
    // Freeze transforms, leave the game's actual terrain and indicator
    // lights in place. The normal view resumes after readback.
    const saveRender=g.render,saveSim=g.simulation
    g.render=()=>{};g.simulation=()=>{}
    try{
      const rear=mirror.rear,rt=rear.target
      const read=async list=>{
        rear.draw(hero,list,4)
        const image=await renderer.readRenderTargetPixelsAsync(rt,0,0,rt.width,rt.height)
        return new Uint8Array(image.buffer,image.byteOffset,image.byteLength)
      }
      const a=await read(g.fleet.visible),b=await read([]),c=await read(g.fleet.visible)
      const differences=(a,b)=>a.reduce((n,x,i)=>n+(x!==b[i]?1:0),0)
      report.change=differences(a,b)
      report.replay=differences(a,c)
      report.size=[rt.width,rt.height]
      return report
    }finally{
      g.render=saveRender;g.simulation=saveSim
    }
  })
  console.log('Mirror',JSON.stringify(result))
  assert.equal(result.backend,webgl?'WebGL 2':'WebGPU')
  assert.equal(result.live,!webgl)
  if(!webgl){
    assert.ok(result.opponents>0&&result.samples>6)
    assert.ok(result.fps>0&&result.fps<31)
    assert.ok(result.change>900,'Removing the rear opponents must change their image')
    assert.ok(result.replay<result.change*.05,'No previous frame should bleed into the rear feed')
    assert.deepEqual(result.size,[480,128])
  }
  for(const [tier,view,label] of [[3,3,'high'],[2,3,'static'],[4,3,'ultra'],[4,0,'chase']]){
    const state=await page.evaluate(async({tier,view})=>{
      const g=window.game
      Object.assign(g.career.options,{quality:tier,view})
      g.quality.apply()
      const m=g.stage.mirror,start=m.frames
      for(let i=0;i<16;i++)await new Promise(requestAnimationFrame)
      return [m.frames-start,m.active,g.fleet.hero.body.getObjectsByProperty('name','Live rear view').length,m.rear?.target.width]
    },{tier,view})
    const enabled=!webgl&&tier>2&&view===3
    assert.equal(state[1],enabled,label)
    assert.equal(state[2],enabled?1:0)
    if(enabled){
      assert.ok(state[0]>0)
      assert.equal(state[3],tier===4?480:360)
    }else assert.equal(state[0],0)
    await shot(label)
  }
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
}
