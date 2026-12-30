import type {Game} from '../game'
import {squadModes,type BattlePrefs} from './journal'
import {opposition} from './opposition'
import {type SkyPlan,weatherNames,timeText} from '../world/conditions'
import {act,badge,key,shape,ticks,arrow,clock,distance} from './insignia'
import {crest,faction,title,fronts,flying,enemy,type Kit} from './sides'
import {onCarrier,type Campaign,type Deployment} from './gameplay'
import {inventory,approachSeconds,turnaround,type Cargo} from './delivery'
import type {Phase} from './controls'
import type {Entry} from './flights'
import {arms,kits,loadouts} from './arsenal'
import {available,status} from './chart'
import {activity,mission} from './intelligence'
import {approachSpeed} from './recovery'
import {qualityNames,scaleNames} from '../profile'
import type {Ride,Side} from './battleTypes'
import {icon} from '../ui/elements'

type Help='foot'|'ground'|'sky'
export interface View {
  c:Campaign
  plan:Deployment
  phase:Phase
  g:Game
  prefs:BattlePrefs
  sky:SkyPlan
  focus:number
  expanded:boolean
  cargo:Cargo
  subtitle:string
  pad:boolean
  touch:boolean
  help:Help
  saved:boolean
  anew:boolean
  warning:string
}

const loadpoint:Record<Entry,string>={front:'Front line',deck:'Carrier',ronne:'Rønne',portal:'The rift'}
export const flights=(s:Side):Entry[]=>s==='human'?['front','deck','ronne']:['portal','front']
export const hints:Record<Ride,string>={
  foot:'Capture on foot. Recover ammunition and board a friendly vehicle.',
  car:'Drive your current garage car. Exit on foot to join a firefight.',
  tank:'Heavy armour with a four-round siege cannon. Aim the turret as you drive.',
  aa:'Fast twin guns and guided missiles. Track fighters and defend the column.',
  skimmer:'Glide across water and hills. Fire plasma bolts and homing missiles.',
  jet:'Fly the Mako. Use the rotary cannon, guided missiles and flares.',
  fighter:'Hover or accelerate in the Talon. Fire pulses, seekers and decoys.'
}
const keycap=(v:View,k:string,gamepad?:string)=>v.pad?(gamepad?key(gamepad):''):v.touch?'':key(k)
const confirm=(v:View,id:string,text:string,extra='')=>act(id,`<span>${text}</span>${arrow}${keycap(v,'Enter','A')}`,'iw-main '+extra)
const tool=(id:string,label:string,text:string)=>act(id,label,'iw-tool',undefined,text)
const top=(v:View,back:string,extra='')=>`<header class="iw-head">
  ${act('back',arrow+'<span>'+back+'</span>','iw-back')}
  <div class="iw-id">${ticks} Bornholm <i>’76</i> <span>Island War</span></div>
  <div class="iw-tools">${extra}${tool('tips',icon('info'),'Controls · F1')}${tool('settings',icon('settings'),'Settings · O')}${tool('mute',icon(v.g.career.options.muted?'mute':'sound'),'Sound · N')}${tool('fullscreen',icon('full'),'Full screen · F')}</div></header>`

