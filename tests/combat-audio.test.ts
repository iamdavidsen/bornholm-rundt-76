import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {GameAudio} from '../src/audio'
import * as combatCode from '../src/audio/combat'
import {blast, passing, report, shadow, spatial} from '../src/audio/arsenal'
import {descent, gliding, inside} from '../src/audio/armour'
import {stepFor, plant} from '../src/audio/footsteps'
import {frontBank,frontHz} from '../src/audio/frontBank'
import {FlightMix} from '../src/audio/flight'
import {flightBank,flightHz} from '../src/audio/flightBank'
import {Airspace} from '../src/race/airspace'
import type {Stage} from '../src/audio/voices'
import type {BattleEvent, BattleUnit, BattlePoint} from '../src/front/battleTypes'
import type {CombatAudioFrame} from '../src/front/combatAudio'
import {tube} from '../src/front/handling'

const ear={x:0,y:.41,z:0,vx:0,vy:0,vz:0,speed:0,heading:0}
const centre={x:0,y:1.56,z:0}
const unit=(kind:BattleUnit['kind'],id=0)=>({...centre,kind,id,hp:100,epoch:1,
  crouch:0,gait:0,side:'alien',state:'moving',vehicle:['tank','skimmer','aa'].includes(kind)} as BattleUnit)

interface Start {name:string, at:number, stop:number, side:number, tail?:number, loop:boolean, level:number, pitch:number}
function setup(points?:BattlePoint[]) {
  const started:Start[]=[]
  const param=()=>({value:0,target:undefined as number|undefined,setTargetAtTime(v:number){this.target=v}})
  const tones:{frequency:ReturnType<typeof param>,end:number}[]=[]
  let side=param()
  const ctx={
    state:'running',currentTime:0,
    createGain:()=>({context:ctx,gain:param(),connect(){}}),
    createOscillator:()=>{
      const tone={frequency:param(),end:Infinity}
      tones.push(tone)
      return {...tone,connect(){},start(){},stop(t:number){tone.end=t}}
    },
    createDelay:()=>({context:ctx,delayTime:param(),connect(){}}),
    createStereoPanner:()=>({context:ctx,pan:side=param(),connect(){}}),
    createBiquadFilter:()=>({context:ctx,Q:param(),frequency:param(),connect(){}}),
    createBufferSource:()=>{
      let recorded:Start
      let level=0
      return {playbackRate:param(),loop:false,connect(bus:{gain?:{value:number}}){level=bus.gain?.value??0},
        start(at:number,offset:number) {
          const key=Object.entries(frontBank).find(([,mark])=>mark[0]===Math.round(offset*frontHz))?.[0]
          const wake=Math.round(offset*flightHz)===flightBank.wash[0]
          recorded={name:wake?'wash':key??'engine',at,side:side.value,tail:side.target,loop:this.loop,stop:Infinity,level,pitch:this.playbackRate.value}
          started.push(recorded)
        },stop(t:number){recorded.stop=t}
      }
    },
    decodeAudioData:async()=>({duration:43,numberOfChannels:1})
  }
  const stage={world:{context:ctx},motor:{context:ctx},view(){},volume(){},pause(){}}
  const api=new GameAudio()
  Object.assign(api,{ctx,stage,combatBank:{},combatCode,wing:{bank:{},frame(){},clear(){}}})
  const frame:CombatAudioFrame={
    battle:{time:0,events:[],units:[],extra:[],shots:[],points},
    player:{...centre,y:0,heading:0,hp:100,side:'human'},
    island:{height:()=>0,surface:()=>'grass'}
  }
  function tick(t:number) {
    ctx.currentTime=frame.battle.time=t
    api.combat(frame)
  }
  function add(kind:BattleEvent['kind'],more:Partial<BattleEvent>={}){
    const events=frame.battle.events
    events.push({...centre,kind,id:events.length+1,time:frame.battle.time,source:-1,
      target:-2,point:-1,weapon:'rifle',side:frame.player.side,size:1,damage:14,...more})
  }
  return {api,frame,started,add,tick,tones,stage}
}

test('sandbox bank fits a single optional transfer and has safe resampling margins',()=>{
  const read=(suffix:string)=>readFileSync(new URL('../public/sound/front.'+suffix,import.meta.url))
  const wav=read('wav'),flac=read('flac')
  assert.equal(wav.readUInt16LE(22),1)
  assert.equal(wav.readUInt32LE(24),frontHz)
  assert.equal(wav.readUInt16LE(34),16)
  assert.equal(flac.toString('ascii',0,4),'fLaC')
  assert.equal(flac.readUInt32BE(22),(wav.length-44)/2)
  assert.ok(flac.length<1_300_000&&wav.length<2_400_000)
  const guard=frontHz/100*2
  let end=44
  for(const [name,[start,n]] of Object.entries(frontBank)){
    const a=44+2*start,b=a+n*2
    assert.ok(a>=end+guard&&b+guard<=wav.length)
    for(const hz of [32000,44100,48000,96000]){
      assert.ok(Number.isInteger(start*hz/frontHz))
      assert.ok(Number.isInteger(n*hz/frontHz))
    }
    const before=wav.subarray(a-guard,a),after=wav.subarray(b,b+guard)
    if(name==='diesel'||name==='tracks'||name==='hover'||name==='traverse'){
      assert.deepEqual(before,wav.subarray(b-guard,b))
      assert.deepEqual(after,wav.subarray(a,a+guard))
    }else{
      assert.ok(before.every(v=>!v)&&after.every(v=>!v))
    }
    end=b+guard
  }
})

