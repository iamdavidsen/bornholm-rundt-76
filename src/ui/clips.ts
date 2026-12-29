import {canRecord,clipLimit,Movie,type FilmSource,type Take} from '../render/movie'
import {bars,button,setText} from './elements'

/** One local clip at a time. The button and preview are HTML siblings of
 * the WebGPU canvas, never part of the recording. */
export class Clips {
  private movie?:Movie
  private ending=false
  private toolbar!:HTMLElement
  private take!:HTMLButtonElement
  private results!:HTMLButtonElement
  private modal!:HTMLElement
  private video!:HTMLVideoElement
  private url=''
  private filename=''
  private supported:boolean
  private hidden=false
  private last=-1
  constructor(private source:FilmSource,private title:string,private roll:()=>void,private hold:()=>void){
    this.supported=canRecord(source.canvas)
  }
  view(){
    return `<div class="tc-actions">
      <button class="tc-record" data-action="clip" ${this.supported?'':'hidden'} title="Record up to ${clipLimit} seconds of this replay (K)" aria-label="Record a clip (K)">
        <i></i><span>Record clip</span><kbd>K</kbd>
      </button>
      ${button('back','Results','exit','Esc','back tc-exit')}
    </div>
    <div class="tc-preview" role="dialog" aria-modal="true" aria-labelledby="clip-name" hidden>
      <section>
        <header><b>${bars} Replay</b><strong id="clip-name"></strong></header>
        <video playsinline controls preload="auto" aria-label="Your recorded clip"></video>
        <p></p>
        <footer>
          ${button('closeClip','Back to replay','exit','Esc','secondary')}
          ${button('saveClip','Save clip','save','Enter','primary')}
        </footer>
      </section>
    </div>`
  }
  bind(root:HTMLElement){
    this.toolbar=root.querySelector('.tc-actions')!
    this.take=root.querySelector('[data-action=clip]')!
    this.results=this.toolbar.querySelector('[data-action=back]')!
    this.modal=root.querySelector('.tc-preview')!
    this.video=this.modal.querySelector('video')!
    setText(this.modal.querySelector('strong')!,this.title)
    this.refresh(false)
  }
  refresh(hidden:boolean){
    this.hidden=hidden
    this.toolbar.hidden=hidden&&!this.movie
    this.results.hidden=hidden
  }
  private lock(on:boolean){
    const base=this.toolbar.parentElement!
    for(const key of ['reset','line','next','previous']){
      base.querySelector<HTMLButtonElement>(`.telecast [data-action="${key}"]`)!.disabled=on
    }
    const slider=base.querySelector<HTMLInputElement>('#tc-slider')!
    slider.disabled=on
    this.take.classList.toggle('recording',on)
    this.take.setAttribute('aria-label',on?'Stop recording (K)':'Record a clip (K)')
    this.take.title=on?'Stop and preview (K)':'Record up to '+clipLimit+' seconds of this replay (K)'
    this.take.disabled=false
    setText(this.results.querySelector('span')!,on?'Cancel':'Results')
    setText(this.take.querySelector('span')!,on?'Stop 0:00':'Record clip')
    this.last=-1
    this.refresh(this.hidden)
  }
  private start(){
    try{
      this.movie=new Movie(this.source,t=>this.complete(t))
      this.roll()
      this.lock(true)
      window.addEventListener('resize',this.end)
    }catch{this.complete()}
  }
  tick(playing:boolean){
    if(!this.movie||this.ending)return
    if(!playing){this.end();return}
    const seconds=Math.floor(this.movie.elapsed)
    if(seconds!==this.last){
      this.last=seconds
      setText(this.take.querySelector('span')!,'Stop 0:'+String(Math.min(seconds,clipLimit)).padStart(2,'0'))
    }
    this.movie.begin(this.end)
  }
  end=()=>{
    if(!this.movie||this.ending)return
    this.ending=true
    this.hold()
    this.take.disabled=true
    setText(this.take.querySelector('span')!,'Finishing')
    this.movie.end()
  }
  private reset(){
    window.removeEventListener('resize',this.end)
    this.ending=false
    this.movie=undefined
    this.lock(false)
  }
  private complete(take?:Take){
    this.reset()
    this.hold()
    this.modal.hidden=false
    this.toolbar.inert=true
    this.toolbar.parentElement!.querySelector<HTMLElement>('.telecast')!.inert=true
    const info=this.modal.querySelector('p')!
    const save=this.modal.querySelector<HTMLButtonElement>('[data-action=saveClip]')!
    const back=this.modal.querySelector<HTMLButtonElement>('[data-action=closeClip]')!
    this.video.hidden=save.hidden=!take
    if(take){
      const ext=take.file.type.includes('mp4')?'mp4':'webm'
      const name=this.title.replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,48)
      this.filename=`Bornholm-76-${name}-${Date.now()}.${ext}`
      this.url=URL.createObjectURL(take.file)
      const caption=(w:number,h:number)=>{
        info.textContent=[ext.toUpperCase(),w+' × '+h,take.seconds.toFixed(1)+' s',
          (take.file.size/1e6).toFixed(1)+' MB',take.audio?'Stereo':'Video only'].join('   ·   ')
      }
      caption(take.width,take.height)
      // Some AVC encoders round an odd window size down to even pixels.
      this.video.onloadeddata=this.video.onresize=()=>{
        if(this.video.videoWidth)caption(this.video.videoWidth,this.video.videoHeight)
      }
      this.video.onerror=()=>{
        this.video.hidden=true
        info.textContent='Preview unavailable. You can still save the file to watch in a video player.'
      }
      this.video.src=this.url
    }else{
      info.textContent='No clip was saved. Record at least a second, or try a browser that supports video recording.'
    }
    const target=take?save:back
    target.focus({preventScroll:true})
  }
  private download(){
    if(!this.url)return
    const a=document.createElement('a')
    a.href=this.url;a.download=this.filename
    a.click()
  }
  private close(){
    if(this.url){
      this.video.pause()
      this.video.onloadeddata=this.video.onresize=this.video.onerror=null
      this.video.removeAttribute('src')
      this.video.load()
      URL.revokeObjectURL(this.url)
      this.url=''
    }
    this.modal.hidden=true
    this.toolbar.inert=false
    this.toolbar.parentElement!.querySelector<HTMLElement>('.telecast')!.inert=false
  }
  action(key:string){
    const cancel=key==='back'||key==='cancel'
    if(!this.modal.hidden){
      if(cancel||key==='closeClip')this.close()
      else if(key==='saveClip'||key==='confirm')this.download()
      else if(key==='space'&&this.url){
        if(this.video.paused)void this.video.play().catch(()=>{})
        else this.video.pause()
      }
      return true
    }
    if(this.movie){
      if(cancel){this.movie.cancel();this.reset();this.hold();return true}
      if(this.ending)return true
      if(['space','pause','confirm','clip','practice'].includes(key)){this.end();return true}
      return ['previous','next','line','explore','reset'].includes(key)
    }
    if(this.supported&&(key==='clip'||key==='practice')){this.start();return true}
    return false
  }
  dispose(){
    window.removeEventListener('resize',this.end)
    this.movie?.cancel()
    if(this.url)this.close()
  }
}
