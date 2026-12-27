/**
 * Browser road test. Run from game/ with an active Vite dev server.
 * node tests/judge.mjs <scenario> [event] [body] [difficulty] [maxKmh] [distance] [pad|keys] [label] [--video]
 * Scenarios: first, power, rush, balance, rig, corner, trim, checkpoint, pad, assist, race.
 * Playwright sends keyboard events. The pad is an emulated standard Gamepad API
 * device. The harness never overrides game inputs, writes poses or advances time.
 * Scenarios other than 'first' unlock cars and travel in a fresh test profile.
 */
import {openBrowser, gpuInfo} from './browser.mjs'
import {mkdirSync, writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
const [mode='first', event='fyr', body='gt', difficulty='0', limit='117', length='0', device='keys'] = process.argv.slice(2)
const video=process.argv.includes('--video')
const label=process.argv[9]?.startsWith('--')?'':process.argv[9]
const prefix='artifacts/judge-'+(mode==='race' ? [event,body,difficulty,limit,device].join('-') : mode)+(label?'-'+label:'')
mkdirSync('artifacts',{recursive:true})
const {browser,page,errors}=await openBrowser({width:1920,height:1080,backend:'vulkan'})
const press=key=>page.keyboard.press(key), down=key=>page.keyboard.down(key), up=key=>page.keyboard.up(key)
const wait=t=>page.waitForTimeout(t)
const screen=name=>page.waitForFunction(s=>window.game?.screen===s,name,{timeout:17000})
const act=action=>page.locator('[data-action="'+action+'"]:visible').first().click({timeout:5000})
const snap=async label=>{await page.screenshot({path:prefix+'-'+label+'.png',timeout:8500})}
const mark=label=>page.evaluate(x=>window.judge.mark(x),label)
let filming=false
async function film(){
  if(!video||filming)return
  await page.screencast.start({path:prefix+'.webm',size:{width:1280,height:720},fps:30,quality:84})
  filming=true
  await mark('film-start')
}
const state=()=>page.evaluate(()=>window.judge.read())
const sample=async label=>{
  const now=await state()
  console.log(label,now.screen,now.body,now.surface,Math.round(now.kmh)+'km/h',now.gear,'gear',Math.round(now.s??0)+'m',now.road,now.text,now.quality)
  return now
}
const round=(_,v)=>typeof v==='number'?+v.toFixed(5):v
const log={mode,event,body,difficulty,limit,length,device,video}
const stats=(times)=>{
  const sorted=[...times].sort((a,b)=>a-b)
  return {n:times.length,mean:times.reduce((a,b)=>a+b,0)/times.length,
    p50:sorted[Math.floor(times.length*.5)],p95:sorted[Math.floor(times.length*.95)],max:sorted.at(-1)}
}
const save=async()=>{
  const data=await page.evaluate(()=>window.judge?.data)
  if(!data)return
  const frames=data.frames.filter(f=>f.play)
  const timing=stats(frames.map(f=>f.dt))
  const qualities=[...new Set(frames.map(f=>f.quality))]
  const performance={fps:1000/timing.mean,timing,qualities,over34ms:frames.filter(f=>f.dt>34).length}
  console.log('Timing',performance)
  writeFileSync(prefix+'.json',JSON.stringify({...log,errors,performance,...data},round))
}
const hook=async()=>{
  await page.evaluate(async filming=>{
    const g=window.game,d=g.drive
    const {sample,project}=await import('/src/race/line.ts')
    const data={frames:[],marks:[],inputs:[]}
    const {handlingModes}=await import('/src/profile.ts')
    let command={}
    const tick=d.tick.bind(d)
    d.tick=input=>{
      command={...input}
      return tick(input)
    }
    const clock=()=>performance.now()
    const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
    const deg=180/Math.PI
    const hud=id=>document.getElementById(id)?.textContent
    const read=()=>{
      const c=d.car,r=d.session,cam=g.camera
      const location=g.stage.camera.position
      const m=g.stage.camera.matrixWorld.elements
      const rig=g.fleet.hero
      if(filming)rig.root.updateMatrixWorld(true)
      const physical=filming && g.fleet.cars.length ? {
        opticalPitch:Math.asin(-m[9])*deg,opticalRoll:Math.asin(m[1])*deg,
        opticalYaw:Math.atan2(-m[8],m[10])*deg,
        wheels:g.fleet.cars[0].wheels.map((w,i)=>{
          const wheel=rig.wheels[i].steer
          const world=wheel.matrixWorld.elements
          const pivot=rig.body.worldToLocal(wheel.getWorldPosition(wheel.position.clone()))
          const mount=rig.spec.wheels[i],radius=rig.spec.radius
          const x=world[12]-radius*world[4], y=world[13]-radius*world[5], z=world[14]-radius*world[6]
          return {load:w.load,hit:w.grounded,angle:w.steer*deg,spin:w.spin,
            suspension:w.offset,ratio:w.ratio,tyreAngle:w.angle*deg,driveNm:w.driveTorque,brakeNm:w.brakeTorque,
            air:w.y-g.island.height(w.x,w.z),viewGap:y-g.island.height(x,z),
            mountError:Math.hypot(pivot.x-mount[0],pivot.z-mount[2])}
        })
      } : {}
      return {t:clock(),screen:g.screen,body:c.body,x:c.x,z:c.z,y:c.y,surface:c.surface,kmh:c.speed*3.6,
        ...physical,
        pitch:c.pitch*deg,roll:c.roll*deg,travel:Math.atan2(c.vx,-c.vz)*deg,
        command,handling:g.career.options.handling,mode:handlingModes[g.career.options.handling].name,
        trim:c.cornering,boom:Math.hypot(location.x-c.x,location.z-c.z),
        elevation:location.y-c.y,camPitch:g.stage.camera.rotation.x*deg,camRoll:g.stage.camera.rotation.z*deg,
        forward:c.forwardSpeed*3.6,heading:c.heading*deg,slip:c.slip*deg,yaw:c.yawRate*deg,rack:c.steer*deg,
        gas:c.throttle,brake:c.brake,hand:c.handbrake,skid:c.skid,gear:c.gear,air:c.airTime,landing:c.landing,impact:c.impact,
        view:g.career.options.view,rear:g.controls.rear,cam:wrap(cam.heading-c.heading)*deg,fov:g.stage.camera.fov,
        road:d.snap.road.name,off:d.snap.distance,width:d.snap.road.width,grounded:c.grounded,near:d.nearby?.id,
        pad:g.controls.gamepad,quality:g.quality.label,notice:d.notice?.label,guide:d.guide?.target.name,
        text:hud('alert')||hud('instruction')||hud('checkpoint')||hud('countdown'),nav:document.getElementById('nav')?.hidden?'':hud('nav'),
        event:r?.event.id,s:r?.player.s,next:r?.player.next,time:r?.elapsed,rank:r?.position,missed:r?.missed,
        resets:r?.player.resets,warning:r?.wrongWay,lost:r?.offCourse,ghost:r?.player.hiddenFor,finish:r?.result,
        lateral:r?project(r.event.line,c.x,c.z,r.player.s).offset:undefined,
        field:r?.entrants.length,lead:r?.standings[0]?.s,gap:r?.checkpointDelta}
    }
    const mark=label=>data.marks.push({label,...read()})
    const original=g.quality.check.bind(g.quality)
    g.quality.check=(dt,play)=>{
      if(play)data.frames.push({dt:dt*1000,play,...read()})
      original(dt,play)
    }
    for(const k of ['keydown','keyup'])window.addEventListener(k,e=>{
      data.inputs.push({t:clock(),stamp:e.timeStamp,event:e.type,key:e.code,trusted:e.isTrusted,frame:data.frames.length})
    },true)
    window.judge={data,read,mark,sample,project,wrap}
  },video)
}
async function travel(id) {
  if((await state()).near===id)return
  await press('m');await screen('map')
  const steps=await page.evaluate(id=>{const g=window.game;return g.drive.events.findIndex(e=>e.id===id)-g.atlas.selected},id)
  for(let i=0;i<Math.abs(steps);i++)await press(steps<0?'ArrowLeft':'ArrowRight')
  await act('travel');await screen('play')
  await page.waitForFunction(id=>window.game.drive.nearby?.id===id,id)
  await wait(340)
}
async function choose(body){
  await press('g');await screen('garage')
  await act('model-'+body)
  await wait(425)
  await act('selectCar');await screen('play')
  await page.waitForFunction(id=>window.game.drive.car.body===id,body)
  await wait(430)
}
async function grid(id,dif=0){
  if((await state()).near!==id) await travel(id)
  await press('e');await screen('brief')
  await act('difficulty-'+dif)
  await press('Enter')
  await page.waitForFunction(()=>window.game?.screen==='play'&&window.game.drive.session)
  await mark('grid')
}
async function first(){
  await snap('home')
  await press('Enter');await screen('play')
  await wait(650)
  await sample('start')
  await snap('start')
  await mark('accelerate')
  await down('w')
  await wait(2610)
  await sample('speed')
  await down('a');await wait(100);await up('a')
  await mark('trim')
  await wait(1200)
  await up('w')
  await down('s');await mark('brake')
  await page.waitForFunction(()=>window.game.drive.car.forwardSpeed < -3,null,{timeout:6500})
  await sample('reverse');await mark('reverse')
  await snap('reverse')
  await down('d');await wait(300);await up('d')
  await wait(220);await up('s')
  await down('w');await wait(1500);await up('w')
  await mark('forward')
  await press('r');await wait(240);await mark('reset')
  for(const name of ['low','bonnet','cockpit','chase']){
    await press('c')
    await wait(220)
    await mark(name);await snap(name)
  }
  await down('Shift');await wait(140)
  await mark('rear');await snap('rear')
  await up('Shift');await wait(200);await mark('forward-camera')
  await press('m');await screen('map')
  await press('ArrowRight');await wait(250);await snap('map')
  await act('route');await screen('play');await wait(330)
  await sample('routed');await mark('routed');await snap('routed')
  await down('w');await wait(1700);await up('w')
  await press('Escape');await screen('pause')
  await mark('pause');await wait(340);await mark('still')
  await press('Escape');await screen('play')
  await wait(380);await mark('resume')
}
try{
  if(!['first','power','rush'].includes(mode))await page.addInitScript(()=>{
    const visited=['fyr','harbour','kirke','hammer','vang','coastal','town','express','forest','valley','strand','duel','mill','tide','harvest','lakes','rutsker','summit','rundt']
    localStorage.setItem('bornholm.rundt.76.v1',JSON.stringify({owned:['gt','rs','wedge','rally'],cash:3500,current:0,visited}))
  })
  if(mode==='pad'||device==='pad')await page.addInitScript(()=>{
    const ctrl={connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))}
    window.testPad={ctrl,button(i,v){ctrl.buttons[i]={pressed:v>.5,value:v}},stick(v){ctrl.axes[0]=v}}
    Object.defineProperty(navigator,'getGamepads',{value:()=>[ctrl,null,null,null]})
  })
  const load=Date.now()
  await page.goto('http://127.0.0.1:5173/?test')
  log.gpu=await gpuInfo(page)
  console.log('Adapter',log.gpu)
  await page.locator('#loading').waitFor({state:'hidden',timeout:65000})
  log.loadMs=Date.now()-load
  console.log('Ready in',log.loadMs,'ms')
  await hook()
  await mark('home')
  if(!['race','trim','rig','power','rush'].includes(mode))await film()
  if(mode==='first')await first()
  else{
    await press('Enter');await screen('play')
    if(['power','rush'].includes(mode))await starter()
    else if(mode==='balance')await balance()
    else if(mode==='rig')await rig()
    else if(mode==='assist')await assist()
    else if(mode==='corner')await corner()
    else if(mode==='trim')await trim()
    else if(mode==='checkpoint')await checkpoint()
    else if(mode==='pad')await pad()
    else if(mode==='race')await race()
    else throw Error('Unknown scenario')
  }
  assert.deepEqual(errors,[])
}catch(e){
  console.error(e)
  await snap('error').catch(()=>{})
  process.exitCode=1
}finally{
  if(filming) {
    await mark('film-end').catch(()=>{})
    await page.screencast.stop()
  }
  await save().catch(e=>console.error(e.message))
  await browser.close()
}