test('sandbox preparation respects mute and shares optional FLAC / PCM fallback',async t=>{
  const {api}=setup(),requests:string[]=[]
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    requests.push(url)
    return new Response(new Uint8Array([0]),{status:url.endsWith('flac')?404:200})
  })
  Object.assign(api,{combatBank:undefined,combatCode:undefined})
  api.setMuted(true)
  await api.preloadCombat()
  api.setMuted(false)
  api.setVolume(0)
  await api.preloadCombat()
  assert.equal(requests.length,0)
  api.setVolume(.6)
  await Promise.all([api.preloadCombat(),api.preloadCombat()])
  await api.preloadCombat()
  assert.deepEqual(requests,['./sound/front.flac','./sound/front.wav'])
})

test('a trigger is heard once and an interrupted reload or stale battle never returns',()=>{
  const {api,tick,add,frame,started}=setup()
  add('fire')
  tick(0);tick(.02)
  assert.equal(started.filter(v=>v.name.startsWith('rifle')).length,1)
  add('reload',{size:2})
  tick(.04)
  frame.actions=[{kind:'cancel'}]
  tick(.08)
  assert.ok(started.find(s=>s.name==='seat')!.stop<.11)
  frame.actions=[]
  api.setPaused(true)
  add('fire')
  tick(.09)
  api.setPaused(false)
  tick(.10)
  api.setMuted(true)
  add('fire')
  tick(.12)
  api.setMuted(false)
  tick(.13)
  assert.equal(started.filter(v=>v.name.startsWith('rifle')).length,1)
  api.combat(null)
  assert.ok(started.every(v=>v.stop<=.16))
})

test('pump inserts follow the planned shells and cancel on a mid-load shot. Choir cells stay distinct',()=>{
  const {tick,add,started,frame}=setup()
  add('reload',{weapon:'shotgun',size:tube.duration(3)})
  tick(0)
  const seats=started.filter(s=>s.name==='seat')
  assert.equal(seats.length,3)
  assert.ok(Math.abs(seats[2].at-seats[0].at-2*tube.cycle)<1e-6)
  frame.actions=[{kind:'cancel',weapon:'shotgun'}]
  tick(.53)
  assert.ok(seats.slice(1).every(s=>s.stop<.57))
  frame.actions=[]
  frame.player.side='alien'
  add('reload',{weapon:'shotgun',size:1.9})
  tick(.56)
  assert.equal(started.filter(s=>s.name==='seat').length,3)
  assert.equal(started.filter(s=>s.name==='cell').length,1)
})

test('only a confirmed infantry critical adds a click, even on a lethal hit',()=>{
  const {tick,add,started,frame}=setup()
  frame.player.ride='foot'
  frame.battle.units.push(unit('hunter'))
  add('impact',{target:0,size:1.25,material:'unit'})
  tick(0)
  assert.ok(!started.some(s=>s.name==='latch'))
  add('impact',{target:0,size:1.25,material:'unit'})
  add('hit',{target:0})
  add('kill',{target:0})
  tick(.024)
  assert.equal(started.filter(s=>s.name==='latch').length,1)
  assert.equal(started.filter(s=>s.name==='down').length,1)
  tick(.26)
  add('impact',{target:0,size:1,material:'unit'})
  add('hit',{target:0})
  tick(.27)
  assert.equal(started.filter(s=>s.name==='latch').length,1)
})

test('a distant report stays in flight through a mount, a turn and player gunfire',()=>{
  const {frame,add,tick,started}=setup()
  add('fire',{x:102.9,source:6,weapon:'hunter'})
  tick(0)
  assert.equal(started.length,0)
  frame.player.ride='tank'
  frame.heading=Math.PI
  for(let i=1;i<=5;i++){
    add('fire',{weapon:'vulcan'})
    tick(i*.05)
  }
  assert.ok(!started.some(v=>v.name.startsWith('pulse')))
  frame.player.ride='foot'
  tick(.29);tick(.31)
  const heard=started.filter(v=>v.name.startsWith('pulse'))
  assert.equal(heard.length,1)
  assert.ok(Math.abs(heard[0].at-.30)<.001&&heard[0].side<-.8)
  assert.ok(started.filter(v=>v.loop).every(v=>v.stop<.4))
})

