/**
 * Does power itself rotate a loaded car? Compare opening the throttle against
 * a matched lift and return to the maintenance pedal. Same steering commands.
 * No handbrake, no changes to any vehicle state after reset.
 *
 * node --import tsx tests/judge-exit.mjs [revision]
 */
import {mkdirSync,writeFileSync} from 'node:fs'
import {PerspectiveCamera,Vector3,Euler} from 'three/webgpu'
import {modes,chosen,aids} from './judge-modes.mjs'
import {Director} from '../src/render/camera.ts'
const archive = process.argv.includes('--m8')
const {Car,FIXED_DT:dt} = archive ? await import('../artifacts/model08/physics.ts') : await import('../src/drive/physics.ts')
const label = process.argv[2] || 'current'
const profiles=archive?[{name:'Full',cornerHelp:1},{name:'Off',cornerHelp:0}]:[chosen,...modes.filter(x=>x!==chosen)]
const deg=180/Math.PI, g=9.81, ticks=t=>Math.round(t/dt)
const clip=(x,l=0,h=1)=>Math.max(l,Math.min(x,h))
const gas=(steer,throttle,profile=chosen,brake=0)=>({steer,throttle,brake,handbrake:0,...aids(profile)})
const mean=(a,k)=>a.reduce((s,x)=>s+x[k],0)/a.length
const peak=(a,k)=>Math.max(...a.map(x=>x[k]))
const low=(a,k)=>Math.min(...a.map(x=>x[k]))
const on=(a,fn)=>a.filter(fn).length*dt
const duration=(a,fn)=>{
  let m=0,run=0
  for(const x of a)m=Math.max(m,run=fn(x)?run+dt:0)
  return m
}
const compact=rows=>JSON.parse(JSON.stringify(rows,(_,x)=>typeof x==='number'?Number(x.toFixed(3)):x))
const rows=[], traces={}, shifts=[], corrections=[], sweep=[]
const run=(c,ground,cmd,t)=>{
  const {vx,vz,heading}=c
  c.step(cmd,ground)
  if(c.handbrake>.0001)throw Error('Handbrake unexpectedly engaged')
  const [a,b,d,e]=c.wheels
  const axle=(a,b,k)=>(a.load*a[k]+b.load*b[k])/Math.max(1,a.load+b.load)
  const total=a.load+b.load+d.load+e.load
  const rear=-deg*axle(d,e,'angle'), front=-deg*axle(a,b,'angle')
  return {
    t,kmh:3.6*c.speed,gear:c.gear,request:cmd.steer,rack:c.steer*deg,gas:cmd.throttle,
    throttle:c.throttle,brake:c.brake,frontNm:a.brakeTorque+b.brakeTorque,rearNm:d.brakeTorque+e.brakeTorque,
    beta:-deg*c.slip,front,rear,excess:rear-front,spin:axle(d,e,'ratio'),fSpin:axle(a,b,'ratio'),
    yaw:c.yawRate*deg,path:Math.atan2(c.vx*(-vz)-vx*(-c.vz),vx*c.vx+vz*c.vz)/dt*deg,
    lateral:((c.vx-vx)*Math.cos(heading)+(c.vz-vz)*Math.sin(heading))/dt/g,
    roll:c.roll*deg,pitch:c.pitch*deg,left:(a.load+d.load)/total,nose:(a.load+b.load)/total,
    arch:(d.offset-e.offset)*1000,engine:c.rpm,
    longitudinal:((c.vx-vx)*Math.sin(heading)-(c.vz-vz)*Math.cos(heading))/dt/g
  }
}

// Establish a stable right turn on flat ground with PI speed control. Use
// measured velocity and body rotation to reject unstable entry conditions.
function balance(body,surface,kmh,load,profile=chosen) {
  const v=kmh/3.6,ay=load*g,target=ay/v
  const ground=()=>({height:0,surface})
  const c=new Car(body).reset(0,0,0,ground,v)
  let bias=.14,steer=Math.min(.95,ay*.07),pedal=0
  const r=[]
  for(let i=1;i<=ticks(8);i++) {
    const error=v-c.speed
    bias=clip(bias+.23*error*dt)
    pedal=clip(bias+.33*error)
    if(load)steer=clip(steer+.15*ay*clip(1-c.yawRate/target,-1,1)*dt)
    if(i>ticks(7.5))r.push(run(c,ground,gas(steer,pedal,profile),i*dt-8))
    else c.step(gas(steer,pedal,profile),ground)
  }
  const actualG=mean(r,'path')/deg*mean(r,'kmh')/3.6/g
  const stable=Math.abs(mean(r,'kmh')-kmh)<.7&&Math.abs(actualG-load)<.02&&
    peak(r,'lateral')-low(r,'lateral')<.055&&Math.abs(mean(r,'yaw')-mean(r,'path'))<.85
  return {c,ground,steer,pedal,actualG,stable,start:r.at(-1),r}
}

