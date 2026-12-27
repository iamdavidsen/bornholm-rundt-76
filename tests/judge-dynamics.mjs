/**
 * Independent driving measurements. Run from game/ with
 * node --import tsx tests/judge-dynamics.mjs [revision]
 *
 * Inspired by ISO 4138 (circles), 7401 (step steer), 9816 (power off).
 * No writes to vehicle state after reset. Only commands available to a player.
 * The controller balances pedals and steering to set up a manoeuvre. The
 * transient tests are open loop with respect to the car's path after that.
 * This is a repeatable comparison for a game, not a compliance test.
 */
import {mkdirSync,writeFileSync} from 'node:fs'
import {chosen,modes,aids} from './judge-modes.mjs'
import {Car,SPECS,FIXED_DT as dt} from '../src/drive/physics.ts'

const label = process.argv[2] || 'current'
mkdirSync('artifacts',{recursive:true})
const deg = 180 / Math.PI
const g = 9.81
const flat = () => ({height:0, surface:'asphalt'})
const ticks = s => Math.round(s/dt)
const clip = (n,lo=0,hi=1) => Math.max(lo,Math.min(hi,n))
const avg = (r,k) => r.reduce((n,x)=>n+x[k],0)/r.length
const max = (r,k) => Math.max(...r.map(x=>x[k]))
const min = (r,k) => Math.min(...r.map(x=>x[k]))
const range = (r,lo,hi) => r.filter(x=>x.t>=lo-1e-6 && x.t<=hi+1e-6)
const first = (r,k,v) => r.find(x=>x[k]>=v)?.t ?? NaN
const wrap = a => Math.atan2(Math.sin(a),Math.cos(a))
const fresh = (body,v) => new Car(body).reset(0,0,0,flat,v)
const input = (steer,throttle,brake=0) =>
  ({steer,throttle,brake,handbrake:0,...aids(chosen)})
const rows = {}
const add = (name,row) => (rows[name]??=[]).push(row)
const traces={}

// Use measured velocity, independent of the model's internal tyre forces.
// Mirror the sign for a left turn so left and right results are comparable.
function sample(c,t,cmd,sign=1) {
  const {vx,vz,heading} = c
  c.step(cmd,flat)
  const pathRate = wrap(Math.atan2(c.vx,-c.vz)-Math.atan2(vx,-vz))/dt*sign
  const lateral = ((c.vx-vx)*Math.cos(heading)+(c.vz-vz)*Math.sin(heading))/dt*sign
  const [fl,fr,rl,rr] = c.wheels.map(w=>w.load/(c.spec.mass*g))
  return {t,v:c.speed,steer:c.steer*sign,slip:c.slip*sign,roll:c.roll*sign,
    yaw:c.yawRate*sign,lateral,pathRate,front:fl+fr,outer:sign>0 ? fl+rl : fr+rr,
    pedal:cmd.throttle,cmd:cmd.steer*sign}
}

