/**
 * Keyboard turn-in review. Run node --import tsx tests/response-judge.ts [gt ...] [--json] [--verify]
 * The driver uses only digital keys at 60 Hz. Physics runs at the game's fixed
 * rate. No velocity or wheel angle overrides. No racing AI or steering hints.
 * Replay both tests against the previous roads and solver from game/
 *   mkdir -p artifacts/response/e0077c7/tests
 *   git archive e0077c7 -- src tests/world.ts tests/expert-drive.ts public/world/routes.json public/world/terrain.bin.gz package.json tsconfig.json | tar -xf - -C artifacts/response/e0077c7
 *   cp tests/response-judge.ts artifacts/response/e0077c7/tests/
 *   node --import tsx artifacts/response/e0077c7/tests/response-judge.ts --json > artifacts/response/e0077c7.json
 *   node --import tsx artifacts/response/e0077c7/tests/expert-drive.ts --verify --json > artifacts/response/expert-e0077c7.json
 */
import { strict as assert } from 'node:assert'
import { Car, SPECS, FIXED_DT as dt, type Body, type Ground } from '../src/drive/physics'
import { steeringLock } from '../src/drive/spec'
import * as profile from '../src/profile'
import { angle } from '../src/math'
import { project, sample } from '../src/race/line'
import { world } from './world'

const args = process.argv.slice(2)
const bodies = (Object.keys(SPECS) as Body[]).filter(b => !args.some(a => !a.startsWith('--')) || args.includes(b))
assert.ok(bodies.length)
const { events, island } = world()
const defaults = profile.fresh().options
const mode = profile.handlingModes[defaults.handling]
const raw = profile.handlingModes[0]
// The archived build predates the steering selector. Its solver ignores
// the extra input. The verified build must actually default to Direct.
const steering = profile.steeringModes?.[defaults.steering]
assert.equal(mode.name,'Sport')
assert.equal(raw.name,'Raw')
if(args.includes('--verify')) assert.equal(steering?.response,1,'fresh career should use Direct')
const deg = 180 / Math.PI
const ticks = (ms:number) => Math.round(ms / (1000*dt))
const ms = (i:number) => Math.round(i*dt*1000)
const dry:Ground = () => ({ height:0, surface:'asphalt' })
const wet:Ground = () => ({ height:0, surface:'asphalt', damp:1, rain:1 })
const direction = (c:Car) => Math.atan2(c.vx,-c.vz)

function step(c:Car, surface:Ground, steer:number, gas=true) {
  c.step({ steer, throttle:+gas, brake:0, handbrake:0, steerResponse:steering?.response,
    cornerHelp:mode.cornerHelp, stability:mode.stability },surface)
  assert.ok(Number.isFinite(c.x + c.z + c.speed + c.steer + c.yawRate + c.slip))
  assert.ok(c.brake<.001,'uncommanded braking')
}

// Approach the mark under full power from rest. This keeps the clutch, gears,
// tyres, state of load transfer and traction control live when D is pressed.
function approach(body:Body, target:number, ground:Ground) {
  const c = new Car(body).reset(0,0,0,ground)
  for(let i=0;i<ticks(45000) && c.speed*3.6<target;i++) step(c,ground,0)
  assert.ok(c.speed*3.6>=target,body+' unable to reach '+target)
  assert.ok(Math.abs(c.slip) < .02,body+' did not approach straight')
  return c
}