export function briefing(v:View){
  const {plan:p,c}=v
  const head=c.war.score.winner?'Free battle':c.started?'Resume the battle':'Choose your side'
  const lead=p.side==='human'?'Hold the coast, launch from the carrier and keep the passes through Almindingen open.':
    'Emerge from the rift, skim over the Baltic and take the island from the Guard.'
  const line=c.started&&!v.anew?`<div class="iw-log">${c.war.score.winner?faction[c.war.score.winner]+' won':'Battle in progress'}<i></i>${clock(c.time)}<i></i>${Math.floor(c.war.score.human)} / ${Math.floor(c.war.score.alien)}</div>`:''
  return `<div class="iw-shadow"></div>${top(v,v.anew||c.alive?'Back':'Racing')}
    <section class="iw-intro">
      <div class="iw-over">${ticks} Solo <i></i> ${c.war.squads.length} AI squads <i></i> 13 sectors</div>
      <h1>Island <em>War</em></h1>
      <p class="iw-deck">${lead}</p>
      <div class="iw-caption">${v.anew?'New battle':head} ${keycap(v,'T','LB')}</div>
      <div class="iw-sides">${(['human','alien'] as const).map(s=>act('side-'+s,`${badge(s)}<span><small>${s==='human'?'Human':'Alien'}</small><b>${faction[s]}</b></span>`,'iw-card iw-'+s,s===p.side)).join('')}</div>
      ${line}
      ${v.anew?'<p class="iw-notice">Deploying in a new battle replaces the previous checkpoint.</p>':''}
      ${confirm(v,'choose',v.anew?'Set up new battle':c.started?'Continue':'Choose deployment')}
      <div class="iw-links">${c.started||v.anew?act('new',v.anew?'Keep current battle':'New battle','iw-link'):''}${act('tips','Field manual '+keycap(v,'F1','☰'),'iw-link')}</div>
      <p class="iw-notice" role="status">${v.warning||(!v.saved?'This session can’t save a checkpoint on this device.':'')}</p>
    </section>
    <div class="iw-film-name"><span>${p.side==='human'?'Ranger':'Hunter'}</span><b>${faction[p.side]}</b></div>`
}

