import type {BattlePoint,BattleScore,Side} from '../front/battleTypes'
import type {Stage} from './voices'
import {Synth,prepareSignals} from './synth'

export type FrontPhase='brief'|'map'|'field'|'win'|'loss'|'off'
export type FrontCue='select'|'back'|'deploy'

// The coastline signal. The Guard answers the upward fifth with a
// Dorian sixth. The Choir lowers that note over a shifting bass.
const tick=.144
const guard=[
  [38,50,53,57,64],[36,48,55,59,64],[31,47,50,55,62],[34,46,53,57,62],
  [41,48,53,57,64],[36,48,52,55,62],[31,47,50,57,62],[33,45,52,55,62],
  [38,50,53,57,64],[34,46,53,57,62],[36,48,52,55,62],[31,47,50,55,62],
  [34,46,50,53,60],[41,48,53,57,64],[36,48,55,58,62],[33,45,52,56,62]
]
const choir=[
  [38,45,50,53,60],[34,46,53,57,62],[39,46,51,55,62],[36,48,51,55,62],
  [38,45,50,53,63],[33,45,52,55,58],[39,46,51,55,60],[36,43,48,51,58],
  [34,46,50,53,60],[38,45,50,53,60],[39,46,51,55,62],[36,46,51,55,60],
  [31,43,50,53,58],[34,46,50,53,60],[39,46,51,55,62],[33,45,52,58,63]
]
type Line=Record<number,readonly [number,number]>
// Sixteenth index, key and length. Leave breaths between the three calls.
const call:Line={
  0:[62,3.8],5:[69,1.8],8:[72,3.6],13:[71,1.7],16:[69,6.6],
  26:[64,3.3],30:[65,1.6],33:[62,10.8],47:[57,2.1],52:[60,4.6]
}
const answer:Line={
  2:[65,4.2],8:[69,4.7],15:[67,3.3],20:[64,7.4],32:[62,3.4],
  37:[69,1.9],40:[72,5.1],47:[74,7],57:[69,3.4]
}
const crest:Line={
  0:[62,3.8],5:[69,1.8],8:[72,3.6],13:[71,1.7],16:[74,7],
  25:[77,3.5],30:[76,1.6],33:[74,6.1],41:[69,3.4],48:[74,10.2]
}
const ebb:Line={
  0:[62,4.4],6:[69,4],12:[72,3.4],16:[70,7.1],
  26:[65,3.4],32:[64,8.7],47:[62,10.1]
}

function bed(band:Synth,at:number,chord:number[],alien:boolean,amount:number){
  const [bass,...notes]=chord
  band.note(at,'bass',bass,.091*amount,.211,2.08,1.63)
  for(const [i,note] of notes.entries()){
    const side=[-.44,.49,-.74,.71][i], cents=[-5,4,6,-3][i]
    const level=amount*(i===3?.04:.044)
    band.note(at+.021*i,alien?'choir':'veil',note,level,.66,1.95,2.78,side,cents,alien?18:-12)
    band.note(at+.073+.016*i,alien?'reed':'veil',note+(i===2?12:0),.57*level,.81,2.1,2.31,-side,-cents)
  }
}

function horn(band:Synth,at:number,key:number,length:number,alien:boolean,level:number){
  const n=alien&&key===71?70:alien&&key===64?63:key
  const hold=tick*length
  band.lead(at,n,level*(alien?.087:.083),hold,alien,-.18,-4)
  if(alien){
    band.note(at+.032,'choir',n-12,.066*level,.171,hold,1.34,.32,9,-33,true)
    band.note(at+.013,'tine',n+12,.021*level,.008,.031,1.69,.67,0,-12)
  }else{
    band.lead(at+.011,n,.061*level,hold*.923,alien,.31,8)
    band.note(at+.004,'tine',n+12,.027*level,.008,.039,1.24,.39,7,-4)
  }
}