test('a remote volley keeps the original gaps and arrives from the new bearing after a turn',()=>{
  const {tick,add,frame,started}=setup()
  for(const time of [0,.083,.162]){
    add('fire',{time,x:686,source:8})
    tick(time)
  }
  // The sounds outlive the rolling event history. Close a quarter of
  // the initial distance, then turn right around before they arrive.
  frame.battle.events.length=0
  for(let i=3;i<15;i++){
    frame.player.x=i/14*171.5
    tick(i/10)
  }
  assert.equal(started.length,0)
  frame.heading=Math.PI
  tick(1.49)
  assert.deepEqual(started.map(s=>Math.round(s.at*1000)),[1500,1583,1662])
  assert.ok(started.every(s=>s.name.startsWith('rifle')&&s.side<-.75))
  tick(1.7)
  assert.equal(started.length,3)
})

test('wind, rain and ridge screening colour distant reports without changing their travel time',()=>{
  const shot=(x:number,rain:number,hill:boolean,fps:number)=>{
    const {tick,add,frame,started}=setup()
    frame.wind=1;frame.rain=rain
    if(hill)frame.island.height=(x)=>Math.abs(x)>32?18:0
    add('fire',{x,source:8})
    for(let i=0;i<fps*2.2;i++)tick(i/fps)
    assert.equal(started.length,1)
    assert.ok(Math.abs(started[0].at-2)<.001)
    return started[0].level
  }
  const carried=shot(-686,0,false,30)
  assert.ok(carried>shot(686,0,false,60))
  assert.ok(carried>shot(-686,1,false,120))
  assert.ok(carried>shot(-686,0,true,60)*1.5)
})

test('a shot aimed at the listener is still distinct where individual reports turn into volleys',()=>{
  for(const x of [175,220]){
    const {tick,add,started}=setup()
    add('fire',{x,side:'alien',weapon:'hunter',target:-1,source:8})
    add('fire',{x:-x,side:'alien',weapon:'hunter',source:9})
    for(let i=0;i<50;i++)tick(i/60)
    const danger=started.find(s=>s.side>.8),other=started.find(s=>s.side<-.8)
    assert.ok(danger&&other&&danger.level>other.level*1.14)
  }
})

test('an explosion carries for kilometres with a lower, broader return and cancels on pause',()=>{
  const {tick,add,started,api}=setup()
  add('explosion',{x:-2058,size:5.4,source:27})
  for(let j=0;j<60;j++)tick(j/10)
  assert.equal(started.length,0)
  tick(6)
  assert.equal(started.length,2)
  const [crack,roll]=started
  assert.ok(crack.name.startsWith('blast')&&roll.name.startsWith('blast'))
  assert.ok(crack.side<-.6&&roll.side<0&&roll.side>crack.side)
  assert.ok(roll.at-crack.at>.2&&roll.pitch<crack.pitch&&roll.level<crack.level)
  api.setPaused(true)
  assert.ok(roll.stop<roll.at)
})

test('only heavy detonations reach the far coast, long after the battle event has expired',()=>{
  const {tick,add,started,frame}=setup()
  add('fire',{x:4459,source:8})
  add('explosion',{x:4459,size:3.1,source:8})
  add('explosion',{x:4459,size:5,source:9})
  tick(0)
  frame.battle.events.length=0
  for(let i=1;i<130;i++)tick(i/10)
  assert.equal(started.length,0)
  tick(13)
  assert.equal(started.length,2)
  assert.ok(started.every(s=>s.name.startsWith('blast')&&s.side>0))
  assert.ok(Math.abs(started[0].at-13)<.001)
})

const post=():BattlePoint=>({
  x:80,y:0,z:0,id:0,label:'A',name:'Town',radius:65,links:[],capture:1,owner:'human',
  human:3,alien:0,contested:false,supplied:true,attackable:{human:true,alien:true}
})

test('a contested town winds up one pair of horns, a forest remains quiet and mute stops both',()=>{
  for(const land of ['forest','town'] as const){
    const {api,tick,frame,tones}=setup([{...post(),alien:4,contested:true}])
    frame.island.land=()=>land
    for(let i=0;i<15;i++)tick(i/10)
    assert.equal(tones.length,0)
    for(let i=15;i<46;i++)tick(i/10)
    if(land==='forest'){assert.equal(tones.length,0);continue}
    assert.equal(tones.length,2)
    const [a,b]=tones.map(t=>t.frequency.target??0)
    assert.ok(a>390&&b>a*1.17&&b<a*1.25)
    api.setMuted(true)
    assert.ok(tones.every(t=>t.end<4.7))
    api.setMuted(false)
    for(let i=46;i<120;i++)tick(i/10)
    assert.equal(tones.length,2,'unmuting does not restart a siren')
  }
})

