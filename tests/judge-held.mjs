/**
 * Does the car keep turning in the commanded direction while the driver
 * holds W+D? Check chassis rotation AND the car's actual path. Run with
 * node --import tsx tests/judge-held.mjs [revision] [--mode=Sport] [--strict]
 * Every run covers all three modes. The selector chooses the detailed
 * traces and analogue sweep. Strict checks always cover Sport and Assisted.
 */
import {mkdirSync,writeFileSync} from 'node:fs'
import {chosen,modes,aids} from './judge-modes.mjs'
import {Car,SPECS,FIXED_DT as dt} from '../src/drive/physics.ts'

const label=process.argv.slice(2).find(a=>!a.startsWith('--'))||'current'
mkdirSync('artifacts',{recursive:true})
const deg=180/Math.PI
const ticks=s=>Math.round(s/dt)
const angle=a=>Math.atan2(Math.sin(a),Math.cos(a))
const peak=(arr,key)=>Math.max(...arr.map(x=>Math.abs(x[key])))
const min=(arr,key)=>Math.min(...arr.map(x=>x[key]))
const cars=Object.keys(SPECS)
const rows=[], traces={}, sweep=[]
const steerTime=3

function hold(body,kmh,surface,mode=chosen,steer=1) {
  const ground=()=>({height:0,surface})
  const c=new Car(body).reset(0,0,0,ground,kmh/3.6)
  const press={throttle:1,brake:0,steer,handbrake:0,...aids(mode)}
  const release={...press,throttle:0,steer:0}
  const active=[], recovery=[]
  let head=0, path=0, high=0, rebound=0, wrongTime=0, flips=0, negative=false
  for(let i=1;i<=ticks(steerTime+1.25);i++){
    const h=c.heading, a=Math.atan2(c.vx,-c.vz)
    const holding=i<=ticks(steerTime)
    c.step(holding?press:release,ground)
    const turn=angle(Math.atan2(c.vx,-c.vz)-a)*deg
    head+=angle(c.heading-h)*deg
    path+=turn
    const row={t:i*dt,kmh:c.speed*3.6,head,path,yaw:c.yawRate*deg,pathRate:turn/dt,
      slip:c.slip*deg,steer:c.steer*deg,gas:c.throttle,brake:c.brake}
    if(holding){
      active.push(row)
      high=Math.max(high,head)
      rebound=Math.max(rebound,high-head)
      if(row.yaw< -1) {
        wrongTime+=dt
        if(!negative)flips++
        negative=true
      } else if(row.yaw>1)negative=false
    }else recovery.push(row)
  }
  const afterEntry=active.slice(ticks(.35))
  const final=active.at(-1),end=recovery.at(-1)
  if(steer===1 && [120,150].includes(kmh) && mode===chosen)
    traces[[body,kmh,surface].join('-')]=[...active,...recovery]
  return {body,kmh,surface,mode:mode.name,...aids(mode),steer,
    yawMin:min(afterEntry,'yaw'),pathRateMin:min(afterEntry,'pathRate'),
    reverseYaw:Math.min(0,min(active,'yaw')),reverseMs:active.filter(x=>x.yaw<0).length*dt*1000,
    rackMin:min(afterEntry,'steer'),peakSlip:peak(active,'slip'),
    flips,wrongTime,rebound,exit:final.kmh,heading:final.head,path:final.path,
    peakYaw:peak(active,'yaw'),postYaw:end.yaw,postSlip:end.slip,postTurn:end.head-final.head}
}