// PI speed control plus steering adjustments while establishing a circle.
// In a steady turn, body yaw rate and path heading rate must agree.
function balance(body,v,ay=0,sign=1) {
  const c = fresh(body,v)
  const target = ay/v
  let bias = .14, steer = Math.min(.95,ay*.07)
  const r = []
  for(let i=1;i<=ticks(10);i++) {
    const error = v-c.speed
    bias = clip(bias + .23*error*dt)
    const pedal = clip(bias+.33*error)
    if(ay) steer = clip(steer + (.15*ay)*clip(1-sign*c.yawRate/target,-1,1)*dt)
    const cmd = input(sign*steer,pedal)
    if(i>ticks(8.5)) r.push(sample(c,i*dt-10,cmd,sign))
    else c.step(cmd,flat)
  }
  const pre = range(r,-1.3,-.3)
  const velocity = avg(pre,'v'), rate = avg(pre,'pathRate')
  const rad = velocity/rate, angle = avg(pre,'steer')
  const result = {
    body,sign,requested:ay,kmh:velocity*3.6,radius:rad,ay:rate*velocity,
    yaw:avg(pre,'yaw')*deg,slip:avg(pre,'slip')*deg,roll:avg(pre,'roll')*deg,
    outer:avg(pre,'outer'),front:avg(pre,'front'),
    rack:angle*deg,extra:(angle-Math.atan(c.spec.wheelbase/rad))*deg,
    pedal:avg(pre,'pedal'),cmd:avg(pre,'cmd'),gear:c.gear,
    stable:Math.abs(velocity-v)<.10 && max(pre,'v')-min(pre,'v')<.15 &&
      (!target || (Math.abs(rad*target/v-1)<.015 &&
        (max(pre,'pathRate')-min(pre,'pathRate'))/target<.035 &&
        Math.abs(avg(pre,'yaw')-rate)<.018*target && Math.abs(avg(pre,'slip')*deg)<10))
  }
  return {result,c}
}

// Find the upper speed that can actually be held at the selected radius.
// A transient acceleration spike or a spinning car cannot pass as grip.
function skidpad(body,sign,radius) {
  let low = .35, high = 1.65, best
  for(let i=0;i<9;i++){
    const guess = (high+low)/2
    const {result:p} = balance(body,Math.sqrt(radius*guess*g),guess*g,sign)
    if(p.stable) {best=p;low=guess}
    else high=guess
  }
  if(!best) return {body,sign,stable:false}
  return {body,sign,radius:best.radius,kmh:best.kmh,g:best.ay/g,
    yaw:best.yaw,rack:best.rack,roll:best.roll,slip:best.slip,outer:best.outer,
    pedal:best.pedal,cmd:best.cmd}
}

function brake(body,kmh) {
  const {c}=balance(body,kmh/3.6)
  const speed=c.speed, start=c.z
  let t=0, dive=0, front=0
  while(c.speed>.1 && t<12) {
    const x=sample(c,t,input(0,0,1))
    front=Math.max(front,x.front)
    dive=Math.max(dive,-c.pitch*deg)
    t+=dt
  }
  const m=start-c.z
  return {body,from:speed*3.6,m,seconds:t,meanG:speed**2/(2*m*g),dive,front,
    stopped:c.speed<.11}
}

// Time to enter, and remain within, a 5% band for the rest of the record.
// The final 250 ms cannot by itself count as a settled response.
function settle(r,k,final) {
  const i=r.findLastIndex(x=>Math.abs(x[k]/final-1)>.05)+1
  return r[i] && r.at(-1).t-r[i].t>=.25 ? r[i].t : NaN
}

function step(body,ay,sign) {
  const v=100/3.6
  const {result:p}=balance(body,v,ay,sign)
  const {c,result:line}=balance(body,v)
  const r=[], cmd=input(sign*p.cmd,line.pedal)
  const startSpeed=c.speed
  // Hold initial straight-line throttle through the turn.
  for(let i=1;i<=ticks(2);i++) r.push(sample(c,i*dt,cmd,sign))
  const end=range(r,1.7,2)
  const angle=avg(end,'steer'), yaw=avg(end,'yaw'), lat=avg(end,'lateral')
  const half=first(r,'steer',angle*.5)
  const turn=first(r,'steer',angle*.9)-first(r,'steer',angle*.1)
  if(ay===4 && sign===1) traces[body+'Step']=r.map(x=>({
    t:x.t-half,steer:x.steer/angle,yaw:x.yaw/yaw,lat:x.lateral/lat,roll:x.roll*deg
  }))
  const metrics=(k,ref)=>({
    [k+'90ms']:(first(r,k,ref*.9)-half)*1000,
    [k+'PeakPct']:(max(r,k)/ref-1)*100,
    [k+'SettleMs']:(settle(r,k,ref)-half)*1000
  })
  return {body,sign,ay,calibrated:p.stable&&line.stable,rack:angle*deg,rackRiseMs:turn*1000,
    halfMs:half*1000,yaw:yaw*deg,lat,loss:(startSpeed-c.speed)*3.6,
    ...metrics('yaw',yaw),...metrics('lateral',lat)}
}

