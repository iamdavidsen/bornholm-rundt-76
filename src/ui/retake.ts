import type {Career} from '../profile'
import type {Retakes} from '../race/retake'
import type {RaceTape} from '../race/replay'
import {clamp,ease,formatTime,mix} from '../math'
import {bars,button,el,optSpeed,setText} from './elements'

/** Preview frames can move freely. A commit must always land on a
 * recorded integration boundary, even if the player skips the animation. */
export class RetakePanel {
  private cursor:number
  private from:number
  private duration=.88
  private elapsed=0
  private slider?:HTMLInputElement
  private changed=true
  index:number
  get target(){return this.states.at(this.index).elapsed}
  get moving(){return this.elapsed<this.duration}
  constructor(readonly states:Retakes,private tape:RaceTape,private career:Career,private pad:boolean){
    this.from=this.cursor=tape.end
    // Allow time to brake *before* a recent off or impact. A manual
    // rewind on an otherwise clean run defaults to three seconds.
    let to=this.cursor-3
    for(let i=states.length-1;i>=0;i--){
      const m=states.at(i)
      if(this.cursor-m.elapsed>3.5)break
      if(m.hazard)to=Math.min(to,m.elapsed-1.6)
    }
    this.index=states.indexAt(to)
    this.duration=Math.min(this.duration,(this.from-this.target)*.43)
    if(!this.career.options.motion)this.duration=0
  }
  view(){
    const a=this.states
    let marks=''
    for(let i=1;i<a.length;i++){
      const m=a.at(i),gate=m.gate!==a.at(i-1).gate
      if(m.hazard||gate)marks+='<i class="'+(m.hazard?'hazard':'gate')+'" style="left:'+(100*i/(a.length-1))+'%"></i>'
    }
    return `<section class="telecast retake" aria-label="Rewind race">
      <div class="tc-caption"><b>${bars}Rewind</b><span>Choose where to resume</span></div>
      ${button('cancel','Cancel','x',this.pad?'B':'Esc','back tc-exit')}
      <div class="tc-footer">
        <div class="tc-meta">
          <div class="tc-time"><strong id="rt-gap"></strong><small id="rt-time"></small></div>
          <div class="tc-score"><b id="rt-place"></b><span id="rt-speed"></span></div>
        </div>
        <div class="rt-film"><div>${marks}</div><input id="tc-slider" aria-label="Resume point" type="range" min="0" max="${a.length-1}" value="${a.length-1}" step="1"></div>
        <div class="tc-controls">
          ${button('previous','Earlier','left','←')}
          ${button('next','Later','right','→')}
          <i></i>
          ${button('confirm','Resume here','play',this.pad?'A':'Enter','primary')}
        </div>
      </div>
    </section>`
  }
  bind(){
    const slider=this.slider=el('tc-slider') as HTMLInputElement
    slider.oninput=()=>{this.select(slider.valueAsNumber,0)}
    slider.onpointerdown=()=>{this.select(this.states.indexAt(this.cursor),0)}
    this.draw()
  }
  private select(index:number,duration:number){
    this.index=clamp(index,0,this.states.length-1)
    this.from=this.cursor
    this.elapsed=0;this.duration=this.career.options.motion?duration:0
    this.changed=true
    if(!this.duration)this.cursor=this.target
    this.draw()
  }
  action(key:string){
    if(key==='previous'||key==='next'){
      const offset=key==='previous'?-.5:.5
      const time=this.target+offset
      this.select(this.states.indexAt(time+.04),.13)
    }
    if(key==='rewind')this.select(this.states.indexAt(this.target-2),.34)
  }
  private draw(){
    const s=this.slider
    if(!s)return
    const i=this.states.indexAt(this.cursor)
    s.value=String(i)
    s.style.setProperty('--pos',100*i/(this.states.length-1)+'%')
    const gap=this.tape.end-this.cursor
    const label='−'+Math.max(0,gap).toFixed(1)+' s'
    setText(el('rt-gap'),label)
    setText(el('rt-time'),formatTime(this.cursor))
    s.setAttribute('aria-valuetext',label)
  }
  advance(dt:number){
    this.elapsed+=dt
    const time=this.moving?mix(this.from,this.target,ease(this.elapsed/this.duration)):this.target
    const changed=this.changed||time!==this.cursor
    this.cursor=time
    const frame=this.tape.sample(time)
    if(changed){
      this.draw()
      const jet=this.tape.jetFinish
      setText(el('rt-place'),jet?'Jet '+formatTime(jet,1):frame.place+' / '+frame.entrants.length)
      setText(el('rt-speed'),optSpeed(frame.car.speed,this.career)+' '+this.career.options.units)
    }
    const cut=this.changed||frame.cut
    this.changed=false
    return {frame,cut,dt:0,edit:false}
  }
}
