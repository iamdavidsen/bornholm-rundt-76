import type {Survey} from './chart'
import {controlWin} from './victory'
import type {Campaign} from './gameplay'
import {income,past,momentAt,type Moment} from './history'
import {faction,crest} from './sides'
import {act,badge,arrow,ticks,clock} from './insignia'
import {clamp} from '../math'

function describe(c:Campaign,m:Moment,previous?:Moment){
  const q=c.war.points[m.point],team=faction[m.side]
  const number=Math.max(m.cut,m.restored)
  const affected=previous&&number?c.war.points.filter(q=>{
    const bit=1<<q.id
    return q.id!==m.point&&(m.cut?previous.supplied&~m.supplied:m.supplied&~previous.supplied)&bit
  }):[]
  const count=affected.length===number&&number<3?affected.map(p=>p.name).join(' and '):
    number+(number===1?' sector':' sectors')
  const hint=m.cut?count+' lost supply.':m.restored?count+' regained supply.':''
  if(m.stopped)return [q?.name??'Hold broken',(m.personal?'You':team)+' broke the hold with '+m.stopped+'s left. '+hint]
  const move=m.kind==='capture'?'captured':'neutralised'
  switch(m.kind){
    case 'start':return ['First contact','Both sides are advancing on Rø, Almindingen and Aakirkeby.']
    case 'checkpoint':return ['Checkpoint','Recording starts at the saved front line.']
    case 'control':return ['Nine sectors',team+' can win by holding nine linked sectors for 90 seconds.']
    case 'broken':return ['Hold broken',team+' stopped the countdown by cutting the enemy below nine linked sectors.']
    case 'victory':return [team+' won',controlWin(c.war.score)?team+' held nine linked sectors for 90 seconds.':
      team+' reached '+c.war.score.limit.toLocaleString('en-GB')+' points first.']
    case 'current':return ['Current front','The battle is paused. Hatched sectors have no route to HQ.']
    case 'secured':return [q?.name??'Order complete','Your order succeeded. '+team+' held this sector with supply for 12 seconds.']
    case 'relay':{
      const names=m.road===undefined?[]:[Math.floor(m.road/100),m.road%100].sort((a,b)=>a-b)
      const route=names.map(i=>c.war.points[i]?.label).join('–')
      return [(route?route+' ':'')+'Road relay','You secured a forward transmitter for '+team+'.']
    }
    default:return [q?.name??'Sector',(m.personal?'You':team)+' '+move+' '+(q?.label??'a sector')+'. '+hint]
  }
}

/** A read-only staff map. All scores, flags and outages come from the
 * selected moment. Opening and scrubbing it never advances the battle. */
