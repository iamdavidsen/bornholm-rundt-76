import type {Stage} from './stage'
import type {Career} from '../profile'
import {qualityNames} from '../profile'
import {clamp} from '../math'

/** Starting point is always the display resolution. Lowering a frame's
 * internal resolution never lowers the DOM, minimap or telemetry resolution. */
export class Quality {
  tier=4
  scale=1
  fps=60
  private samples:number[]=[]
  private ticks=0
  private spare=0
  private frames=0
  private dt=0
  private lastChange=0
  constructor(private stage:Stage,private career:Career){
    this.apply()
    window.addEventListener('resize',()=>this.apply())
  }
  // Auto has a different ceiling on the lighter fallback path. Keep
  // upgrades symmetric with cold starts, including after a heavy grid.
  private get ceiling(){return this.stage.film.cinematic?4:3}
  get nativePixels(){return innerWidth*innerHeight*devicePixelRatio**2}
  get label(){
    const {renderer}=this.stage
    const scale=this.stage.film.cinematic?this.scale:1
    return qualityNames[this.tier]+' · '+Math.round(renderer.domElement.width*scale)+' × '+Math.round(renderer.domElement.height*scale)
  }
  apply(restart=true){
    const {film,renderer}=this.stage
    const choice=this.career.options
    if(restart){
      this.tier=choice.quality||this.ceiling
      this.scale=[1,1,.8333,.6667,.5][choice.resolution]||1
      this.lastChange=0;this.spare=0
    }
    const ratio=Math.min(devicePixelRatio,7168/Math.max(innerWidth,innerHeight))
    const target=ratio*(film.cinematic?1:this.scale)
    if(Math.abs(renderer.getPixelRatio()-target)>.001)renderer.setPixelRatio(target)
    film.configure(this.tier)
    film.setResolution(this.scale)
    this.samples.length=0;this.ticks=0
  }
  /** A large monitor can produce more pixels than the local encoder
   * can sustain. Size only the replay output, never the driving view,
   * and keep the player's resolution and quality settings intact. */
  limitReplay(side:number){
    const {renderer}=this.stage
    const {width:w,height:h}=renderer.domElement
    const scale=Math.min(1,side/Math.max(w,h),side*9/(16*Math.min(w,h)))
    if(scale>=1)return ()=>{}
    renderer.setPixelRatio(renderer.getPixelRatio()*scale)
    return ()=>this.apply(false)
  }
  check(seconds:number,drive:boolean){
    if(seconds<=.00001||seconds>.32)return
    this.frames++;this.dt+=seconds
    if(this.dt>.67){
      this.fps=this.frames/this.dt
      this.dt=this.frames=0
    }
    const {quality,resolution}=this.career.options
    if(!drive||quality&&resolution)return
    this.lastChange+=seconds
    const big=this.nativePixels>=2950000
    // At higher resolutions, qualify the GPU during the starting lights.
    // Wait for shader warmup, then measure many frames before stepping down.
    if(this.lastChange<(big ? .73 : 1.75))return
    this.samples.push(seconds)
    this.ticks+=seconds
    if(this.ticks<(big?1.69:2.51))return
    const n=this.samples.length
    this.samples.sort((a,b)=>a-b)
    const median=this.samples[n>>1]
    // Ignore the excess cost of isolated stalls such as photo captures.
    const fps=n/this.samples.reduce((sum,t)=>sum+Math.min(t,median*2.35),0)
    this.ticks=0;this.samples.length=0
    let change=false
    if(fps<(big?56:53.5)||median>.0205){
      this.spare=0
      const preferScale=big&&!resolution&&this.scale>.68
      if(!quality&&this.tier>1&&(!preferScale||this.tier===4)){
        this.tier=fps<27?Math.max(1,this.tier-2):this.tier-1
        change=true
      }
      if(!resolution&&this.scale>.51&&(!change||(preferScale&&fps<52))){
        const shrink=big?clamp(fps/60*.96,.67,.90):clamp(Math.sqrt(fps/60)*.948,.67,.91)
        this.scale=Math.max(.5,Math.round(this.scale*shrink*60)/60)
        change=true
      }
    }else if(fps>59.4){
      this.spare++
      if(this.spare>=(big?10:6)&&this.scale<.988&&!resolution){
        this.scale=Math.min(1,this.scale+.067)
        change=true
      }else if(this.spare>=12&&this.tier<this.ceiling&&!quality){
        this.tier++;change=true
      }
    }else this.spare=0
    if(change){
      this.lastChange=0;this.spare=0;this.apply(false)
    }
  }
}
