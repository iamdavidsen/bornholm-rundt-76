/** Hydraulic switch and a short tungsten filament warm-up. Input is the
 * actual service-brake pressure, including the pedal on a rival car. */
export class StopLamp {
  private last=NaN
  private source?:object
  private closed=false
  private until=0
  private heat=0
  level=0
  sample(pressure:number,time?:number,source?:object){
    const dt=(time??NaN)-this.last
    // On a time jump, a static display or a replacement vehicle, take
    // the photographed state directly. Paused frames retain their light.
    const snap=!(dt>=0&&dt<=.21)||source!==this.source
    this.last=time??NaN
    this.source=source
    if(snap){
      this.closed=pressure>=.052
      this.until=time??0
    }else if(pressure>=(this.closed?.018:.052)){
      // Releasing and reapplying a chattering pedal between ticks cannot
      // extinguish a hot filament. Keep even a quick tap legible.
      this.until=Math.max(this.until,this.last+(this.closed?.05:.132))
      this.closed=true
    }else if(this.last>=this.until)this.closed=false
    const target=this.closed?1:0
    if(snap)this.heat=target
    else if(this.heat!==target){
      this.heat+=(target-this.heat)*(1-Math.exp(-dt*(this.closed?33:26)))
      if(Math.abs(this.heat-target)<.03125)this.heat=target
    }
    return this.level=Math.round(this.heat*16)/16
  }
}