function roster(v:View){
  const {plan:p}=v
  const gear=loadouts[p.side][p.kit]
  const vehicle=flying(p.ride),drop=p.ride==='foot'&&p.airdrop
  const ship=onCarrier(p)&&p.ride==='foot'
  let hint=hints[p.ride]
  if(p.ride==='foot'){
    const q=v.c.war.points[v.focus]
    if(ship)hint='Walk to the marked Mako, board it and throttle up to launch.'
    else if(drop)hint='Steer toward the beacon. Sprint forward to dive or pull back to brake.'
    else if(q?.id===3&&p.side==='human')hint='Follow the gold aircraft on your radar to the Mako on the runway.'
    else if(q?.id===10&&p.side==='alien')hint='A Talon waits southwest of Svaneke. Follow the gold aircraft on your radar.'
    else if(q?.contested||q&&q.owner!==p.side)hint='Let armour lead or take a flank. Use your launcher against vehicles.'
    else if(p.kit==='breach')hint='Close the gap under cover. Aim to tighten the spread at longer range.'
    else if(p.kit==='recon')hint='Watch the approaches from cover. Spot enemy armour for air support.'
  }
  const entry=p.entry??flights(p.side)[0]
  if(p.ride==='jet'&&entry!=='front')hint='Takeoff is automatic. Boost toward the front once the climb is complete.'
  const name=p.ride==='car'?v.g.career.car.model:title[p.ride]
  return `<div class="iw-row-title"><label>Class</label>${keycap(v,'K','X')}</div>
    <div class="iw-kits">${kits.map(k=>act('kit-'+k,shape(k)+'<span>'+loadouts[p.side][k].role+'</span>','iw-slot',p.kit===k)).join('')}</div>
    <div class="iw-equipment"><strong>${arms[p.side][gear.weapon]}</strong><span>${gear.gear}</span></div>
    <div class="iw-row-title"><label>Deploy as</label>${keycap(v,'V','Y')}</div>
    <div class="iw-rides" style="--count:${fronts[p.side].length}">${fronts[p.side].map((r,i)=>{
      const tag=({foot:'Foot',tank:'Tank',aa:'Anti-air',car:'Car',jet:'Jet',fighter:'Fighter',skimmer:'Skimmer'} as const)[r]
      return act('ride-'+r,`${shape(r)}<span>${tag}</span>`,'iw-slot',r===p.ride,(i+1)+' · '+title[r])
    }).join('')}</div>
    <div class="iw-kit-note"><strong>${name} </strong> ${hint}</div>
    ${p.ride==='foot'?`<div class="iw-launch">${act('land','With squad','iw-option',!drop&&!ship)}${act('drop','Airdrop','iw-option',!!drop)}${p.side==='human'?act('ship','Carrier','iw-option',ship):''}</div>`:''}
    ${vehicle?`<div class="iw-launch">${flights(p.side).map(e=>act('from-'+e,loadpoint[e],'iw-option',e===entry)).join('')}</div>`:''}`
}
function deploymentKeys(v:View){
  if(v.touch&&!v.pad)return ''
  const {ride,side}=v.plan
  const choose=keycap(v,'1–'+fronts[side].length,'Y')+' Vehicle'
  const other=v.pad?key('↑ ↓')+' Navigate':ride==='foot'?key('[ ]')+' Insertion':
    flying(ride)?key('[ ]')+' Launch site':key('← →')+' Sector'
  return `<div class="iw-under">${choose} <i></i> ${other}</div>`
}
const numbers=(c:Campaign)=>`<div class="iw-count">${(['human','alien'] as const).map(s=>`<span class="iw-${s}">${badge(s)} <b>${Math.floor(c.war.score[s])}</b> <small>${c.war.points.filter(q=>q.owner===s).length} held</small></span>`).join('')}</div>`
export function strategy(v:View){
  const {plan:p,c,focus}=v
  const order=v.phase==='map',side=order?c.p.side:p.side
  const post=c.war.points[focus],auto=!post,air=flying(p.ride),entry=!order&&(air||onCarrier(p))?p.entry:undefined
  const backup=order&&auto?c.war.backup:undefined
  const legal=auto||available(c,side,post)
  const target=entry&&entry!=='front'
  const q=auto&&!target&&!order?c.war.front(side).goal:post
  const place=order&&auto?backup?'Reinforcements':'Regroup':target?entry==='ronne'?'Rønne Airfield':entry==='deck'?'Carrier deck':'The rift':q?q.name:'Front line'
  const front=!order&&!target&&legal&&q&&q.owner===side&&!q.contested?c.frontFor({x:q.x,z:q.z,side},q):undefined
  const rear=front&&front!==q?Math.hypot(front.x-q.x,front.z-q.z):0
  const transferHint=rear>500&&p.ride==='foot'?' · Take a vehicle':''
  const area=q?activity(c.war,q):undefined
  const nearby=area?area[enemy(side)]:0
  const push=mission(c.war,side)
  const destination=order?(q?distance(Math.hypot(c.p.x-q.x,c.p.z-q.z)):
    backup==='call'?'Airlift to a nearby landing zone':backup==='join'?'Meet the inbound patrol':'Nearest squad'):
    target?air?'Launch':'Mako V · On foot':nearby&&legal?nearby+' hostile'+(nearby>1?'s':'')+' nearby':
    auto?'Join a squad':rear?distance(rear)+' to '+front!.label+transferHint:
      legal?q.owner===side?'Allied sector':'With allies':'No foothold'
  const chosen=target?'↑':q?.label??'›'
  const transfer=q?.owner===side?'Defend':'Attack'
  const cta=order?(auto?backup==='call'?'Call squad':backup==='join'?'Join squad':'Regroup':transfer+' '+q.label):air?'Launch':p.ride==='foot'&&p.airdrop?'Drop in':c.started?'Redeploy':'Deploy'
  const instructions=push?push.action+' '+push.q.label+' · '+push.q.name+'   /   '+(push.inbound?'Inbound in ':'Time left ')+push.clock:
    order?'Choose a sector to give your squad an order.':'Select a sector to see forces within 220 m.'
  return `<div class="iw-plate"></div>${top(v,order?'Resume':'Teams')}
    <div class="iw-desk${v.expanded?' iw-expanded':''}">
      <section class="iw-map-panel">
        <div class="iw-map-top"><h2>${order?'Orders':'Deployment'}</h2>${numbers(c)}
          ${act('atlas',icon('map')+'<span>'+(v.expanded?(order?'Orders':'Kit'):'Map')+'</span>'+keycap(v,'Z','RS'),'iw-atlas',v.expanded,(v.expanded?'Collapse':'Expand')+' sector map')}
        </div>
        <div class="iw-map"><canvas aria-label="Bornholm sectors"></canvas><div class="iw-dots"></div><span class="iw-north">▲<br>N</span>
        <div class="iw-legend"><span>${timeText(v.sky.hour)}</span><i></i><span>${weatherNames[v.sky.weather]}</span></div></div>
        <div class="iw-map-foot"><span>${instructions}</span><b>${keycap(v,'← →','D-pad')} Sector</b></div>
      </section>
      <section class="iw-detail">
        <div class="iw-identity">${badge(side)}<h3>${faction[side]}</h3>${order?`<b>${clock(c.time)}</b>`:act('team','Switch '+keycap(v,'T','LB'),'iw-link')}</div>
        ${order?`<h4 class="iw-minihead">Current squad</h4>
          <div class="iw-order">${c.war.command?c.war.squads[c.war.command.squad].name+' · '+(c.war.squadLift?'Inbound':{assist:'Regrouping',advance:'Advancing',guard:'Defending'}[c.war.command.mode]):'Automatic orders'}</div>
          <p>Holding a sector earns one point per second. Reach ${c.war.score.limit.toLocaleString('en-GB')} points to win. Move inside a beacon’s perimeter to capture it.</p>
          <div class="iw-command-stats">${achievements(c)}</div>`:roster(v)}
        <div class="iw-spawn">
          <div class="iw-row-title"><label>${order?'Objective':target&&air?'Launch site':'Insertion'}</label>${act('auto',order?'Regroup':'Front line','iw-link',auto&&!target)}</div>
          <div class="iw-picked"><span style="color:${!target&&q?crest[q.owner]:crest[side]}">${chosen}</span>
            <div><b>${place}</b><small>${destination}${!target&&q&&!transferHint?' &nbsp;·&nbsp; '+status(q,side):''}</small></div>
            ${!target&&area?`<div class="iw-tally" title="Guard and Choir units within 220 m"><em>${area.human}</em><i></i><em>${area.alien}</em></div>`:''}
          </div>
          ${v.warning?`<p class="iw-notice">${v.warning}</p>`:''}
          ${legal||order||target?confirm(v,order?'command':'deploy',cta):confirm(v,'auto','Use front line')}
        </div>
        ${order?act('resume','Resume without orders '+keycap(v,'M','View'),'iw-link iw-skip'):deploymentKeys(v)}
      </section>
    </div>`
}

