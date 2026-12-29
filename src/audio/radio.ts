import {sat} from '../math'

/** One continuous programme. A saved number selects the first song. No
 * media request or decoder is needed while the radio is off. */
export const broadcast=[
  {file:'',name:'Off',film:''},
  {file:'sprint',name:'Sprint ’76',film:'Bornholm Rundt'},
  {file:'signal',name:'Signal Fire',film:'Third Light'},
  {file:'vortex',name:'Vortex',film:'Inversion'},
  {file:'still',name:'Still Air',film:'Third Light + Inversion'}
] as const
const next=(id:number)=>id%(broadcast.length-1)+1
type Disc={id:number,el:HTMLAudioElement,node:MediaElementAudioSourceNode,fade:GainNode,pending:boolean}

/** Stream compressed tracks. Decoding the complete album into stereo
 * AudioBuffers would occupy ~149 MB. At most two elements play together. */
export class IslandRadio{
  private ctx?:AudioContext
  private bus?:GainNode
  private now?:Disc
  private standby?:Disc
  private tail?:Disc
  private target=0
  private enabled=false
  private level=0
  private duck=1
  private delay?:ReturnType<typeof setTimeout>
  private release?:ReturnType<typeof setTimeout>
  failed=false
  private selected=0
  private unavailable=new Set<number>()
  onChange?:(id:number)=>void
  get channel(){return this.selected}
  get playing(){return this.now?.id??0}
  attach(ctx:AudioContext,to:AudioNode){
    if(this.ctx||typeof Audio==='undefined')return
    this.ctx=ctx
    this.bus=ctx.createGain()
    this.bus.gain.value=0
    this.bus.connect(to)
    this.sync()
  }
  configure(id:number,volume:number,running:boolean,driving:boolean){
    if(!Number.isInteger(id)||!broadcast[id])id=0
    if(id!==this.selected){this.selected=id;this.failed=false;this.unavailable.clear()}
    this.level=sat(volume)*(driving?.51:.69)
    this.enabled=running&&this.level>0
    this.sync()
  }
  /** Let the gearbox and tyres briefly open up a space in the arrangement. */
  mix(brake:number,slip:number,shift:boolean){
    if(!this.enabled||!this.selected||!this.bus)return
    const amount=1-.23*sat(brake*.7+slip*.6)-Number(shift)*.14
    if(Math.abs(amount-this.duck)>.026){
      this.duck=amount
      this.gain(amount*this.level)
    }
  }
  private gain(level:number){
    if(!this.bus||Math.abs(this.target-level)<.0001)return
    this.bus.gain.setTargetAtTime(level,this.bus.context.currentTime,level<this.target?.048:.152)
    this.target=level
  }
  private remove(d?:Disc){
    if(!d)return
    d.el.onended=d.el.onerror=d.el.ontimeupdate=null
    d.el.pause()
    d.node.disconnect();d.fade.disconnect()
    d.el.removeAttribute('src')
    d.el.load()
  }
  private clear(){
    clearTimeout(this.release)
    this.remove(this.now);this.remove(this.tail);this.remove(this.standby)
    this.now=this.tail=this.standby=undefined
  }
  private sync(){
    if(!this.bus||!this.ctx)return
    clearTimeout(this.delay)
    if(!this.enabled||!this.selected||this.failed){
      this.gain(0)
      if(!this.now&&!this.standby)return
      this.delay=setTimeout(()=>{
        if(!this.selected||this.failed)this.clear()
        else if(!this.enabled){
          this.now?.el.pause()
          this.standby?.el.pause()
          this.remove(this.tail);this.tail=undefined
        }
      },230)
      return
    }
    this.duck=1
    this.gain(this.level)
    if(this.now?.id===this.selected){
      if(this.standby?.id===this.now.id){this.remove(this.standby);this.standby=undefined}
      if(this.now.el.paused)this.start(this.now,false)
      return
    }
    const disc=this.prepare(this.selected)
    if(disc)this.start(disc,false)
  }
  private prepare(id:number){
    if(this.standby?.id===id)return this.standby
    if(!this.ctx||!this.bus)return
    this.remove(this.standby)
    try{
      const ctx=this.ctx,el=new Audio(),fade=ctx.createGain()
      fade.gain.value=0
      const node=ctx.createMediaElementSource(el)
      node.connect(fade);fade.connect(this.bus)
      const disc:Disc={id,el,fade,node,pending:false}
      this.standby=disc
      el.preload='auto'
      el.onerror=()=>this.lost(disc)
      el.onended=el.ontimeupdate=()=>this.advance(disc)
      el.src='./radio/'+broadcast[id].file+'.ogg'
      return disc
    }catch{this.failed=true;this.sync()}
  }
  private lost(d:Disc){
    if(this.failed||this.now!==d&&this.standby!==d)return
    if(d===this.standby&&this.now&&this.selected===this.now.id&&d.id!==this.selected){
      // A broken link in the next song should never interrupt a good one.
      // Keep playing and take the next available cut on this rotation.
      this.unavailable.add(d.id)
      this.remove(d)
      this.standby=undefined
      this.advance(this.now)
      return
    }
    this.failed=true
    this.sync()
    this.onChange?.(this.selected)
  }
  private advance(d:Disc){
    if(!this.enabled||this.failed||d!==this.now||d.id!==this.selected||this.standby?.pending)return
    const left=d.el.duration-d.el.currentTime
    if(!Number.isFinite(left)||left>7)return
    let id=next(d.id)
    while(id!==d.id&&this.unavailable.has(id))id=next(id)
    const following=this.prepare(id)
    if(following&&left<2.1)this.start(following,true)
  }
  private start(d:Disc,automatic:boolean){
    if(d.pending)return
    d.pending=true
    void d.el.play().then(()=>{
      d.pending=false
      if(d!==this.standby&&d!==this.now)return
      if(!this.enabled||this.failed||!this.selected){d.el.pause();return}
      if(d===this.now)return
      if(!automatic&&this.selected!==d.id){d.el.pause();return}
      const prev=this.now,ctx=d.fade.context,t=ctx.currentTime
      clearTimeout(this.release)
      this.remove(this.tail)
      this.tail=prev;this.now=d;this.standby=undefined
      const length=automatic&&prev?Math.max(.08,Math.min(2,prev.el.duration-prev.el.currentTime)):.31
      // Equal power in the overlap, with short ramps on a manual skip.
      const level=prev?.fade.gain.value??0
      prev?.fade.gain.cancelScheduledValues(t)
      for(let i=0;i<=16;i++){
        const f=i/16,at=t+f*length
        d.fade.gain.linearRampToValueAtTime(Math.sin(f*Math.PI*.5),at)
        prev?.fade.gain.linearRampToValueAtTime(level*Math.cos(f*Math.PI*.5),at)
      }
      this.release=setTimeout(()=>{if(this.tail===prev){this.remove(prev);this.tail=undefined}},length*1000+120)
      if(automatic){this.selected=d.id;this.onChange?.(d.id)}
    }).catch(err=>{
      d.pending=false
      if((d===this.standby||d===this.now)&&this.enabled&&this.selected&&err.name!=='AbortError')this.lost(d)
    })
  }
  dispose(){
    clearTimeout(this.delay)
    this.clear()
    this.bus?.disconnect()
    this.ctx=this.bus=undefined
    this.onChange=undefined
  }
}