// Low camera, side view. Inspect wheel contact through acceleration and
// braking, then return to the chase camera and provoke a short handbrake turn.
async function rig(){
  if((await state()).body!==body)await choose(body)
  await travel(event)
  await press('c')
  await wait(260)
  await page.mouse.move(1140,635)
  await page.mouse.down()
  await page.mouse.move(826,635,{steps:14})
  await wait(180)
  await film()
  await wait(500)
  await mark('side-launch');await down('w')
  await page.waitForFunction(k=>game.drive.car.speed*3.6>=k,+limit,{timeout:8500})
  await up('w');await down('s');await mark('side-brake')
  await page.waitForFunction(()=>game.drive.car.forwardSpeed<.25,null,{timeout:6200})
  await up('s');await mark('side-stop')
  await wait(600);await page.mouse.up()
  await wait(850)
  await press('r');await wait(420)
  await mark('slide-launch');await down('w')
  await page.waitForFunction(()=>game.drive.car.speed*3.6>=68,null,{timeout:7000})
  await down('d');await wait(220);await up('w');await down('Space')
  await mark('slide-pull');await wait(315);await up('Space');await up('d')
  await mark('slide-release');await wait(1300)
  await mark('slide-settle');await sample('end')
  await wait(250)
}

async function balance(){
  for(const model of ['gt','rs','wedge','rally']){
    if((await state()).body!==model)await choose(model)
    for(const [road,goal] of [['kirke',100],['forest',70]]){
      const label=model+'-'+road
      await travel(road)
      const check=await state()
      assert.equal(check.body,model)
      assert.equal(check.near,road)
      await mark(label+'-start')
      await down('w')
      await page.waitForFunction(k=>window.game.drive.car.forwardSpeed*3.6>=k,goal,{timeout:9200})
      await up('w')
      await down('s')
      await mark(label+'-brake')
      await page.waitForFunction(()=>window.game.drive.car.forwardSpeed<.1,null,{timeout:6500})
      await up('s')
      await mark(label+'-stop')
      await sample(label)
      await wait(140)
    }
    await travel('kirke')
    await down('w')
    await page.waitForFunction(()=>window.game.drive.car.forwardSpeed*3.6>=71)
    await down('d')
    await wait(290)
    await up('w')
    await down('Space')
    await mark(model+'-slide')
    await wait(300)
    await up('Space')
    await up('d')
    await mark(model+'-lift')
    await wait(140)
    await snap(model+'-drift')
    await wait(720)
    await mark(model+'-catch')
    await sample(model+' after slide')
    await press('r');await wait(300)
    await mark(model+'-returned')
  }
}

