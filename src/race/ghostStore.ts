import type {Event as RaceEvent} from './events'
import {readGhost,writeGhost,type GhostRun} from './ghost'

/** One personal ghost per course. IndexedDB leaves the small JSON career
 * independent of large runs, account imports and the localStorage quota.
 * Disabled storage and private windows can still race and exchange files. */
export class GhostStore{
  private cache=new Map<string,GhostRun|null>()
  private connection?:Promise<IDBDatabase|null>
  persistent=true
  private database(){
    return this.connection??=new Promise<IDBDatabase|null>(resolve=>{
      let done=false
      const finish=(db:IDBDatabase|null)=>{
        if(done){db?.close();return}
        done=true
        clearTimeout(deadline)
        if(!db)this.persistent=false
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
  private read(buffer:unknown,event:RaceEvent){
    try{return buffer instanceof ArrayBuffer?readGhost(buffer,[event]):null}catch{return null}
  }
  cached(event:RaceEvent){return this.cache.get(event.id)??null}
  async best(event:RaceEvent){
    if(this.cache.has(event.id))return this.cached(event)
    const db=await this.database()
    if(!db)return this.cached(event)
    const result=await new Promise<GhostRun|null>(resolve=>{
      try{
        const get=db.transaction('records','readonly').objectStore('records').get(event.id)
        get.onsuccess=()=>resolve(this.read(get.result,event))
        get.onerror=()=>{this.persistent=false;resolve(null)}
      }catch{this.persistent=false;resolve(null)}
    })
    if(!this.cache.has(event.id))this.cache.set(event.id,result)
    return this.cached(event)
  }
  async keep(event:RaceEvent,run:GhostRun){
    if(run.course!==event.id)return false
    const old=this.cached(event)
    if(old&&old.time<=run.time)return false
    this.cache.set(event.id,run)
    const db=await this.database()
    if(!db)return false
    // A faster finish from another tab wins even if both tabs started
    // from an empty board. The read and write share one transaction.
    return new Promise<boolean>(resolve=>{
      try{
        const tx=db.transaction('records','readwrite')
        tx.oncomplete=()=>resolve(true)
        tx.onabort=()=>{this.persistent=false;resolve(false)}
        const records=tx.objectStore('records')
        const get=records.get(event.id)
        get.onsuccess=()=>{
          const best=this.read(get.result,event)
          if(!best||best.time>run.time)records.put(writeGhost(run,event),event.id)
          else if((this.cached(event)?.time??Infinity)>best.time)this.cache.set(event.id,best)
        }
      }catch{this.persistent=false;resolve(false)}
    })
  }
}
