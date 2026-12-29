/** Sunlit forest, sea haze, city shadow and storm regression.
 * No external services. Starts an isolated local Vite server, and closes it
 * after the camera pass. FILM=webgl checks fallback, ROADS=1 checks
 * asphalt in different weather, SWITCH=1 forces live quality changes.
 * Use FILM=noshafts for comparisons against the original light pass. */
import {createServer} from 'vite'
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const env=process.env,output='artifacts/'+(env.OUT||'shafts')
mkdirSync(output,{recursive:true})
const port=+(env.PORT||5188)
const server=await createServer({server:{watch:null,port,host:'127.0.0.1',strictPort:true},cacheDir:'node_modules/.vite-rays'})
await server.listen()
const {browser,page,errors}=await openBrowser({width:+env.WIDTH||1536,height:+env.HEIGHT||864})
try{
  await page.routeWebSocket('**/*',()=>{})
  const response=await page.goto('http://127.0.0.1:'+port+'/tests/look.html?'+(env.FILM||''))
  assert.ok(response.ok())
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:48000})
  const backend=await page.evaluate(tier=>{
    const {stage}=window.preview
    stage.film.configure(tier)
    return stage.backend
  },+(env.TIER??4))
  console.log(backend)
  assert.equal(backend,new URLSearchParams(env.FILM).has('webgl')?'WebGL 2':'WebGPU')
  const views=[
    ['canopy','forest',840,7.5],['gold','forest',4900,6.1],['town','town',1015,6.1],
    ['birch','lakes',1645,6.1],['bridge','fyr',770,19.1],['coast','fyr',0,5.75],
    ['sea','tide',560,6.1],['village','hammer',1190,19.1],['avenue','town',45,14],
    ['dark','town',2415,0],['damp','valley',1540,6.1,'damp'],['rain','lakes',450,6.1,'rain']
  ]
  const roads=[
    ['shore','fyr',0,5.75,'damp'],['midnight','fyr',0,0,'rain'],
    ['glare','forest',4900,6.1],['town','town',45,14],['lines','fyr',67,14],
    ['pools','harbour',120,19.35,'damp'],['squall','harbour',120,19.35,'squall'],
    ['close','fyr',150,19,'damp',-.87,1.04,5.6,41,-.24,.088],
    ['sheet','fyr',150,19,'squall',-.87,1.04,5.6,41,-.24,.088],
    ['market','harbour',150,21.5,'rain',.33,1.4,6.6,50,0,.118],
    ['lanes','town',2120,21.5,'damp'],['townstorm','town',2120,21.5,'squall'],
    ['dry','fyr',770,19.1],['dry2','town',1015,6.1],['turn','forest',840,7.5],
    ['sodden','forest',4900,6.1,'damp'],['shower','forest',4900,6.1,'squall']
  ]
  const scenes=env.ROADS?roads:env.SWEEP?Array.from({length:18},(_,i)=>
    ['stand'+(100+i),env.SWEEP,+env.START+i*(+env.STEP||30),+env.HOUR||6.1]):views
  for(const [name,event,s,hour,weather='clear',...lens] of scenes.slice(0,Number(env.COUNT)||scenes.length)){
    const row=await page.evaluate(async({event,s,hour,weather,lens,count})=>{
      const {stage,draw,setConditions}=window.preview
      const {patterns,darkAt}=await import('/src/world/conditions.ts')
      for(let i=0;i<count;i++){
        setConditions({...patterns[weather],time:20+i/60,hour,night:darkAt(hour)})
        draw(event,s,...lens)
        if(i<count-1)await new Promise(requestAnimationFrame)
      }
      return {img:stage.renderer.domElement.toDataURL('image/png').split(',')[1]}
    },{event,s,hour,weather,lens,count:+env.FRAMES||14})
    writeFileSync(output+'/'+name+'.png',Buffer.from(row.img,'base64'))
    console.log(name)
    if(errors.length)break
  }
  if(+env.BENCH)console.log(await page.evaluate(async n=>await window.preview.bench(n,'forest',736,.43),+env.BENCH))
  if(+env.DRIVE)console.log(await page.evaluate(async n=>{
    const {draw,setConditions}=window.preview
    const {patterns,darkAt}=await import('/src/world/conditions.ts')
    const rows=[]
    for(const [event,start,hour,weather] of [
      ['town',985,6.1,'clear'],['harbour',61,21.5,'squall'],['forest',4770,6.1,'damp']
    ]){
      const samples=[]
      let last=0
      for(let i=-36;i<n;i++){
        setConditions({...patterns[weather],time:40+i/60,hour,night:darkAt(hour)})
        draw(event,start+i*.685,0,2.4,6.9,54,0,.135,.43)
        const time=await new Promise(requestAnimationFrame)
        if(i>=0)samples.push(time-last)
        last=time
      }
      samples.sort((a,b)=>a-b)
      rows.push({event,weather,frames:n,fps:1000*n/samples.reduce((a,b)=>a+b),
        p50:samples[n>>1],p95:samples[Math.floor(.95*n)],dropped:samples.filter(x=>x>20).length})
    }
    return rows
  },+env.DRIVE))
  if(env.SWITCH)console.log(await page.evaluate(async()=>{
    const {stage,draw}=window.preview
    const timings=[]
    for(const tier of [1,3,2,0,4]){
      stage.film.configure(tier)
      stage.film.setResolution(tier===3?.67:1)
      let draws
      for(let i=0;i<8;i++){
        draws=draw('forest',4560+i)[0]
        await new Promise(requestAnimationFrame)
      }
      if(draws<1)throw Error('No geometry after a quality change')
      timings.push([tier,stage.film.scale,draws])
    }
    return timings
  }))
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  await server.close()
}