// Both traces include a 250 ms lift. Open the wheel gradually after the apex.
// The optional keys variant starts straight and uses only binary key inputs.
function drive(body,surface,kmh,load,profile,power) {
  const {c,ground,steer,pedal,actualG,stable,start,r}=balance(body,surface,kmh,load,archive?profiles[1]:profile)
  const keys=!load
  for(let i=1;i<=ticks(3.25);i++){
    const t=i*dt-.25
    const wheel=keys ? +(t<=.65||(t>.85&&t<=1.05)) : steer*(1-.45*clip((t-.35)/.8)-.55*clip((t-1.4)/.48))
    const pedalCommand=(t<=0||t>1.4)?0:power??pedal
    r.push(run(c,ground,gas(wheel,pedalCommand,profile),t))
  }
  // t = 0 begins the power phase. The preceding 250 ms are lift only.
  return {r:r.slice(ticks(.5)),steer,pedal,actualG,stable,start}
}
function exit(body,surface,kmh,load,profile) {
  const {name:mode,cornerHelp:help,stability}=profile
  const {r,steer,pedal,actualG,stable,start}=drive(body,surface,kmh,load,profile,1)
  const ref=drive(body,surface,kmh,load,profile,null).r
  for(let i=0;i<r.length;i++){
    r[i].extra=r[i].beta-ref[i].beta
    r[i].extraYaw=r[i].yaw-ref[i].yaw
    r[i].extraRear=r[i].rear-ref[i].rear
  }
  const a=r.filter(x=>x.t>.00001&&x.t<=1.40001)
  const spinMin=surface==='asphalt'?.08:.13
  const maxAngle=a.reduce((p,x)=>x.beta>p.beta?x:p)
  const driven=x=>x.spin>spinMin&&x.beta>=8&&x.excess>=2&&x.extra>2&&x.kmh>25
  const best=duration(a,driven)
  const worst=Math.max(peak(r,'beta'),-low(r,'beta'))
  rows.push({body,surface,kmh,load,mode,help,stability,stable,actualG,steer,pedal,initial:start.beta,
    lift:r[ticks(.25)-1].beta,gear:start.gear,gas:mean(a,'throttle'),brake:peak(a,'brake'),
    frontBrakeMs:on(a,x=>x.frontNm>10)*1000,rearBrakeMs:on(a,x=>x.rearNm>10)*1000,
    counterMs:on(a,x=>x.rack<-.25)*1000,peak:maxAngle.beta,extra:maxAngle.extra,
    durationMs:best*1000,visible:best>=.199&&worst<50,spinout:worst>=50,
    rearSpin:peak(a,'spin'),frontSpin:peak(a,'fSpin'),excess:maxAngle.excess,
    deltaYaw:peak(a,'extraYaw'),deltaBeta:peak(a,'extra'),deltaRear:peak(a,'extraRear'),
    end:a.at(-1).beta,exit:a.at(-1).kmh,settled:r.at(-1).beta,worst})
  if(kmh===60&&(load===.72||load===.52||load===0)){
    traces[[body,surface,kmh,load,mode].join('-')]=r.filter((_,i)=>i%3===2)
  }
  // How gradually does the rear come round under a partial pedal?
  if(kmh===60&&(load===.72||load===.52)&&process.argv.includes('--sweep')){
    for(let i=3;i<=10;i++){
      const request=i/10
      const trial=i===10?r:drive(body,surface,kmh,load,profile,request).r
      const window=trial.filter(x=>x.t>0&&x.t<=1.40001)
      const worst=Math.max(peak(trial,'beta'),-low(trial,'beta'))
      sweep.push({body,surface,kmh,load,mode,request,stable,peak:peak(window,'beta'),
        worst,spinout:worst>=50,gas:mean(window,'throttle'),spinRear:peak(window,'spin'),
        spinFront:peak(window,'fSpin'),rackMin:low(window,'rack'),exit:window.at(-1).kmh})
    }
  }
}
for(const body of ['gt','rs'])for(const surface of ['asphalt','gravel'])for(const kmh of [60,85])
  for(const load of surface==='asphalt'?[.35,.55,.72,.84,0]:[.24,.4,.52,.62,0])for(const profile of profiles)
    exit(body,surface,kmh,load,profile)
