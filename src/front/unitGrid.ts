import type {Actor} from './combat'

/** One broad phase for the whole ground tick. A bucket contains references,
 * so the narrow phase still sees the latest pose and live/dead state. Pad
 * searches by a vehicle step for actors that crossed a boundary this tick. */
export class UnitGrid {
  private readonly cells=new Map<number,Actor[]>()
  private readonly used:Actor[][]=[]
  readonly hulls:Actor[]=[]
  refresh(units:Actor[]){
    for(const cell of this.used)cell.length=0
    this.used.length=this.hulls.length=0
    for(const a of units){
      if(a.hp<=0||a.state==='mounted')continue
      if(a.vehicle)this.hulls.push(a)
      // Riders may dismount this tick.
      const id=(a.x>>7)+((a.z>>7)<<12)
      let cell=this.cells.get(id)
      if(!cell)this.cells.set(id,cell=[])
      if(!cell.length)this.used.push(cell)
      cell.push(a)
    }
  }

  near(x:number,z:number,r:number,out:Actor[]){
    const left=(x-r-5)>>7,right=(x+r+5)>>7,first=(z-r-5)>>7,last=(z+r+5)>>7
    out.length=0
    for(let j=first;j<=last;j++)for(let i=left;i<=right;i++){
      const cell=this.cells.get(i+(j<<12))
      if(cell)for(const unit of cell)out.push(unit)
    }
    return out
  }
}