async function checkpoint(){
  await grid('kirke')
  await down('w')
  await wait(1200)
  await snap('grid')
  await page.waitForFunction(()=>window.game.drive.session?.elapsed>.3)
  await mark('go')
  let completion=false,note=false,handled=false
  for(let n=0;n<200;n++) {
    const current=await state()
    if(current.next>0 && !current.resets)break
    if(!handled&&current.s>62){
      await down('a');await wait(100);await up('a')
      handled=true
    }
    if(!note&&current.missed) {
      note=true
      await mark('miss')
      await snap('miss')
    }
    if(current.resets>0){
      completion=true
      await up('w')
      await mark('auto-return')
      await sample('after automatic reset')
      break
    }
    await wait(100)
  }
  await up('w')
  log.gateMissed=note
  log.automaticRecovery=completion
  if(!completion) {
    await mark('before-manual')
    await press('r');await wait(100)
    await mark('manual-return')
  }
  await snap('return')
  await down('w')
  await wait(2200);await up('w')
  await sample('rejoin')
  await mark('rejoin')
  await press('r');await wait(130);await mark('manual')
  await wait(1500)
  await down('s');await wait(2400)
  await mark('wrong-reverse')
  await up('s')
  await snap('wrong-reverse')
  await press('r');await wait(150)
  await mark('return2')
  await press('Escape');await screen('pause')
  await act('leave');await screen('play')
  await mark('left')
}