test('a rear garrison checks in only with troops and supply, below the raid pitch',()=>{
  const q=post()
  const {tick,frame,tones}=setup([q])
  q.attackable={human:true,alien:false}
  frame.island.land=()=>'town'
  q.human=0
  for(let i=0;i<30;i++)tick(i/10)
  assert.equal(tones.length,0)
  q.human=2
  q.supplied=false
  for(let i=30;i<60;i++)tick(i/10)
  assert.equal(tones.length,0)
  q.supplied=true
  for(let i=60;i<98;i++)tick(i/10)
  assert.equal(tones.length,2)
  assert.ok((tones[0].frequency.target??Infinity)<310)
  for(let i=98;i<140;i++)tick(i/10)
  assert.ok(tones.every(t=>t.end<14))
  q.attackable.alien=true
  q.contested=true;q.alien=2
  for(let i=140;i<170;i++)tick(i/10)
  assert.equal(tones.length,4,'a recent station call must not suppress a new raid warning')
})

test('a local supply cut and repair sound once at the mast, a change of owner does not duplicate them',()=>{
  const q=post()
  const {tick,started}=setup([q])
  tick(0)
  q.supplied=false
  tick(.4);tick(.8)
  q.supplied=true
  tick(1.2);tick(1.6)
  q.owner='neutral';q.supplied=false
  tick(2)
  assert.deepEqual(started.map(s=>s.name),Array(4).fill('signal'))
  assert.ok(started.every(s=>s.side>.8))
  assert.ok(started[0].pitch>started[1].pitch&&started[2].pitch<started[3].pitch)
})

test('road relay signals follow the winning side and the road itself, with no island-wide alert',()=>{
  const {tick,add,started,frame}=setup()
  frame.player.side='alien'
  add('relay',{side:'alien',x:-68.6})
  add('relay',{side:'human',source:-2,x:68.6})
  add('relay',{side:'alien',source:-2,x:615})
  tick(0)
  assert.deepEqual(started.map(s=>s.name),['take','lose'])
  assert.ok(started[0].side<-.8&&started[1].side>.8&&started[0].level>started[1].level)
  assert.ok(Math.abs(started[0].at-.2)<1e-5)
})

test('a crossing at 105 metres sweeps the wake in battle only, following the camera axes',()=>{
  const pass=(heading:number,battle:boolean)=>{
    const {stage,started}=setup(),air=new Airspace({height:()=>0})
    const mix=new FlightMix(stage as unknown as Stage,{} as AudioBuffer)
    air.mode=2
    const f=air.aircraft[0]
    f.start('combat',0);f.moving(157,Math.PI/2)
    f.y=105;f.z=0
    for(let i=0;i<205;i++){
      air.time=i/60
      f.x=(air.time-1.6)*157
      mix.frame(air.time,air,ear,heading,false,1,1,battle)
    }
    mix.clear(4)
    return started.filter(s=>s.name==='wash')
  }
  assert.equal(pass(0,false).length,0)
  const right=pass(0,true),left=pass(Math.PI,true)
  assert.equal(right.length,1);assert.equal(left.length,1)
  assert.ok(right[0].side<-.4&&(right[0].tail??0)>.4)
  assert.ok(left[0].side>.4&&(left[0].tail??0)<-.4)
})

test('aircraft leave space for the squad radio on foot while a pilot keeps the full warning mix',()=>{
  const q=post(),{tick,api,frame}=setup([q])
  const squad={speaking:false,clear(){}},levels:number[]=[]
  const wing={bank:{},frame(...args:number[]){levels.push(args[5])},clear(){}}
  Object.assign(api,{squad,wing})
  frame.air=new Airspace({height:()=>0})
  tick(0)
  squad.speaking=true
  tick(.1)
  squad.speaking=false
  frame.player.airborne=true
  tick(.2)
  frame.player.ride='jet'
  squad.speaking=true
  tick(.3)
  assert.ok(levels[1]<levels[0])
  assert.equal(levels[2],levels[0],'a jump must not switch to the flight mix')
  assert.equal(levels[3],1)
})

test('the six pulse coils do not immediately repeat and aircraft use their own reports',()=>{
  const {frame,add,tick,started}=setup()
  for(let n=0;n<41;n++){
    add('fire',{weapon:'pulse',time:n*.1})
    tick(n*.1)
  }
  const notes=started.map(v=>v.name)
  assert.equal(notes.length,41)
  assert.equal(new Set(notes).size,6)
  assert.ok(notes.every((name,i)=>name!==notes[i-1]))
  assert.notDeepEqual(report('vulcan','jet').clips,report('vulcan','fighter').clips)
  assert.notDeepEqual(report('missile','jet').clips,report('missile','fighter').clips)
  assert.ok(blast(.9,0).level<blast(3,0).level&&blast(3,0).reach<blast(6,0).reach)
})

test('objective and hit cues use the player team, including captured human weapons',()=>{
  const {add,frame,tick,started}=setup()
  frame.player.side='alien'
  frame.battle.units.push(unit('hunter'))
  add('capture',{side:'alien'})
  add('victory',{side:'human'})
  add('hit',{target:0})
  tick(0)
  assert.ok(started.some(v=>v.name==='take')&&started.some(v=>v.name==='loss'))
  assert.ok(!started.some(v=>v.name==='tag'))
  frame.battle.units[0].side='human'
  add('hit',{target:0})
  tick(.04)
  assert.ok(started.some(v=>v.name==='tag'))
})

