/** A 60 Hz stopwatch on a 144 Hz display produces a repeated sequence of
 * two and three refreshes per frame. Align to a small whole number of
 * refreshes when that can give a rate close to the 60 fps target. Never
 * queue a burst of catch-up renders after missing a frame. */
export class FramePacer {
  private previous=-1
  private drawn=-1
  private due=-1
  private readonly intervals=new Float64Array(36)
  private count=0
  private interval=0
  private tolerance=0
  reset(){
    this.drawn=this.due=this.previous=-1
    this.count=0
  }
  private observe(now:number){
    const elapsed=now-this.previous
    const first=this.previous<0
    this.previous=now
    if(first||elapsed<1.8||elapsed>25)return
    this.intervals[this.count++]=elapsed
    if(this.count<this.intervals.length)return
    this.count=0
    // A missed callback is a multiple of the refresh interval. Use a
    // frequent short interval, never the single shortest timestamp.
    const timings=this.intervals.sort()
    const period=timings[9]
    let same=0,sum=0
    for(const t of timings)if(Math.abs(t-period)<.42){same++;sum+=t}
    if(same<14){this.interval=0;return}
    const step=sum/same
    const slots=Math.max(1,Math.floor(1000/(58.6*step)))
    const interval=slots*step
    // At unusually spaced or variable rates keep the normal time cap.
    this.interval=interval>=1000/85?interval:0
    this.tolerance=.38*step
  }
  draw(now:number,live:boolean){
    this.observe(now)
    if(live&&this.interval){
      if(this.drawn>=0&&now-this.drawn<this.interval-this.tolerance)return false
      this.due=now+1000/60
    }else{
      const limit=live?1000/60:1000/20
      if(this.due>=0 && now<this.due-.8)return false
      // Retain a fractional remainder on displays without a close divisor.
      // Rebase after a long interruption so the next interval is a full one.
      this.due=this.due<0||now-this.due>limit*.72 ? now+limit : this.due+limit
    }
    this.drawn=now
    return true
  }
}
