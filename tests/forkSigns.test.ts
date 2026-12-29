import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import type {Mesh,Object3D} from 'three/webgpu'
import type {Drive} from '../src/race/drive'
import type {Car} from '../src/drive/physics'
import {sample} from '../src/race/line'
import {splitEvent,splitSpacing,type SplitChoice} from '../src/race/split'
import {RaceDay} from '../src/render/raceDay'
import {island,net,obstacles} from './defence-terrain'

test('Split Second signs stay on their verges and both routes survive replay cuts',t=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'document')
  const labels:string[]=[]
  const screen={
    save(){},restore(){},clip(){},translate(){},scale(){},transform(){},beginPath(){},arc(){},
    closePath(){},fill(){},rect(){},fillRect(){},moveTo(){},lineTo(){},createPattern(){},
    measureText(s:string){return {width:s.length*25}},fillText(s:string){labels.push(s)},
    createLinearGradient(){return {addColorStop(){}}},putImageData(){},
    createImageData(w:number,h:number){return {data:new Uint8ClampedArray(w*h*4)}}
  }
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>screen})}})
  t.after(()=>{
    if(saved)Object.defineProperty(globalThis,'document',saved)
    else Reflect.deleteProperty(globalThis,'document')
  })
  const day=new RaceDay(island),event=splitEvent(net)
  assert(event.special?.kind==='split')
  const {plan}=event.special,{fork,first,shared,tarmac,gravel}=plan
  for(const name of ['SPLIT','SECOND','TARMAC','GRAVEL','35 KM/H','200 m','120 m','MERGE'])assert(labels.includes(name),name)
  const marker={x:0,z:0},away={marker}
  const walk={obstacles,crossring:away,exhibition:away,starts:[event],car:event.marker}
  day.update(walk as unknown as Drive)
  const site=(key:string)=>{
    const node=day.group.getObjectByName(event.id+'/'+key)
    assert(node?.visible,key)
    return node
  }
  site('entry')
  const drive={...walk,session:{event,split:plan,player:{way:'tarmac'},elapsed:17}} as unknown as Drive
  const visit=(s:number,way:SplitChoice)=>{
    const path=way==='gravel'?gravel:tarmac
    const car=sample(path.line,s) as unknown as Car
    const next=path.gates.filter(g=>g.s<s).length
    day.update(drive,{car,next,player:{way}})
    return day.group.children.filter(child=>child.visible)
  }
  const clean=(node:Object3D)=>{
    const body=node.getObjectByName('Rundt • temporary structures') as Mesh
    for(const a of Object.values(body.geometry.attributes))assert(a.array.every(Number.isFinite),node.name)
    const p=body.geometry.getAttribute('position')
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i),h=p.getY(i)-island.height(x,z)
      if(h>=4)continue
      assert(island.shoulder(x,z)>.087,node.name+' over road at '+x+', '+z)
      assert(!obstacles.at(x,z,.075),node.name+' clipping a prop at '+x+', '+z)
    }
  }
  visit(0,'open')
  const start=site('launch/'+event.field)
  const line=sample(event.line,3+(event.field-1)*splitSpacing+6.96)
  const bar=(start.getObjectByName('Rundt • starting lights') as Mesh).geometry.boundingSphere!
  assert(Math.hypot(bar.center.x-line.x,bar.center.z-line.z)<.5)
  visit(fork-169,'open')
  clean(site('fork'))
  const gate=(j:number,arm:SplitChoice)=>site('control/'+j+'/'+arm)
  const a=gate(first,'tarmac'),b=gate(first,'gravel')
  assert.notEqual(a,b)
  for(const way of ['gravel','tarmac','open'] as const){
    visit(fork+12,way)
    assert.equal(gate(first,'tarmac'),a)
    assert.equal(gate(first,'gravel'),b)
  }
  // The live car is on tarmac. A replay of the gravel route needs its
  // own warning boards and must drop them when seeking to tarmac.
  const signs=visit(fork+309,'gravel').filter(c=>c.name.includes('/warning/gravel/'))
  assert.equal(signs.length,1)
  clean(signs[0])
  visit(fork+309,'tarmac')
  assert(!signs[0].visible)
  visit(fork+309,'gravel')
  assert(signs[0].visible)
  for(const way of ['gravel','tarmac'] as const){
    const path=plan[way]
    for(let j=first;j<shared;j++){
      visit(path.gates[j].s-12,way)
      clean(gate(j,way))
    }
    visit(path.merge-105,way)
    for(const arm of ['tarmac','gravel'] as const)gate(shared-1,arm)
    visit(path.merge+19,way)
    site('control/'+shared)
    const boards=visit(path.length-550,way)
    assert(boards.some(b=>b.name.startsWith('split/warning/')),way+' final braking boards')
    visit(path.length-16,way)
    site('line/'+(path.gates.length-1))
  }
  for(let i=0;i<30;i++)visit(12,'open')
  assert(day.group.children.length<=14)
  visit(fork-169,'open')
  clean(site('fork'))
})
