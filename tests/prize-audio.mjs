/** Run node tests/prize-audio.mjs from game/. All audio is rendered offline. */
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server=await createServer({configFile:false,logLevel:'error',optimizeDeps:{noDiscovery:true},
  server:{hmr:false,watch:null,host:'127.0.0.1',port:0}})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:'chromium',headless:true,
    args:['--disable-gpu','--mute-audio','--disable-background-networking']})
  const page=await browser.newPage()
  const url=server.resolvedUrls.local[0]+'finish'
  await page.route(url,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><base href="/">' }))
  await page.goto(url)
  const results=await page.evaluate(async()=>{
    const {Stage,playCue,loadFiles,decode}=await import('/src/audio/voices.ts')
    const banks=await decode(new OfflineAudioContext(2,128,48000),await loadFiles())
    const render=async(cue,hz,level=.84,missing=false)=>{
      // The master compressor has already settled by the time a race ends.
      const at=.5, ctx=new OfflineAudioContext(2,hz*(at+.75),hz)
      // The results screen pauses the driving field but keeps interface sound.
      const stage=new Stage(ctx,level,true)
      playCue(stage.ui,missing?undefined:banks,cue,at)
      const pcm=await ctx.startRendering()
      const x=pcm.getChannelData(0), y=pcm.getChannelData(1)
      function rms(a,b){
        let energy=0
        for(let i=Math.round((at+a)*hz);i<Math.round((at+b)*hz);i++)energy+=x[i]*x[i]+y[i]*y[i]
        return Math.sqrt(energy/(2*hz*(b-a)))
      }
      let peak=0
      for(let i=0;i<x.length;i++)peak=Math.max(peak,Math.abs(x[i]),Math.abs(y[i]))
      return {peak,attack:rms(0,.04),release:rms(.21,.25),ring:rms(.31,.41),
        tail:rms(.60,.74),level:rms(0,.60)}
    }
    const rows=[]
    for(const hz of [32000,44100,48000,96000]){
      for(const cue of ['finish','victory','record']){
        const row={cue,hz,...await render(cue,hz)}
        if(hz===48000){
          row.muted=(await render(cue,hz,0)).peak
          row.half=(await render(cue,hz,.42)).level
          row.fallback=(await render(cue,hz,.84,true)).peak
        }
        rows.push(row)
      }
    }
    return rows
  })
  console.table(results)
  for(const row of results){
    const name=row.cue+' at '+row.hz
    assert.ok(row.peak>.05&&row.peak<.60&&row.tail<.00001,name)
    if(row.cue==='record')assert.ok(row.ring<.00001&&row.peak<.20,name)
    else assert.ok(row.attack>.025&&row.release>.005,name)
    if(row.cue==='victory')assert.ok(row.ring>.003,name)
    if(row.cue==='finish')assert.ok(row.ring<.0002,name)
    if(row.hz===48000){
      assert.equal(row.muted,0,name)
      assert.ok(Math.abs(row.half/row.level-.5)<.001,name)
      assert.ok(row.fallback>.05&&row.fallback<.60,name)
    }
  }
} finally {
  await browser?.close()
  await server.close()
}
