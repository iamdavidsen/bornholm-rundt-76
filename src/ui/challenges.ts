import type {Drive} from '../race/drive'
import {sample} from '../race/line'
import {starsFor,type Challenge,type ChallengeKind} from '../race/challenges'
import {challengePrizes,type Career} from '../profile'
import {credits,sat} from '../math'
import {optDistance,optSpeed,setText} from './elements'

const symbols={
  speed:'M3 17a9 9 0 1 1 18 0M12 15l4.8-7.2M6.3 13l1.2.7M9 10.1l.6 1.3M17.9 13l-1.2.7M10.5 17a1.5 1.5 0 1 1 3 0a1.5 1.5 0 1 1-3 0',
  drift:'M3 19c-1-5 11-2 10-7S4 12 6 6M10 21c-1-4 12-4 10-10S12 8 14 3'
}
export const challengeColors={speed:'#ffcb4b',drift:'#66ebe0'}
const kinds={speed:'Speed trap',drift:'Drift zone'}
const symbol=(kind:ChallengeKind)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.35" stroke-linecap="round" aria-hidden="true"><path d="'+symbols[kind]+'"/></svg>'
const starPath='M12 1 15.18 8.19 23 9.02 17.14 14.3 18.8 22 12 18.03 5.2 22 6.86 14.3 1 9.02 8.82 8.19Z'
const star='<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="'+starPath+'"/></svg>'
const value=(s:Challenge,v:number,c:Career)=>s.kind==='speed'?optSpeed(v/3.6,c)+' '+c.options.units:credits(v)+' pts'
const bestOf=(s:Challenge,c:Career)=>c.data.challenges?.[s.id]??0
let shapes:Record<ChallengeKind,Path2D>|undefined

/** Draw at the caller's scale for the atlas, zoom and in-car map. */
export function challengePin(c:CanvasRenderingContext2D,s:Challenge,x:number,y:number,r:number,stars=0,selected=false){
  shapes??={speed:new Path2D(symbols.speed),drift:new Path2D(symbols.drift)}
  c.save()
  c.translate(x,y)
  c.scale(r/14,r/14)
  const ink='#071f2d'
  if(selected){
    c.fillStyle='#fffbec44'
    c.beginPath();c.arc(0,0,20,0,Math.PI*2);c.fill()
  }
  c.lineWidth=selected?2.45:1.55
  c.strokeStyle=selected?'#fff9e8':ink
  c.fillStyle=challengeColors[s.kind]
  c.beginPath()
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3
    c.lineTo(14.55*Math.cos(a),14.55*Math.sin(a))
  }
  c.closePath();c.fill();c.stroke()
  c.save()
  c.scale(.88,.88);c.translate(-12,-12)
  c.lineWidth=2.55;c.strokeStyle=ink;c.lineJoin=c.lineCap='round'
  c.stroke(shapes[s.kind]);c.restore()
  if(stars||selected){
    c.fillStyle=ink;c.beginPath();c.roundRect(-9.6,9,19.2,6.6,3);c.fill()
    for(let i=-1;i<=1;i++){
      c.fillStyle=i+1<stars?'#ffcd4c':'#69818a'
      c.beginPath();c.arc(i*5.5,12.25,1.8,0,Math.PI*2);c.fill()
    }
  }
  c.restore()
}

// Preserve the shape and proportions of the surveyed road, rotated so the
// recommended approach always enters the diagram on the left.
function sketch(s:Challenge){
  const first=s.line[0],last=s.line.at(-1)!
  const dx=last.x-first.x,dz=last.z-first.z
  const k=Math.hypot(dx,dz)
  const reverse=Math.cos(s.approach.heading-sample(s.line,0).heading)<0
  const pts=Array.from({length:65},(_,i)=>{
    const p=sample(s.line,s.length*(reverse?64-i:i)/64)
    const x=p.x-(reverse?last.x:first.x),z=p.z-(reverse?last.z:first.z)
    const scale=(reverse?-1:1)/k
    return [(x*dx+z*dz)*scale,(z*dx-x*dz)*scale]
  })
  const lo=Math.min(...pts.map(p=>p[1])),hi=Math.max(...pts.map(p=>p[1]))
  const scale=Math.min(232/k,50/Math.max(1,hi-lo))
  const line=pts.map(([x,y])=>[(140+(x-k*.5)*scale).toFixed(1),(39+(y-(lo+hi)*.5)*scale).toFixed(1)])
  const path='M'+line.map(p=>p.join(' ')).join('L')
  const ends=[line[0],line.at(-1)!].map(([x,y])=>
    '<circle cx="'+x+'" cy="'+y+'" r="5.6" stroke="currentColor" stroke-width="2.8" fill="#072434"/>').join('')
  return '<svg viewBox="0 0 280 78" aria-hidden="true" fill="none"><path stroke="#bce9e932" stroke-dasharray="2 5" d="M0 39h280M140 0v78"/>'+
    '<path d="'+path+'" stroke="#061a26" stroke-width="12"/><path d="'+path+'" stroke="currentColor" stroke-width="7"/>'+
    '<path d="'+path+'" stroke="#102839" stroke-dasharray="4 3" stroke-width="1.5"/>'+ends+'</svg>'
}