function movement(band:Synth,at:number,step:number,side:Side,phase:FrontPhase) {
  const alien=side==='alien', bar=Math.floor(step/16), k=step%16, phrase=step%64
  const ending=phase==='win'||phase==='loss', map=phase==='map'
  const chords=alien?choir:guard
  const form=bar%16
  const chord=ending&&bar===3?(phase==='win'?[38,50,54,57,62]:[38,45,50,53,62])
    :chords[ending?[0,1,phase==='win'?3:7][bar]:form]
  const breakaway=!map&&bar%32>=24&&bar%32<28
  const active=!ending&&(map||bar>1)&&!breakaway
  const lift=map||bar>=4
  if(k===0)bed(band,at,chord,alien,ending?1.13:breakaway?.81:.964)
  if(k===9&&((ending&&bar===1)||!ending&&(bar===1||form%4===3)))band.swell(at)
  const line=ending?(phase==='win'?crest:ebb):form<4?call:form<8?answer:form<12?crest:ebb
  const signal=line[phrase]
  if(signal&&(!breakaway||phrase<=18)){
    const register=!ending&&!map&&Math.floor(bar/16)%2===1&&form>=8?-12:0
    horn(band,at+(bar===0&&k===0?.266:.013),signal[0]+register,signal[1],alien,ending?1.08:breakaway?.72:.972)
  }

  if(ending){
    if(k===0&&bar<3){
      band.drum(at,bar===2?72:54,phase==='win'?.19:.106,.58)
      band.brush(at,.036,.44,.49)
    }
    if(phase==='win'&&bar>=1&&bar<=2&&k%4===2){
      band.note(at,'tine',chord[1+(k>>2)]+12,.069,.009,.071,.79,.43,0,9,true)
    }
    return
  }

  if(active){
    // A three-three-two bass pulse opens into an interlocking octave
    // figure on the map. The sequence follows the changing chord.
    const slot=[0,3,6,8,11,14].indexOf(k)
    if(slot>=0){
      const offset=alien?[0,12,7,0,12,7]:[0,7,12,0,7,12]
      const accent=slot===0||slot===3
      band.note(at,alien?'reed':'bass',chord[0]+offset[slot],accent?.133:.092,
        .009,.069,accent?.389:.294,slot%2?.09:-.09,0,11)
    }
    if(lift&&k%2===0){
      const i=(k>>1)+(bar&1)*2
      const part=(alien?[4,2,3,1,3,2,4,3]:[1,3,4,2,3,1,4,2])[i%8]
      const bright=k%4===2
      const high=form>=8&&form<12
      band.note(at+.012,alien?'flute':'tine',chord[part]+(high?24:12),
        bright?.066:.044,.009,.051,bright?.513:.364,i%3?.53:-.58,2,alien?19:-9,true)
    }
    if(k===0||k===8&&lift||k===11&&form%4===3)band.drum(at,57,.203,.287)
    if(lift&&(k===4||k===12)){
      band.brush(at,.071,.241,.77,-.32)
      band.drum(at,142,.054,.21,-.31)
    }
    if(k%2===0)band.brush(at+.004,k%4===2?.046:.024,.082,1.23,.423)
    if(k===15&&form%4===3)band.drum(at,139,.073,.296,.51)
  }else if(k===11){
    band.note(at,alien?'choir':'tine',chord[3]+12,.047,.026,.097,1.611,.68,0,7,true)
  }
}

/** Answer the deployment theme in the last bars of a close round.
 * The simulation supplies the score. There is no timer in the field. */
class Finale {
  private game?:BattleScore
  private threshold=0
  private origin=0
  private next=0
  private music?:Synth