function turn(body:Body, speed:number, hold=1000, gas=true, ground=dry) {
  const c=approach(body,speed,ground)
  const entry=c.speed*3.6, gear=c.gear, x=c.x, z=c.z, course=direction(c), heading=c.heading
  let halfLock=0, g30=0, g60=0, turn1=0, yaw1=0, lean=0, slip=0, yawPeak=0, settle=0
  let g100=0, g200=0, bearing250=0, bearing500=0, x500=0, path=0, yaw=0, front100=0, metres1=0
  for (let i=0;i<ticks(1500);i++) {
    const before=direction(c)
    step(c,ground,i<ticks(hold)?1:0,gas)
    const t=ms(i+1), bearing=angle(direction(c)-course)*deg
    const g=angle(direction(c)-before)*c.speed/(9.81*dt)
    if (!halfLock && c.steer>.5*steeringLock(c.spec.wheelbase,c.speed)) halfLock=t
    if (!g30 && g>=.3) g30=t
    if (!g60 && g>=.6) g60=t
    if (!turn1 && bearing>=1) { turn1=t; metres1=z-c.z }
    if (!yaw1 && (c.heading-heading)*deg>=1) yaw1=t
    if (t===100) {g100=g; front100=c.steer*deg}
    if (t===200) g200=g
    if (t===250) bearing250=bearing
    if (t===500) {bearing500=bearing; x500=c.x-x}
    if (t===1000) {path=bearing; yaw=(c.heading-heading)*deg}
    lean=Math.max(lean,Math.abs(c.roll)*deg)
    slip=Math.max(slip,Math.abs(c.slip)*deg)
    yawPeak=Math.max(yawPeak,Math.abs(c.yawRate)*deg)
    if (t>=hold && (Math.abs(c.yawRate)*deg>3 || Math.abs(c.slip)*deg>1)) settle=t-hold
  }
  return { entry,gear,halfLock:halfLock||null,g30:g30||null,g60:g60||null,turn1:turn1||null,
    metres1:metres1||null,yaw1:yaw1||null,g100,g200,front100,bearing250,bearing500,x500,path,
    yaw,lean,slip,yawPeak,settle,final:angle(direction(c)-course)*deg,run:z-c.z }
}

// Abrupt lane-change attempt with W held. Detect the actual rolling path
// changing curvature as well as the nose passing through zero yaw rate.
interface Reversal { first?:number, hold?:number, coast?:number, after?:number }
function reverse(body:Body,speed:number,ground:Ground,
  {first=400,hold=400,coast=0,after=0}:Reversal={}) {
  const c=approach(body,speed,ground)
  const origin=c.x, course=direction(c)
  let yawCross=0, pathCross=0, slip=0, maxG=0, lateral=0, settle=0, end=0, overrun=0
  let sustained=0, negative=0, front=0, rear=0, rack=0, at200=0
  for(let i=0;i<ticks(3000);i++){
    const t=ms(i+1), before=direction(c)
    const power=(i<ticks(first)||i>=ticks(first+coast)) &&
      (i<ticks(first+hold)||i>=ticks(first+hold+after))
    step(c,ground,i<ticks(first)?1:i<ticks(first+hold)?-1:0,power)
    const g=angle(direction(c)-before)*c.speed/(9.81*dt)
    if(t>first && !yawCross && c.yawRate<0) yawCross=t-first
    if(t>first && !pathCross && g<-.03) pathCross=t-first
    // A front-tyre transient can briefly exceed 0.1 g as the rack crosses
    // centre, then return to the original direction. Require 150 ms of
    // continuous leftward force before crediting a held change of course.
    negative=t>first && t<=first+hold && g<-.1 ? negative+1 : 0
    if(!sustained && negative>=ticks(150)) sustained=ms(i+2-ticks(150))-first
    if(t===first+200) {
      const [fl,fr,rl,rr]=c.wheels
      front=(fl.lateral+fr.lateral)/(9.81*c.spec.mass)
      rear=(rl.lateral+rr.lateral)/(9.81*c.spec.mass)
      rack=c.steer*deg
      at200=c.slip*deg
    }
    if(t===first+hold) overrun=angle(direction(c)-course)*deg
    lateral=Math.max(lateral,c.x-origin)
    maxG=Math.max(maxG,Math.abs(g))
    slip=Math.max(slip,Math.abs(c.slip)*deg)
    if(t>=first+hold && (Math.abs(c.slip)*deg>1 || Math.abs(c.yawRate)*deg>3)) settle=t-(first+hold)
    if(t>2500) end=Math.max(end,Math.abs(c.slip)*deg)
  }
  return { yawCross:yawCross||null,pathCross:pathCross||null,sustained:sustained||null,
    front,rear,rack,at200,slip,maxG,lateral,settle,overrun,end,exit:angle(direction(c)-course)*deg }
}