async function pad(){
  const button=(i,v=1)=>page.evaluate(([k,x])=>testPad.button(k,x),[i,v])
  const tap=async i=>{await button(i);await wait(105);await button(i,0);await wait(100)}
  const stick=v=>page.evaluate(x=>testPad.stick(x),v)
  await travel('kirke')
  await button(7,.03);await stick(.09)
  await wait(300);await mark('pad-deadzone')
  await button(7,.55);await stick(0)
  await wait(1900);await mark('half-gas')
  await button(7)
  await wait(1300);await mark('full-gas')
  for(const [x,name] of [[.16,'light'],[-.32,'mid'],[.76,'strong']]){
    await stick(x);await wait(160);await mark(name)
  }
  await stick(0);await button(7,0);await button(6,.65)
  await wait(950);await mark('partial-brake')
  await button(6);await wait(2200);await mark('brake-reverse')
  await button(6,0)
  await tap(2);await mark('pad-reset')
  await tap(3);await mark('pad-view')
  await button(11);await wait(140);await mark('pad-rear')
  await button(11,0)
  await page.evaluate(()=>{testPad.ctrl.axes[2]=.75})
  await wait(350);await mark('pad-look')
  await page.evaluate(()=>{testPad.ctrl.axes[2]=0})
  await wait(640);await mark('pad-centred')
  await tap(8);await screen('map')
  await tap(1);await screen('play')
  await tap(9);await screen('pause')
  await tap(1);await screen('play')
  await travel('forest')
  await button(7);await wait(4100)
  await stick(-.75);await wait(260);await button(5)
  await wait(310);await button(5,0);await stick(0);await button(7,0)
  await mark('pad-slide');await snap('slide');await wait(800)
  await mark('pad-caught')
  await tap(2)
  await sample('pad finished')
}