  clear(at:number){
    this.music?.fade(at,.026)
    this.music=undefined
  }
  advance(bus:AudioNode,at:number,side:Side,score:BattleScore|undefined,busy:boolean,alert:boolean){
    if(!score||score.winner){this.clear(at);return}
    const high=Math.max(score.human,score.alien)/score.limit
    const section=high<.88?0:high<.95?1:high<.986?2:3
    if(score!==this.game||section<this.threshold){
      this.game=score
      this.threshold=section
      this.clear(at)
      return
    }
    const ahead=score[side]*2>score.human+score.alien
    if(section>this.threshold){
      this.threshold=section
      this.clear(at)
      if(section<3&&Math.abs(score.human-score.alien)>.108*score.limit)return
      this.origin=at+.021
      this.next=0
      this.music=new Synth(bus)
    }
    const s=this.music
    if(!s)return
    s.prune(at)
    const ending=section===3?48:32
    if(this.next>=ending){
      if(at>=this.origin+ending*tick+1.53)this.clear(at)
      return
    }
    s.volume(at,alert?.088:busy?.43:1,alert?.014:busy?.033:.187)
    const alien=side==='alien'
    while(this.next<ending&&this.origin+tick*this.next<at+.109){
      const step=this.next++, when=this.origin+tick*step
      if(when<at-.039)continue
      const k=step%16,bar=step>>4
      const root=bar===1?(ahead?41:34):bar===2?33:38
      if(!k){
        s.note(when,alien?'choir':'veil',root+12,.072,.077,.982,1.21,.34,4,-21)
        s.note(when,'bass',root,.077,.041,.86,1.19,-.37,-6)
      }
      if(k===0||k===8||section>=2&&(k===3||k===11)||section===3&&(k===6||k===14)){
        s.drum(when,k%8===0?62:87,k%8===0?.139:.081,.275)
        s.note(when+.011,alien?'reed':'bass',root+(k%8===0?0:12),.108,.008,.072,.386)
        if(k%8!==0)s.brush(when,.035,.149,.551,k===3?-.26:.28)
      }
      if(k===0||k===5||k===8){
        const note=k===0?62:k===5?69:ahead?72:65
        s.lead(when+.018,note-12,.051,k===8?.492:.318,alien,k===5?.35:-.35,3)
        s.note(when+.012,alien?'choir':'tine',note,.023,.042,.171,.713,k===5?-.42:.42,-4,alien?36:-11)
      }
    }
  }
}

/** The score lives on the unlocked Web Audio clock. Keep a short lookahead
 * while menus animate and retire the scheduler once the player deploys. */
export class FrontScore {
  private phase:FrontPhase='off'
  private side:Side='human'
  private enabled=false
  private score?:Synth
  private tail?:Synth
  private tailUntil=0
  private ui?:Synth
  private field?:Synth
  private accents?:Synth
  private finale=new Finale()
  private origin=0
  private cursor=0
  private timer?:ReturnType<typeof setTimeout>
  private nextSector=0
  private order?:number
  private orderAt=Infinity
  private nextOrder=0
  private entering?:number
  private control=0
  private entered=false
  private nextEntry=0
  private nextLock=0
  private nextDanger=0
  private nextPull=0
  private nextMenu=0
  private locked=false
  private repeats=0
  private alertEnd=0
  constructor(private stage:Stage,private auto=true){}
  private get now(){return this.stage.music.context.currentTime}

  set(phase:FrontPhase,side:Side,enabled:boolean){
    if(phase===this.phase&&side===this.side&&enabled===this.enabled)return
    const at=this.now
    const menu=phase==='brief'||phase==='map'
    const carry=menu&&(this.phase==='brief'||this.phase==='map')&&side===this.side&&enabled&&this.enabled
    this.side=side
    this.phase=phase
    this.enabled=enabled
    if(phase!=='field')this.clearField(at)
    else if(!enabled){
      this.finale.clear(at)
      this.accents?.fade(at,.038)
      this.accents=undefined
    }
    if(carry)return
    if(this.timer!==undefined)clearTimeout(this.timer)
    this.timer=undefined
    if(phase==='off'){
      this.ui?.fade(at,.012)
      this.ui=undefined
    }
    // A rapid series of team changes must not stack entire phrases.
    // Keep at most one retiring arrangement. A fresh switch or exit can
    // interrupt its fade, including notes in the scheduler's lookahead.
    this.tail?.fade(at,.008)
    this.tail=undefined
    if(this.score){
      const quiet=phase==='off'||!enabled
      this.tailUntil=this.score.fade(at,quiet?.019:phase==='field'?.087:.103,!quiet)
      if(!quiet)this.tail=this.score
      this.score=undefined
    }
    if(menu&&!enabled)prepareSignals(this.stage.music.context,true)
    if(!enabled||phase==='off'||phase==='field')return
    this.score=new Synth(this.stage.music,.82,true)
    this.origin=at+.027
    this.cursor=0
    this.advance()
  }

