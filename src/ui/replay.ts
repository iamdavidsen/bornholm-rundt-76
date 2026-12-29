import type {Career} from '../profile'
import type {Session} from '../race/session'
import type {RaceTape,ReplayFrame} from '../race/replay'
import {angles} from '../render/telecast'
import {clamp,formatTime,mod} from '../math'
import {bars,el,icon,optSpeed,setText} from './elements'
import type {FilmSource} from '../render/movie'
import {Clips} from './clips'

const rates=[.25,.5,1,1.5,2]
const view=(id:string)=>`[data-action="${id}"]`
const control=(key:string,name:string,label:string)=>`<button data-action="${key}" title="${label}" aria-label="${label}">${name}</button>`

/** Owns only the playback clock. Neither keyboard controls nor scrubbing
 * are routed through Drive, so the result remains final. */
export class Playback {
  time=0
  paused=false
  readonly clips:Clips
  private speed=2
  private seeking=false
  private changed=true
  private reframed=true
  private silent=false
  private slider?:HTMLInputElement
  private lastIcon=''
  private wingButton?:HTMLButtonElement
  wing=false
  mode=0
  get rate(){return this.paused||this.seeking?0:rates[this.speed]}
  constructor(private tape:RaceTape,private event:Session['event'],private career:Career,source:FilmSource){
    this.time=tape.start
    this.clips=new Clips(source,event.name,()=>{
      this.seeking=false
      if(this.time>=tape.end-.3)this.seek(tape.end-8)
      this.paused=false
      this.refresh()
    },()=>{
      this.silent=this.seeking=false
      this.paused=true
      this.refresh()
    })
  }
  view(){
    return `<section class="telecast" aria-label="Race replay">
      <div class="tc-caption">
        <b>${bars}Replay</b><span>${this.event.name}</span>
        <button data-action="wing" aria-label="Air show (X)" aria-pressed="false" hidden>${icon('aircraft')}<em>Air show</em><kbd>X</kbd></button>
      </div>
      <div class="tc-footer">
        <div class="tc-meta">
          <div class="tc-time"><strong id="tc-time"></strong><small> / ${formatTime(this.tape.end)}</small></div>
          <div class="tc-score"><b id="tc-place"></b><span id="tc-speed"></span></div>
        </div>
        <input id="tc-slider" aria-label="Replay time" type="range" min="${this.tape.start}" max="${this.tape.end}" value="${this.time}" step="any">
        <div class="tc-controls">
          ${control('reset',icon('reset'),'Replay from start (R)')}
          ${control('previous',icon('left')+'<span>5</span>','Back five seconds (←)')}
          ${control('confirm',icon('pause'),'Pause (Space)')}
          ${control('next','<span>5</span>'+icon('right'),'Forward five seconds (→)')}
          ${control('rate',rates[this.speed]+'×','Playback speed (↑ / ↓)')}
          ${control('line',icon('travel')+'<span>Finish</span>','Final eight seconds (L)')}
          <i></i>
          ${control('camera',icon('cameraView')+'<span>'+angles[this.mode]+'</span>','Change camera (C)')}
          ${control('photo',icon('eye'),'Hide controls (V)')}
        </div>
      </div>
    </section>
    <button class="tc-restore" hidden data-action="photo" aria-label="Show controls"></button>
    ${this.clips.view()}`
  }
  bind(root:HTMLElement){
    this.clips.bind(root)
    this.wingButton=root.querySelector<HTMLButtonElement>('[data-action=wing]')!
    this.lastIcon=''
    const slider=this.slider=root.querySelector<HTMLInputElement>('#tc-slider')!
    slider.onpointerdown=e=>{
      this.seeking=true
      slider.setPointerCapture(e.pointerId)
    }
    slider.oninput=()=>this.seek(slider.valueAsNumber)
    slider.onlostpointercapture=()=>{this.seeking=false;slider.blur()}
    this.refresh()
  }
  private seek(t:number){
    this.time=clamp(t,this.tape.start,this.tape.end)
    if(this.time>=this.tape.end)this.paused=true
    this.changed=true
  }
  blur(){
    this.clips.end()
    this.seeking=false
    this.paused=true
    this.refresh()
  }
  flight(available:boolean,label=''){
    const b=this.wingButton
    if(!b)return
    if(b.hidden===available)b.hidden=!available
    if(!available){this.wing=false;return}
    const pressed=String(this.wing)
    if(b.getAttribute('aria-pressed')!==pressed)b.setAttribute('aria-pressed',pressed)
    setText(b.querySelector('em')!,this.wing?label:this.tape.jetFinish?'Jet cam':'Air show')
  }
  action(key:string){
    switch(key){
      case 'confirm':case 'pause':case 'space':
        if(this.paused&&this.time>=this.tape.end)this.seek(this.tape.start)
        this.paused=!this.paused;break
      case 'previous':case 'next':this.seek(this.time+(key==='next'?5:-5));break
      case 'reset':this.seek(this.tape.start);this.paused=false;break
      case 'line':case 'explore':this.seek(this.tape.end-8);this.paused=false;break
      case 'rate':case 'up':case 'down':
        this.speed=mod(this.speed+(key==='down'?-1:1),rates.length);break
      case 'wing':case 'tryCar':case 'garage':
        if(this.wingButton&&!this.wingButton.hidden){this.wing=!this.wing;this.reframed=true}
        break
      case 'camera':
        if(this.wing)this.wing=false
        else this.mode=(this.mode+1)%angles.length
        this.reframed=true;break
      case 'photo':case 'lights':
        this.silent=!this.silent;break
    }
    this.refresh()
  }
  private refresh(){
    if(!this.slider)return
    const box=this.slider.closest<HTMLElement>('.telecast')!
    box.hidden=this.silent
    this.clips.refresh(this.silent)
    box.nextElementSibling!.toggleAttribute('hidden',!this.silent)
    setText(box.querySelector(view('camera')+' span')!,angles[this.mode])
    setText(box.querySelector(view('rate'))!,rates[this.speed]+'×')
    const name=this.paused?'play':'pause'
    if(name!==this.lastIcon){
      const b=box.querySelector<HTMLElement>(view('confirm'))!
      b.innerHTML=icon(name)
      b.title=(this.paused?'Play':'Pause')+' (Space)'
      b.setAttribute('aria-label',b.title)
      this.lastIcon=name
    }
  }
  advance(real:number){
    const was=this.time
    if(!this.changed&&this.rate){
      this.time=Math.min(this.tape.end,this.time+real*this.rate)
      if(this.time>=this.tape.end){this.paused=true;this.silent=false;this.refresh()}
    }
    const frame=this.tape.sample(this.time)
    const cut=this.changed||frame.cut,edit=cut||this.reframed
    this.changed=this.reframed=false
    this.update(frame)
    return {frame,dt:cut?0:this.time-was,cut,edit}
  }
  private update(f:ReplayFrame){
    const slider=this.slider
    if(!slider||this.silent)return
    const t=this.time
    if(!this.seeking)slider.valueAsNumber=t
    slider.style.setProperty('--pos',(t-this.tape.start)*100/this.tape.duration+'%')
    const clock=formatTime(t)
    slider.setAttribute('aria-valuetext',clock)
    setText(el('tc-time'),clock)
    const jet=this.tape.jetFinish
    setText(el('tc-place'),jet?'Jet '+formatTime(jet,1):f.entrants.length>1?'P'+f.place+' / '+f.entrants.length:'Solo')
    setText(el('tc-speed'),optSpeed(f.car.speed,this.career)+' '+this.career.options.units)
  }
}
