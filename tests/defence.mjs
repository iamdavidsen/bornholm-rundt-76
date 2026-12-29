/** Inspect the live Third Light ground layer in the production renderer.
 * Isolated fixtures supply overhead targets, never projectiles or screen FX. */
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const dst='artifacts/raceart/'+(process.env.OUT||'patrol')
mkdirSync(dst,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+process.env.WIDTH||1600,height:+process.env.HEIGHT||900})
const scenarios=[
  ['entry',0,14],['approach',1.65,14],['formation',.7,14],
  ['evening',2.2,19.5,'damp'],['rain',3.3,22.5,'rain'],['truck',5,9],
  ['tread',6.5,17],['orbital',7,13.5],['field',4,14],['fieldNear',3,17],['fieldNight',9,23,'rain']
].filter(([name])=>!process.env.SHOTS||process.env.SHOTS.split(',').includes(name))
const out=[]
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:'+(process.env.PORT||5173)+'/?test&'+(process.env.FILM||''))
  await page.waitForFunction(()=>window.game?.screen==='home',null,{timeout:85000})
  const meta=await page.evaluate(async ()=>{
    const g=window.game
    g.pacer.draw=()=>false
    g.career.options.air=0
    g.career.options.quality=4;g.career.options.resolution=1
    g.quality.apply();g.play()
    const {Defence}=await import('/src/render/defence.ts')
    const {poseOn,patrolDistance}=await import('/src/world/defence.ts')
    window.route={poseOn,patrolDistance}
    const started=performance.now()
    const ground=window.ground=await Defence.create(g.drive)
    const duration=performance.now()-started
    g.stage.scene.add(ground.group)
    const c=g.drive.car
    window.base={x:c.x,z:c.z,heading:c.heading}
    window.shots=[]
    window.onShot=(kind,origin,target)=>window.shots.push({kind,x:origin.x,y:origin.y,z:origin.z,target})
    const targets=window.targets=[]
    for(let i=0;i<3;i++)targets.push(Object.freeze({x:c.x+150+i*211,y:129+i*35,z:c.z-260+i*18,vx:42,vy:1,vz:6}))
    for(let i=0;i<=300;i++)ground.update(i/30,c,targets,window.onShot)
    if(window.shots.some(s=>!targets.includes(s.target)))throw Error('Target identity was lost')
    const base=ground.units.get(0)
    const orbit=[]
    let tick=301
    for(const metres of [400,469,471,515,600,680,755,910,471,20]){
      ground.update(tick++/30,{x:c.x+metres,y:c.y+5,z:c.z},targets,window.onShot)
      if(base!==ground.units.get(0))throw Error('A camera orbit replaced an existing chassis')
      orbit.push([metres,base.fired,!!base.root.parent&&base.root.visible])
    }
    if(orbit[2][2]!==true||orbit[4][2]!==true||orbit[7][2]!==false||orbit.at(-1)[2]!==true)
      throw Error('Distance fade and retention band failed')
    if(orbit.some((row,j)=>j>0&&row[1]<orbit[j-1][1]))throw Error('An orbit reset firing cadence')
    return {duration:Math.round(duration),backend:g.stage.backend,rows:ground.patrols.length,base:window.base,
      shots:window.shots.map(p=>p.kind),orbit,kinds:ground.group.children.filter(o=>o.visible&&o.isGroup).map(o=>o.name)}
  })
  console.log(meta)
  assert.ok(meta.rows>30)
  assert.ok(meta.kinds.length>=3)
  for(const kind of ['tank','aaa','sam'])assert.ok(meta.shots.includes(kind),'No shot from '+kind)
  for(const [name,at,hour,weather='clear'] of scenarios){
    const row=await page.evaluate(async ({name,at,hour,weather,samples})=>{
      const g=window.game,d=g.drive,ground=window.ground,base=window.base
      const {poseOn,patrolDistance}=window.route
      const a=Math.sin(base.heading),b=Math.cos(base.heading)
      const field=name.startsWith('field')
      const row=field?ground.patrols.find(p=>p.path[4]&&p.units.length===3):ground.patrols[0]
      const offset=field?(-row.phase*row.span+20)/row.speed:0
      const location=poseOn(row.path,patrolDistance(row,0,at+offset))
      const road=d.net.nearest(location.x,location.z)
      const lead=name==='approach'?16:0
      const anchor=field?road:{x:base.x+a*lead,z:base.z-b*lead,heading:base.heading}
      d.car.reset(anchor.x,anchor.z,anchor.heading,g.island.ground)
      d.checkSurroundings(false)
      g.career.options.view=0
      Object.assign(g.clock.live,{hour,weather,cycle:0,phase:0,course:undefined})
      d.notice=null;d.playerChanged++;g.camera.reset()
      const originalUpdate=g.camera.drive
      const local=(u,s,y)=>{
        const x=base.x+b*u+a*s,z=base.z+a*u-b*s
        return [x,d.island.height(x,z)+y,z]
      }
      const camera=g.stage.camera
      let place,aim
      if(name==='formation'||name==='evening'||name==='rain'){
        place=local(1,24,2.4);aim=local(10.3,44,1.97)
      }else if(name==='truck'){
        place=local(18,43,1.66);aim=local(32,51,2.7)
      }else if(name==='tread'){
        place=local(4.5,46,.93);aim=[location.x,d.island.height(location.x,location.z)+1.55,location.z]
      }else if(name==='orbital'){
        place=local(-3,5,39);aim=local(16,35,0)
      }else if(field){
        const {x,z,heading:h}=location
        const near=name==='fieldNear',side=near?6.7:10,ahead=near?7:-13,offset=near?0:7
        place=[x+Math.sin(h)*ahead+Math.cos(h)*side,d.island.height(x,z)+(near?1.39:3.5),z-Math.cos(h)*ahead+Math.sin(h)*side]
        aim=[x+Math.sin(h)*offset,d.island.height(x,z)+2,z-Math.cos(h)*offset]
      }
      if(place){
        g.hud.root?.classList?.add('hidden')
        g.camera.drive=()=>{camera.position.set(...place);camera.lookAt(...aim);camera.fov=52;camera.updateProjectionMatrix();camera.updateMatrixWorld()}
      }
      const targets=window.targets
      targets[0]={x:anchor.x-96,y:126,z:anchor.z-211}
      targets[1]={x:anchor.x+296,y:114,z:anchor.z-350}
      const original=g.stage.render
      let i=0
      g.stage.render=(...args)=>{
        const s=at+offset+Math.min(0,i++-samples+8)/60
        ground.update(s,camera.position,targets,window.onShot,g.stage.wake)
        original(...args)
      }
      const start=at+offset
      g.render(1/60)
      for(let k=0;k<60;k++)ground.update(start-2+k/35,camera.position,targets,window.onShot,g.stage.wake)
      for(let j=0;j<samples;j++){g.render(1/60);await new Promise(requestAnimationFrame)}
      g.stage.render=original;g.camera.drive=originalUpdate
      let tris=0,parts=0
      ground.group.traverseVisible(o=>{
        if(!o.isMesh)return
        const n=Math.min(o.geometry.drawRange?.count??Infinity,o.geometry.index?.count??o.geometry.getAttribute('position').count)
        parts++;tris+=n/3*(o.count??1)
      })
      return {name,backend:g.stage.backend,tris:Math.round(tris),parts,
        visible:ground.group.children.filter(o=>o.visible).map(o=>o.name)}
    },{name,at,hour,weather,samples:+process.env.SAMPLES||16})
    await page.screenshot({path:dst+'/'+name+'.png'})
    console.log(JSON.stringify(row));out.push(row)
    assert.ok(row.parts>0&&row.tris>0&&row.parts<56&&row.tris<360000,'budget at '+name)
  }
  writeFileSync(dst+'/report.json',JSON.stringify({out,meta,errors},null,2))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