test('near passes stop at the true segment and building shadows follow the ear',()=>{
  const a={x:1,y:1.56,z:18},b={...a,z:-7}
  assert.ok(passing(a,b,ear)!.side>.94)
  assert.equal(passing(a,{...a,z:1},ear),undefined)
  assert.equal(passing({...a,y:7},{...b,y:7},ear),undefined)
  assert.equal(spatial(a,ear,18).behind,1)
  const {frame}=setup()
  const wall={x:0,z:10,y:0,top:4,hx:4,hz:3,radius:5,cos:1,sin:0,kind:'building'}
  assert.equal(shadow(frame,ear,a,18,{bins:new Map([[0,[wall as never]]])}),1)
  assert.equal(shadow(frame,ear,a,18),0)
})

test('plants follow animated metres, skip transported actors and use local surfaces',()=>{
  const u=unit('heavy')
  u.gait=3.25
  assert.equal(plant(u),3)
  u.state='aboard'
  assert.equal(plant(u),-1)
  assert.equal(plant(unit('drone')),-1)
  assert.equal(stepFor('asphalt',true,true),'water1')
  assert.equal(stepFor('grass',false,false,true),'grass2')
  assert.equal(stepFor('gravel',false,true,true),'grit3')
})

test('a mounted unit is not double voiced and the sky mixer owns its airborne extras',()=>{
  const {api,frame,tick,started}=setup()
  frame.player.ride='tank'
  frame.rideId=0
  frame.battle.units.push(unit('tank'))
  frame.battle.extra.push({...centre,side:'human',airborne:true,id:10000,radius:6,hit(){}})
  frame.air={} as CombatAudioFrame['air']
  tick(0)
  assert.equal(started.filter(v=>v.loop).length,2)
  for(let id=1;id<=16;id++)frame.battle.units.push(unit('aa',id))
  tick(.1)
  assert.equal(started.filter(v=>v.loop).length,8)
  api.combat(null)
  assert.ok(started.every(v=>v.stop<.19))
})

test('close fire cannot silence an audible distant exchange or exhaust the strike budget',()=>{
  const {tick,add,started}=setup()
  for(let n=0;n<150;n++){
    const time=n/60
    if(n%12===0&&n<120)add('fire',{source:8,weapon:'marksman',x:137,time})
    if(n%6===0)add('fire',{time})
    for(let i=0;i<8;i++){
      add('fire',{source:i,x:i+4,time})
      add('impact',{source:i,x:i+11,time})
    }
    tick(time)
    const active=started.filter(s=>s.stop>time+.025)
    assert.ok(active.length<=28)
  }
  assert.equal(started.filter(v=>v.name.startsWith('marksman')).length,10)
  assert.ok(started.length<=8+39*2.5+25)
})

test('a full propagation queue keeps nearby threats, a dropship blast and a single kill confirmation',()=>{
  for(const first of [true,false]){
    const {tick,add,started,frame}=setup()
    const threat=()=>{
      add('fire',{source:499,side:'alien',weapon:'hunter',target:-1,x:34.3})
      add('explosion',{source:12001,weapon:'cannon',size:5.7,x:-17.15})
    }
    if(first)threat()
    for(let i=0;i<498;i++){
      // Fill the immediate propagation queue with reports below 204 m
      // and the independent horizon with more remote formations.
      add('fire',{source:i,x:i%2?124+i%60:211+i*3})
    }
    if(!first)threat()
    // The target may already have left the battle's extra actor list.
    add('hit',{weapon:'launcher',target:12001,x:-17.15})
    add('kill',{weapon:'launcher',target:12001,x:-17.15})
    add('fire',{weapon:'pistol'})
    const history=frame.battle.events.slice()
    tick(0);tick(.043);tick(.092);tick(.10);tick(.18)
    assert.deepEqual(frame.battle.events,history)
    const blast=started.filter(s=>s.name.startsWith('blast'))
    const enemy=started.filter(s=>s.name.startsWith('pulse'))
    assert.equal(blast.length,1)
    assert.equal(enemy.length,1)
    assert.ok(blast[0].side<-.9&&Math.abs(blast[0].at-.05)<1e-5)
    assert.ok(enemy[0].side>.9&&Math.abs(enemy[0].at-.1)<1e-5)
    assert.equal(started.filter(s=>s.name==='down').length,1)
    assert.ok(started.every(s=>s.name!=='tag'))
    assert.equal(started.filter(s=>s.name.startsWith('pistol')).length,1)
  }
})

