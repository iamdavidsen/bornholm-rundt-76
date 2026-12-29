/** Freeze the real race at measured locations. Camera, materials, weather,
 * character of each grid and timing sequences all use the live game code. */
import {openBrowser} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const dst='artifacts/raceart/'+(process.env.OUT||'course')
mkdirSync(dst,{recursive:true})
const {browser,page,errors}=await openBrowser({width:+process.env.WIDTH||1600,height:+process.env.HEIGHT||900})
const scenarios=[
  ['entry','fyr','free',0,14],['grid','fyr','grid',-2.55,5.75],['signals','fyr','grid',-.77,14],
  ['go','fyr','grid',.28,5.75],['departure','fyr','grid',2.03,14],
  ['checkpoint','fyr','gate',0,14],['rear','fyr','rear',0,14],['finish','fyr','finish',0,15],
  ['flags','fyr','finish',0,19.5,'damp',3],['lights','rundt','grid',-1.6,23,'rain'],
  ['pack','rundt','grid',.45,14],['headline','rundt','finish',0,19.2,'damp'],
  ['streets','town','grid',1.22,21.75,'damp'],['harbour','harbour','grid',-1.4,19.2,'damp'],
  ['lap','harbour','lap',0,19.2,'damp'],['spray','town','finish',0,21.5,'rain'],
  ['gravel','forest','grid',-2.6,11.3],['summit','summit','finish',0,9,'fog'],
  ['wheat','harvest','gate',2,14],['sand','tide','finish',0,16],['bend','hammer','bend',0,15],
  ['duel','duel','grid',-2.51,14],['warning','town','braking',0,10],
  ['trap','arnager','challenge',0,12.5],['drift','paradis','challenge',0,23,'rain']
].filter(([name])=>!process.env.SHOTS||process.env.SHOTS.split(',').includes(name))
const out=[]
try{
  await page.routeWebSocket('**/*',()=>{})
  await page.goto('http://127.0.0.1:'+(process.env.PORT||5173)+'/?test&'+(process.env.FILM||''))
  await page.waitForFunction(()=>window.game?.screen==='home',null,{timeout:85000})
  await page.evaluate(async tier=>{
    const g=window.game
    g.pacer.draw=()=>false
    g.career.options.quality=tier
    g.career.options.resolution=1
    g.quality.apply();g.play()
    window.poses=await import('/src/race/line.ts')
    window.pace=await import('/src/race/pace.ts')
  },+process.env.TIER||4)
  // Replay can be following a car other than the player. Exercise all event
  // grids and finish lines independently of the car on the live start page.
  const survey=await page.evaluate(()=>{
    const g=window.game,d=g.drive
    let rows=0,controls=0,budget=0
    const infringements=[]
    for(const event of d.events){
      const {id,gates,line}=event
      const view={session:{event,elapsed:0},obstacles:d.obstacles}
      const seek=(car,next,elapsed)=>{
        g.course.update(view,0,true,{car,next,elapsed})
        if(g.course.group.getObjectByName('Brake guide')?.visible)throw Error('Replay shows the racing line')
        let visible=0
        g.course.group.traverseVisible(o=>{if(o.isMesh)visible++})
        budget=Math.max(visible,budget)
      }
      const portal=(name,p)=>{
        const node=g.course.group.getObjectByName(id+'/'+name)
        if(!node?.visible)throw Error('Missing race structure '+id+'/'+name)
        const data=node.getObjectByName('Rundt • temporary structures').geometry.getAttribute('position')
        const cx=Math.cos(p.heading),sx=Math.sin(p.heading)
        for(let i=0;i<data.count;i++){
          const x=data.getX(i)-p.x,z=data.getZ(i)-p.z
          if(!Number.isFinite(x+z+data.getY(i)))throw Error('Invalid vertex for '+id)
          if(Math.abs(x*sx-z*cx)>.62||Math.abs(x*cx+z*sx)>p.width*.5)continue
          if(data.getY(i)<d.island.height(p.x,p.z)+3.6){infringements.push(id+'/'+name);break}
        }
        return node
      }
      const start=window.poses.sample(line,3+(event.field-1)*3.94+(event.field<4?12.42:6.96))
      for(const [elapsed,red,green] of [[-2.7,2,0],[-1.85,4,0],[-.64,6,0],[.23,0,6]]){
        seek(start,0,elapsed)
        const rig=portal('launch/'+event.field,start)
        const color=rig.getObjectByName('Rundt • starting lights').geometry.getAttribute('color')
        let r=0,b=0
        for(let i=0;i<color.count;i+=16){r+=Number(color.getX(i)>1);b+=Number(color.getY(i)>1)}
        if(r!==red||b!==green)throw Error('Incorrect launch lamps for '+id)
      }
      for(let j=0;j<gates.length;j++){
        const gate=gates[j]
        seek(gate,j,gate.s/30)
        const arch=gate.finish||Math.abs(gate.s-gate.lap*event.lapLength)<.001
        portal((arch?'line/':'control/')+j,gate)
        controls++
      }
      rows++
    }
    return {rows,controls,budget,infringements}
  })
  console.log('Event layout',survey)
  assert.ok(survey.rows>=19&&survey.controls>300&&survey.budget<22)
  assert.deepEqual(survey.infringements,[])
  for(const [name,id,shot,at,hour,weather='clear',view=0] of scenarios){
    const row=await page.evaluate(async ({name,id,shot,at,hour,weather,view,samples})=>{
      const g=window.game,d=g.drive
      const {sample}=window.poses
      if(d.session)g.leave()
      const pose=(car,point,speed=0)=>car.reset(point.x,point.z,point.heading,g.island.ground,speed)
      const event=d.events.find(e=>e.id===id)
      if(event&&!g.career.data.visited.includes(id))g.career.data.visited.push(id)
      if(shot==='challenge'){
        const site=d.challenges.sites.find(s=>s.id===id)
        pose(d.car,sample(site.route.line,site.start-19))
        d.checkSurroundings(false)
      }else if(shot!=='free'){
        d.travel(event);g.event=event
        await g.begin()
        const r=d.session
        if(shot==='grid'){
          r.elapsed=at
          for(const row of r.entrants)row.car.brake=at<0?1:0
        }else{
          let s
          if(shot==='gate'||shot==='rear')s=event.gates[at].s+(shot==='rear'?14:-21)
          else if(shot==='lap')s=event.lapLength-21
          else if(shot==='bend'||shot==='braking'){
            const corner=new window.pace.PacePlan(event.line).bends.find((b,i,list)=>
              b.s>207&&b.s<event.length-45&&b.angle>1.04&&b.speed<20&&
              (!i||b.s-list[i-1].s>103)&&!event.gates.some(g=>Math.abs(g.s-b.s+100)<11||Math.abs(g.s-b.s+50)<11))
            s=(corner?.s??394)-(shot==='bend'?116:68)
          }else s=event.length-(view===3?14:19)
          pose(r.player.car,sample(event.line,s,.12),26)
          r.player.s=s;r.player.next=event.gates.findIndex(p=>p.s>s)
          r.elapsed=s/30.83
          for(const row of r.entrants)if(row!==r.player)row.finish=1
        }
      }
      g.controls.rear=shot==='rear'
      g.career.options.view=view
      Object.assign(g.clock.live,{hour,weather,cycle:0,phase:0,course:undefined})
      d.notice=null;d.playerChanged++;g.camera.reset()
      const originalUpdate=g.camera.drive
      g.camera.drive=function(...args){
        g.controls.rear=shot==='rear'
        originalUpdate.apply(this,args)
      }
      for(let i=0;i<samples;i++){g.render(1/60);await new Promise(requestAnimationFrame)}
      g.camera.drive=originalUpdate;g.controls.rear=false
      let tris=0,parts=0
      const measure=o=>{
        if(!o.isMesh)return
        const n=Math.min(o.geometry.drawRange?.count??Infinity,o.geometry.index?.count??o.geometry.getAttribute('position').count)
        parts++;tris+=n/3*(o.count??1)
      }
      g.course.group.traverseVisible(measure)
      for(const {root} of g.gates.signs)root.traverseVisible(measure)
      return {id,name,shot,backend:g.stage.backend,tris:Math.round(tris),parts}
    },{name,id,shot,at,hour,weather,view,samples:+process.env.SAMPLES||14})
    await page.screenshot({path:dst+'/'+name+'.png'})
    console.log(JSON.stringify(row))
    out.push(row)
    assert.ok(row.parts>0)
    assert.ok(row.parts<48&&row.tris<105000,'event dressing exceeded budget at '+name)
  }
  writeFileSync(dst+'/report.json',JSON.stringify({out,survey,errors},null,2))
  assert.deepEqual(errors,[])
}finally{await browser.close()}
