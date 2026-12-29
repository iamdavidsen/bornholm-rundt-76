import type {ReplayAudio} from '../audio/recording'

export interface FilmSource {
  canvas:HTMLCanvasElement
  // Only reduce the pixel count while exporting an oversized replay.
  limit:(side:number)=>()=>void
  smooth:()=>boolean
  sound:()=>ReplayAudio|undefined
}
export interface Take {
  file:Blob
  width:number
  height:number
  seconds:number
  audio:boolean
}
export const clipLimit=30
const codecs=(audio:boolean)=>[
  'video/mp4;codecs=avc1.42E02A'+(audio?',mp4a.40.2':''),
  'video/mp4;codecs=avc1'+(audio?',mp4a.40.2':''),
  'video/webm;codecs=vp8'+(audio?',opus':''),
  'video/webm','video/mp4'
]
export function canRecord(canvas:HTMLCanvasElement){
  try{
    return typeof canvas.captureStream==='function'&&typeof MediaRecorder!=='undefined'&&
      codecs(false).some(type=>MediaRecorder.isTypeSupported(type))
  }catch{return false}
}

/** Chromium's live WebM starts with an open Segment followed by an Info
 * containing only a 1 ms timestamp scale and the two application names.
 * Add the missing segment duration for offline seeking. Limit this to
 * that specific unindexed layout. No media frames are read or copied.
 * https://www.matroska.org/technical/elements.html#Duration */
export async function withDuration(file:Blob,ms:number):Promise<Blob>{
  if(!file.type.startsWith('video/webm')||file.size<96||!Number.isFinite(ms)||ms<=0)return file
  const head=new Uint8Array(await file.slice(0,128).arrayBuffer())
  const match=(at:number,bytes:number[])=>bytes.every((x,i)=>head[at+i]===x)
  if(!match(0,[0x1a,0x45,0xdf,0xa3])||!(head[4]&128))return file
  const segment=5+(head[4]&127)
  if(!match(segment,[0x18,0x53,0x80,0x67,1,255,255,255,255,255,255,255]))return file
  const info=segment+12
  const chrome=[0x86,67,104,114,111,109,101]
  if(!match(info,[0x15,0x49,0xa9,0x66,0x99,0x2a,0xd7,0xb1,0x83,0x0f,0x42,0x40,
    0x4d,0x80,...chrome,0x57,0x41,...chrome,0x16,0x54,0xae,0x6b]))return file
  const time=new Uint8Array(11)
  time.set([0x44,0x89,0x88])
  new DataView(time.buffer).setFloat64(3,ms)
  const end=info+30
  head[info+4]+=time.length
  return new Blob([head.slice(0,end),time,file.slice(end)],{type:file.type})
}

export class Movie {
  private stream?:MediaStream
  private audio?:ReplayAudio
  private recorder?:MediaRecorder
  private restore?:()=>void
  private frames:Blob[]=[]
  private width=0
  private height=0
  private start=0
  private stop=0
  private cancelled=false
  private failed=false
  private watchdog?:number
  private timeout?:number
  constructor(private source:FilmSource,private finish:(take?:Take)=>void){
    const smooth=source.smooth()
    this.restore=source.limit(smooth?1920:1280)
    this.fps=smooth?60:30
  }
  private fps:number
  get elapsed(){return this.start?((this.stop||performance.now())-this.start)/1000:0}
  /** Arm only after a frame has been rendered at the export resolution. */
  begin(limit:()=>void){
    if(this.start||this.stop)return
    try{
      const {canvas}=this.source
      const {width,height}=canvas
      this.width=width;this.height=height
      const stream=this.stream=canvas.captureStream(this.fps)
      if(!stream.getVideoTracks().some(t=>t.readyState==='live'))throw Error('Missing canvas video')
      this.audio=this.source.sound()
      if(this.audio)stream.addTrack(this.audio.track)
      const rate=Math.round(Math.min(16e6,Math.max(3e6,width*height*this.fps*.125)))
      for(const mimeType of codecs(!!this.audio)){
        if(!MediaRecorder.isTypeSupported(mimeType))continue
        try{
          this.recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:rate,audioBitsPerSecond:192000})
          break
        }catch{/* Try the next available container. */}
      }
      const r=this.recorder
      if(!r)throw Error('No video encoder available')
      r.ondataavailable=({data})=>{if(data.size)this.frames.push(data)}
      r.onerror=()=>{this.failed=true;this.end()}
      r.onstop=()=>{void this.save(r)}
      r.start()
      this.start=performance.now()
      this.timeout=window.setTimeout(limit,clipLimit*1000)
    }catch{this.failed=true;this.close()}
  }
  end(){
    if(this.stop)return
    this.stop=performance.now()
    const r=this.recorder
    if(!r){this.close();return}
    try{
      if(r.state!=='inactive')r.stop()
      this.watchdog=window.setTimeout(()=>this.close(),5000)
    }catch{this.close()}
    this.release()
  }
  cancel(){
    this.cancelled=true
    if(!this.stop)this.end()
    this.close()
  }
  private release(){
    window.clearTimeout(this.timeout)
    this.audio?.stop()
    this.stream?.getTracks().forEach(t=>t.stop())
    this.stream=undefined
    const reset=this.restore
    this.restore=undefined
    reset?.()
  }
  private async save(r:MediaRecorder){
    if(!this.stop)this.stop=performance.now()
    this.release()
    const seconds=this.elapsed
    if(this.failed||this.cancelled||!this.frames.length||seconds<.2){this.close();return}
    try{
      const type=(r.mimeType||this.frames[0].type).split(';')[0]
      const file=await withDuration(new Blob(this.frames,{type}),seconds*1000)
      this.close({file,width:this.width,height:this.height,seconds,audio:!!this.audio})
    }catch{this.close()}
  }
  private close(take?:Take){
    window.clearTimeout(this.watchdog)
    this.release()
    const r=this.recorder
    if(r)r.ondataavailable=r.onerror=r.onstop=null
    this.recorder=undefined
    this.frames.length=0
    if(!this.cancelled)this.finish(take)
    this.cancelled=true
  }
}
