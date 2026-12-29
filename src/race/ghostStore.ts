import type {Body} from '../drive/spec'
import {VEHICLES} from '../render/vehicles'
import type {Event as RaceEvent} from './events'
import {readGhost,writeGhost,type GhostRun} from './ghost'

export interface GhostBoard {
  overall:GhostRun|null
  current:GhostRun|null
}
type Save={run:GhostRun,bytes:ArrayBuffer}
const model=(run:GhostRun)=>VEHICLES[run.driver].body
// Keep the original key and file format readable by earlier builds.
const slot=(course:string,body?:Body)=>body?course+':'+body:course

/** The fastest run for the whole course and for each factory chassis.
 * The career save and guest imports are separate from these records. */
export class GhostStore{
  private cache=new Map<string,GhostRun>()
  private active=0
  private connection?:Promise<IDBDatabase|null>
  persistent=true
  atLimit=false
  constructor(private readonly memoryLimit=64*1024*1024){}
  private database(){
    return this.connection??=new Promise<IDBDatabase|null>(resolve=>{
      let done=false
      const finish=(db:IDBDatabase|null)=>{
        if(done){db?.close();return}
        done=true
        clearTimeout(deadline)
        if(!db)this.persistent=false
        else db.onversionchange=()=>{db.close();this.connection=undefined}
        resolve(db)
      }
      const deadline=setTimeout(()=>finish(null),2500)
      try{
        const open=indexedDB.open('bornholm.rundt.76.times',1)
        open.onupgradeneeded=()=>open.result.createObjectStore('records')
        open.onerror=open.onblocked=()=>finish(null)
        open.onsuccess=()=>finish(open.result)
      }catch{finish(null)}
    })
  }
  private read(buffer:unknown,event:RaceEvent,body?:Body){
    if(!(buffer instanceof ArrayBuffer))return null
    try{
      const run=readGhost(buffer,[event])
      return !body||model(run)===body?run:null
    }catch{return null}
  }
  // An older read can complete after a new race. Never replace a faster
  // in-memory result, including one we couldn't save on this device.
  private remember(run:GhostRun|null,attempt?:GhostRun){
    if(!run)return
    for(const key of [run.course,slot(run.course,model(run))]){
      const old=this.cache.get(key)
      const keep=old&&(old.time<run.time||old.time===run.time&&old!==attempt)
      this.cache.delete(key)
      this.cache.set(key,keep?old:run)
    }
  }
  cached(event:RaceEvent,body?:Body){return this.cache.get(slot(event.id,body))??null}
  async best(event:RaceEvent,body?:Body){
    await this.sync(event,body)
    return this.cached(event,body)
  }
  async board(event:RaceEvent,body:Body):Promise<GhostBoard>{
    await this.sync(event,body)
    return {overall:this.cached(event),current:this.cached(event,body)}
  }
  async keep(event:RaceEvent,run:GhostRun){
    this.atLimit=false
    if(run.course!==event.id||!VEHICLES[run.driver])return false
    const body=model(run),prior=this.cached(event,body)
    if(prior&&prior.time<=run.time)return false
    const bytes=writeGhost(run,event)
    if(!this.read(bytes,event))return false
    // A private window may have no database. Reserve room for the new
    // recording without throwing away another model's only copy.
    let used=run.frames.byteLength
    for(const entry of new Set(this.cache.values())){
      if(entry!==prior)used+=entry.frames.byteLength
    }
    if(used>this.memoryLimit&&(!this.persistent||!await this.database())){
      this.atLimit=true
      return false
    }
    this.remember(run)
    return this.sync(event,body,{run,bytes})
  }
  private async sync(event:RaceEvent,body?:Body,save?:Save){
    this.active++
    try{
      const db=await this.database()
      return db?await this.transaction(db,event,body,save):false
    }finally{
      if(--this.active===0&&this.persistent)this.trim()
    }
  }
  // 190 very long recordings could occupy hundreds of megabytes. Keep
  // recently used tapes, counting a shared overall and car best once.
  // Never evict unsaved records or interrupt an in-flight transaction.
  private trim(){
    const seen=new Set<GhostRun>()
    let bytes=0
    for(const [key,run] of [...this.cache].reverse()){
      if(seen.has(run))continue
      if(bytes+run.frames.byteLength>12*1024*1024){this.cache.delete(key);continue}
      bytes+=run.frames.byteLength
      seen.add(run)
    }
  }
  private transaction(db:IDBDatabase,event:RaceEvent,body?:Body,save?:Save){
    return new Promise<boolean>(resolve=>{
      try{
        const tx=db.transaction('records',save?'readwrite':'readonly')
        let updated=false
        tx.oncomplete=()=>resolve(updated)
        tx.onabort=()=>{this.persistent=false;resolve(false)}
        const records=tx.objectStore('records')
        const leader=records.get(event.id)
        const key=slot(event.id,body)
        const car=body?records.get(key):leader
        // Requests run in submission order, in one snapshot. Compare on disk
        // before writing, even if a different tab has just set a record.
        car.onsuccess=()=>{
          const overall=this.read(leader.result,event)
          const current=body?this.read(car.result,event,body):null
          this.remember(overall,save?.run)
          this.remember(current,save?.run)
          if(!save||current&&current.time<=save.run.time||
             overall&&model(overall)===body&&overall.time<=save.run.time)return
          updated=true
          records.put(save.bytes,key)
          if(overall&&overall.time<=save.run.time)return
          if(overall&&model(overall)!==body){
            // A pre-upgrade personal best may be the only copy of that
            // model's run. Archive it atomically before handing over first.
            const former=slot(event.id,model(overall)),old=records.get(former)
            old.onsuccess=()=>{
              const prior=this.read(old.result,event,model(overall))
              if(!prior||prior.time>overall.time)records.put(leader.result,former)
            }
          }
          records.put(save.bytes,event.id)
        }
      }catch{this.persistent=false;resolve(false)}
    })
  }
}