export class BattleReview {
  private series:readonly Moment[]=[]
  private index=0
  private elapsed=0
  private playing=false
  private root?:HTMLElement
  private c?:Campaign
  private cursor?:number
  scrub?:(step:number)=>void
  constructor(private survey:Survey){}
  /** A time-scaled strip makes a long hold distinguishable from a
   * rapid exchange of flags. The full history steps through each event. */
  overview(root:HTMLElement,c:Campaign){
    this.scrub=undefined
    const sheet=root.querySelector<HTMLElement>('.iw-overview')
    if(!sheet?.clientWidth)return
    const slot=(s:string)=>sheet.querySelector<HTMLElement>(s)!
    const series=c.history.series(),last=series.at(-1)!,start=series[0].time
    const total=last.time-start
    const bar=slot('.iw-tape'),mark=slot('.iw-tape i')
    const personal=series.some(m=>m.personal)
    slot('.iw-scale').innerHTML=`<span>${clock(start)}</span><b>${personal?'★ Your actions   ·   ':''}← → Select a moment</b><span>${clock(last.time)}</span>`
    const draw=(at?:number)=>{
      this.cursor=at
      const m=at===undefined?last:series[at]
      const focus=at===undefined?(c.war.score.winner?c.war.score.control?.point??-1:c.waypoint?.id??-1):m.point
      const post=c.war.post(focus)
      slot('.iw-over span').textContent=at===undefined?c.war.score.winner?'Final front':'Front line':clock(m.time)
      slot('.iw-over b').textContent=at!==undefined?describe(c,m,series[at-1])[0]:
        post?(post.id>=c.war.points.length?'◆':post.label)+'  ·  '+post.name:''
      slot('.iw-control-key').innerHTML=`<b>${income(m,'human')} Guard</b><span>Linked sectors</span><b>${income(m,'alien')} Choir</b>`
      const relay=m.kind==='relay'&&at!==undefined?m:post&&'source' in post?post:undefined
      this.survey.history(slot('.iw-record-map'),c,past(c.war.points,m),focus,relay)
    }
    draw()
    this.scrub=step=>{
      if(!step){
        if(this.cursor!==undefined)draw()
        return
      }
      const at=clamp((this.cursor??(step<0?series.length-1:-1))+step,0,series.length-1)
      const f=total?(series[at].time-start)/total:0
      mark.style.left=Math.min(bar.clientWidth-2,bar.clientWidth*f)+'px'
      draw(at)
    }
    const point=(e:MouseEvent)=>{
      const box=bar.getBoundingClientRect()
      const f=clamp((e.clientX-box.x)/box.width,0,1)
      const at=momentAt(series,f,box.width)
      mark.style.left=Math.min(box.width-2,f*box.width)+'px'
      if(at!==this.cursor)draw(at)
    }
    bar.onpointermove=bar.onpointerdown=point
    // A touch release can dispatch pointerleave before click.
    bar.onclick=e=>{if(e.detail)point(e)}
    bar.onpointerleave=()=>{if(sheet.isConnected&&this.cursor!==undefined)draw()}
    const canvas=sheet.querySelector<HTMLCanvasElement>('.iw-balance')!
    const dpr=clamp(devicePixelRatio,1,2),ctx=canvas.getContext('2d')!
    const w=canvas.width=Math.max(1,Math.round(canvas.clientWidth*dpr))
    const h=canvas.height=Math.max(1,Math.round(canvas.clientHeight*dpr))
    const x=(m:Moment)=>total?Math.round(w*(m.time-start)/total):0
    const step=h/c.war.points.length
    for(let i=0;i<series.length;i++){
      const m=series[i],left=x(m),width=(i+1<series.length?x(series[i+1]):w)-left
      ctx.fillStyle=crest.human
      ctx.fillRect(left,0,width,step*income(m,'human'))
      ctx.fillStyle=crest.alien
      ctx.fillRect(left,h,width,-step*income(m,'alien'))
    }
    ctx.fillStyle='#06142130'
    for(let row=1;row<c.war.points.length;row++)ctx.fillRect(0,Math.round(row*step),w,1)
    for(const m of series)if(m.personal){
      const offset=clamp(x(m),2*dpr,w-2*dpr)
      ctx.fillStyle='#071d28ba'
      ctx.fillRect(offset-2*dpr,0,4*dpr,h)
      ctx.fillStyle='#ffda8d'
      ctx.fillRect(offset-dpr,0,2*dpr,h)
    }
  }
  open(c:Campaign,mode:'history'|'highlight'|'timeline'='history'){
    this.c=c
    this.series=c.history.series()
    const index=mode==='timeline'?this.cursor:mode==='highlight'?c.history.highlight(c.p.side)?.index:undefined
    this.index=index??this.series.length-1
    this.scrub=this.cursor=undefined
    this.playing=false
  }
  close(){
    this.scrub=this.cursor=undefined
    this.c=this.root=undefined
    this.series=[]
    this.playing=false
  }
  show(root:HTMLElement){
    this.root=root
    const list=this.series,steps=list.length-1
    const mine=list.filter(m=>m.personal).length
    // Each column is one change of control. Height shows the fraction
    // of connected sectors and a gold tick marks a personal contribution.
    const bands=list.map(m=>{
      const a=income(m,'human'),b=income(m,'alien')
      const v=(a+b?100*a/(a+b):50).toFixed(2)
      return `<i style="--guard:${v}%" class="${m.personal?'yours':''}"></i>`
    }).join('')
    root.innerHTML=`<div class="iw-plate"></div>
      <header class="iw-head iw-record-head">
        ${act('back',arrow+'<span>Back</span>','iw-back',undefined,'Back')}
        <h2>Battle history</h2>
        <div class="iw-count"></div>
      </header>
      <section class="iw-review">
        <div class="iw-record-map"><canvas aria-label="Front line and supply at the selected time"></canvas></div>
        <aside>
          <div class="iw-record-moment" aria-live="polite"></div>
          <div class="iw-past"></div>
        </aside>
        <div class="iw-track">
          <div class="iw-record-buttons">
            ${act('earlier',arrow,'iw-wide',undefined,'Previous change')}
            ${act('playback','Play','iw-main')}
            ${act('later',arrow,'iw-wide',undefined,'Next change')}
          </div>
          <label><span>${bands}</span><input type="range" min="0" max="${steps}" value="${this.index}" aria-label="Battle events"></label>
          ${mine?act('personal','Your actions · '+mine+arrow,'iw-wide'):`<div class="iw-scrub">${steps?'Drag to review':'No changes yet'}</div>`}
        </div>
      </section>`
    const input=root.querySelector('input')!
    input.addEventListener('input',()=>{this.playing=false;this.seek(Number(input.value))})
    this.paint()
  }
  private seek(index:number){
    this.index=clamp(index,0,this.series.length-1)
    this.elapsed=0
    if(this.index===this.series.length-1)this.playing=false
    this.paint()
  }
  action(id:string){
    if(id==='playback'){
      this.playing=!this.playing
      this.seek(this.playing&&this.index===this.series.length-1?0:this.index)
      return
    }
    this.playing=false
    if(id==='personal'){
      const at=this.series.findIndex((m,i)=>m.personal&&i>this.index)
      this.seek(at===-1?this.series.findIndex(m=>m.personal):at)
    }else if(id==='earlier'||id==='later')this.seek(this.index+(id==='earlier'?-1:1))
    else if(id.startsWith('event-'))this.seek(Number(id.slice(6)))
    else this.paint()
  }
  frame(dt:number,redraw:boolean){
    if(this.playing){
      this.elapsed+=dt
      const m=this.series[this.index]
      if(this.elapsed>=(m.cut||m.restored||m.personal?1.38:.77)){this.seek(this.index+1);return}
    }
    if(redraw)this.paint()
  }
  private paint(){
    const root=this.root,c=this.c
    if(!root||!c)return
    const slot=(s:string)=>root.querySelector<HTMLElement>(s)!
    const i=this.index,list=this.series,last=list.length-1,m=list[i]
    const [title,subtitle]=describe(c,m,list[i-1])
    const points=past(c.war.points,m)
    this.survey.history(slot('.iw-record-map'),c,points,m.point,m.kind==='relay'?m:undefined)
    slot('.iw-count').innerHTML=(['human','alien'] as const).map(s=>
      `<span class="iw-${s}">${badge(s)} <b>${m[s]}</b> <small>+${income(m,s)} / s</small></span>`).join('')
    const data=slot('.iw-record-moment')
    data.innerHTML=`<div class="iw-over">${ticks} ${clock(m.time)} <i></i> ${i+1} / ${list.length}
        ${m.personal?'<strong>★ You</strong>':''}</div>
      <h3>${title}</h3><p>${subtitle}</p>`
    const start=clamp(i-2,0,Math.max(0,last-4))
    slot('.iw-past').innerHTML=list.slice(start,start+5).map((e,j)=>{
      const [name]=describe(c,e,list[j+start-1])
      const color=e.kind==='start'||e.kind==='checkpoint'||e.kind==='current'?crest.neutral:crest[e.side]
      const text=`<small>${clock(e.time)}</small><b style="color:${color}">${name}</b>
        <span>${e.personal?'★ ':''}${e.cut?'Cut off':e.restored?'Restored':e.kind==='neutral'?'Neutral':e.kind==='capture'?'Taken':e.kind==='secured'?'Order':''}</span>`
      return act('event-'+(j+start),text,'iw-entry',i===j+start)
    }).join('')
    const input=root.querySelector('input')!
    input.value=String(i)
    input.setAttribute('aria-valuetext',clock(m.time)+' '+title+' '+subtitle)
    const button=slot('[data-iw="playback"]')
    button.textContent=this.playing?'Pause':i===last?'Replay':'Play'
    for(const name of ['earlier','later','playback']){
      const el=root.querySelector<HTMLButtonElement>('[data-iw="'+name+'"]')!
      el.disabled=!last||name==='earlier'&&!i||name==='later'&&i===last
    }
  }
}