  advance() {
    if(!this.score)return
    const at=this.now
    if(at>=this.tailUntil)this.tail=undefined
    if((this.phase==='brief'||this.phase==='map')&&this.cursor>0&&this.cursor<15)prepareSignals(this.stage.music.context)
    this.score.prune(at)
    // Resuming a suspended tab skips expired bars instead of emitting a
    // long burst of late notes. The coda has a single, finite ending.
    const limit=this.phase==='win'||this.phase==='loss'?64:Infinity
    this.cursor=Math.max(this.cursor,Math.floor((at-this.origin)/tick))
    while(this.cursor<limit){
      const due=this.origin+this.cursor*tick
      if(due>at+.396)break
      if(due>=at-.044)movement(this.score,Math.max(at,due),this.cursor,this.side,this.phase)
      this.cursor++
    }
    if(this.auto&&this.cursor<limit)this.timer=setTimeout(()=>this.advance(),124)
  }

  cue(kind:FrontCue) {
    if(this.phase==='off')return
    const at=this.now
    if(kind==='select'&&at<this.nextMenu)return
    this.nextMenu=at+.067
    const s=this.ui??=new Synth(this.stage.ui)
    s.prune(at)
    const alien=this.side==='alien'
    const key=kind==='back'?64:kind==='deploy'?62:74
    s.brush(at,.052,.037,1.15)
    s.note(at,alien?'reed':'lamp',key,.069,.003,.011,.197,0,0,kind==='back'?47:-24)
    if(kind==='deploy'){
      s.note(at+.071,alien?'reed':'tine',69,.082,.005,.028,.314)
      s.note(at+.152,alien?'reed':'tine',72,.062,.007,.034,.416)
    }
  }

  sector(at:number,won:boolean){
    if(this.phase!=='field'||!this.enabled||at<this.nextSector||at<this.nextDanger)return
    this.nextSector=at+2.7
    this.nextEntry=at+2
    this.nextOrder=at+1.1
    const s=this.accents??=new Synth(this.stage.world)
    s.prune(at)
    const alien=this.side==='alien'
    const keys=won?[62,69,72,74]:[69,65,62]
    for(const [i,key] of keys.entries()){
      const t=at+i*.103
      s.lead(t,key,alien?.071:.084,.081,alien,i%2?.31:-.31,i%2?4:-5)
      s.note(t+.011,'tine',key+12,.03,.008,.046,.446)
    }
  }

  /** Wait for control to start moving our way. Stepping on the radius
   * at a friendly post or hovering over a contested one stays quiet. */
  objective(at:number,order?:number,point?:BattlePoint) {
    if(this.phase!=='field')return
    if(order!==this.order){
      this.orderAt=order===undefined||this.order===undefined?Infinity:at+.37
      this.order=order
    }
    if(this.orderAt<=at&&at>=this.nextOrder){
      this.orderAt=Infinity
      this.nextOrder=at+3
      if(at>=this.nextDanger){
        const s=this.field??=new Synth(this.stage.world)
        s.prune(at)
        s.brush(at,.094,.111,.73)
        s.note(at,'lamp',81,.079,.004,.023,.097,0,0,41)
        s.note(at+.055,'tine',74,.073,.004,.025,.113)
        s.brush(at+.108,.058,.052,1.08)
      }
    }
    const progress=(point?.capture??0)*(this.side==='human'?1:-1)
    if(point?.id!==this.entering){
      this.entering=point?.id
      this.control=progress
      this.entered=false
    }
    if(!point||this.entered||point.owner===this.side)return
    this.control=Math.min(this.control,progress)
    if(progress<this.control+.017)return
    this.entered=true
    if(!this.enabled||at<this.nextEntry||at<this.nextDanger||progress>.89)return
    this.nextEntry=at+4
    const s=this.accents??=new Synth(this.stage.world)
    s.prune(at)
    const stop=this.side==='alien'?'choir':'tine'
    s.note(at,stop,62,.092,.015,.048,.329,-.17)
    s.note(at+.127,stop,69,.099,.022,.064,.47,.17,0,-22)
    s.note(at+.137,'lamp',81,.034,.007,.032,.329,.21)
  }