export function challengePanel(site:Challenge,career:Career){
  const record=bestOf(site,career),stars=starsFor(site,record)
  const prize=challengePrizes[3]-challengePrizes[stars]
  const targets=site.targets.map((target,i)=>
    '<div class="'+(stars>i?'won':'')+'"><span>'+star.repeat(i+1)+'</span><b>'+value(site,target,career)+'</b></div>').join('')
  return '<div class="event-copy challenge-copy" style="--cat:'+challengeColors[site.kind]+'">'+
    '<div class="tag">'+symbol(site.kind)+kinds[site.kind]+'<i>/</i>'+optDistance(site.length,career)+'</div>'+
    '<h3>'+site.name+'</h3><div class="challenge-sketch">'+sketch(site)+'</div>'+
    '<div class="challenge-road"><b>'+site.road+'</b><span>'+(site.route.kind==='gravel'?'Gravel':'Asphalt')+' · Both ways</span></div>'+
    '<p>'+site.note+'</p><div class="challenge-targets">'+targets+'</div>'+
    '<div class="challenge-pb"><span>Personal best</span><b>'+(record?value(site,record,career):'—')+'</b></div>'+
    '<div class="challenge-pb reward"><span>'+(prize?'Prizes remaining':'All prizes earned')+'</span><b>'+credits(prize||challengePrizes[3])+' kr</b></div></div>'
}

export class ChallengeHUD {
  private root=document.createElement('div')
  private icon:HTMLElement
  private label:HTMLElement
  private main:HTMLElement
  private detail:HTMLElement
  private marks:HTMLElement
  private fill:HTMLElement
  private last=''
  constructor(parent:HTMLElement){
    const r=this.root
    r.className='challenge-hud'
    r.hidden=true
    r.innerHTML='<i></i><div><small></small><b></b></div><div><span>'+star.repeat(3)+'</span><strong></strong></div><em></em>'
    this.icon=r.querySelector('i')!
    this.label=r.querySelector('small')!
    this.main=r.querySelector('b')!
    this.detail=r.querySelector('strong')!
    this.marks=r.querySelector('span')!
    this.fill=r.querySelector('em')!
    parent.append(r)
  }
  update(drive:Drive,visible:boolean){
    const j=drive.challenges,s=j?.site,r=this.root
    const hide=!visible||!!drive.trial||!!drive.session||!!drive.notice||drive.jumps.visible>0||drive.meters.visible>0||!s||j.visible<=0
    if(r.hidden!==hide)r.hidden=hide
    if(hide||!s)return
    if(this.last!==s.id){
      r.style.setProperty('--challenge',challengeColors[s.kind])
      this.icon.innerHTML=symbol(s.kind)
      this.last=s.id
    }
    const c=drive.career,approach=j.phase==='approach',lost=j.phase==='lost',done=j.phase==='result'
    const score=approach?bestOf(s,c):j.score
    const stars=starsFor(s,score)
    const hint=s.kind==='drift'?'Slide through':'Hold speed'
    const target=stars<3?'Next  '+value(s,s.targets[stars],c):'3 stars'
    const reward=j.bonus?'+'+credits(j.bonus)+' kr':j.best?'New best':j.score?target:'No slide'
    const active=j.angle?j.angle+'°   ×'+j.multiplier.toFixed(1):target
    setText(this.label,lost?s.name:approach?kinds[s.kind]:done&&j.best?'Personal best':s.name)
    setText(this.main,lost?j.fault||'Run ended':approach?optDistance(j.remaining,c):value(s,score,c))
    setText(this.detail,lost?'Try again':approach?hint:done?reward:active)
    for(let i=0;i<3;i++)this.marks.children[i].classList.toggle('earned',i<stars&&!lost)
    this.fill.style.transform='scaleX('+(lost?0:approach?1-sat(j.remaining/(s.kind==='drift'?128:180)):j.progress)+')'
    r.classList.toggle('lost',lost)
    r.classList.toggle('paid',done&&!!j.bonus)
    r.style.opacity=String(sat(j.visible*6))
  }
}
