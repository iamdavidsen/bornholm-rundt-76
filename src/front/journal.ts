import type {Campaign} from './gameplay'
import {level} from './opposition'
import {clamp} from '../math'
import {readPlan,worldPlan,type SkyPlan} from '../world/conditions'

const key='bornholm.island-war.v1'
const options=key+'.prefs'
type Checkpoint=ReturnType<Campaign['checkpoint']>
const valid=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)
export const squadModes=['Voice + text','Voice','Text','Off'] as const
export interface BattlePrefs{
  enemy:number
  radio:number
  mouse:number;inverted:boolean;score:boolean;hints:boolean;markers:boolean;motion:number
}
function preferences(raw:unknown):BattlePrefs{
  const a=raw as Partial<BattlePrefs>|null
  const radio=a?.radio
  return {enemy:level(a?.enemy),radio:typeof radio==='number'&&Number.isInteger(radio)&&radio>=0&&radio<squadModes.length?radio:0,
    mouse:valid(a?.mouse)?clamp(a!.mouse!,.18,2.4):1,inverted:a?.inverted===true,
    score:a?.score!==false,hints:a?.hints!==false,markers:a?.markers!==false,
    motion:valid(a?.motion)?clamp(a!.motion!,0,1):1}
}
function read(s:Storage|undefined,k:string):unknown{
  try{return JSON.parse(s?.getItem(k)??'null')}catch{return null}
}
function browser(){
  try{return window.localStorage}catch{return}
}
export const startSky=()=>worldPlan(15.74,'changing',48)

/** This slot is deliberately independent of the racing garage. Keep
 * control, casualties, squad plans and the weather. Resume at insertion
 * so no save can put a player back inside a moving or destroyed chassis. */
export class Journal {
  private latest?:Checkpoint
  private plan=startSky()
  readonly prefs:BattlePrefs
  persisted=true
  constructor(private store=browser()){
    this.prefs=preferences(read(store,options))
    this.persisted=!!store
    const a=read(store,key) as {checkpoint?:Checkpoint;sky?:SkyPlan}|null
    if(a?.checkpoint?.version===1&&Number.isSafeInteger(a.checkpoint.seed)){
      this.latest=a.checkpoint
      this.plan=readPlan(a.sky,startSky())
    }
  }
  get seed(){return this.latest?.seed}
  private put(k:string,data:unknown){
    if(!this.store)return false
    try{this.store.setItem(k,JSON.stringify(data));return true}
    catch{return false}
  }
  preferences(){this.put(options,this.prefs)}
  resume(c:Campaign):SkyPlan|undefined{
    if(!this.latest||c.seed!==this.latest.seed)return
    try{if(c.restore(this.latest))return {...this.plan}}catch{}
    this.latest=undefined
  }
  save(c:Campaign,sky:SkyPlan){
    if(!c.started)return
    this.latest=c.checkpoint()
    this.plan={...sky}
    this.persisted=this.put(key,{checkpoint:this.latest,sky:this.plan})
  }
}