async function corner(){
  // First Light opening left. Free roam uses the same road, with no race pack.
  await travel('kirke')
  for(const [kmh,s,technique] of [[145,105,'nominal'],[145,115,'held'],[145,95,'early'],[145,115,'lift'],[145,115,'brake'],[91,119,'cruise']]){
    if((await state()).near==='fyr')await travel('kirke')
    await travel('fyr')
    const at=async target=>page.waitForFunction(target=>{
      const c=game.drive.car,line=game.drive.events[0].line
      return judge.project(line,c.x,c.z,target,260).s>=target
    },target,{timeout:8500})
    await mark(technique+'-start')
    await down('w')
    await at(23)
    await down('a');await wait(technique==='nominal'?125:128);await up('a')
    if(kmh<100){await page.waitForFunction(k=>game.drive.car.speed*3.6>=k,kmh);await up('w')}
    await at(s)
    await mark(technique+'-steer')
    if(technique==='lift'||technique==='brake')await up('w')
    if(technique==='brake')await down('s')
    await down('a')
    if(technique==='brake'){
      await page.waitForFunction(()=>game.drive.car.speed*3.6<76,null,{timeout:5500})
      await up('s')
    }
    if(technique==='nominal'){
      await Promise.race([at(217),wait(4400)])
    }else await wait(technique==='brake'?1640:2800)
    await up('a');await up('w')
    await mark(technique+'-end')
    await sample(technique)
    await snap(technique)
    await press('r');await wait(300)
  }
}

/** A preview driver using only route geometry and the state visible to a racer.
 * It sends discrete steering/pedal commands through the game's public controls.
 * No writing cars, invoking the AI driver or replacing input with an override.
 */