test('nearby threats stay directional over friendly fire while player reports keep their own level and pitch',()=>{
  for(const side of ['human','alien'] as const){
    const weapon=side==='human'?'rifle':'pulse'
    function run(busy:boolean){
      const {tick,add,started,frame}=setup()
      frame.player.side=side
      for(let n=0;n<10;n++){
        const time=n*.09
        if(busy){
          for(let i=0;i<17;i++)add('fire',{source:i,x:-5,time,weapon:'rifle'})
          add('fire',{source:499,x:5,time,target:-1,weapon:'rifle',side:side==='human'?'alien':'human'})
        }
        add('fire',{weapon,time})
        tick(time)
      }
      return started.filter(s=>/^(rifle|pulse)/.test(s.name))
    }
    const quiet=run(false),busy=run(true)
    assert.equal(quiet.length,10)
    assert.deepEqual(busy.filter(s=>Math.abs(s.side)<.1),quiet)
    const incoming=busy.filter(s=>s.side>.9),allies=busy.filter(s=>s.side<-.9)
    assert.equal(incoming.length,10)
    assert.ok(allies.length>0&&allies.length<40)
    assert.ok(incoming[0].level>allies[0].level*1.35)
    assert.ok(quiet.every(s=>s.level>incoming[0].level))
  }
})

test('a late picture preserves a second shot before its confirmation as the history rolls over',()=>{
  const {tick,add,started,frame}=setup()
  tick(0)
  for(let i=0;i<2;i++){
    const time=.2+i*.09
    add('impact',{time,target:4,material:'unit'})
    add('hit',{time,target:4})
    add('fire',{time})
  }
  tick(.31)
  frame.battle.events.splice(0,3)
  tick(.34);tick(.37)
  const guns=started.filter(s=>s.name.startsWith('rifle')),hits=started.filter(s=>s.name==='tag')
  assert.equal(guns.length,2)
  assert.equal(hits.length,2)
  assert.ok(guns[1].at-guns[0].at>.06)
  for(let i=0;i<2;i++)assert.ok(hits[i].at>guns[i].at&&hits[i].at-guns[i].at<.02)
})

test('an earlier friendly projectile slot cannot take the cue for an enemy near miss',()=>{
  const {frame,tick,started}=setup()
  const allied={...centre,x:-.4,z:-1,vx:0,vy:0,vz:-191,id:1,source:8,target:-2,
    origin:{...centre,x:-.4,z:11},live:true,born:-.047,kind:'rifle' as const,side:'human' as const}
  frame.battle.shots.push(allied,{...allied,side:'alien',kind:'hunter',x:1.8,id:2,source:7})
  tick(0);tick(.017);tick(.22)
  assert.deepEqual(started.map(s=>s.name),['streak'])
  assert.ok(started[0].side>.7)
})

test('crossing a projectile between frames plays once, even on the last segment before impact',()=>{
  const {frame,tick,started}=setup()
  const bolt={...centre,x:1,z:2,vx:0,vy:0,vz:-191,id:1,source:8,target:-2,
    origin:{...centre,x:1,z:11},live:true,born:-.047,kind:'hunter' as const,side:'alien' as const}
  frame.battle.shots.push(bolt)
  tick(0)
  bolt.z=-1
  bolt.live=false
  tick(.016);tick(.032)
  assert.deepEqual(started.map(v=>v.name),['streak'])
  bolt.id=2
  bolt.born=.14
  bolt.live=true
  bolt.z=-1
  tick(.203)
  assert.deepEqual(started.map(v=>v.name),['streak','streak'])
})

test('Choir weapons use their resonators and a cell, with no ejected brass',()=>{
  const {frame,add,tick,started}=setup()
  frame.player.side='alien'
  for(const [i,weapon] of ['shotgun','marksman','pistol','launcher','grenade'].entries()){
    assert.notDeepEqual(report(weapon,'foot','alien').clips,report(weapon,'foot','human').clips)
    add('fire',{weapon,time:i*.28})
    tick(i*.28)
  }
  add('reload',{weapon:'shotgun',size:2.1})
  tick(1.2)
  assert.ok(started.some(s=>s.name==='cell'))
  assert.ok(!started.some(s=>['rack','casing','pump'].includes(s.name)))
  // Captured weapon platforms retain their own voice regardless of pilot.
  assert.equal(report('missile','skimmer','human').clips[0],'torpedo')
  assert.equal(report('missile','aa','alien').clips[0],'missile')
  assert.equal(report('cannon','tank','alien').clips[0],'cannon0')
  frame.player.side='human'
  add('fire',{weapon:'shotgun'})
  tick(1.4)
  assert.ok(started.some(s=>s.name==='casing')&&started.some(s=>s.name==='pump'))
})

test('secondary fire preserves the interrupted main gun only until the crew exits',()=>{
  const {frame,tick,add,started}=setup()
  frame.player.ride='aa'
  frame.weapon='flak'
  add('reload',{weapon:'flak',size:2.9})
  tick(0)
  const ram=started.find(s=>s.name==='charge')!
  assert.ok(ram.at>2)
  add('fire',{weapon:'missile'})
  tick(.2)
  assert.ok(ram.stop>2)
  frame.player.ride='foot'
  tick(.4)
  assert.ok(ram.stop<.45)
  assert.ok(started.some(s=>s.name==='impact'&&s.at>.4&&s.stop>.55))
})

