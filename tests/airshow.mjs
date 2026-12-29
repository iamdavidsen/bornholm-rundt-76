/** Camera proofs for the two launch queues, portal and ground patrols.
 * Run with a local dev server, e.g. node tests/airshow.mjs.
 * FILM=webgl requests the fallback. No game state is exported. */
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const env=process.env,output='artifacts/'+(env.OUT||'airshow')
mkdirSync(output,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+(env.WIDTH||1536),height:+(env.HEIGHT||864)})
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto(`http://127.0.0.1:${env.PORT||5173}/?test`+(env.FILM==='webgl'?'&webgl':''))
  await page.waitForFunction(()=>window.game?.screen==='home',null,{timeout:85000})
  const backend=await page.evaluate(async({hour,weather,tier})=>{
    const g=window.game,show=g.airshow,air=show.air
    g.pacer.draw=()=>false
    g.action('confirm')
    Object.assign(g.career.options,{view:0,quality:tier,resolution:1,motion:0})
    Object.assign(g.clock.live,{hour,weather,phase:0,cycle:0})
    g.quality.apply()
    g.audio.setPaused(true)
    await Promise.all([show.loading,show.patrols,show.flotilla.load()])
    if(!show.hangar||!show.defence||!show.flotilla.ready)throw Error('Missing aircraft or ground models')
    const {airfield:runway}=await import('/src/world/airfield.ts')
    const {carrier,shipMark}=await import('/src/world/flotilla.ts')
    const cam=g.stage.camera,car=g.drive.car
    const base=car=>({x:car.x,y:car.y,z:car.z,heading:car.heading})
    const start=base(car)
    const chase=g.camera.drive.bind(g.camera)
    const land=(a,b,h)=>({...runway.pos(a,b),y:8.61+h})
    const sea=(a,b,h)=>shipMark(carrier,a,b,h)
    window.beginProof=k=>{
      const mark=k==='sea'?{x:1660,z:1000,heading:-1.6}:k==='land'?runway.strip:start
      car.reset(mark.x,mark.z,mark.heading,g.island.ground)
      g.drive.playerChanged++
      g.camera.drive=chase
      g.career.options.air=k==='coast'?2:1
      air.reset(car,g.career.options.air)
      g.render(.00001)
    }
    window.testView=(k,eye,target,fov)=>{
      if(!eye){g.camera.drive=chase;return}
      const fn=k==='sea'?sea:land
      g.camera.drive=()=>{
        const e=fn(...eye)
        cam.clearViewOffset()
        cam.near=.086;cam.fov=fov;cam.updateProjectionMatrix()
        cam.position.set(e.x,e.y,e.z)
        const pt=target==='gate'?air.gate:typeof target==='string'?air.aircraft[+target]:fn(...target)
        cam.lookAt(pt.x,pt.y,pt.z)
      }
    }
    window.stepProof=async t=>{
      while(air.time+1/60<t){
        show.update(1/60,car,g.clock.sample(),cam,g.career.options.air,false,tier)
        g.time+=1/60
      }
      if(air.time<t)g.render(t-air.time)
      for(let j=0;j<5;j++){g.render(0);g.frameCounter++;await new Promise(requestAnimationFrame)}
      g.render(0)
      const metrics={...air.stats,time:air.time,deck:air.aircraft[7].phase,field:air.aircraft[6].phase}
      return {metrics,data:document.getElementById('world').toDataURL('image/webp',.94).split(',')[1]}
    }
    return g.stage.backend
  },{hour:+(env.HOUR||16.41),weather:env.WEATHER||'clear',tier:+(env.TIER||4)})
  console.log(backend,output)
  const report=[]
  for(const [k,shots] of Object.entries({
    land:[
      ['hold',.41,[-194.5,-16,3.8],[-178,-32.5,2],35],
      ['depart',2.11,[-146,-15,2.4],'6',33],
      ['open',3.3,[-148,-39,3.5],[-151,-79,3.8],37],
      ['taxi',6.26,[-148,-37,2.75],[-151,-72,2],33],
      ['doors',8.4,[-124,-41,2],[-151,-62,3],31],
      ['climb',10.21,[201,-57,8],'6',28],
      ['turn',13.5,[-199,-23,14],[-175,-51,2],51],
      ['ready',16.12,[-209,-13,4],[-169,-47,2],39]
    ],
    sea:[
      ['eighty-seven',.16,[-82,275,79],[.5,27,19],44],
      ['line',.63,[13,79,24],[9.4,53,22],37],
      ['catapult',2.64,[-7,103,23],'7',36],
      ['lift',3.2,[41,40,36],[27,25,17],48],
      ['flight',4.04,[17,260,32],'7',29],
      ['deck',5.51,[49,15,37],[24,24,21],44],
      ['rotate',7.61,[15,89,29],[17,39,22],32],
      ['bow',10.87,[-9,68,31],[9.4,55,22],34]
    ],
    coast:[['cover',.82],['fire',1.62],['breach',3.21],['wave',4.24]]
  })){
    await page.evaluate(k=>window.beginProof(k),k)
    for(const [label,t,eye,target,fov] of shots){
      const res=await page.evaluate(async({k,t,eye,target,fov})=>{
        window.testView(k,eye,target,fov)
        return window.stepProof(t)
      },{k,t,eye,target,fov})
      console.log(k,label,res.metrics.time.toFixed(2),res.metrics.field,res.metrics.deck)
      report.push({k,label,...res.metrics})
      writeFileSync(output+'/'+k+'-'+label+'.webp',Buffer.from(res.data,'base64'))
    }
  }
  assert.equal(report.find(q=>q.label==='climb').field,'climb')
  assert.equal(report.find(q=>q.label==='flight').deck,'climb')
  assert.ok(report.at(-1).breaches>=1)
  assert.ok(report.at(-1).bursts>0)
  assert.deepEqual(await page.evaluate(()=>{
    const g=window.game,s=g.airshow
    g.career.options.air=0;g.render(1/60)
    return [s.air.mode,s.hangar.group.visible,s.defence.group.visible,s.effects.vapor.quads.mesh.visible,s.effects.light.quads.mesh.visible]
  }),[0,false,false,false,false])
  writeFileSync(output+'/report.json',JSON.stringify({backend,report,errors},null,2))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
