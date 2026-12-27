// Run with node --import tsx tests/judge-handbrake.mjs name [src/drive] [--full] [--exits]
// Flat-pad test of Sport keyboard inputs. Deliberately independent of the
// camera, racing line and AI. All angles are measured, none are commanded.
import { writeFileSync, mkdirSync } from 'node:fs'
import { handlingModes } from '../src/profile.ts'
const args = process.argv.slice(2).filter(s=>!s.startsWith('--'))
const full = process.argv.includes('--full')
const [label='now', source='src/drive'] = args
const {Car, FIXED_DT:dt} = await import('../'+source+'/physics.ts')
const [raw,sport,assisted]=handlingModes
const rad=180/Math.PI
const tick=t=>Math.round(t/dt)
const r=n=>Math.round(n*100)/100
const rounded=obj=>Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,typeof v==='number'?r(v):v]))
const failures=[]
function check(test, why, data) {
  if(!test)failures.push({why,...data})
}
function context(speed, surface, body) {
  const tile={height:0,surface}, ground=()=>tile
  return {c:new Car(body).reset(0,0,0,ground,speed/3.6),ground}
}

// Metrics distinguish locking the rears, rotating the body, bending the
// *path*, maintaining wheelspin under power and coming out of the slide.
function arc({speed=90,surface='asphalt',body='gt',offset=0,pull=.25,
              turn=.8,gas=1.8,lift=false,catchFor=0,mode=sport,side=1}={}) {
  const {c,ground}=context(speed,surface,body)
  const config={speed,surface,body,offset,pull,turn,gas,lift,catchFor,mode:mode.name,side}
  const keys={...mode,throttle:1,brake:0,handbrake:0,steer:0}
  let peak=0,early=0,late=0,tailTime=0,powered=0,lock=0,frontLock=0,
    turnAngle=0,heading=0,atRelease=0,atExit=0,maxYaw=0,first10=-1,
    minSpeed=Infinity,maxSpeed=0,maxSteerRate=0,slipAtLift=0,endSpeed=0,
    reverseYaw=0,peakRear=0,steer=0,braked=0,distance=0,settled=0
  const stop=Math.max(gas,turn+catchFor,offset+pull)
  for(let i=0;i<tick(stop+1.6);i++){
    keys.steer=i<tick(turn)?side:i<tick(turn+catchFor)?-side:0
    keys.handbrake=+(i>=tick(offset)&&i<tick(offset+pull))
    keys.throttle=+(i<tick(gas)&&!(lift&&keys.handbrake))
    c.step(keys,ground)
    const [fl,fr,rl,rr]=c.wheels
    const a=-c.slip*rad*side
    const speedNow=c.speed*3.6
    const yaw=c.yawRate*rad*side
    const spin=(rl.load*rl.ratio+rr.load*rr.ratio)/Math.max(1,rl.load+rr.load)
    const rear=-rad*side*Math.atan2(c.sideSpeed-c.yawRate*c.spec.front*c.spec.wheelbase,c.forwardSpeed)
    peak=Math.max(peak,a)
    if(i<tick(.8))early=Math.max(early,a)
    if(i===tick(1.55)-1)late=a
    if(i===tick(turn)-1)atRelease=a
    if(i===tick(offset+pull)-1)atExit=a
    if(i===tick(gas)-1)slipAtLift=a
    peakRear=Math.max(peakRear,rear)
    if(a>=10&&first10<0)first10=dt*(i+1)
    if(a>15&&a<65&&speedNow>20) {
      tailTime+=dt
      if(spin>.09&&!keys.handbrake&&keys.throttle&&c.throttle>.2)powered+=dt
    }
    if(rl.ratio<-.85&&rr.ratio<-.85&&speedNow>20)lock+=dt
    if((fl.ratio<-.8||fr.ratio<-.8)&&speedNow>20)frontLock+=dt
    if(c.brake>.01)braked+=dt
    maxSteerRate=Math.max(maxSteerRate,Math.abs(c.steer-steer)*rad/dt)
    steer=c.steer
    maxYaw=Math.max(maxYaw,yaw)
    reverseYaw=Math.min(reverseYaw,yaw)
    minSpeed=Math.min(minSpeed,speedNow)
    maxSpeed=Math.max(maxSpeed,speedNow)
    if(i<tick(stop)){
      distance+=c.speed*dt
      heading+=yaw*dt
      turnAngle=heading-a
      endSpeed=speedNow
    }
    if(i>=tick(stop)&&(Math.abs(a)>3||Math.abs(yaw)>7))settled=dt*(i-tick(stop)+1)
  }
  const metrics={peak,early,late,atRelease,atExit,slipAtLift,first10,peakRear,tailTime,powered,
    turnAngle,heading,distance,lock,frontLock,braked,maxSteerRate,maxYaw,reverseYaw,
    minSpeed,maxSpeed,endSpeed,settled,finalSlip:-side*c.slip*rad,finalYaw:side*c.yawRate*rad}
  check(Object.values(metrics).every(Number.isFinite),'nonfinite',config)
  if(mode===sport){
    check(braked===0,'service brake applied',config)
    check(maxSteerRate<180.1,'rack discontinuity',config)
    if(turn===0&&catchFor===0)check(Math.abs(heading)<.1&&peak<.1,'uncommanded rotation',config)
  }
  return {...config,...rounded(metrics)}
}