const summary=[]
for(const body of ['gt','rs'])for(const surface of ['asphalt','gravel'])for(const profile of profiles){
  const mode=profile.name
  const a=rows.filter(x=>x.stable&&x.body===body&&x.surface===surface&&x.mode===mode&&x.load)
  const k=rows.filter(x=>x.body===body&&x.surface===surface&&x.mode===mode&&!x.load)
  summary.push({body,surface,mode,n:a.length,visible:a.filter(x=>x.visible).length,spun:a.filter(x=>x.spinout).length,
    beta:peak(a,'peak'),extra:peak(a,'deltaBeta'),yaw:peak(a,'deltaYaw'),meanGas:mean(a,'gas'),
    brakeMs:mean(a,'rearBrakeMs'),kBeta:peak(k,'peak'),kExtra:peak(k,'deltaBeta'),kGas:mean(k,'gas')})
}
// Use the game's chase camera and the same rig rotations as Fleet.pose.
// The pair of virtual fiducials spans 1.30 m across the rear panel. Project
// again with pitch and roll removed to separate suspension motion from the
// camera's own yaw, heave, lens, shake and bank. This is projection geometry,
// not computer vision or a measurement of particular pixels in a recording.
function makeCamera(){
  const camera=new PerspectiveCamera(54,16/9,.088,900)
  const director=new Director(camera,{height:()=>0},{at:()=>null})
  const rig={setCockpit(){}}
  const input={rear:false,lookX:0,lookY:0,stickX:0,stickY:0,looking:false}
  const up=new Vector3(0,1,0)
  return c=>{
    director.drive(c,rig,0,input,dt*2,.65,0)
    const root=new Vector3(c.x,c.y,c.z)
    const pose=new Euler(c.pitch,0,c.roll)
    const point=(x,live)=>{
      const p=new Vector3(x,.65,.475*c.spec.length)
      if(live)p.applyEuler(pose)
      p.applyAxisAngle(up,-c.heading).add(root).project(camera)
      return {x:(1+p.x)*960,y:(1-p.y)*540}
    }
    const a=point(-.65,true),b=point(.65,true),d=point(-.65,false),e=point(.65,false)
    const yaw=c.heading-director.heading
    return {
      rearX:(a.x+b.x)/2,rearY:(a.y+b.y)/2,span:b.x-a.x,
      leanPx:a.y-b.y,rollPx:(a.y-b.y)-(d.y-e.y),pitchPx:(a.y+b.y-d.y-e.y)/2,
      relativeYaw:Math.atan2(Math.sin(yaw),Math.cos(yaw))*deg,bank:deg*camera.rotation.z
    }
  }
}
const timeMs=(a,fn)=>{const x=a.find(fn);return x?x.t*1000:null}
const span=(a,k)=>peak(a,k)-low(a,k)
function weight(body,surface,test){
  const profile=archive?profiles[0]:chosen
  const reverse=test==='change',braking=test==='brake'
  const kmh=reverse?72:braking?85:110
  const load=reverse?(surface==='asphalt'?.6:.42):0
  const {c,ground,pedal,steer,stable}=balance(body,surface,kmh,load)
  const camera=makeCamera()
  const r=[]
  for(let i=1-ticks(1);i<=ticks(2.5);i++){
    const t=i*dt
    let cmd=gas(steer,pedal,profile)
    if(t>0){
      if(reverse)cmd=gas(t<=1?-steer:0,pedal,profile)
      else if(braking)cmd=gas(0,+(t>.55&&t<=1.5),profile,+(t<=.55))
      else cmd=gas(+(t<=.15),1,profile)
    }
    const x=run(c,ground,cmd,t)
    if(i%2===0)Object.assign(x,camera(c))
    if(t>=-.15)r.push(x)
  }
  const a=r.filter(x=>x.t>=0), fr=a.filter(x=>x.span!==undefined)
  const b=a.filter(x=>x.t>.55)
  const firstPeak=a.reduce((p,x)=>x.roll>p.roll?x:p)
  const start=a[0]
  shifts.push({
    body,surface,test,kmh,mode:profile.name,stable,load,steer,peakG:peak(a,'lateral'),minG:low(a,'lateral'),
    leftMax:peak(a,'left'),leftMin:low(a,'left'),noseMax:peak(a,'nose'),noseMin:low(a,'nose'),
    dive:-low(a,'pitch'),squat:peak(a,'pitch'),rollMax:peak(a,'roll'),rollMin:low(a,'roll'),
    archRangeMm:span(a,'arch'),yawMax:peak(a,'yaw'),yawMin:low(a,'yaw'),peakRate:peak(a,'beta'),
    rollPx:span(fr,'rollPx'),leanPx:span(fr,'leanPx'),pitchPx:span(fr,'pitchPx'),
    yawFraming:span(fr,'relativeYaw'),rearHeightRangePx:span(fr,'rearY'),
    ...(reverse?{
      rackZero:timeMs(a,x=>x.rack<0),yawZero:timeMs(a,x=>x.yaw<0),
      forceZero:timeMs(a,x=>x.lateral<0),loadZero:timeMs(a,x=>x.left<.5),
      rollZero:timeMs(a,x=>x.roll<0),roll90:timeMs(a,x=>x.roll<-.9*start.roll),
      visualZero:timeMs(fr,x=>x.leanPx<0),visual90:timeMs(fr,x=>x.leanPx<-.9*start.leanPx),
      visualRollZero:timeMs(fr,x=>x.rollPx<0)
    }:braking?{
      driveZero:timeMs(b,x=>x.longitudinal>0)-550,driveLoad:timeMs(b,x=>x.nose<c.spec.front)-550,
      drivePitch:timeMs(b,x=>x.pitch>0)-550,driveVisual:timeMs(fr,x=>x.t>.55&&x.pitchPx>0)-550
    }:{
      rollPeak:firstPeak.t*1000,rollRelax:timeMs(a,x=>x.t>firstPeak.t&&x.roll<firstPeak.roll*.1)
    })
  })
  traces[[body,surface,test].join('-')]=r.filter(x=>x.span!==undefined)
}
for(const body of ['gt','rs'])for(const surface of ['asphalt','gravel'])for(const test of ['change','brake','tap'])
  weight(body,surface,test)