async function race(){
  if((await state()).body!==body)await choose(body)
  await grid(event,+difficulty)
  await film()
  await page.evaluate(({cap,mode})=>{
    const {sample,wrap,project}=judge
    const race=game.drive.session
    const {line}=race.event
    let lane=project(line,race.player.car.x,race.player.car.z,race.player.s).offset
    const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
    const targets=judge.data.targets=[]
    judge.command=()=>{
      const c=race.player.car
      const {s}=race.player
      const speed=c.speed
      const me=project(line,c.x,c.z,s)
      const point=sample(line,s),loose=point.surface==='gravel'
      let target=cap/3.6
      // Check the available stopping distance and curvature from route tangents.
      for(let d=0;d<165;d+=5){
        const back=sample(line,s+d-8),front=sample(line,s+d+8)
        const curvature=Math.max(.0005,Math.abs(wrap(front.heading-back.heading))/16)
        const loosePoint=front.surface==='gravel'
        const lateral=(loosePoint?4.7:7.25)
        const apex2=Math.max(36,lateral/curvature)
        target=Math.min(target,Math.sqrt(apex2+2*(loosePoint?4.2:5.7)*Math.max(0,d-.34*speed)))
      }
      const room=Math.max(1.6,Math.min(3.35,point.width/2-1.6))
      const near=[]
      for(const row of race.entrants){
        if(row===race.player||row.finish||row.hiddenFor>0)continue
        const delta=row.s-s
        if(delta>36||delta<-6)continue
        const lateral=project(line,row.car.x,row.car.z,s).offset
        near.push({delta,lateral})
      }
      let wanted=0,score=Infinity
      // Pick one clear lane through the pack. The key driver cannot choose a
      // fractional steering angle, even while passing another car.
      if(near.length){
        for(const candidate of [0,room,-room,room*.48,-room*.48]){
          let price=.32*Math.abs(candidate)+.85*Math.abs(candidate-lane)
          for(const other of near){
            const dx=Math.abs(candidate-other.lateral)
            const overlap=Math.max(0,2.4-dx)
            const reach=other.delta>0?1-other.delta/36:1+other.delta/6
            price+=12*reach*overlap
            if(other.delta<7&&(candidate-other.lateral)*(me.offset-other.lateral)<0)price+=50
          }
          if(price<score){score=price;wanted=candidate}
        }
      }
      lane+=clamp(wanted-lane,-.48,.48)
      const look=Math.max(6.7,speed*(mode==='pad'?.76:.83))
      const p=sample(line,s+look,lane)
      const beyond=Math.max(0,s+look-p.s)
      const angle=wrap(Math.atan2(p.x+beyond*Math.sin(p.heading)-c.x,c.z-p.z+beyond*Math.cos(p.heading))-c.heading)
      const heading=angle-.095*c.yawRate-.26*c.slip
      const steerForce=2*Math.sin(clamp(heading,-1.55,1.55))*Math.max(9,speed)**2/look
      const steering=mode==='pad'?clamp(steerForce/(loose?8.7:10.4),-1,1):
        Math.abs(steerForce)<(loose?1.95:2.4)?0:Math.sign(steerForce)
      if(Math.abs(me.offset)>point.width*.5)target=Math.min(target,15)
      if(Math.abs(angle)>.94)target=Math.min(target,8)
      const dv=target-speed
      const gas=mode==='pad'?clamp(.17+dv*.65,0,1):Number(dv>0)
      const brake=mode==='pad'?clamp(-dv*.55,0,1):Number(dv<-1.6)
      const command={t:performance.now(),s,v:speed*3.6,gas,brake,steering,angle,dx:me.offset,lane,target:target*3.6,
        rank:race.position,off:race.offCourse,resets:race.player.resets,screen:game.screen,time:race.elapsed,next:race.player.next}
      targets.push(command)
      if(mode==='pad'){
        testPad.stick((Math.abs(steering)*.90+.10)*Math.sign(steering))
        testPad.button(7,gas*.96+.04)
        testPad.button(6,brake*.96+.04)
      }
      return command
    }
  },{cap:+limit,mode:device})
  let last=0,maxS=0,stuck=Date.now(),resetTime=0,gate=-1,previous=0
  const keys=new Set()
  async function pressControls(cmd){
    const changes=[]
    for(const [key,yes] of [['a',cmd.steering<0],['d',cmd.steering>0],['w',cmd.gas>0],['s',cmd.brake>0]]){
      if(yes===keys.has(key))continue
      if(yes){keys.add(key);changes.push(down(key))}
      else{keys.delete(key);changes.push(up(key))}
    }
    await Promise.all(changes)
  }
  if(device==='keys')await pressControls({gas:1,brake:0,steering:0})
  else await page.evaluate(()=>testPad.button(7,1))
  await page.waitForFunction(()=>window.game?.drive.session?.elapsed>-.25,null,{timeout:8500})
  await mark('launch')
  const start=Date.now()
  for(;;){
    const cmd=await page.evaluate(()=>judge.command())
    if(cmd.screen==='results')break
    if(cmd.screen!=='play')throw Error('Replay interrupted, '+cmd.screen)
    if(+length&&cmd.s>=+length)break
    if(cmd.s>maxS+2){maxS=cmd.s;stuck=Date.now()}
    if(Date.now()-stuck>5500&&Date.now()-resetTime>6000){
      await mark('reset-after-stall')
      await press('r');resetTime=Date.now();stuck=resetTime
    }
    if(device==='keys')await pressControls(cmd)
    if(cmd.next!==gate||cmd.s>last+450||cmd.resets!==previous){
      gate=cmd.next;last=cmd.s;previous=cmd.resets
      console.log('s',Math.round(cmd.s),'gate',cmd.next,'t',cmd.time.toFixed(1),Math.round(cmd.v)+' km/h','side',cmd.dx.toFixed(1),'rank',cmd.rank,'R',cmd.resets)
    }
    if(Date.now()-start>395000)throw Error('Timed out driving route')
    await wait(device==='keys'?86:38)
  }
  await mark('race-end')
  await pressControls({gas:0,brake:0,steering:0})
  await sample('end')
  await snap('end')
  if(!+length){
    const result=await state()
    assert.equal(result.screen,'results')
    assert.ok(result.finish?.time>0)
  }
}