// Track body and path separately. A stopped car spinning in place or
// repeatedly snapping through zero yaw should not score as a stable orbit.
function donut({speed=0,offset=.25,pull=0,side=1,body='gt',surface='asphalt',
                mode=sport,reverseAt=Infinity,until=10}={}) {
  const {c,ground}=context(speed,surface,body)
  const keys={...mode,throttle:1,brake:0,handbrake:0,steer:side}
  const config={speed,body,surface,offset,pull,side,mode:mode.name,reverseAt:reverseAt<Infinity?reverseAt:null}
  const start=until-5
  let heading=0,lateYaw=0,latePath=0,dist=0,speedMean=0,tail=0,
    minSpeed=Infinity,maxSpeed=0,peakTail=0,tailEarly=0,tailAt2=0,stopped=0,wrong=0,
    steerSign=0,changes=0,minTail=Infinity,maxTail=-Infinity,lateSpin=0,
    steerMean=0,reversed=-1,firstOrbit=-1,atStart=0,atEnd=0
  for(let i=0;i<tick(until);i++) {
    keys.steer=i>=tick(reverseAt)?-side:side
    keys.handbrake=+(i>=tick(offset)&&i<tick(offset+pull))
    c.step(keys,ground)
    const angle=-side*c.slip*rad
    heading+=side*c.yawRate*dt
    if(heading>=2*Math.PI&&firstOrbit<0)firstOrbit=(i+1)*dt
    if(i>=tick(reverseAt)&&c.yawRate*side<-.2&&reversed<0)reversed=(i+1)*dt-reverseAt
    if(i<tick(1.5))tailEarly=Math.max(tailEarly,angle)
    if(i===tick(2)-1)tailAt2=angle
    if(i>=tick(.8)&&c.speed<.56)stopped+=dt
    minSpeed=i<tick(1.2)?minSpeed:Math.min(minSpeed,c.speed*3.6)
    maxSpeed=Math.max(maxSpeed,c.speed*3.6)
    peakTail=Math.max(peakTail,angle)
    if(i<tick(start)){atStart=angle;continue}
    atEnd=angle
    lateYaw+=side*c.yawRate*dt
    dist+=c.speed*dt
    speedMean+=c.speed*3.6*dt/5
    tail+=angle*dt/5
    minTail=Math.min(minTail,angle)
    maxTail=Math.max(maxTail,angle)
    steerMean+=side*c.steer*rad*dt/5
    if(c.yawRate*keys.steer<-.08)wrong+=dt
    const [,,l,r]=c.wheels
    lateSpin+=(l.ratio*l.load+r.ratio*r.load)/Math.max(l.load+r.load,1)*dt/5
    if(Math.abs(c.steer*rad)>2){
      if(steerSign&&steerSign*c.steer<0)changes++
      steerSign=Math.sign(c.steer)
    }
  }
  latePath=lateYaw-(atEnd-atStart)/rad
  const metrics={orbits:heading/(2*Math.PI),firstOrbit,lateYaw:lateYaw*rad/5,
    latePath:latePath*rad/5,radius:dist/Math.max(.0001,Math.abs(latePath)),speedMean,
    tail,lateSpin,steerMean,changes,minTail,maxTail,tailEarly,tailAt2,
    peakTail,wrong,stopped,minSpeed,maxSpeed,reversed}
  check(Object.values(metrics).every(Number.isFinite),'donut nonfinite',config)
  return {...config,...rounded(metrics)}
}