// Can a player catch a slide after seeing it? From steady speed use D alone
// for 250 ms, then W+D. Trigger 200 ms after the rear steps out by 6 degrees.
// Compare releasing both keys with a single opposite-key correction.
function recover(body,surface,kmh,profile,counterMs){
  const {c,ground,stable}=balance(body,surface,kmh,0,profile)
  const r=[]
  let detected,correction
  for(let i=1;i<=ticks(3.75);i++){
    const t=i*dt-.25
    if(!detected&&!correction&&t>0&&-c.slip*deg>=6)detected=i-1
    if(!correction)correction=detected?detected+ticks(.2):t>=1.15?i:undefined
    const react=correction&&i>correction
    const cmd=react?gas(i<=correction+ticks(counterMs/1000)?-1:0,0,profile):gas(1,+(t>0),profile)
    r.push(run(c,ground,cmd,t))
  }
  const start=r[correction-1],after=r.slice(correction)
  const last=after.findLast(x=>Math.abs(x.beta)>2||Math.abs(x.yaw)>6)
  const peakAngle=peak(after,'beta'),reverseAngle=-low(after,'beta')
  const spinout=Math.max(peakAngle,reverseAngle)>=50
  const settled=last?last.t-start.t:0
  const clean=!spinout&&reverseAngle<12&&settled<1.6
  corrections.push({body,surface,kmh,mode:profile.name,counterMs,stable,detected:!!detected,
    at:start.t,initial:start.beta,peakAngle,reverseAngle,spinout,settled,clean,final:after.at(-1).beta})
  if(body==='gt'&&kmh===60&&counterMs===150)
    traces[[body,surface,profile.name,'catch'].join('-')]=r.filter((_,i)=>i%3===2)
}
if(process.argv.includes('--sweep')){
  for(const body of ['gt','wedge'])for(const surface of ['asphalt','gravel'])for(const kmh of [60,85])
    for(const profile of profiles)for(const ms of [0,150,300,450,600,750])recover(body,surface,kmh,profile,ms)
}
console.table(compact(summary))
if(process.argv.includes('--weight')) {
  for(const test of ['change','brake','tap'])console.table(compact(shifts.filter(x=>x.test===test)))
}
mkdirSync('artifacts',{recursive:true})
writeFileSync('artifacts/judge-exit-'+label+'.json',JSON.stringify(compact({label,profiles,summary,rows,shifts,corrections,sweep,traces})))