// Use a fixed geometric approach and a series of independent keypresses.
// W for 400 ms before the first possible steering input. Delays in 100 ms
// steps. Keep the steering key down, hold W or lift at steering onset.
// Score the entry through a point about 450 ms beyond the apex.
const bends=[
  {id:'rutsker',speed:60, start:530, apex:563, end:571, sign:1},
  {id:'summit',speed:100, start:1544, apex:1595, end:1608, sign:1},
  {id:'kirke',speed:150, start:4771, apex:4841, end:4860, sign:-1}
]
function corner(body:Body, bend:typeof bends[number], gas:boolean) {
  const { id, speed, start, apex, end, sign }=bend
  const line=events.find(e=>e.id===id)!.line
  const p=sample(line,start,-sign)
  const runs=[]
  for(let delay=0;delay<=1000;delay+=100) {
    const c=new Car(body).reset(p.x,p.z,p.heading,island.ground,speed/3.6)
    let s=start, margin=Infinity, peak=0, error=0, aim=0, apexSpeed=0, at=0, edge=''
    for(let i=0;i<ticks(5000) && s<end;i++) {
      const steering=i>=ticks(400+delay)
      if(i===ticks(400+delay)) at=c.speed*3.6
      step(c,island.ground,steering?sign:0,!steering||gas)
      const q=project(line,c.x,c.z,s)
      s=q.s
      if(!apexSpeed && s>=apex) apexSpeed=c.speed*3.6
      const h=c.heading-q.heading
      const extent=.5*(Math.abs(Math.cos(h))*c.spec.width+Math.abs(Math.sin(h))*c.spec.length)
      const clear=.5*sample(line,s).width-Math.abs(q.offset)-extent
      margin=Math.min(margin,clear)
      if(!edge && clear<0) edge=q.offset*sign<0?'wide':'cut'
      peak=Math.max(peak,Math.abs(c.slip)*deg)
      error=angle(direction(c)-q.heading)*deg*sign
      aim=q.offset*sign
    }
    const clean=s>=end && margin>=0 && peak<=30 && Math.abs(error)<=15
    runs.push({ delay,clean,margin,peak,error,aim,apexSpeed,at,edge })
  }
  const wins=runs.filter(r=>r.clean)
  return { id,speed,gas,passes:wins.length,latest:wins.at(-1)?.delay??null,
    wide:runs.filter(r=>r.edge==='wide').length,cut:runs.filter(r=>r.edge==='cut').length,
    runs }
}

// Raw should let a deliberate handbrake entry keep rotating while a quick
// coasting direction change should remain recoverable without a second slide.
function rawTest(body:Body) {
  function run(hold:number,parking:boolean) {
    const c=new Car(body).reset(0,0,0,dry,(parking?80:105)/3.6)
    const length=parking?250+hold:3000
    let lock=0, peak=0
    for(let i=0;i<ticks(length);i++) {
      const steer=parking || i<ticks(hold)?1:i<ticks(hold*2)?-1:0
      const handbrake=parking && i>=ticks(250)
      c.step({steer,handbrake,throttle:+(!parking && i>=ticks(hold*2+500)),brake:0,
        steerResponse:steering?.response,cornerHelp:raw.cornerHelp,stability:raw.stability},dry)
      if(handbrake && Math.abs(c.wheels[2].tread)<.75 && Math.abs(c.wheels[3].tread)<.75) lock+=dt
      peak=Math.max(peak,Math.abs(c.slip)*deg)
    }
    return {hold,peak,lock,heading:c.heading*deg}
  }
  return {change:[400,450,500].map(t=>run(t,false)),brake:[300,600,1000].map(t=>run(t,true))}
}