function straight({speed,surface='asphalt',body='gt',style='hold'}){
  const {c,ground}=context(speed,surface,body)
  let peak=0,totalLock=0,brakeTorque=0,turnMax=0,forward=0
  for(let i=0;i<tick(4);i++){
    const handbrake=style==='hold'||(style==='pulse'&&i%30<12)
    c.step({...sport,steer:0,throttle:1,handbrake,brake:0},ground)
    peak=Math.max(peak,c.speed*3.6)
    turnMax=Math.max(turnMax,Math.abs(c.yawRate)*rad)
    forward+=c.forwardSpeed*dt
    const [fl,fr,rl,rr]=c.wheels
    brakeTorque=Math.max(brakeTorque,Math.abs(fl.brakeTorque),Math.abs(fr.brakeTorque))
    if(Math.max(Math.abs(rl.tread),Math.abs(rr.tread))<.2)totalLock+=dt
  }
  const out={speed,surface,body,style,...rounded({peak,totalLock,brakeTorque,turnMax,forward,end:c.speed*3.6})}
  check(turnMax<.3&&brakeTorque<.001,'straight steering or front brake',out)
  if(style==='hold'&&c.spec.drive==='RWD')check(totalLock>3.55&&peak<speed+1,'RWD moves through lock',out)
  return out
}

