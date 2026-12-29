import type {Drive} from '../race/drive'
import {mod} from '../math'
import {VEHICLES} from '../render/vehicles'
import {cssColour,earned,finishes,palette,type Paint,type Pigment} from '../paint'
import {bars,button,icon,kbd} from './elements'

const names={gloss:'Gloss',satin:'Satin',metallic:'Metallic'}
const columns=4
const directions:Record<string,number>={previous:-1,next:1,up:-columns,down:columns}

/** A temporary selection belongs to this visit, even during a test drive.
 * An absent choice is an explicit preview of the original team colours. */
export class PaintShop {
  choice?:Paint
  private readonly car
  private readonly index
  private finish:Paint['finish']
  constructor(private readonly drive:Drive,readonly id:number,readonly canVisit=true){
    this.car=VEHICLES[id]
    this.choice=drive.career.data.paint[id]
    this.finish=this.choice?.finish??'gloss'
    this.index=new Map(palette.map((p,i)=>[p.id,i]))
  }
  private get cursor(){return this.index.get(this.choice?.colour??'')??-1}
  private get pigment(){return palette[this.cursor] as Pigment|undefined}
  get locked(){
    const need=this.pigment?.earn
    if(!earned(this.drive.career.data,need))return need
  }
  get owned(){return this.drive.career.data.owned.includes(this.car.body)}
  private origin(need:string){
    if(need==='cup')return 'Finish any championship'
    if(need==='mako')return 'Finish Race the Mako'
    if(need==='eclipse')return 'Finish Third Light'
    return 'Complete '+this.drive.trips.find(t=>t.id===need)!.name
  }
  private preview(i:number){
    this.choice=i===-1?undefined:{colour:palette[i].id,finish:this.finish}
  }
  change(key:string){
    if(key==='stock')this.preview(-1)
    else if(Object.hasOwn(directions,key)){
      const delta=directions[key],pos=this.cursor
      const i=pos>=0?pos+delta:delta<0?delta:0
      this.preview(mod(i,palette.length))
    }else if(key.startsWith('sample-')){
      const index=this.index.get(key.slice(7))
      if(index===undefined)return false
      this.preview(index)
    }else if(key==='sheen'||key.startsWith('coat-')){
      const finish=key==='sheen'?finishes[mod(finishes.indexOf(this.finish)+1,finishes.length)]:finishes.find(f=>key==='coat-'+f)
      if(!finish)return false
      this.finish=finish
      this.preview(this.cursor>=0?this.cursor:0)
    }else return false
    return true
  }
  view(pad=false){
    const c=this.drive.career,v=this.car,saved=c.data.paint[this.id]
    const lock=this.locked,current=this.pigment
    const code=current?String(1+this.cursor).padStart(2,'0'):'00'
    const enter=pad?'A':'Enter'
    let count=0
    const samples=palette.map(p=>{
      const active=this.choice?.colour===p.id,fitted=saved?.colour===p.id
      const available=earned(c.data,p.earn)
      if(p.earn&&available)count++
      const label=p.name+(!available?' · '+this.origin(p.earn!):fitted?' · Applied':'')
      return `<button type="button" class="pigment" data-action="sample-${p.id}" style="--pigment:${cssColour(p)}"
        title="${label}" aria-label="${label}" aria-pressed="${active}">${available?(fitted?icon('check'):''):icon('lock')}</button>`
    })
    const coat=finishes.map(f=>`<button type="button" aria-pressed="${!!current&&this.finish===f}" data-action="coat-${f}"><i></i>${names[f]}</button>`).join('')
    const canKeep=this.owned&&!lock,canShow=lock&&this.canVisit
    const label=lock?this.origin(lock)+' to unlock':!this.owned?'Own this model to keep your colour.':
      !current?'Original '+v.team+' livery.':saved?.colour===current.id&&saved.finish===this.finish?'Applied to Nº '+v.number+'.':
      'Keep the team stripes and number.'
    const act=canKeep?button('applyPaint',current?'Apply paint':'Use original','check',enter,'primary'):
      canShow?button('findPaint',lock==='cup'?'See cups':lock==='mako'||lock==='eclipse'?'See race':'See trip',lock==='cup'?'cup':lock==='mako'||lock==='eclipse'?'sprint':'route',enter,'primary'):''
    return `<div class="shade garage-shade enamel-shade"></div>
      <div class="topbar enamel-tools">${button('back','Garage','exit',pad?'B':'Esc','back')}
        <div>${v.model}<i>/</i><span class="team-name">${v.team}</span> <b>Nº ${v.number}</b></div></div>
      <section class="enamel">
        <div class="kicker">${bars} Paint shop <i>/</i> <b>${code}</b></div>
        <h2 aria-live="polite">${current?.name??'Team colours'}</h2>
        <p>${lock?icon('lock'):''}${label}</p>
        <div class="colour-cards">
          <div class="rack"><small>Standard</small>${button('stock','Original','reset',pad?'LB':'R','restore-colour'+(!current?' chosen':''))}</div>
          <div class="samples">${samples.slice(0,12).join('')}</div>
          <div class="rack"><small>Island collection</small><span>${count} / ${samples.length-12}</span></div>
          <div class="samples">${samples.slice(12).join('')}</div>
        </div>
        <div class="rack"><small>Finish</small>${kbd(pad?'Y':'C')}</div>
        <div class="finishes" style="--pigment:${current?cssColour(current):v.color}">${coat}</div>
        <div class="paint-actions">${act}${button('tryCar','Test drive','wheel',act?'X':enter,act?'secondary':'primary')}</div>
      </section>
      <div class="enamel-tip"><span>${icon('reset')} ${pad?'Right stick':'Drag'} to rotate</span><span>${kbd(pad?'R3':'Shift')} Hold for original</span></div>`
  }
}