// The game changes steering ratio with speed. Hold the physical road-wheel
// angle with small command adjustments for the primary test. A separate
// fixed-stick run reveals any additional rotation from the input map alone.
function lift(body,ay,sign,fixedStick) {
  const {c,result:p}=balance(body,Math.sqrt(100*ay),ay,sign)
  const r=[]
  let steer=p.cmd
  for(let i=1;i<=ticks(2);i++){
    if(!fixedStick) steer=clip(steer + 8*p.cmd*(1-sign*c.steer*deg/p.rack)*dt)
    const x=sample(c,i*dt,input(sign*steer,0),sign)
    x.yawRatio=x.yaw*p.radius/x.v
    x.pathRatio=x.pathRate*p.radius/x.v
    x.rackError=Math.abs(x.steer*deg/p.rack-1)*100
    r.push(x)
  }
  const sec=range(r,.9,1.1)
  if(ay===6 && sign===1 && !fixedStick) traces[body+'Lift']=r.map(x=>({
    t:x.t,yaw:x.yawRatio,path:x.pathRatio,kmh:x.v*3.6,slip:x.slip*deg,front:x.front
  }))
  return {body,sign,ay,fixedStick,calibrated:p.stable,kmh:p.kmh,gear:p.gear,
    lostKmh:p.kmh-avg(sec,'v')*3.6,rackErrorPct:max(r,'rackError'),
    yaw1:avg(sec,'yawRatio'),path1:avg(sec,'pathRatio'),yawPeak:max(r,'yawRatio'),
    slipChange:avg(sec,'slip')*deg-p.slip,frontChange:avg(sec,'front')-p.front,
    finalGear:c.gear}
}

function pulse(body,ms,repeat=false) {
  const c=fresh(body,115/3.6), width=ticks(ms/1000)
  let maxBrake=0, peakYaw=0
  for(let i=0;i<ticks(repeat?3:1);i++) {
    const phase=repeat ? i%(width+ticks(.11)) : i
    c.step(input(phase<width?1:0,1,0),flat)
    maxBrake=Math.max(c.brake,maxBrake)
    peakYaw=Math.max(c.yawRate*deg,peakYaw)
  }
  return {body,ms,repeat,heading:c.heading*deg,peakYaw,maxBrake,kmh:c.speed*3.6}
}

for(const body of Object.keys(SPECS)) {
  for(const speed of [100,70*1.609344]) add('braking',brake(body,speed))
  for(const sign of [1,-1]) {
    for(const ay of [2,4,6,8]) {
      add('circles',balance(body,Math.sqrt(100*ay),ay,sign).result)
      if(ay<8) add('transient',step(body,ay,sign))
      if(ay>=4) for(const fixedStick of [false,true]) add('lift',lift(body,ay,sign,fixedStick))
    }
    add('skidpad',skidpad(body,sign,45.72))
  }
  for(const ms of [100,150,175,200,250,375]) for(const repeat of [false,true]) add('taps',pulse(body,ms,repeat))
}

const json=JSON.stringify({label,mode:chosen.name,...rows,traces},(_,x)=>typeof x==='number'?+x.toFixed(5):x,2)
writeFileSync('artifacts/judge-dynamics-'+label+'.json',json+'\n')
for(const [name,arr] of Object.entries(rows)){
  console.log(name)
  const visible=arr.filter(x=>x.sign!==-1 && !x.fixedStick && (name!=='taps'||x.body==='gt'))
  console.table(JSON.parse(JSON.stringify(visible,(_,x)=>typeof x==='number'?+x.toFixed(3):x)))
}