const arcs=[],orbits=[],lines=[]
for(const speed of [50,70,90,120]){
  for(const turn of [.8,1.8])for(const offset of [0,.25])for(const pull of [0,.15,.25,.35,.5,.75]){
    arcs.push(arc({speed,turn,offset,pull}))
  }
  for(const pull of [.25,.5])for(const side of [-1,1])for(const catchFor of [0,.15]){
    arcs.push(arc({speed,side,pull,turn:1,catchFor}))
  }
  for(const body of ['gt','rs','rally','wedge'])for(const surface of ['asphalt','gravel','grass']){
    for(const lift of [true,false])arcs.push(arc({speed,body,surface,pull:.35,offset:.2,turn:1.1,lift}))
  }
}
for(const speed of [0,20,30,40]){
  for(const pull of speed===0?[0]:[.25,.5,.75])for(const side of [-1,1]){
    orbits.push(donut({speed,pull,side}))
  }
  orbits.push(donut({speed,pull:speed?.5:0,reverseAt:5}))
}
for(const speed of [0,30,90,150])for(const body of ['gt','rs','rally','wedge']){
  const test=['none','pulse','hold'].map(style=>straight({speed,body,style}))
  lines.push(...test)
  check(test[1].forward<=test[0].forward+1,'pulsing gained distance',test[1])
}
if(full){
  for(const surface of ['asphalt','gravel','grass','sand']){
    for(const speed of [40,60,80,100,120,150]){
      for(const pull of [.1,.25,.4,.6,.85]){
        for(const turn of [.6,1,1.4])for(const offset of [0,.25]){
          arcs.push(arc({speed,surface,pull,turn,offset}))
        }
      }
      for(const mode of [raw,assisted])arcs.push(arc({speed,surface,mode,pull:.3,turn:1.1}))
      for(const pull of [.25,.5,1.5])arcs.push(arc({speed,surface,pull,turn:0}))
    }
    for(const body of ['gt','rs','rally','wedge']){
      for(const speed of [0,20,30,40])for(const pull of speed===0?[0]:[.25,.5,.75]){
        orbits.push(donut({speed,pull,body,surface,offset:0}))
      }
    }
  }
}
// Vary the point in the orbit where the player lets go, as the wheelspin
// and lateral loads change through each revolution. A high side-slip angle
// near rest is harmless. Extra heading after the player releases A/D is
// the important quantity for making a predictable exit.
function blowoff(body,speed,hold,release) {
  const {c,ground}=context(speed,'asphalt',body)
  const keys={...sport,throttle:1,brake:0,handbrake:0,steer:1}
  let entry=0,after=0,peak=0,floor=Infinity,settle=0,reversed=-1,overshoot=0
  for(let i=0;i<tick(hold+3);i++){
    const time=(i-tick(hold))*dt
    keys.steer=time<0?1:release==='reverse'?-1:0
    keys.throttle=+(time<0||release!=='neutral')
    keys.handbrake=+(speed>0&&i>=tick(.25)&&i<tick(.75))
    c.step(keys,ground)
    if(time<0){entry=-c.slip*rad;continue}
    after+=c.yawRate*rad*dt
    peak=Math.max(peak,-c.slip*rad)
    overshoot=Math.max(overshoot,c.slip*rad)
    floor=Math.min(floor,c.speed*3.6)
    if(Math.abs(c.slip*rad)>3||Math.abs(c.yawRate*rad)>7)settle=time
    if(c.yawRate*rad<-10&&reversed<0)reversed=time
  }
  const row=rounded({body,speed,hold,release,entry,after,peak,overshoot,floor,settle,reversed,
    exit:-c.slip*rad,endSpeed:c.speed*3.6})
  if(release==='reverse')check(reversed>=0&&reversed<2.8,'direction change unavailable',row)
  else check(Math.abs(row.exit)<3&&settle<2.95,'exit failed to settle',row)
  if(release!=='neutral')check(floor>2,'lost momentum',row)
  return row
}
const exits=[]
if(process.argv.includes('--exits')){
  for(const body of ['gt','wedge'])for(const release of ['neutral','gas','reverse']){
    const group=[]
    for(const speed of [0,20,30,40])for(const hold of [4,4.5,5,5.5,6,6.5,7,8,9,10]){
      group.push(blowoff(body,speed,hold,release))
    }
    exits.push(...group)
    const results=(release==='reverse'?['reversed','floor','exit']:['after','settle','floor','endSpeed']).map(key=>{
      const sorted=group.map(x=>x[key]).sort((a,b)=>a-b)
      return key+' '+[sorted[0],r((sorted[19]+sorted[20])/2),sorted.at(-1)].join('/')
    })
    console.log(body,release,'40 exits, min/median/max',results.join('   '))
  }
}
const data={label,source,arcs,orbits,lines,exits,failures}
mkdirSync('artifacts',{recursive:true})
const output='artifacts/judge-handbrake-'+label+'.json'
writeFileSync(output,JSON.stringify(data,null,2))
console.log('Sport GT, asphalt. Slip degrees at peak / near 1.55s. Turn released at .8 s, gas at 1.8s')
for(const offset of [0,.25])for(const speed of [50,70,90,120]){
  const m=arcs.filter(a=>a.speed===speed&&a.offset===offset&&a.turn===.8&&a.surface==='asphalt')
  console.log(offset,speed,m.map(a=>a.pull+'s '+a.peak+'/'+a.late+'°').join('   '))
}
console.log('Donuts. Last 5s of 10s W+turn. Ranges computed about intended turn direction.')
for(const a of orbits.filter(x=>x.offset===.25&&x.side===1&&x.reverseAt===null)){
  console.log(a.speed+' km/h '+a.pull+' s',a.orbits+' turns',a.radius+' m',a.lateYaw+'°/s',a.minTail+'–'+a.maxTail+'°',a.speedMean+' km/h',a.lateSpin+' spin',a.changes+' steering reversals',a.stopped+' s stopped')
}
console.log(output,arcs.length+' cornering,',orbits.length+' orbits,',lines.length+' straights,',exits.length+' exits,',failures.length+' failed invariants')
for(const f of failures.slice(0,4))console.log(f)
if(failures.length)process.exitCode=1
