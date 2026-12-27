import {strict as assert} from 'node:assert'
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'

/** Run npm run dev first. --streets adds live rendering along three routes.
 * Pass --require-gpu for a regression run that must include WebGPU. */
const backend=process.env.BACKEND||'vulkan'
const requireGPU=process.argv.includes('--require-gpu')
mkdirSync('artifacts',{recursive:true})
if(!process.argv.includes('--only-streets')){
  const {page,browser,errors}=await openBrowser({width:512,height:288,backend})
  try{
    await page.goto('http://127.0.0.1:5173/credits.html')
    for(const webgl of [true,false]){
      const {gpu,results,levels}=await page.evaluate(async gl=>(await import('/tests/buildings.ts')).inspectBuildings(gl),webgl)
      console.log(gpu?'WebGPU':'WebGL 2',JSON.stringify(results.map(r=>r.frames.slice(2,5))))
      if(webgl||requireGPU)assert.equal(gpu,!webgl)
      assert.deepEqual(levels.map(v=>v.visible),[3,4,4,3],'a house blinked inside the fog range')
      assert.deepEqual(levels.map(v=>v.casters),[1,1,1,1],'far shadow draw was not bounded')
      for(const trial of results){
        const samples=trial.frames.slice(2)
        assert.ok(new Set(samples.map(f=>f.count)).size>1,'camera failed to change compact draw list')
        assert.ok(samples.every(f=>f.visible>8000),'missing houses')
        assert.ok(samples.every(f=>f.changed<20),'houses changed with fixed camera')
        assert.ok(samples.every(f=>f.moving<20),'houses received spurious motion vectors')
      }
    }
    assert.equal(errors.length,0)
  }finally{await browser.close()}
}

/** Actual scene paths. Capture one-frame flashes in large blocks, plus
 * immediate disappear/reappear transitions of static houses at road level. */
if(process.argv.includes('--streets')||process.argv.includes('--only-streets'))for(const gl of [true,false]){
  const {page,browser,errors}=await openBrowser({width:960,height:540,backend})
  try{
    await page.goto('http://127.0.0.1:5173/tests/look.html?'+(gl?'webgl':''))
    await page.waitForFunction(()=>window.preview!=null,null,{timeout:45000})
    const run=await page.evaluate(async gl=>{
      const {stage,draw}=window.preview
      stage.film.configure(gl?2:4)
      const cv=document.createElement('canvas'),source=stage.renderer.domElement
      cv.width=160;cv.height=90
      const ctx=cv.getContext('2d',{willReadFrequently:true})
      const rows=[]
      for(const [name,start] of [['town',45],['fyr',155],['harbour',109]]){
        let maxFlash=0,worst=0,lost=0,prior,prev,a,b,switches=0,edge=0
        const camera=stage.camera.clone()
        for(let i=0;i<126;i++){
          const s=start+i*.68
          draw(name,s,0,2.54,6.69,57,0,.135,.58)
          ctx.drawImage(source,0,0,160,90)
          const data=ctx.getImageData(0,0,160,90).data
          if(name==='harbour'&&i>=78&&i<=80){
            const copy=document.createElement('canvas')
            copy.width=source.width;copy.height=source.height
            copy.getContext('2d').drawImage(source,0,0)
            ;(window.savedFrames??=[]).push(copy.toDataURL('image/jpeg',.92))
          }
          const current=new Map()
          for(const mesh of stage.architecture.group.children){
            if(!/^(house|inn|bakery|farm|smokehouse)/.test(mesh.name))continue
            const m=mesh.instanceMatrix.array
            for(let k=0;k<mesh.count*16;k+=16)current.set(m[k+12]+'|'+m[k+14],mesh.name)
          }
          if(i>10){
            let flash=0
            for(let j=0;j<data.length;j+=4){
              const d0=prev[j+1]-prior[j+1],d1=prev[j+1]-data[j+1]
              if((d0>64&&d1>64)||(d0< -64&&d1< -64))flash++
            }
            if(flash>maxFlash){maxFlash=flash;worst=s}
            for(const [key,n] of current){
              if(a.has(key)&&!b.has(key)){
                const [x,z]=key.split('|').map(Number)
                const p=camera.position.clone().set(x,window.preview.island.height(x,z)+3,z)
                const d=p.distanceTo(camera.position)
                p.project(camera)
                if(Math.abs(p.x)<1.02&&Math.abs(p.y)<1.02&&p.z>=0&&p.z<=1){
                  console.log('lost',name,s,key,n,d,p.x,p.y)
                  lost++
                }else edge++
              }
              if(b.has(key)&&b.get(key)!==n)switches++
            }
          }
          prior=prev;prev=data;a=b;b=current;camera.copy(stage.camera)
          await new Promise(requestAnimationFrame)
        }
        rows.push({name,maxFlash,worst,lost,edge,switches})
      }
      return {backend:stage.backend,rows}
    },gl)
    console.log(run)
    if(gl||requireGPU)assert.equal(run.backend,gl?'WebGL 2':'WebGPU')
    const images=await page.evaluate(()=>window.savedFrames)
    for(let i=0;i<images.length;i++)writeFileSync('artifacts/building-harbour-'+(gl?'webgl':'gpu')+i+'.jpg',Buffer.from(images[i].split(',')[1],'base64'))
    assert.equal(errors.length,0)
    assert.ok(run.rows.every(row=>!row.lost),'a visible street façade blinked')
    await page.screenshot({path:'artifacts/building-road-'+(gl?'webgl':'gpu')+'.png'})
  }finally{await browser.close()}
}
