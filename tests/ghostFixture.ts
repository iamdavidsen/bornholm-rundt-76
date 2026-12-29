import type {TestContext} from 'node:test'
import {sample} from '../src/race/line'
import {framesPerSecond,stride,type GhostRun} from '../src/race/ghost'
import type {Event as Race} from '../src/race/events'
import {VEHICLES} from '../src/render/vehicles'
import type {Body} from '../src/drive/spec'
import {world} from './world'
export const {events,island,network}=world()
export const e=events[0]
export function tape(body:Body,time=15,event=e,id=VEHICLES.find(v=>v.body===body)!.id):GhostRun{
  const n=framesPerSecond*time
  const frames=new Float32Array(stride*(n+1))
  const gates=event.gates.map((_,i)=>time*(i+1)/event.gates.length)
  for(let f=0;f<=n;f++){
    const p=sample(event.line,event.length*f/n)
    const o=f*stride
    frames[o]=f/framesPerSecond
    frames[o+1]=p.x
    frames[o+3]=p.z
    frames[o+9]=p.s
  }
  return {course:event.id,driver:id,gates,time,frames}
}

// Serialize browser-like IDB transactions. Tests may suspend a transaction
// while they change their selection or beat their own ghost.
export function storage(t:TestContext){
  const before=Object.getOwnPropertyDescriptor(globalThis,'indexedDB')
  const rows=new Map<string,ArrayBuffer>()
  let busy=false,blocked=false,abort=false
  const queue:(()=>void)[]=[]
  function pump(){
    if(busy||blocked||!queue.length)return
    busy=true
    queueMicrotask(()=>{queue.shift()!();busy=false;pump()})
  }
  const database={
    close(){},
    transaction(store:string,access:string){
      if(store!=='records')throw Error('Unexpected store')
      const commands:(()=>void)[]=[]
      let pending:Map<string,ArrayBuffer>
      const tx={
        oncomplete:()=>{},onabort:()=>{},
        objectStore(name:string){
          if(name!==store)throw Error('Unexpected store')
          return {
            get(key:string){
              const request={result:undefined as ArrayBuffer|undefined,onsuccess:()=>{}}
              commands.push(()=>{request.result=pending.get(key)?.slice(0);request.onsuccess()})
              return request
            },
            put(bytes:ArrayBuffer,key:string){
              if(access!=='readwrite')throw Error('Read-only')
              commands.push(()=>pending.set(key,bytes.slice(0)))
            }
          }
        }
      }
      queue.push(()=>{
        pending=new Map(rows)
        while(commands.length)commands.shift()!()
        if(abort){abort=false;tx.onabort();return}
        if(access==='readwrite')for(const [key,data] of pending)rows.set(key,data)
        tx.oncomplete()
      })
      pump()
      return tx
    }
  }
  const factory={open(name:string,version:number){
    if(name!=='bornholm.rundt.76.times'||version!==1)throw Error('Unexpected schema')
    const open={result:database,onsuccess:()=>{}}
    queueMicrotask(()=>open.onsuccess())
    return open
  }}
  Object.defineProperty(globalThis,'indexedDB',{value:factory,configurable:true})
  t.after(()=>{if(before)Object.defineProperty(globalThis,'indexedDB',before);else Reflect.deleteProperty(globalThis,'indexedDB')})
  return {rows,lock:()=>{blocked=true},unlock:()=>{blocked=false;pump()},fail:()=>{abort=true}}
}
