/**
 * Summarise the two fresh-save First Light captures and verify the actual
 * commands sent to the game. Both runs use Sport and never press Space.
 * Run from game/ with node --import tsx tests/judge-starter.mjs [label] [rush-label]
 */
import {readFileSync,writeFileSync} from 'node:fs'
import {world} from './world.ts'
import {project,sample} from '../src/race/line.ts'
import {SPECS} from '../src/drive/physics.ts'
import {modes} from './judge-modes.mjs'
import {strict as assert} from 'node:assert'

const label=process.argv[2]||'current',rushLabel=process.argv[3]||label
const line=world().events.find(e=>e.id==='fyr').line
const sport=modes.find(x=>x.name==='Sport')
const peak=(arr,key)=>Math.max(...arr.map(x=>Math.abs(x[key])))
const min=(arr,key)=>Math.min(...arr.map(x=>x[key]))
const time=(arr,fn)=>arr.reduce((s,f)=>s+(fn(f)?f.dt:0),0)
function read(mode,revision){
  const filename='artifacts/judge-'+mode+'-'+revision
  const {frames,marks,inputs,errors,performance}=JSON.parse(readFileSync(filename+'.json','utf8'))
  const stamp=key=>marks.find(m=>m.label===key).t
  const t0=stamp('film-start')
  const {width,length}=SPECS.gt
  const axle=(f,i,k)=>{
    const a=f.wheels[i],b=f.wheels[i+1]
    return (a[k]*a.load+b[k]*b.load)/Math.max(1,a.load+b.load)
  }
  function measure(f){
    const p=project(line,f.x,f.z,145,290)
    const h=f.heading*Math.PI/180-p.heading
    const extent=.5*(width*Math.abs(Math.cos(h))+length*Math.abs(Math.sin(h)))
    return {t:(f.t-t0)/1000,dt:f.dt,s:p.s,offset:p.offset,
      margin:sample(line,p.s).width*.5-extent-Math.abs(p.offset),kmh:f.kmh,surface:f.surface,
      steering:f.command.steer,throttle:f.gas,brake:f.brake,hand:f.hand,gear:f.gear,
      rack:f.rack,slip:f.slip,roll:f.roll,pitch:f.pitch,yaw:f.yaw,camera:f.cam,hit:f.impact,
      frontSpin:axle(f,0,'ratio'),rearSpin:axle(f,2,'ratio'),
      front:axle(f,0,'tyreAngle'),rear:axle(f,2,'tyreAngle'),
      brakeNm:f.wheels.reduce((s,w)=>s+w.brakeNm,0)}
  }
  const driving=frames.filter(f=>f.t>=stamp('start')&&f.t<=stamp('film-end'))
  assert.equal(errors.length,0)
  assert.ok(driving.length&&driving.every(f=>f.mode==='Sport'&&f.command.stability===sport.stability&&
    f.command.cornerHelp===sport.cornerHelp&&!f.command.handbrake))
  assert.ok(inputs.every(f=>f.key!=='Space'&&f.trusted))
  const power=driving.filter(f=>f.t>=stamp('power')&&f.t<=stamp('lift')).map(measure)
  const impact=power.find(f=>f.hit>0)
  const ahead=power.filter(f=>f.t<(impact?.t??Infinity))
  const road=ahead.filter(f=>f.surface==='asphalt')
  const peakFrame=road.reduce((p,x)=>x.slip>p.slip?x:p)
  const timeInSlide=time(road,x=>x.slip>8&&x.rear>x.front+2&&x.rearSpin>.08)
  return {filename,mode:'Sport',dt95:performance.timing.p95,fps:performance.fps,
    turn:measure(marks.find(m=>m.label==='turn')),reapply:power[0],peakFrame,
    timeOver8Ms:time(road,x=>x.slip>8),rearLedMs:timeInSlide,peakCamera:peak(road,'camera'),
    peakRoll:peak(road,'roll'),minMargin:min(ahead,'margin'),maxHandbrake:peak(ahead,'hand'),
    maxBrake:peak(ahead,'brake'),maxWheelBrakeNm:peak(ahead,'brakeNm'),
    firstOffRoad:ahead.find(f=>f.margin<0)??null,firstHit:impact??null,
    exit:ahead.find(f=>f.s>=260)??null}
}
const results={power:read('power',label),rush:read('rush',rushLabel)}
const json=JSON.stringify(results,(_,v)=>typeof v==='number'?+v.toFixed(4):v,2)
writeFileSync('artifacts/judge-starter-'+label+'.json',json+'\n')
console.table(Object.values(JSON.parse(json)).map(({filename,turn,peakFrame,peakCamera,peakRoll,rearLedMs,
  maxWheelBrakeNm,minMargin,firstHit,exit})=>({filename,turn:turn.kmh,slip:peakFrame.slip,peakCamera,peakRoll,
  rearLedMs,maxWheelBrakeNm,minMargin,contact:firstHit?.s??'None',exit:exit?.kmh??'—'})))
