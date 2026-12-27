/** Render and sample the real minimap, without rendering a Three frame.
 * Run after starting npm run dev on port 5173. */
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {openBrowser} from './browser.mjs'

const {page,browser,errors}=await openBrowser({backend:process.env.BACKEND||'default'})
try{
  await page.goto('http://127.0.0.1:5173/credits.html')
  const {png,results,profile}=await page.evaluate(async()=>{
    const [{Atlas},{Island},{Network},{Drive},{Career},{Obstacles},{makeTowns},{airfield,prepareAirfield},{makeFlora}] = await Promise.all([
      import('/src/ui/atlas.ts'),import('/src/world/terrain.ts'),import('/src/world/network.ts'),
      import('/src/race/drive.ts'),import('/src/profile.ts'),import('/src/world/obstacles.ts'),
      import('/src/world/towns.ts'),import('/src/world/airfield.ts'),import('/src/world/flora.ts')
    ])
    const [island,network]=await Promise.all([Island.load(),Network.load()])
    const solid=new Obstacles()
    makeTowns(island,network,solid)
    prepareAirfield(island,solid,makeFlora(island,network,solid))
    const d=new Drive(island,network,solid,new Career())
    const atlas=new Atlas(d)
    const tile=document.createElement('canvas'),s=tile.width=tile.height=380
    const read=tile.getContext('2d',{willReadFrequently:true})
    const sheet=document.createElement('canvas')
    sheet.width=3*s;sheet.height=3*s
    const gfx=sheet.getContext('2d')
    gfx.fillStyle='#061521';gfx.fillRect(0,0,sheet.width,sheet.height)
    const town=network.towns.find(t=>t.name==='Gudhjem')
    const pin={name:'Meadow',x:2530,z:5550}
    const approach=network.nearest(pin.x,pin.z)
    const samples=[
      ['Fyr',d.car.x,d.car.z,d.car.heading,0],
      ['Vestermarie',2530,5550,130*Math.PI/180,0],
      ['Vestermarie 2',2740,5700,130*Math.PI/180,35],
      ['Boderne',4824,7348,130*Math.PI/180,25],
      ['Pedersker',5382,8464,100*Math.PI/180,30],
      ['Fields',1774,2918,3.8,43],
      ['Airfield',airfield.spawn.x,airfield.spawn.z,airfield.spawn.heading,0],
      ['Town',town.x,town.z,.26,25],
      ['Navigation',approach.x,approach.z,Math.PI,44]
    ]
    function place(x,z,h,v,reset=true){
      d.car.reset(x,z,h,island.ground,v)
      d.snap=network.nearest(x,z)
      d.atAirfield=airfield.contains(x,z)
      if(reset)d.playerChanged++
    }
    const results=samples.map(([name,x,z,h,v],index)=>{
      place(x,z,h,v)
      if(name==='Navigation')d.setDestination(pin)
      atlas.radar(tile,[])
      gfx.save()
      gfx.translate((index%3)*s,Math.floor(index/3)*s)
      gfx.beginPath();gfx.arc(s/2,s/2,s/2-5,0,Math.PI*2);gfx.clip()
      gfx.drawImage(tile,0,0);gfx.restore()
      // Check contrast and the projected nearest-road sample inside the dial.
      const pixels=read.getImageData(0,0,s,s).data
      let n=0,sum=0,squares=0,paint=0,route=0
      for(let y=0;y<s;y++)for(let x=0;x<s;x++){
        if((x-s/2)**2+(y-s/2)**2>(s/2-10)**2)continue
        if((x-s/2)**2+(y-s*.585)**2<32**2)continue
        const k=4*(x+y*s),green=pixels[k+1]
        if(pixels[k]>175&&green>155)paint++
        if(pixels[k]>240&&green>180&&green<208&&pixels[k+2]<76)route++
        n++;sum+=green;squares+=green**2
      }
      const k=s/2/atlas.radarRange,dx=d.snap.x-x,dz=d.snap.z-z
      const projected=Math.hypot((dx*Math.cos(h)+dz*Math.sin(h))*k,
        (dz*Math.cos(h)-dx*Math.sin(h))*k+s*.085)
      return {name,range:Math.round(atlas.radarRange),projected:Math.round(projected),
        contrast:+Math.sqrt(squares/n-(sum/n)**2).toFixed(2),paint,route}
    })
    d.guide=null
    const cached=[],rebuild=[],moving=document.createElement('canvas')
    moving.width=moving.height=s
    for(let i=0;i<1080;i++){
      if(i%12===0)await new Promise(requestAnimationFrame)
      const [,x,z,h,v]=samples[Math.floor(i/120)]
      const along=i%120
      place(x+Math.sin(h)*along,z-Math.cos(h)*along,h+along*.002,(v+along*.25)%58,!along)
      const t=performance.now(),previous=atlas.lastX
      atlas.radar(moving,[])
      const list=previous===atlas.lastX?cached:rebuild
      list.push(performance.now()-t)
    }
    const summary=arr=>{
      arr.sort((a,b)=>a-b)
      return {count:arr.length,median:arr[arr.length>>1],p95:arr[Math.floor(arr.length*.95)],max:arr.at(-1)}
    }
    return {results,profile:{cached:summary(cached),rebuild:summary(rebuild)},png:sheet.toDataURL()}
  })
  mkdirSync('artifacts',{recursive:true})
  writeFileSync('artifacts/radar.png',Buffer.from(png.split(',')[1],'base64'))
  console.table(results)
  console.log(profile)
  assert.equal(errors.length,0)
  for(const sample of results){
    if(sample.name!=='Airfield')assert.ok(sample.projected<180,sample.name+' nearest road is clipped')
    assert.ok(sample.contrast>8,sample.name+' is flat')
    assert.ok(sample.paint>400,sample.name+' lacks visible guidance')
    if(sample.name==='Navigation')assert.ok(sample.route>225,'off-road bearing should be visible')
  }
}finally{await browser.close()}