async function trim(){
  if((await state()).body!==body)await choose(body)
  await travel('kirke')
  for(const [at,step] of [[95,135],[105,135],[115,135],[105,190]]){
    const tag=at+'-'+step
    if((await state()).near==='fyr')await travel('kirke')
    await travel('fyr')
    await film()
    await mark(tag+'-start')
    await down('w')
    const lineAt=target=>page.waitForFunction(target=>{
      const c=game.drive.car,line=game.drive.events[0].line
      return judge.project(line,c.x,c.z,target,260).s>=target
    },target,{timeout:8500})
    await lineAt(23)
    await down('a');await wait(125);await up('a')
    await lineAt(at)
    await down('a');await mark(tag+'-steer')
    // Keep throttle pinned through the bend. Commit to the turn for a second,
    // then allow human-scale release/correction presses as the apex approaches.
    await wait(920)
    let key='a'
    const t0=Date.now()
    while(Date.now()-t0<9200){
      const ctx=await page.evaluate(()=>{
        const c=game.drive.car,line=game.drive.events[0].line
        const here=judge.project(line,c.x,c.z,165,245)
        const look=Math.max(9,c.speed*.9)
        const point=judge.sample(line,here.s+look)
        const view=judge.wrap(Math.atan2(point.x-c.x,c.z-point.z)-c.heading)
        const error=view-.095*c.yawRate-.25*c.slip
        return {s:here.s,off:here.offset,error,speed:c.speed,impact:c.impact,heading:c.heading}
      })
      if(ctx.s>260||Math.abs(ctx.off)>16||ctx.impact>10||ctx.speed<3)break
      const next=Math.abs(ctx.error)<.044?'':ctx.error<0?'a':'d'
      if(key!==next){
        if(key)await up(key)
        if(next)await down(next)
        key=next
      }
      await wait(step)
    }
    await mark(tag+'-end')
    if(key)await up(key)
    await up('w')
    await sample(tag)
    await snap('trim-'+tag)
    await press('r');await wait(260)
  }
}