test('a turret is silent at rest and slews as its hull pivots under a stabilised sight',()=>{
  const {api,frame,tick,started}=setup()
  frame.player.ride='tank'
  frame.player.aimHeading=0
  tick(0);tick(.1)
  assert.equal(started.filter(v=>v.loop).length,2)
  frame.player.heading=.19
  tick(.2)
  const voice=started.find(s=>s.name==='traverse')!
  assert.ok(voice.loop&&voice.stop===Infinity)
  tick(.29);tick(.62)
  assert.ok(voice.stop<.65)
  frame.player.aimPitch=.18
  tick(.7)
  assert.equal(started.filter(s=>s.name==='traverse').length,2)
  api.setMuted(true)
  assert.ok(started.every(s=>s.stop<.8))
})

test('gear retracts once at lift, seat sounds end on ejection and the harness survives drawing a weapon',()=>{
  for(const ride of ['jet','fighter'] as const){
    const {api,frame,tick,started}=setup()
    frame.player.ride=ride
    frame.interior=true
    frame.rolling=ride==='jet'
    tick(0)
    assert.ok(inside(frame))
    assert.ok(!started.some(s=>!s.loop))
    frame.player.airborne=true
    tick(.046);tick(.088)
    const gear=started.filter(s=>s.name==='seat')
    assert.equal(gear.length,ride==='jet'?1:0)
    frame.player.ride='foot'
    frame.gliding=true
    frame.actions=[{kind:'equip',weapon:'pulse'}]
    tick(.119)
    assert.ok(!inside(frame)&&gliding(frame))
    assert.ok(gear.every(s=>s.stop<.16))
    const harness=started.filter(s=>s.name==='impact').at(-1)!
    assert.ok(harness.at>.6&&harness.stop>.79)
    frame.actions=[]
    frame.player.airborne=false
    tick(.2)
    assert.ok(!gliding(frame)&&harness.stop<.25)
    api.combat(null)
    assert.ok(started.every(s=>s.stop<.3))
  }
})

test('air follows the wind during a glide, walking into the sea changes the stroke instead of opening a canopy',()=>{
  const {frame,tick,started}=setup()
  const across={...ear,vx:12,vy:-8}
  const a=descent(frame,across)
  const b=descent(frame,{...across,heading:Math.PI})
  assert.ok(a.side>.25&&Math.abs(a.side+b.side)<.001)
  assert.ok(descent({...frame,wind:1},across).wind<a.wind)
  tick(0)
  frame.player.airborne=true
  frame.player.vy=2
  tick(.1)
  frame.player.vy=-6
  tick(.21)
  frame.player.airborne=false
  frame.swimming=true
  tick(.32)
  for(let i=1;i<=27;i++){
    frame.player.x=i*.35
    tick(.32+i*.1)
  }
  assert.ok(started.filter(s=>s.name.startsWith('swim')).length>=5)
  assert.ok(!started.some(s=>['land','impact','latch'].includes(s.name)||s.name.startsWith('grass')))
  frame.swimming=false
  frame.player.y=.8
  frame.player.x+=1
  tick(3.2)
  frame.player.x+=1
  tick(3.4)
  assert.ok(started.some(s=>s.name.startsWith('grass')))
})

test('a hillside answers from the same world location after the player turns',()=>{
  const {frame,tick,add,started}=setup()
  frame.island.height=(x:number)=>x>=46?6:0
  add('fire')
  tick(0)
  frame.heading=Math.PI
  tick(.197)
  const shots=()=>started.filter(s=>s.name.startsWith('rifle'))
  assert.equal(shots().length,1)
  tick(.247)
  assert.equal(shots().length,2)
  assert.ok(Math.abs(shots()[1].at-87/343)<.001&&shots()[1].side<-.8)
  frame.player.airborne=true
  add('fire')
  tick(.34);tick(.51);tick(.67)
  assert.equal(shots().length,3)
})

test('the alternating barrels follow a rotating mount',()=>{
  const {frame,tick,started,add}=setup()
  frame.player.ride='aa'
  frame.player.aimHeading=Math.PI/2
  for(let n=0;n<4;n++){
    add('fire',{weapon:'flak',time:n*.087,x:3,z:n%2?1.22:-1.22})
    tick(n*.087)
  }
  const burst=started.filter(s=>s.name.startsWith('flak'))
  assert.equal(burst.length,4)
  assert.ok(burst.every((s,i)=>i%2?s.side>.13:s.side<-.13))
})

test('a surviving wing strike shakes the hull once, distinct from a weapon hit or fatal crash',()=>{
  for(const ride of ['jet','fighter'] as const){
    const {frame,add,tick,started}=setup()
    Object.assign(frame.player,{ride,hp:370,airborne:true})
    tick(0)
    frame.player.hp=281
    tick(.024)
    frame.player.hp=201
    tick(.048)
    const plate=ride==='jet'?'metal':'cell'
    assert.equal(started.filter(v=>v.name===plate).length,1)
    tick(.42)
    frame.player.hp=131
    add('hit',{target:-1,source:8,damage:70})
    tick(.474)
    assert.equal(started.filter(v=>v.name==='hurt').length,1)
    tick(.98)
    frame.player.hp=0
    tick(1.02)
    assert.equal(started.filter(v=>v.name===plate).length,1)
  }
})

