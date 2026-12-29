/** Measure the same views using the original batches, conservative visibility
 * alone, and visibility with the saved detail budget spent along the view. */
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const dst='artifacts/'+(process.env.OUT||'season/visible')
mkdirSync(dst,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+process.env.WIDTH||1440,height:+process.env.HEIGHT||810})
const views=[
  ['deep','forest',1405,0,14],['rear','forest',1405,Math.PI,19.1],
  ['sunrise','forest',1000,.37,5.75],['cross','fyr',720,0,17],
  ['avenue','town',45,0,14],['alley','town',163,.35,18],
  ['pier','fyr',155,-.15,5.8],['district','harbour',109,0,13],
  ['hill','summit',760,0,8],['ridge','hammer',1240,0,18.86],
  ['ravine','valley',1000,-.4,14],['vang','vang',686,Math.PI,12],
  ['beach','tide',550,0,13],['tower','mill',397,.1,18],
  ['woods','lakes',450,.1,16],['north','hammer',2480,.17,14]
]
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:5173/tests/look.html?'+(process.env.FILM||''))
  await page.waitForFunction(()=>window.preview!=null,null,{timeout:85000})
  const backend=await page.evaluate(async tier=>{
    const {stage}=window.preview
    stage.film.configure(tier)
    // Freeze changing shader noise, waving flags, tree dithering and the ocean.
    const real=stage.render
    stage.render=()=>real(40,stage.film.distance,0)
    return stage.backend
  },+process.env.TIER||4)
  console.log(backend)
  const data=[]
  for(const [name,...args] of views){
    const row=await page.evaluate(async({args,frames,capture})=>{
      const {stage,draw,setConditions}=window.preview
      const {patterns,darkAt}=await import('/src/world/conditions.ts')
      const [e,s,yaw,hour]=args
      setConditions({...patterns.clear,time:40,hour,night:darkAt(hour)})
      const v=stage.visibility
      function count(group){
        let models=0,tri=0
        for(const m of group.children)if(m.visible&&m.isInstancedMesh){
          tri+=m.count*(m.geometry.index?.count??m.geometry.getAttribute('position').count)/3
          models+=m.count
        }
        return [models,Math.round(tri)]
      }
      const result={}
      for(const mode of ['old','new','focus']){
        v.enabled=mode!=='old';v.focus=mode==='focus'
        const samples=[]
        let totals
        for(let i=0;i<frames;i++){
          const start=performance.now()
          totals=draw(e,s,yaw)
          if(i>=3)samples.push(performance.now()-start)
          if(i<frames-1)await new Promise(requestAnimationFrame)
        }
        const img=capture?stage.renderer.domElement.toDataURL('image/png').split(',')[1]:''
        const forest=count(stage.grove.group),buildings=count(stage.architecture.group)
        samples.sort((a,b)=>a-b)
        result[mode]={totals,cpu:samples[Math.floor(samples.length/2)],img,forest,buildings,columns:v.horizon.columns,
          n:v.tests,hidden:v.blocked,clipped:v.outside,casters:v.shadows}
      }
      return result
    },{args,frames:+process.env.SAMPLES||8,capture:process.env.IMAGES!=='0'})
    for(const [mode,frame] of Object.entries(row)){
      if(frame.img)writeFileSync(dst+'/'+name+'-'+mode+'.png',Buffer.from(frame.img,'base64'))
      delete frame.img
    }
    const ratio=(old,next)=>Math.round(100*(1-next/Math.max(1,old)))+'%'
    const a=row.old,b=row.new,c=row.focus
    console.log(name,'tri',a.totals[1],b.totals[1],c.totals[1],ratio(a.totals[1],c.totals[1]),
      'veg',ratio(a.forest[1],c.forest[1]),'buildings',ratio(a.buildings[1],c.buildings[1]),
      'occluded',c.hidden+'/'+c.n,'casters',c.casters,'CPU',a.cpu.toFixed(2),c.cpu.toFixed(2))
    data.push({name,...row})
    writeFileSync(dst+'/views.json',JSON.stringify(data,null,2))
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