const service:Record<Cargo,string>={
  car:'Garage car',tank:'Siege tank',aa:'Anti-aircraft',skimmer:'Amphibious skimmer'
}
export function supply(v:View){
  const {c,cargo}=v
  const side=c.p.side,issue=c.deliveryIssue(cargo)
  return `<div class="iw-shadow iw-deep"></div>${top(v,'Cancel')}
    <section class="iw-drop-menu">
      <div class="iw-over">${ticks} ${faction[side]} <i></i> Field support</div>
      <h2>Vehicle drop</h2>
      <p>Look toward open ground and call in a vehicle. Keep clear until it lands.</p>
      <div class="iw-manifest">${inventory[side].map((r,index)=>{
        const tag=r==='car'?v.g.career.car.model:title[r]
        const problem=c.deliveryIssue(r)
        return act('cargo-'+r,`${shape(r)}<span><small>${service[r]}</small><b>${tag}</b></span>
          <strong>${problem?'Unavailable':turnaround[r]+' s'}</strong>${keycap(v,String(index+1))}`,
          'iw-cargo'+(problem?' iw-offline':''),r===cargo)
      }).join('')}</div>
      <div class="iw-fine"><span>${keycap(v,'↑ ↓','D-pad')} Choose</span><span>Time between drops</span></div>
      <div class="iw-reason" role="status">${v.warning||issue||hints[cargo]}</div>
      ${issue?confirm(v,'back','Return'):confirm(v,'request','Call vehicle · '+approachSeconds+' s')}
    </section>`
}