for(const body of cars){
  for(const surface of ['asphalt','gravel'])for(const kmh of [60,90,120,150,180])
    for(const assist of modes) rows.push(hold(body,kmh,surface,assist))
  // Detect discontinuities in the analogue assist. A slow sweep in separate
  // runs leaves all other inputs and the initial vehicle state unchanged.
  let previous, biggest=0, at=0, least=Infinity
  for(let i=0;i<=100;i++){
    const r=hold(body,115,'asphalt',chosen,i/100)
    if(previous){
      const speedChange=Math.abs(r.exit-previous.exit)
      if(speedChange>biggest){biggest=speedChange;at=r.steer}
      least=Math.min(least,r.path-previous.path)
    }
    previous=r
  }
  const edge=[.669,.670,.671].map(s=>hold(body,115,'asphalt',chosen,s).exit)
  sweep.push({body,biggest,at,least,changeAcross067:edge[2]-edge[0]})
}
// A slide under power is intentional. In Sport the car still has to turn
// the way the driver asked, avoid a second swing and settle after release.
// In Raw this deliberately open-loop test never attempts a catch. Log spins
// separately and use judge-exit --sweep for the driver's recovery tests.
const policy={
  Sport:{limit:25,settle:true,strict:true},
  Assisted:{limit:12,settle:true,strict:true},
  Raw:{limit:50,settle:false,strict:false}
}
const speeds=[90,120,150]
const cases=rows.filter(x=>x.surface==='asphalt'&&speeds.includes(x.kmh))
const failures=[],advisories=[],reviews=[]
if(!cars.length)throw Error('Missing car specifications for held-steering review')
for(const [mode,rule] of Object.entries(policy)){
  const subset=cases.filter(x=>x.mode===mode)
  for(const body of cars)for(const kmh of speeds){
    const matches=subset.filter(x=>x.body===body&&x.kmh===kmh)
    if(matches.length!==1)throw Error('Missing or duplicated '+mode+' test for '+body+' at '+kmh+' km/h')
  }
  for(const x of subset){
    if(!Object.values(x).every(v=>typeof v!=='number'||Number.isFinite(v)))
      throw Error('Non-finite measurement for '+mode+' '+x.body+' at '+x.kmh+' km/h')
    const reasons=[]
    if(x.reverseYaw<0)reasons.push('reversed yaw')
    if(x.rebound>0)reasons.push('heading rebound')
    if(x.pathRateMin< -1)reasons.push('path turned left')
    if(x.peakSlip>rule.limit)reasons.push(mode==='Raw'?'uncorrected spin':'slip over '+rule.limit+' degrees')
    if(rule.settle&&(Math.abs(x.postYaw)>2||Math.abs(x.postSlip)>1))reasons.push('unsettled after release')
    if(reasons.length)(rule.strict?failures:advisories).push({...x,reasons})
  }
  const count=fn=>subset.filter(fn).length
  reviews.push({mode,tests:subset.length,slipLimit:rule.limit,peakSlip:peak(subset,'peakSlip'),
    overLimit:count(x=>x.peakSlip>rule.limit),reverseYaw:count(x=>x.reverseYaw<0),
    rebound:count(x=>x.rebound>0),pathReverse:count(x=>x.pathRateMin< -1),
    unsettled:rule.settle?count(x=>Math.abs(x.postYaw)>2||Math.abs(x.postSlip)>1):'manual',
    flags:[...failures,...advisories].filter(x=>x.mode===mode).length,advisoryOnly:!rule.strict})
}
const short=cases.filter(x=>x.mode===chosen.name)
if(!short.length)throw Error('No held-steering results for '+chosen.name)
const trim=(x,n)=>JSON.stringify(x,(_,v)=>typeof v==='number'?+v.toFixed(n):v)
writeFileSync('artifacts/judge-held-'+label+'.json',trim({label,mode:chosen.name,rows,traces,sweep,policy,reviews,failures,advisories},5)+'\n')
console.table(JSON.parse(trim(short.map(({body,kmh,yawMin,peakYaw,rackMin,peakSlip,wrongTime,rebound,exit,heading,path,postTurn})=>
  ({body,kmh,yawMin,peakYaw,rackMin,peakSlip,wrongTime,rebound,exit,heading,path,postTurn})),2)))
console.table(JSON.parse(trim(sweep,3)))
console.table(JSON.parse(trim(reviews,2)))
console.log('Sport and Assisted flags',failures.length,'of',cases.filter(x=>policy[x.mode].strict).length)
console.log('Raw uncorrected cases for review',advisories.length,'of',cases.filter(x=>x.mode==='Raw').length)
if(process.argv.includes('--strict') && failures.length)process.exitCode=1