test('a Choir support pass has the sound of a Talon, distinct from an infantry pulse',()=>{
  const {frame,add,tick,started}=setup()
  frame.battle.extra.push({...centre,side:'alien',airborne:true,id:10000,radius:6,hit(){}})
  add('fire',{source:10000,side:'alien',weapon:'pulse',x:32})
  add('fire',{source:13,side:'alien',weapon:'pulse',x:32})
  tick(0);tick(.091)
  assert.equal(started.filter(v=>v.name.startsWith('spire')).length,1)
  assert.equal(started.filter(v=>v.name.startsWith('pulse')).length,1)
})

test('direct airborne insertion opens once per deployment through pause, mute and a skipped render',()=>{
  const {frame,api,tick,started}=setup()
  frame.player.airborne=frame.gliding=true
  frame.player.ride='foot'
  tick(0);tick(.05)
  const latches=()=>started.filter(s=>s.name==='latch')
  assert.equal(latches().length,1)
  assert.ok(latches()[0].at<.3)
  api.setPaused(true)
  api.setPaused(false)
  tick(.25)
  api.setMuted(true)
  tick(.43)
  api.setMuted(false)
  tick(.52)
  tick(3.21)
  assert.equal(latches().length,1)
  api.combat(null)
  tick(3.31)
  assert.equal(latches().length,2)
})

test('dive and brake keep changing canopy pressure and pitch beyond normal ejection speed',()=>{
  const {frame}=setup()
  const ride=(forward:number,down:number)=>descent(frame,{...ear,vz:-forward,vy:-down})
  const levels=[ride(3,5),ride(9,8),ride(17,12),ride(22,17),ride(25,22)]
  for(let i=1;i<levels.length;i++){
    const a=levels[i-1],b=levels[i]
    assert.ok(b.wind>a.wind&&b.flutter>a.flutter&&b.pitch>a.pitch)
  }
  assert.ok(levels[4].wind>levels[1].wind*1.6)
})

test('a late flare softens landing even after a steep dive',()=>{
  function land(brake:boolean){
    const {frame,tick,started}=setup()
    frame.player.airborne=frame.gliding=true
    frame.player.y=11
    tick(0)
    for(let i=1;i<=5;i++){
      frame.player.vy=brake&&i>2?-4:-22
      frame.player.z-=3
      tick(.125*i)
    }
    frame.player.airborne=frame.gliding=false
    frame.player.vy=0
    frame.player.y=3
    tick(.75)
    return started.find(s=>s.name==='land')!.stop
  }
  assert.ok(land(true)+.05<land(false))
})

test('supply aircraft share the local engine budget and release one positional cargo cue',()=>{
  for(const side of ['human','alien'] as const){
    const {api,frame,started,tick}=setup()
    frame.shuttles=[{id:-1,x:13,y:14,z:7,thrust:1,side}]
    const q=frame.cargo={id:1,x:13,y:1,z:7,heading:1,born:-5.85,eta:.15,kind:'car',side,landed:false,resolved:false}
    tick(0)
    const engines=started.filter(a=>a.loop)
    assert.equal(engines.length,side==='human'?3:2)
    tick(.131)
    assert.ok(!started.find(a=>a.name==='land'))
    Object.assign(q,{resolved:true,landed:true})
    tick(.161);tick(.231)
    const hit=started.filter(v=>v.name==='land')
    assert.equal(hit.length,1)
    assert.ok(hit[0].at>.19&&hit[0].side>.4)
    frame.shuttles=[]
    tick(.323)
    assert.ok(engines.every(e=>e.stop<.46))
    api.setPaused(true);api.setPaused(false)
    tick(.349)
    assert.equal(started.filter(v=>v.name==='land').length,1)
  }
})

test('flight recovery follows wheels, brakes and service once, with a different Choir link',()=>{
  for(const ride of ['fighter','jet'] as const){
    const {frame,tick,started}=setup()
    frame.player.ride=ride
    const site=ride==='jet'?'deck':'portal'
    frame.recovery={phase:'flight',site}
    tick(0)
    if(ride==='jet'){frame.recovery.phase='armed';tick(.07)}
    frame.recovery.phase='final'
    tick(.24)
    if(ride==='jet'){frame.recovery.phase='rollout';tick(.352)}
    const count=started.length
    tick(.39);tick(.42)
    assert.equal(started.length,count)
    assert.equal(started.filter(s=>s.name==='land').length,ride==='jet'?1:0)
    assert.equal(started.filter(s=>s.name==='metal').length,ride==='jet'?1:0)
    frame.recovery.phase='service';tick(.49)
    frame.recovery.phase='ready';tick(.79)
    tick(.9)
    assert.equal(started.filter(s=>s.name==='signal').length,ride==='fighter'?1:0)
    assert.equal(started.filter(s=>s.name==='vent').length,ride==='jet'?2:1)
  }
})
