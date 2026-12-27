/**
 * Reduce the four browser runs in Handling-review.md to a small report.
 * Run from game/ with node --import tsx tests/judge-summary.mjs [label]
 */
import {readFileSync,writeFileSync} from 'node:fs'
import {world} from './world.ts'
import {project,sample} from '../src/race/line.ts'
import {SPECS} from '../src/drive/physics.ts'

const label=process.argv[2]||'current'
const load=key=>JSON.parse(readFileSync('artifacts/judge-'+key+'.json','utf8'))
const rig=load('rig-'+label), bend=load('trim-'+label)
const forest='forest-rally-1-117-keys-'+label
const race=load(forest),unrecorded=load(forest+'clean')
const line=world().events.find(e=>e.id==='fyr').line
const mark=(a,label)=>a.marks.find(m=>m.label===label)
const windowOf=(a,start,end)=>a.frames.filter(f=>f.t>=mark(a,start).t&&f.t<=mark(a,end).t)
const peak=(arr,key)=>Math.max(...arr.map(x=>Math.abs(x[key])))
const min=(arr,key)=>Math.min(...arr.map(x=>x[key]))
const p95=a=>a.sort((x,y)=>x-y)[Math.floor(a.length*.95)]
const videoTime=(a,label)=>(mark(a,label).t-mark(a,'film-start').t)/1000
const timeStats=a=>({fps:1000*a.length/a.reduce((s,f)=>s+f.dt,0),p95ms:p95(a.map(f=>f.dt))})
const wheels=a=>{
  const all=windowOf(a,'film-start','film-end').flatMap(f=>f.wheels)
  const hits=all.filter(w=>w.hit)
  return {observations:all.length,grounded:hits.length,maxVerticalError:peak(hits,'viewGap'),maxHorizontalError:peak(hits,'mountError')}
}
const timings=a=>{
  const active=f=>f?.screen==='play'&&f.time>0
  const live=a.frames.filter(active)
  const inputs=a.inputs.filter(i=>/^Key[WASD]$/.test(i.key)&&active(a.frames[i.frame]))
  const end=mark(a,'race-end')
  return {...timeStats(live),eventToCallbackP95ms:p95(inputs.map(i=>a.frames[i.frame].t-i.t)),
    finalQuality:end.quality,metres:end.s,gates:end.next,resets:end.resets,rank:end.rank,
    leadMetres:live.find(x=>x.rank===1)?.s,peakSpeed:peak(live,'kmh'),peakImpact:peak(live,'impact')}
}
const corners=['95-135','105-135','105-190','115-135'].map(id=>{
  const frames=windowOf(bend,id+'-steer',id+'-end')
  const {width,length}=SPECS.gt
  const path=frames.map(f=>{
    const q=project(line,f.x,f.z,140,270),d=f.heading*Math.PI/180-q.heading
    const extent=.5*(width*Math.abs(Math.cos(d))+length*Math.abs(Math.sin(d)))
    return {...q,margin:sample(line,q.s).width*.5-Math.abs(q.offset)-extent}
  })
  return {id,startTime:videoTime(bend,id+'-steer'),turnIn:path[0].s,entryKmh:frames[0].kmh,
    maxOffset:peak(path,'offset'),minBodyMargin:min(path,'margin'),surfaces:[...new Set(frames.map(f=>f.surface))],
    peakRoll:peak(frames,'roll'),peakSlip:peak(frames,'slip'),peakCameraYaw:peak(frames,'cam'),
    reached260:path.at(-1).s>=260,endKmh:frames.at(-1).kmh}
})
const slide=windowOf(rig,'slide-pull','slide-settle')
const out={label,corners,side:{...wheels(rig),beforeLaunch:min(windowOf(rig,'film-start','side-launch'),'forward'),
    slidePeak:peak(slide,'slip'),slideEnd:slide.at(-1).slip},
  forest:{...wheels(race),video:timings(race),unrecorded:timings(unrecorded)}}
const json=JSON.stringify(out,(_,x)=>typeof x==='number'?+x.toFixed(5):x,2)
writeFileSync('artifacts/judge-summary-'+label+'.json',json+'\n')
console.log(json)