  hit(at:number,down:boolean) {
    if(this.phase!=='field')return
    const s=this.field??=new Synth(this.stage.world)
    s.prune(at)
    s.brush(at,.173,.044,1.26)
    s.note(at,'tine',down?76:86,down?.138:.101,.002,.013,down?.189:.082,0,0,22)
    if(down){
      s.brush(at+.041,.073,.042,.86)
      s.note(at+.049,'lamp',81,.148,.004,.03,.221)
    }
  }

  alerts(at:number,locked:boolean,danger:boolean,pullUp=false) {
    if(this.phase!=='field')return
    if(at>=this.tailUntil)this.tail=undefined
    if(!danger)this.repeats=0
    if(danger&&at>=this.nextDanger){
      const s=this.field??=new Synth(this.stage.world)
      s.prune(at)
      this.accents?.fade(at,.012)
      this.accents=undefined
      this.alertEnd=at+.257
      const level=this.repeats?.154:.207
      for(const dt of [0,.148]){
        const key=dt?80:83
        s.note(at+dt,'reed',key,.787*level,.008,.072,.113,0,0,32)
        s.note(at+dt+.003,'lamp',key+12,.462*level,.006,.062,.141,0,5,-12)
      }
      this.nextDanger=at+(this.repeats++>1?1.38:.93)
    }else if(!danger&&pullUp&&at>=this.nextPull&&at>this.alertEnd){
      // A low rising pair contrasts with the descending missile warning.
      // Avoid constant repetition when following a long uphill contour.
      const s=this.field??=new Synth(this.stage.world)
      s.prune(at)
      this.alertEnd=at+.257
      this.nextPull=at+2.7
      for(const dt of [0,.122]){
        s.note(at+dt,'reed',74,.164,.063,.078,.099,0,-12,-338)
        s.note(at+dt,'lamp',86,.087,.067,.078,.106,0,9,-338)
      }
    }else if(!danger&&locked&&!this.locked&&at>=this.nextLock&&at>=this.alertEnd){
      const s=this.field??=new Synth(this.stage.world)
      s.prune(at)
      s.note(at,'lamp',74,.142,.006,.04,.166)
      s.note(at+.074,'lamp',81,.155,.006,.059,.257)
      this.nextLock=at+.73
    }
    this.locked=locked
  }
  /** Briefly leave room for the first two beeps under a rotary cannon. */
  warning(at:number){return at<this.alertEnd}
  latePush(at:number,score:BattleScore|undefined,busy:boolean){
    if(this.phase==='field'&&this.enabled)this.finale.advance(this.stage.world,at,this.side,score,busy,this.warning(at))
  }
  clearField(at=this.now){
    this.finale.clear(at)
    this.field?.fade(at,.01)
    this.accents?.fade(at,.022)
    this.field=this.accents=undefined
    this.order=this.entering=undefined
    this.orderAt=Infinity
    this.nextEntry=this.nextOrder=this.alertEnd=0
    this.nextDanger=this.nextPull=this.nextLock=this.nextSector=this.repeats=0
    this.locked=false
  }
  dispose(){
    this.set('off',this.side,false)
  }
}
