import {earned,validPaint,type Paint} from './paint'
import {broadcast} from './audio/radio'
import {challengeDefs,starsFor,type ChallengeDef} from './race/challenges'
import {finishRound,readBook,type SeasonBook} from './race/championship'
import {readTrips,type TripBook} from './race/trips'
import type {Body} from './drive/spec'
import {skillReward} from './race/skillPrizes'
import {setups,type Setup} from './drive/setups'
import type {SplitChoice,SplitWay} from './race/split'
import {program,type Event as RaceEvent} from './race/events'
import {VEHICLES} from './render/vehicles'
import {clamp,sat} from './math'
import {type SkyPlan,worldPlan,moments,readPlan,forecasts,eventPlan} from './world/conditions'

export const SAVE_KEY='bornholm.rundt.76.v1'
export const showroom:Body[]=['gt','rally','rs','wedge','dune','pickup','sprint','muscle','estate','arrow']
// Measured in Sport with tests/expert-drive.ts --verify. Grip is lateral g
// at a 165 km/h corner entry. Climb is elapsed seconds up the 300 m meadow.
export const catalog={
  gt:{price:0,tag:'Grand tourer',description:'Brake before the bend. The rear-drive six will swing the tail wide if you get on the power early.',top:229,launch:5.00,grip:1.02,climb:17.33},
  rally:{price:5900,tag:'Rally special',description:'Short gearing, all-wheel drive and long travel for loose gravel and rough tracks.',top:194,launch:5.15,grip:0.97,climb:13.29},
  rs:{price:9200,tag:'Touring car',description:'Light and precise. Front-wheel traction pulls you out of the tightest town corners.',top:215,launch:5.67,grip:1.04,climb:16.64},
  wedge:{price:15500,tag:'Mid-engine GT',description:'The engine sits just behind you. Brake in a straight line and ease onto the power as you unwind the wheel.',top:249,launch:4.57,grip:1.07,climb:16.96},
  dune:{price:3200,tag:'Sand buggy',description:'Short gears and all the weight over the rear wheels. Let the nose float over the dunes, then flick the tail around.',top:178,launch:5.22,grip:0.87,climb:13.71},
  pickup:{price:8600,tag:'Cross-country V8',description:'Tall tyres, long springs and four driven wheels. Turn in early and let the big V8 pull you up a broken hillside.',top:204,launch:5.33,grip:0.80,climb:13.25},
  sprint:{price:2600,tag:'Club hatch',description:'The lightest car here. Lift to tuck the nose into a tight corner, then rev the little four all the way out.',top:183,launch:6.80,grip:0.99,climb:16.87},
  muscle:{price:11700,tag:'Muscle coupe',description:'A seven-litre V8 and a locking rear axle. Squeeze the throttle to hold a slide or floor it to light up the tyres.',top:254,launch:6.23,grip:0.89,climb:21.20},
  arrow:{price:24800,tag:'Endurance racer',description:'A light mid-engine prototype on racing tyres. The faster you go the harder its wings press it into the road.',top:291,launch:4.06,grip:1.41,climb:16.95},
  estate:{price:13800,tag:'Turbo estate',description:'Keep the turbo spinning. Most of the torque goes to the rear, with front drive to pull you out of a gravel slide.',top:229,launch:4.66,grip:0.96,climb:13.33}
} as const
/** Total winnings for a zero, one, two or three star result. */
export const challengePrizes=[0,250,700,1400] as const
// One prize per distance, even when the driver changes car or livery.
export const jumpTargets=[
  {metres:10,reward:250},{metres:20,reward:500},{metres:40,reward:850}
] as const
export const difficulty=[
  {name:'Touring',value:0,reward:1,tip:'A forgiving pace while you learn the roads.'},
  {name:'Club',value:.49,reward:1.2,tip:'Faster rivals will fight for the racing line.'},
  {name:'Pro',value:1,reward:1.45,tip:'A fast field with very little room for mistakes.'}
]
export const noteLevels=['Off','Soft','Normal','Loud'] as const
export const padFeedback=[
  {name:'Off',gain:0},{name:'Light',gain:.43},{name:'Normal',gain:.7},{name:'Strong',gain:1}
] as const
export const qualityNames=['Auto','Low','Medium','High','Ultra']
export const lightNames=moments.map(m=>m.label)
export const scaleNames=['Adaptive','Native','83%','67%','50%']
export const handlingModes=[
  {name:'Raw',stability:0,cornerHelp:0,tip:'Manage wheelspin and slides yourself'},
  {name:'Sport',stability:.44,cornerHelp:0,tip:'Light steering help, no auto braking'},
  {name:'Assisted',stability:1,cornerHelp:1,tip:'Stability control and corner braking'}
] as const
export const steeringModes=[
  {name:'Smooth',response:0,tip:'Original progressive steering'},
  {name:'Direct',response:1,tip:'Quicker turn-in and direction changes'},
  {name:'Quick',response:1.36,tip:'Fastest response to short inputs'}
] as const
export const airModes=['Off','Flypast','Invasion'] as const
export const cameraNames=['Chase','Low chase','Bonnet','Cockpit']
export interface Preferences {
  volume:number; muted:boolean; rumble:number; notes:number; radio:number; music:number; quality:number; resolution:number; light:number; wet:boolean; difficulty:number; view:number; racingLine:boolean; spotter:boolean; skills:boolean; handling:number; steering:number; manual:boolean; units:'km/h'|'mph'; motion:number; bloom:number; air:0|1|2
}
const calendarIds=new Set(program.map(e=>e.id))
export interface RecordEntry {
  place:number;time:number;runs:number;earned:number;car:number
  /** Highest win, 1 Touring through 3 Pro. Older victories have no recorded tier. */
  winTier?:number
}
export interface Location {x:number;z:number;heading:number}
export interface Progress {
  cash:number
  owned:Body[]
  setups:Partial<Record<Body,Setup>>
  /** Paint belongs to one racing number. Team-mates keep their own livery. */
  paint:Partial<Record<number,Paint>>
  current:number
  mileage:number
  topSpeed:number
  total:number
  visited:string[]
  spots:string[]
  trips:TripBook
  activeTrip?:string
  chainBest:number
  challenges:Partial<Record<string,number>>
  season:SeasonBook
  records:Record<string,RecordEntry>
  jumps:Partial<Record<Body,number>>
  /** A time for every car that finishes. Medals 1–3 are Touring, Club and Pro wins. */
  mako:Partial<Record<Body,{best:number,medal:number}>>
  eclipse:Progress['mako']
  crossring:Progress['mako']
  split:Partial<Record<Body,{best:number,medal:number}&Partial<Record<SplitWay,number>>>>
  position:Location|null
  sky:SkyPlan
  skies:Record<string,SkyPlan>
  options:Preferences
}
export interface Winnings {
  place:number;time:number;personalBest:boolean;firstRun:boolean
  bonus:number;base:number;total:number;balance:number;best:number
  paintAward?:string
  newTier?:number
  routeBest?:number
  newRouteBest?:boolean
}
export function fresh():Progress{
  return {cash:3500,owned:['gt'],setups:{},paint:{},current:0,mileage:0,topSpeed:0,total:0,
    visited:['fyr'],spots:[],trips:{},chainBest:0,challenges:{},season:{},records:{},jumps:{},mako:{},eclipse:{},crossring:{},split:{},position:null,sky:worldPlan(),skies:{},options:{
      volume:.84,muted:false,rumble:0,notes:0,radio:0,music:.5,quality:0,resolution:0,light:0,wet:false,difficulty:0,view:0,racingLine:true,spotter:true,skills:true,handling:1,steering:1,manual:false,units:'km/h',motion:.65,bloom:.65,air:2
    }}
}
function num(v:unknown,base=0){return typeof v==='number'&&Number.isFinite(v)?v:base}
function validStrings(v:unknown):string[]{
  return Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&x.length<64))]:[]
}
export function restore(raw:string):Progress{
  const data=JSON.parse(raw)
  if(!data||typeof data!=='object')throw new Error('Invalid local profile')
  const s=fresh()
  s.cash=clamp(Math.round(num(data.cash,3500)),0,1e10)
  s.owned=showroom.filter(b=>b==='gt'||validStrings(data.owned).includes(b))
  if(Number.isInteger(data.current)&&s.owned.includes(VEHICLES[data.current]?.body))s.current=data.current
  s.mileage=Math.max(0,num(data.mileage))
  s.topSpeed=Math.max(0,num(data.topSpeed))
  s.total=Math.max(0,num(data.total))
  s.visited=[...new Set(['fyr',...validStrings(data.visited)])]
  s.spots=validStrings(data.spots)
  Object.assign(s,readTrips(data.trips,data.activeTrip,s.spots))
  if(Number.isSafeInteger(data.chainBest)&&data.chainBest>0&&data.chainBest<=1e8)s.chainBest=data.chainBest
  for(const def of challengeDefs){
    const value=data.challenges?.[def.id]
    if(Number.isSafeInteger(value)&&value>0&&value<=(def.kind==='speed'?620:1e8))s.challenges[def.id]=value
  }
  s.season=readBook(data.season,s.owned)
  for(const body of s.owned){
    const setup=data.setups?.[body]
    if(setups.includes(setup)&&setup!=='factory')s.setups[body]=setup
    const metres=num(data.jumps?.[body])
    if(metres>0&&metres<1000)s.jumps[body]=metres
    const times=data.split?.[body]
    if(times&&Number.isInteger(times.medal)&&times.medal>=0&&times.medal<=3){
      const roads:Partial<Record<SplitWay,number>>={}
      for(const way of ['gravel','tarmac'] as const){
        const time=num(times[way])
        if(time>0&&time<=1e8)roads[way]=time
      }
      const best=Math.min(roads.gravel??Infinity,roads.tarmac??Infinity)
      if(Number.isFinite(best))s.split[body]={best,medal:times.medal,...roads}
    }
    for(const id of ['mako','eclipse','crossring'] as const){
      const lap=data[id]?.[body]
      if(num(lap?.best)>0&&lap.best<=1e8&&Number.isInteger(lap.medal)&&lap.medal>=0&&lap.medal<=3)
        s[id][body]={best:lap.best,medal:lap.medal}
    }
  }
  if(data.paint&&typeof data.paint==='object'&&!Array.isArray(data.paint)){
    for(const {id,body} of VEHICLES){
      const choice=data.paint[id]
      if(s.owned.includes(body)&&validPaint(s,choice))
        s.paint[id]={colour:choice.colour,finish:choice.finish}
    }
  }
  const p=data.position
  if(p&&Number.isFinite(p.heading)&&Number.isFinite(p.x)&&Number.isFinite(p.z)&&p.x>0&&p.x<8192&&p.z>0&&p.z<9216){
    s.position={x:p.x,z:p.z,heading:p.heading}
  }
  for(const [k,v] of Object.entries(data.records||{}) as [string,RecordEntry][]){
    if(!/^[a-z0-9]{1,24}$/.test(k)||!v||num(v.time)<=0||num(v.place)<1)continue
    s.records[k]={place:v.place,time:v.time,runs:Math.max(1,num(v.runs)),earned:num(v.earned),car:num(v.car)}
    const tier=v.winTier
    if(v.place===1&&tier!==undefined&&Number.isInteger(tier)&&tier>=1&&tier<=difficulty.length&&calendarIds.has(k))
      s.records[k].winTier=tier
  }
  const opts=data.options??{}
  s.options={
    notes:Number.isInteger(opts.notes)&&noteLevels[opts.notes]?opts.notes:0,
    rumble:Number.isInteger(opts.rumble)&&padFeedback[opts.rumble]?opts.rumble:0,
    radio:clamp(num(opts.radio)|0,0,broadcast.length-1),music:sat(num(opts.music,.5)),
    volume:sat(num(opts.volume,.84)),muted:opts.muted===true,quality:clamp(num(opts.quality)|0,0,qualityNames.length-1),resolution:clamp(num(opts.resolution)|0,0,scaleNames.length-1),
    difficulty:clamp(num(opts.difficulty)|0,0,difficulty.length-1),view:clamp(num(opts.view)|0,0,cameraNames.length-1),
    steering:clamp(num(opts.steering,1)|0,0,steeringModes.length-1),
    air:opts.air===0||opts.air===1?opts.air:2,spotter:opts.spotter!==false,skills:opts.skills!==false,
    light:clamp(num(opts.light)|0,0,lightNames.length-1),wet:opts.wet===true,manual:opts.manual===true,racingLine:opts.racingLine!==false,handling:clamp(num(opts.handling,1)|0,0,handlingModes.length-1),units:opts.units==='mph'?'mph':'km/h',motion:sat(num(opts.motion,.65)),bloom:sat(num(opts.bloom,.65))
  }
  s.sky=readPlan(data.sky,worldPlan(moments[s.options.light].hour,s.options.wet?'damp':'changing'))
  for(const id of Object.keys(forecasts)){
    if(data.skies?.[id]){
      const raw=data.skies[id]
      if(raw.course===id&&Number.isFinite(raw.hour)&&raw.hour>=0&&raw.hour<24&&[0,8,24,48].includes(raw.cycle)){
        s.skies[id]={...eventPlan(id),hour:raw.hour,cycle:raw.cycle}
      }else{
        const plan=readPlan(raw,eventPlan(id))
        if(!plan.course)s.skies[id]=plan
      }
    }
  }
  return s
}

