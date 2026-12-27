import {exportCareer,maxSaveBytes,readCareer} from '../careerFile'
import type {Progress} from '../profile'
import type {Drive} from '../race/drive'
import {VEHICLES} from '../render/vehicles'
import {back,button,money,optDistance,title} from './elements'

/** One selection per visit to the transfer screen. A slow read can never
 * re-open a dialog the player left or accept a different file by mistake. */
export class SavePanel {
  private next:Progress|null=null
  private note=''
  private serial=0
  private backup=false
  constructor(private drive:Drive,private refresh:()=>void){}
  clear(){
    this.serial++
    this.note=''
    this.next=null
    this.backup=false
  }
  private export(){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([exportCareer(this.drive.career.data)],{type:'application/json'}))
    a.download='Bornholm-76-Career-'+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
  private choose(){
    const serial=++this.serial
    const input=document.createElement('input')
    input.type='file'
    input.accept='.json,application/json'
    input.onchange=async()=>{
      const file=input.files?.[0]
      if(!file)return
      try{
        if(file.size>maxSaveBytes)throw new Error('Oversized')
        const text=await file.text()
        if(serial!==this.serial)return
        this.next=readCareer(text,this.drive)
        this.note=''
      }catch{
        if(serial!==this.serial)return
        this.next=null
        this.note='Choose a Bornholm Rundt ’76 career file exported by the game. Your current save is unchanged.'
      }
      this.refresh()
    }
    input.click()
  }
  action(key:string){
    const c=this.drive.career
    if(key==='saveExport'){this.export();return}
    if(key==='saveOpen'&&!this.next){this.choose();return}
    if(key==='savePrevious'&&!this.next){
      this.clear()
      this.next=c.previous()
      this.backup=true
    }else if(key==='saveCancel')this.clear()
    else if(key==='saveApply'&&this.next){
      if(c.replaceForReload(this.next)){location.reload();return}
      this.note='Could not save in this browser. Check storage permissions and free space. Your career is unchanged.'
    }else return
    this.refresh()
  }
  private row(p:Progress,label:string){
    const wins=Object.values(p.records).filter(s=>s.place===1).length
    return `<section class="career-card"><div><small>${label}</small>
      <b>${VEHICLES[p.current].model}</b></div><div>${money(p.cash)}</div>
      <span>${p.owned.length} / 10 cars &nbsp; · &nbsp; ${wins} wins &nbsp; · &nbsp; ${optDistance(p.mileage,this.drive.career)} driven</span></section>`
  }
  view(){
    const c=this.drive.career
    const from=this.backup?'Previous career':'From file'
    return `<div class="veil"></div><div class="dialog credits-sheet career-file">${back()}
      ${title(this.next?'Switch career?':'Career save','Bornholm Rundt ’76')}
      <p>${this.next?'This replaces the career in this browser and reloads the island. You can restore the previous career here.':
        'Take your cars, kroner, records and discoveries to another browser. Your settings stay on this device. Save files are read locally.'}</p>
      ${this.row(c.data,'This browser')}
      ${this.next?this.row(this.next,from):''}
      ${this.note?`<p role="alert">${this.note}</p>`:''}
      <div class="career-actions">${this.next?
        button('saveCancel','Cancel','x')+button('saveApply',this.backup?'Restore & reload':'Import & reload','check','','primary'):
        button('saveExport','Export save','save','','primary')+button('saveOpen','Import save','exit')}</div>
      ${!this.next&&c.previous()?button('savePrevious','Restore previous career','reset','','bare'):''}
      </div>`
  }
}