function review(body:Body) {
  // Only test 200 when full throttle can reach the marker on level ground.
  const speeds=[60,100,150,...(['sprint','dune','rally'].includes(body)?[]:[200])]
  return { body, raw:rawTest(body), steps:speeds.map(speed=>({speed,held:turn(body,speed),lift:turn(body,speed,1000,false),
      tap:turn(body,speed,100),reverse:reverse(body,speed,dry),longReverse:reverse(body,speed,dry,{hold:1000})})),
    short:turn(body,100,50),long:turn(body,100,150),wet:reverse(body,100,wet),
    liftReverse:reverse(body,100,dry,{coast:200}),wetEase:reverse(body,100,wet,{after:750}),
    low:[55,60,65].map(speed=>({speed,held:reverse(body,speed,dry,{first:500,hold:500}),
      wet:reverse(body,speed,wet),wetEase:reverse(body,speed,wet,{after:750})})),
    bends:bends.flatMap(b=>[corner(body,b,true),corner(body,b,false)]) }
}
const rows=bodies.map(review)
if (args.includes('--verify')) for (const r of rows) {
  const c=r.steps.find(s=>s.speed===100)!
  assert.ok(r.short.final>0 && c.tap.final>r.short.final && r.long.final>c.tap.final,r.body+' non-progressive taps')
  assert.ok(r.short.final<.8 && c.tap.final<2.25 && r.long.final<6,r.body+' over-sensitive taps')
  assert.ok(c.reverse.slip<13 && r.wet.slip<18 && c.reverse.end<3,r.body+' unstable lane change')
  assert.ok(r.wetEase.end<3 && r.low.every(s=>s.wetEase.end<4),r.body+' wet throttle lift left the car sliding')
  assert.ok(r.low.every(s=>Math.abs(s.held.exit)<12),r.body+' excessive rotation after a powered low-speed reversal')
  // The RWD cars can hold a slide after the keys come up. Check trajectory
  // and slip separately at 60, both for a flick and for the longer press.
  const slow=r.low.find(s=>s.speed===60)!
  assert.ok(Math.abs(slow.held.exit)<7 && slow.held.slip<15 && slow.held.end<6,
    r.body+' unstable 60 km/h powered reversal at 500 ms per key')
  for(const s of r.raw.change)
    assert.ok(s.peak<12,r.body+' Raw steering reversal induced a slide at '+s.hold+' ms per key')
  const [short,mid,long]=r.raw.brake
  assert.ok(long.heading>50 && long.heading>mid.heading && mid.heading>short.heading &&
    long.lock>.75,r.body+' Raw handbrake no longer locks or rotates progressively')
  for (const s of r.steps) {
    const tag=r.body+' '+s.speed
    assert.ok(s.held.g30 && s.held.turn1 && s.held.x500>0,tag+' no response')
    assert.ok(s.longReverse.yawCross && s.longReverse.sustained,tag+' cannot reverse course')
    if(s.speed===60) assert.ok(Math.abs(s.reverse.exit)<7 && s.reverse.slip<12 && s.reverse.end<6,
      tag+' unstable powered reversal at 400 ms per key')
    if (s.speed>=100) {
      assert.ok(s.reverse.end<3 && s.reverse.slip<13,tag+' unstable after steering release')
      // Initial lateral force and actual travel are separate from rotating
      // the chassis. Require both, and keep enough margin for the truck.
      assert.ok(s.held.g30<=200 && s.held.x500>=.30,tag+' initial load or lateral travel too slow')
      assert.ok(s.reverse.yawCross && s.reverse.yawCross<=250,tag+' slow change of yaw direction')
      assert.ok(s.longReverse.sustained<=475,tag+' delayed opposite cornering force')
      assert.ok(Math.abs(s.reverse.exit)<6,tag+' excessive departure after a left/right pair')
    }
    if (r.body==='gt' && (s.speed===100 || s.speed===200)) {
      const fast=s.speed===200
      assert.ok(s.held.g30<=(fast?160:140) && s.held.turn1<=(fast?325:225),tag+' steering latency')
      assert.ok(s.held.x500>=(fast ? .42 : .44),tag+' little movement under power')
      assert.ok(s.longReverse.sustained<=(fast?400:375),tag+' sluggish held reversal')
    }
  }
  for(const bend of r.bends) if(bend.gas && bend.speed>=100)
    assert.ok(bend.passes>=2,r.body+' too narrow a power-on entry at '+bend.id)
}
if(args.includes('--json'))console.log(JSON.stringify(rows))
else {
  for(const speed of [60,100,150,200]){
    console.log('Sport W at '+speed+' km/h')
    console.table(rows.flatMap(r=>{
      const s=r.steps.find(v=>v.speed===speed)
      if(!s)return []
      const {held:h,reverse:v}=s
      return [{car:r.body,half:h.halfLock,g30:h.g30,course1:h.turn1,at250:+h.bearing250.toFixed(2),
        x500:+h.x500.toFixed(2),path:+h.path.toFixed(2),lift:+s.lift.path.toFixed(2),tap:+s.tap.final.toFixed(2),
        yaw:v.yawCross,course:v.pathCross,heldLeft:s.longReverse.sustained,slip:+v.slip.toFixed(2),settle:v.settle}]
    }))
  }
  console.table(rows.flatMap(r=>r.bends.map(b=>({car:r.body,bend:b.id,kmh:b.speed,W:b.gas,
    wins:b.passes,latest:b.latest,wide:b.wide,cut:b.cut}))))
}