function achievements(c:Campaign){
  const s=c.stats
  return `<div class="iw-recap">${[[s.kills,'Eliminations'],[s.assists,'Assists'],[s.captures,'Captures'],[s.deaths,'Deaths']].map(([v,k])=>`<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>`
}
export function breakroom(v:View){
  const {c}=v
  const victory=v.phase==='results',won=c.war.score.winner===c.p.side
  return `<div class="iw-shadow iw-deep"></div>
    <section class="iw-respite">
      <div class="iw-over">${ticks} ${faction[c.p.side]} <i></i> ${clock(c.time)}</div>
      <h2>${victory?won?'Victory':'Defeat':'Paused'}</h2>
      ${victory&&v.subtitle?`<q class="iw-comm">${v.subtitle}</q>`:''}
      ${numbers(c)}${achievements(c)}
      <div class="iw-earned"><strong>${c.level}</strong> ${Math.floor(c.stats.points).toLocaleString('en-GB')} XP <i></i> Best streak ${c.stats.longest}</div>
      ${victory?`<p>${faction[c.war.score.winner!]} took Bornholm. Keep playing the same battle with scoring complete, or start a new one.</p>
        ${confirm(v,'continue','Keep playing')}
        ${act('new','New battle','iw-wide')}`:
        `${confirm(v,'resume','Resume')}
        <div class="iw-pair">${act('map','Squad orders '+keycap(v,'M','View'),'iw-wide')}${act('redeploy','Redeploy '+keycap(v,'R','Y'),'iw-wide')}</div>
        <div class="iw-pair">${act('tips','Controls '+keycap(v,'F1','X'),'iw-wide')}${act('settings','Settings '+keycap(v,'O','LB'),'iw-wide')}</div>`}
      ${act('exit','Return to racing '+arrow,'iw-link iw-home')}
      <p class="iw-notice">${v.saved?'Checkpoint saved. Return at deployment.':'Checkpoint unavailable on this device.'}</p>
    </section>`
}
export function help(v:View){
  const tab=v.help
  const bindings=tab==='foot'?[
    ['WASD','L stick','Move'],['Mouse','R stick','Look'],['Shift','LS','Sprint'],['C','B','Crouch'],
    ['Space','A','Jump'],['LMB','RT','Fire'],['RMB','LT','Aim'],['1–3','D-pad','Change weapon'],
    ['B','D-pad →','Request vehicle drop'],['R','X','Reload'],['G','LB','Throw grenade'],['E','Y','Enter vehicle'],['Q','RB','Spot enemy or regroup']
  ]:tab==='ground'?[
    ['W / S','RT / LT','Accelerate or brake in car'],['A / D','L stick','Steer'],['Space','A','Car handbrake'],
    ['W / S','L stick','Armour forward or reverse'],['Mouse','R stick','Traverse or look'],['Shift','LS','Boost in armour'],
    ['LMB','RT','Fire'],['RMB','LT','Zoom or track'],['Space','A','Missile on Lyn or Manta'],
    ['R','X','Reload'],['C','RS','Change view'],['E','Y','Exit']
  ]:[
    ['Mouse','R stick','Turn and pitch'],['A / D','L stick','Bank'],['W / S','L stick','Speed up or slow down'],
    ['Shift','LS','Boost'],['LMB','RT','Cannon'],['RMB','LT','Zoom and lead on lock'],
    ['Space','A','Launch missile'],['Q','RB','Release decoys'],['C','RS','Change view'],['E','Y','Eject or exit after service'],
    ['G','LB','Landing assist or hover'],['S','L ↓','Descend in hover'],['W','L ↑','Launch or leave hover'],
    ['Shift + W','LS + ↑','Dive under canopy'],['S','L ↓','Brake under canopy']
  ]
  return `<div class="iw-plate"></div>${top(v,'Back')}
    <section class="iw-guide"><h2>Field manual</h2>
      <nav>${(['foot','ground','sky'] as const).map(k=>act('help-'+k,({foot:'Infantry',ground:'Vehicles',sky:'Flight'}[k]),'iw-option',tab===k)).join('')}</nav>
      <div class="iw-table">${bindings.map(([k,a,t])=>`<div>${key(k)}${key(a)}<span>${t}</span></div>`).join('')}</div>
      <p>${tab==='foot'?'Capture a sector and hold off the counterattack. Stay on friendly ground to heal and resupply. Fire short bursts, use the launcher against troop carriers, or spot armour for air support. Mark a sector to advance. Look away to regroup or call reinforcements when isolated.':tab==='ground'?'Board friendly or abandoned vehicles. Watch the radar for enemy landings. Destroy the transport before it unloads to stop the wave. Repair at a friendly sector after combat.':`Aim at the lead circle. After DECOY, wait for LOCK before firing again. Break and release decoys on warning. Approach the Mako landing gate below ${approachSpeed(v.g.career.options.units)}. The Talon can hover or recharge at an open gateway.`}</p>
      <p>${key(v.pad?'View':'M')} Tactical map &nbsp; ${key(v.pad?'Menu':'P')} Pause &nbsp; ${key('F3')} Performance &nbsp; ${key('N')} Sound &nbsp; ${key('F')} Full screen</p>
      ${v.pad?'':v.touch?'<p>Slide on the left to move. Tap Aim to keep aiming, or hold it while dragging. Drag Fire to track a target. Push forward fully to sprint or boost.</p>':
        `<p>Use the arrow keys to ${tab==='sky'?'steer':'look'}, hold ${key('V')} to aim and press ${key('Enter')} to fire.</p>`}
      ${confirm(v,'back','Back')}
    </section>`
}
function factor(id:string,label:string,value:string){
  return act(id,'<span>'+label+'</span><b>'+value+' &nbsp; ›</b>','iw-factor')
}
export function options(v:View){
  const o=v.g.career.options,f=v.prefs
  const t=(value:boolean)=>value?'On':'Off'
  return `<div class="iw-plate"></div>${top(v,'Back')}
    <section class="iw-guide"><h2>Settings</h2>
      <div class="iw-adjust">
        ${factor('enemy','Enemy skill',opposition[f.enemy].name)}
        ${factor('sensitivity','Look sensitivity',f.mouse.toFixed(2)+'×')}
        ${factor('invert','Invert vertical look',t(f.inverted))}
        ${factor('hints','Control hints',t(f.hints))}
        ${factor('markers','World markers',t(f.markers))}
        ${factor('motion','Battle camera',f.motion?'Dynamic':'Steady')}
        ${factor('music','Battle score',t(f.score))}
        ${factor('squad','Squad radio',squadModes[f.radio])}
        ${factor('volume','Master volume',o.muted?'Muted':Math.round(o.volume*100)+'%')}
        ${factor('quality','Quality',qualityNames[o.quality])}
        ${factor('resolution','Resolution',scaleNames[o.resolution])}
        ${factor('sun','Local time',timeText(v.sky.hour))}
        ${factor('weather','Weather',weatherNames[v.sky.weather])}
        ${factor('cycle','Day cycle',v.sky.cycle?v.sky.cycle+' min':'Fixed')}
      </div>
      <p>Enemy skill sets accuracy and reaction time. Volume and quality also apply to racing.</p>
      <p>${v.g.stage.backend} &nbsp;·&nbsp; ${v.g.quality.label}</p>
      ${confirm(v,'back','Done')}
    </section>`
}