async function assist(){
  for(const [name,value] of [['sport',1],['raw',0],['assisted',2]]){
    if((await state()).near==='kirke')await travel('express')
    await travel('kirke')
    await press('o');await screen('options')
    if(value!==1)await act('assistPrev')
    assert.equal((await state()).handling,value)
    if(name==='sport')await snap('settings')
    await press('o');await screen('play')
    await mark(name+'-launch')
    await down('w')
    await page.waitForFunction(()=>game.drive.car.speed*3.6>=105)
    await down('a');await mark(name+'-enter')
    await wait(970)
    await mark(name+'-exit')
    await up('a');await up('w')
    await down('s');await wait(660);await mark(name+'-braking')
    await up('s');await press('r');await wait(350)
  }
  await press('o');await screen('options')
  await act('assistPrev')
  assert.equal((await state()).handling,1)
  await press('o');await screen('play')
  await travel('express')
  for(const label of ['low','bonnet','cockpit']){
    await press('c');await wait(220)
    await mark('camera-'+label)
  }
  await down('w')
  await page.waitForFunction(()=>game.drive.car.speed*3.6>89)
  await down('d');await wait(420);await mark('right-cockpit')
  await snap('cockpit')
  await up('d');await up('w')
  await press('r');await wait(250)
  await press('c');await wait(150)
  await mark('chase-rest')
  await down('w');await wait(1800);await mark('chase-acceleration')
  await up('w');await down('s');await wait(510);await mark('chase-braking')
  await up('s');await press('r');await wait(200)
  await mark('chase-reset')
}

// Unmodified fresh save, first public spawn with the starter GT. Compare
// accelerating through the first hard left to lifting and feeding power back.
async function starter(){
  const s=await state()
  assert.equal(s.body,'gt')
  assert.equal(s.mode,'Sport')
  const lineAt=target=>page.waitForFunction(target=>{
    const c=game.drive.car,line=game.drive.events[0].line
    return judge.project(line,c.x,c.z,target,260).s>=target
  },target,{timeout:8500})
  await film()
  await wait(450)
  await mark('start')
  await down('w')
  await lineAt(23)
  await down('a');await wait(125);await up('a')
  if(mode==='power'){
    await lineAt(84)
    await down('a')
    await page.waitForFunction(()=>game.drive.car.heading*180/Math.PI<13.7,null,{timeout:2100})
    await up('a')
    await lineAt(97)
    await up('w');await down('s');await mark('brake')
    await page.waitForFunction(k=>game.drive.car.speed*3.6<=k,+limit,{timeout:5000})
    await up('s');await mark('coast')
    await lineAt(+length||156)
  }else await lineAt(95)
  await down('a');await mark('turn')
  if(mode==='power'){await wait(250);await down('w')}
  await mark('power')
  await wait(mode==='power'?680:1150)
  await up('a');await mark('unwind')
  let key=''
  const t0=Date.now()
  while(Date.now()-t0<6200){
    const ctx=await page.evaluate(()=>{
      const c=game.drive.car,line=game.drive.events[0].line
      const here=judge.project(line,c.x,c.z,170,290)
      const point=judge.sample(line,here.s+Math.max(9,c.speed*.925))
      const view=judge.wrap(Math.atan2(point.x-c.x,c.z-point.z)-c.heading)
      return {s:here.s,off:here.offset,error:view-.108*c.yawRate-.25*c.slip,speed:c.speed,impact:c.impact}
    })
    if(ctx.s>285||Math.abs(ctx.off)>17||ctx.impact>9||ctx.speed<3)break
    const next=Math.abs(ctx.error)<.044?'':ctx.error<0?'a':'d'
    if(key!==next){
      if(key)await up(key)
      if(next)await down(next)
      key=next
    }
    await wait(143)
  }
  if(key)await up(key)
  await up('w');await mark('lift')
  await wait(850)
  await mark('settled');await sample('end')
  const check=await page.evaluate(()=>judge.data.frames.filter(f=>f.command.steer).map(f=>f.command))
  assert.ok(check.length>0&&check.every(x=>x.cornerHelp===0&&x.stability===.44&&!x.handbrake))
}