type StorageLike=Pick<Storage,'getItem'|'setItem'>
const previousKey=SAVE_KEY+'.previous'
export class Career {
  private replacing=false
  data:Progress=fresh()
  persistent=true
  constructor(private store?:StorageLike){
    try{
      this.store??=globalThis.localStorage
      const old=this.store?.getItem(SAVE_KEY)
      if(old)this.data=restore(old)
    }catch{this.persistent=false}
  }
  /** A transfer reloads the scene. The old Drive still owns the car during
   * pagehide, so its final autosave must never undo a confirmed import. */
  replaceForReload(next:Progress){
    if(!this.store||this.replacing)return false
    try{
      this.store.setItem(previousKey,JSON.stringify(this.data))
      this.store.setItem(SAVE_KEY,JSON.stringify({...next,options:this.options}))
      this.replacing=true
      return true
    }catch{return false}
  }
  previous(){
    try{
      const data=this.store?.getItem(previousKey)
      return data?restore(data):null
    }catch{return null}
  }
  save(){
    if(this.replacing)return false
    try{
      this.store?.setItem(SAVE_KEY,JSON.stringify(this.data))
      this.persistent=!!this.store
    }catch{this.persistent=false}
    return this.persistent
  }
  get car(){return VEHICLES[this.data.current]}
  // A road chosen on the map has no permanent event or save slot.
  pinForecast?:{id:string,plan:SkyPlan}
  forecast(id:string){
    if(id.startsWith('pin-'))return {...(this.pinForecast?.id===id?this.pinForecast.plan:this.data.sky)}
    return this.data.skies[id]?{...this.data.skies[id]}:eventPlan(id)
  }
  get options(){return this.data.options}
  tune(body=this.car.body){return this.data.setups[body]??'factory'}
  respray(id:number,choice?:Paint){
    if(!Number.isInteger(id)||!this.data.owned.includes(VEHICLES[id]?.body))return false
    if(choice===undefined)delete this.data.paint[id]
    else if(validPaint(this.data,choice))this.data.paint[id]={colour:choice.colour,finish:choice.finish}
    else return false
    this.save()
    return true
  }
  select(id:number,setup?:Setup){
    const car=VEHICLES[id]
    if(!Number.isInteger(id)||!car||setup!==undefined&&!setups.includes(setup))return false
    const owned=this.data.owned.includes(car.body)
    const price=owned?0:catalog[car.body].price
    if(this.data.cash<price)return false
    if(!owned){
      this.data.cash-=price
      this.data.owned.push(car.body)
    }
    this.data.current=id
    if(setup==='factory')delete this.data.setups[car.body]
    else if(setup)this.data.setups[car.body]=setup
    this.save()
    return true
  }
  get challengeStars(){
    return challengeDefs.reduce((n,def)=>n+starsFor(def,this.data.challenges[def.id]??0),0)
  }
  /** Pay the difference between the new and previous rating, including all
   * skipped stars. Changing cars or clearing a run does not renew prizes. */
  recordChallenge(site:Pick<ChallengeDef,'id'>,score:number){
    const def=challengeDefs.find(d=>d.id===site.id)
    const previous=this.data.challenges[site.id]??0
    if(!def||!Number.isSafeInteger(score)||score<=previous||score>(def.kind==='speed'?620:1e8))return {best:false,bonus:0}
    const bonus=challengePrizes[starsFor(def,score)]-challengePrizes[starsFor(def,previous)]
    this.data.challenges[def.id]=score
    this.data.cash+=bonus
    this.data.total+=bonus
    this.save()
    return {best:true,bonus}
  }
  recordChain(points:number){
    const previous=this.data.chainBest
    if(!Number.isSafeInteger(points)||points<=previous||points>1e8)return {best:false,bonus:0}
    const bonus=skillReward(points)-skillReward(previous)
    this.data.chainBest=points
    this.data.cash+=bonus
    this.data.total+=bonus
    this.save()
    return {best:true,bonus}
  }
  get longestJump(){return Math.max(0,...Object.values(this.data.jumps))}
  recordJump(metres:number){
    const body=this.car.body,best=this.longestJump
    if(!Number.isFinite(metres)||metres<4||metres>=1000||metres<=(this.data.jumps[body]??0))return {best:false,carBest:false,bonus:0}
    let bonus=0
    for(const goal of jumpTargets)if(best<goal.metres&&metres>=goal.metres)bonus+=goal.reward
    this.data.jumps[body]=metres
    this.data.cash+=bonus
    this.data.total+=bonus
    this.save()
    return {best:metres>best,carBest:true,bonus}
  }
  prize(event:RaceEvent,place=1){
    if(event.special?.kind==='solo')return {base:0,bonus:0,total:0}
    const base=event.prize*difficulty[event.special?.kind==='cup'?event.special.difficulty:this.options.difficulty].reward
    const show=event.special?.kind
    if(show==='mako'||show==='eclipse'||show==='crossring'||show==='split'){
      const rate=show==='crossring'||show==='split'?[1,.68,.52,.36,.25,.19][place-1]:place===1?1:show==='mako'?.27:place===2?.55:.31
      const earned=25*Math.round(base*rate/25)
      const first=place===1&&!this.data[show][this.car.body]?.medal
      return {base:earned,bonus:first?1200:0,total:earned+(first?1200:0)}
    }
    const earned=25*Math.round(base*(1-.6*clamp((place-1)/(event.field-1),0,1))/25)
    const bonus=event.special||this.data.records[event.id]?0:1200
    return {base:earned,bonus,total:earned+bonus}
  }
  record(event:RaceEvent,place:number,time:number,order:number[]=[],way?:SplitChoice):Winnings{
    const show=event.special?.kind
    if(!Number.isFinite(time)||time<=0||!Number.isInteger(place)||place<1||place>(show==='mako'?2:event.field))throw new Error('Invalid race result')
    const {base,bonus,total}=this.prize(event,place)
    if(show==='mako'||show==='eclipse'||show==='crossring'||show==='split'){
      const car=this.car.body,previous=this.data[show][car]
      const award=(show==='eclipse'||show==='mako')&&!earned(this.data,show)
      const best=Math.min(previous?.best??Infinity,time)
      const medal=Math.max(previous?.medal??0,place===1?this.options.difficulty+1:0)
      let routeBest:number|undefined,newRouteBest:boolean|undefined
      if(show==='split'){
        if(!way||way==='open')throw Error('Missing finish route')
        const old=this.data.split[car]
        const target=old?.[way]??Infinity
        newRouteBest=time<target
        routeBest=Math.min(time,target)
        this.data.split[car]={...old,best,medal,[way]:routeBest}
      }else this.data[show][car]={best,medal}
      this.data.total+=total
      this.data.cash+=total
      this.save()
      return {place,time,...(routeBest?{routeBest,newRouteBest}:{}),...(award?{paintAward:show}:{}),firstRun:!previous,personalBest:!previous||best<previous.best,best,base,bonus,total,balance:this.data.cash}
    }
    if(event.special){
      const eligible=event.special.kind==='cup'&&!earned(this.data,'cup')
      const extra=event.special.kind==='cup'?finishRound(this.data.season,event,this.data.current,place,time,order):0
      this.data.total+=base+extra
      this.data.cash+=base+extra
      this.save()
      return {place,time,...(eligible&&earned(this.data,'cup')?{paintAward:'cup'}:{}),firstRun:false,personalBest:false,best:time,base,bonus:extra,total:base+extra,balance:this.data.cash}
    }
    const prev=this.data.records[event.id],personalBest=!prev||time<prev.time
    const best=personalBest?time:prev.time
    // The fastest run may have been a loss, in a different car, or on an easier tier.
    const winTier=place===1&&calendarIds.has(event.id)?Math.max(prev?.winTier??0,this.options.difficulty+1):prev?.winTier
    this.data.records[event.id]={place:Math.min(prev?.place??place,place),time:best,runs:(prev?.runs??0)+1,
      earned:(prev?.earned??0)+total,car:personalBest?this.data.current:prev.car,...(winTier?{winTier}:{})}
    this.data.total+=total
    this.data.cash+=total
    this.save()
    return {place,time,firstRun:!prev,personalBest,best,base,bonus,total,balance:this.data.cash,
      ...(winTier&&winTier!==prev?.winTier?{newTier:winTier}:{})}
  }
}
