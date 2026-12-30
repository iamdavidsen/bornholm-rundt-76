import type {Game} from '../game'
import {squadModes,type BattlePrefs} from './journal'
import {opposition} from './opposition'
import {type SkyPlan,weatherNames,timeText} from '../world/conditions'
import {act,badge,key,shape,ticks,arrow,clock,distance} from './insignia'
import {crest,faction,title,fronts,flying,enemy,type Kit} from './sides'
import {onCarrier,planPush,type Campaign,type Deployment,type PushOrder} from './gameplay'
import {inventory,approachSeconds,turnaround,type Cargo} from './delivery'
import type {Phase} from './controls'
import type {Entry} from './flights'
import {arms,kits,loadouts} from './arsenal'
import {available,operation,status} from './chart'
import {activity,mission,opening} from './intelligence'
import {situation} from './orders'
import {longWar,countdown,controlWin} from './victory'
import {approachSpeed} from './recovery'
import {qualityNames,scaleNames} from '../profile'
import type {Ride,Side} from './battleTypes'
import {icon} from '../ui/elements'

type Help='front'|'foot'|'ground'|'sky'
export interface View {
  c:Campaign
  plan:Deployment
  phase:Phase
  g:Game
  prefs:BattlePrefs
  sky:SkyPlan
  focus:number
  pendingPush?:PushOrder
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
  <div class="iw-tools">${extra}${tool('tips',icon('info'),'Field manual · F1')}${tool('settings',icon('settings'),'Settings · O')}${tool('mute',icon(v.g.career.options.muted?'mute':'sound'),'Sound · N')}${tool('fullscreen',icon('full'),'Full screen · F')}</div></header>`

export function briefing(v:View){
  const {plan:p,c}=v
  const extended=longWar(c.war.score)
  const head=c.war.score.winner?'Free battle':c.started?'Resume the battle':'Choose your side'
  const lead=p.side==='human'?'Push east from Rønne Airfield. Hold the forest roads and split the Choir’s supply line.':
    'Break west from Svaneke. Take the road relays and cut the Guard off from Rønne.'
  const line=c.started&&!v.anew?`<div class="iw-log">${c.war.score.winner?faction[c.war.score.winner]+' won':'Battle in progress'}<i></i>${clock(c.time)}<i></i>${Math.floor(c.war.score.human)} / ${Math.floor(c.war.score.alien)}</div>`:''
  return `<div class="iw-shadow"></div>${top(v,v.anew||c.alive?'Back':'Racing')}
    <section class="iw-intro">
      <div class="iw-over">${ticks} Solo <i></i> ${c.war.squads.length} AI squads <i></i> 13 sectors</div>
      <h1>Island <em>War</em></h1>
      <p class="iw-deck">${lead}</p>
      <div class="iw-caption">${v.anew?'New battle':head} ${keycap(v,'T','LB')}</div>
      <div class="iw-sides">${(['human','alien'] as const).map(s=>act('side-'+s,`${badge(s)}<span><small>${s==='human'?'Human':'Alien'}</small><b>${faction[s]}</b></span>`,'iw-card iw-'+s,s===p.side)).join('')}</div>
      ${c.started?'':act('duration',`<b>${extended?'Campaign':'Battle'}</b><span>${extended?'18,000 pts or 9 linked sectors for 90 s':'First to 4,500 points'}</span>${keycap(v,'L')} <i>⇄</i>`,'iw-duration',extended,
        extended?'Campaign selected. Switch to 4,500 points':'Battle selected. Switch to a longer campaign')}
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
const numbers=(c:Campaign)=>`<div class="iw-count">${(['human','alien'] as const).map(s=>`<span class="iw-${s}">${badge(s)} <b>${Math.floor(c.war.score[s])}</b> <small>+${c.war.lines.income(s)} / s</small></span>`).join('')}</div>`
function fieldReport(c:Campaign,side:Side){
  const updates=c.war.points.filter(q=>q.changedAt&&c.time-q.changedAt<90)
    .sort((a,b)=>b.changedAt!-a.changedAt!).slice(0,2)
  if(!updates.length)return ''
  return `<section class="iw-shifts"><h4 class="iw-minihead">Front line changes</h4>${updates.map(q=>{
    const change=q.owner==='neutral'?'Neutralised':q.owner===side?'Secured':'Lost'
    const age=Math.floor(c.time-q.changedAt!)
    return `<div><b style="color:${crest[q.owner]}">${q.label}</b><strong>${q.name}</strong>
      <span>${change}</span><small>${age?age+'s ago':'Now'}</small></div>`
  }).join('')}</section>`
}

function operationsReport(c:Campaign,side:Side){
  const {war}=c
  const destination=war.priority(side),d=war.directive
  const next=war.orderedRelay(side)??destination
  const current=war.command
  const name=current?war.squads[current.squad].name+' · '+(war.squadLift?'Inbound':
    {assist:'Regrouping',advance:'Advancing',guard:'Defending'}[current.mode]):
    war.guardedPost?'Holding '+war.guardedPost.name:next?'Reforming at '+next.label:'Automatic orders'
  const h=war.score.control,point=h&&war.points[h.point]
  const lead=h&&point&&!war.score.winner?act('pivot',`${h.side===side?'Defend':'Push'} ${point.label} · ${point.name} <strong>${clock(countdown(war.score,c.time))}</strong>`,'iw-pivot'):
    '<h4 class="iw-minihead">Current squad</h4>'
  const head=`${lead}<div class="iw-order">${name}</div>`
  if(!next||!d)return head+`<p>Each linked sector earns one point per second. ${longWar(war.score)?
    'Win at 18,000 points or hold nine supplied sectors for 90 seconds.':'First to 4,500 wins. Cut the last road to HQ to stop a sector scoring and resupplying.'}</p>`
  const force=situation(war,side,next)
  const flight=war.reliefFlight
  const path=war.lines.route(side,d.goal).map(id=>war.points[id].label).join(' → ')
  const inbound=flight?'Relief in '+Math.ceil(flight.eta-c.time)+'s':
    force.incoming?'Airlift in '+Math.ceil(force.eta)+'s':''
  const target=next.owner===side?'Hold':'Take'
  return head+`<div class="iw-operation">
    <strong>${target} ${next.name}</strong><b>${next.id>=13?'◆':path}</b>
    <span>${force.friends} allies · ${force.enemies} hostiles</span><em>${inbound}</em>
  </div>`
}

export function strategy(v:View){
  const {plan:p,c,focus}=v
  const order=v.phase==='map',side=order?c.p.side:p.side
  const post=c.war.post(focus),auto=!post,air=flying(p.ride),entry=!order&&(air||onCarrier(p))?p.entry:undefined
  const backup=order&&auto?c.war.backup:undefined
  const legal=auto||available(c,side,post)
  const target=entry&&entry!=='front'
  const q=auto&&!target&&!order?c.war.front(side).goal:post
  const proposal=!order&&!target&&!legal?planPush(c.war,side,post):undefined
  const planned=proposal&&v.pendingPush?.stamp===proposal.stamp?proposal:undefined
  const site=planned?.site??q
  const place=order&&auto?backup?'Reinforcements':'Regroup':target?entry==='ronne'?'Rønne Airfield':entry==='deck'?'Carrier deck':'The rift':site?site.name:'Front line'
  const relay=c.war.crossings.find(v=>v===q)
  const route=proposal?.route??operation(c,side,q,order,auto&&!order&&!target)
  const next=route.length>1?c.war.points[route[1]]:undefined
  const path=route.map(id=>c.war.points[id].label).join(' → ')
  const start=c.war.points[route[0]]
  const locked=q?.base===enemy(side)
  const task=auto&&!target&&!order?c.war.orderedRelay(side)??c.war.priority(side):undefined
  // An order may launch from a contested town or a held road, with the
  // actual fight a long way beyond it. Use the same first step as the HUD.
  const front=planned?.next??(!order&&!target&&legal&&q?
    relay&&(relay.owner!==side||relay.contested)?relay:
    task??(!relay&&q.owner===side&&!q.contested?c.frontFor({x:q.x,z:q.z,side},q):undefined):undefined)
  const rear=front&&site&&front!==site?Math.hypot(front.x-site.x,front.z-site.z):0
  const area=site?activity(c.war,site):undefined
  const nearby=area?area[enemy(side)]:0
  const transferHint=rear>500&&p.ride==='foot'&&!nearby?' · Take a vehicle':''
  const push=mission(c.war,side)
  const destination=planned?.replace?'Replaces current orders':
    transferHint?distance(rear)+' to '+front!.label+transferHint:
    planned?planned.resume?'Keep current orders':
    planned.site===planned.next?'Join the assault':'Start here':
    locked?'Permanent headquarters':
    relay?path+(legal||order?' · Road relay':' · No squad ready'):
    order?(q?(route.length>1?path:distance(Math.hypot(c.p.x-q.x,c.p.z-q.z))):
    backup==='call'?'Airlift to a nearby landing zone':backup==='join'?'Meet the inbound patrol':'Nearest squad'):
    target?air?'Launch':'Mako V · On foot':nearby&&legal?nearby+' hostile'+(nearby>1?'s':'')+' nearby':
    rear?distance(rear)+' to '+front!.label:auto?'Join a squad':
      legal?q.owner===side?'Allied sector':'With allies':q.owner==='neutral'?'No assault squad':path||'No supply route'
  const chosen=target?'↑':site?.label??'›'
  const transfer=q?.owner===side?'Defend':'Attack'
  const continuing=order&&q&&q===c.orderedDestination
  const cta=continuing?(relay?'Continue relay order':next&&next!==q?'Continue via '+next.label:
    q.owner===side?'Continue defence':'Continue push'):
    order?(auto?backup==='call'?'Call squad':backup==='join'?'Join squad':'Regroup':relay?'Secure relay':
    next&&next!==q?'Push via '+next.label:transfer+' '+q.label):air?'Launch':p.ride==='foot'&&p.airdrop?'Drop in':c.started?'Redeploy':'Deploy'
  const outlook=q&&!relay?c.war.lines.outlook(q,side):undefined
  const affected=outlook?.sectors.map(p=>p.label).join(', ')
  const first=!order&&!target&&legal?opening(c,side,q):undefined
  const subtitle=planned?path:order&&outlook?
    (outlook.action==='defend'?'Protect ':outlook.action==='isolate'?'Keep isolated ':
      outlook.action==='cut'?'Cut off ':'Reconnect ')+affected:
    first?first.title:q?status(q,side):''
  const isolated=q?.owner===side&&q.supplied===false
  const blocked=order?locked:!legal&&!target
  const alternative=planned?'start-push':proposal?'plan-push':!order&&start?'post-'+start.id:'auto'
  const launch=air?'Launch':p.ride==='foot'&&p.airdrop?'Drop':'Deploy'
  const fallback=planned?(planned.resume?'Rejoin push to ':launch+' & push ')+planned.goal.label:
    proposal?'Plan push via '+(proposal.site.id>=c.war.points.length?proposal.site.name:proposal.site.label):
    order?'Regroup':start?'Select '+start.label+' · '+start.name:'Use front line'
  const h=c.war.score.control
  const keyPost=h&&c.war.points[h.point]
  const decisive=h&&!c.war.score.winner?faction[h.side]+' can win in '+countdown(c.war.score,c.time)+'s'+
    (keyPost?' · '+(h.side===side?'Protect ':'Push ')+keyPost.label+' '+keyPost.name:''):''
  const pushHint=proposal&&(planned?.site===proposal.next?
    'Secure '+proposal.site.name+' to open the road to '+proposal.goal.name+'.':planned?
    (planned.resume?'Rejoin at ':'Deploy at ')+planned.site.name+'. '+
      (planned.next!==planned.goal?'Take '+planned.next.name+' first, then advance to '+planned.goal.name+'.':
       isolated?'Break through to '+planned.goal.name+' to restore supply.':
       outlook?.action==='cut'?'Neutralise '+planned.goal.label+' to cut supply to '+affected+'.':
       'Lead the push to '+planned.goal.name+'.'):
    (isolated?'Supply cut. ':proposal.goal.owner==='neutral'?'No foothold. ':'Enemy sector. ')+
      'Start at '+proposal.site.name+' and push towards '+proposal.goal.name+'.')
  const instructions=transferHint?front!.name+' is '+distance(rear)+' away. '+
    (p.airdrop?'Choose a vehicle for the drive.':'Board the parked car or deploy with a vehicle.'):
    pushHint||(locked?'Enemy HQ is permanent. Cut off the roads leading to it.':
    relay&&c.war.points[relay.source[enemy(side)]].base?'Hold the transmitter to pin the enemy near its headquarters.':
    relay?'Secure the transmitter for forward reinforcements and a chance to bring armour up the road.':
    isolated&&next?'Take '+next.label+' to reopen the route to '+q.label+'.':
    outlook?.action==='restore'?'Capture '+q.label+' to reopen supply to '+affected+'.':
    outlook?.action==='cut'?'Neutralise '+q.label+' to cut supply to '+affected+'.':
    outlook?.action==='isolate'?'Hold '+q.label+' to keep the enemy cut off at '+affected+'.':
    outlook?.action==='defend'?'Hold '+q.label+' to keep '+affected+' linked to HQ.':
    !order&&blocked&&start?'Deploy at '+start.label+' and push along the highlighted road.':
    order&&next&&next!==q?'Take '+next.name+' first. Your column will advance as each road opens.':
    decisive?decisive:
    first?first.instruction:
    push?push.action+' '+push.q.label+' · '+push.q.name+'   /   '+(push.inbound?'Inbound in ':'Time left ')+push.clock:
    order?'Choose a destination. Your squad will push one linked sector at a time.':'Deploy on a filled marker. Gold roads show your next advance.')
  return `<div class="iw-plate"></div>${top(v,order?'Resume':'Teams')}
    <div class="iw-desk${v.expanded?' iw-expanded':''}">
      <section class="iw-map-panel">
        <div class="iw-map-top"><h2>${order?'Orders':'Deployment'}</h2>${numbers(c)}
          ${act('atlas',icon('map')+'<span>'+(v.expanded?(order?'Orders':'Kit'):'Map')+'</span>'+keycap(v,'Z','RS'),'iw-atlas',v.expanded,(v.expanded?'Collapse':'Expand')+' sector map')}
        </div>
        <div class="iw-map"><canvas aria-label="Bornholm sectors"></canvas><div class="iw-dots"></div><span class="iw-north">▲<br>N</span>
        <div class="iw-front-key" aria-hidden="true">
          <span><i class="field"></i>${order?'In reach':'Deploy here'}</span>
          ${proposal?'<span><i class="launch"></i>Start of push</span>':''}
          <span><i class="edge"></i>Front line</span>
          ${c.war.crossings.length?'<span><i class="road"></i>Road relay</span>':''}
          ${c.war.points.some(q=>q.owner!=='neutral'&&!q.supplied)?'<span><i class="cut"></i>Cut off</span>':''}
        </div>
        <div class="iw-legend"><span>${timeText(v.sky.hour)}</span><i></i><span>${weatherNames[v.sky.weather]}</span></div></div>
        <div class="iw-map-foot"><span>${instructions}</span><b>${keycap(v,'← →','D-pad')} Sector</b></div>
      </section>
      <section class="iw-detail">
        <div class="iw-identity">${badge(side)}<h3>${faction[side]}</h3>${order?`<b>${clock(c.time)}</b>`:act('team','Switch '+keycap(v,'T','LB'),'iw-link')}</div>
        ${order?`${operationsReport(c,side)}
          <div class="iw-command-stats">${achievements(c)}</div>${fieldReport(c,side)}`:roster(v)}
        <div class="iw-spawn">
          <div class="iw-row-title"><label>${planned?'Push to '+planned.goal.label+' · '+planned.goal.name:order||proposal?'Objective':target&&air?'Launch site':'Insertion'}</label>${planned?act('cancel-push','Cancel','iw-link'):act('auto',order?'Regroup':'Front line','iw-link',auto&&!target)}</div>
          <div class="iw-picked"><span style="color:${!target&&site?crest[site.owner]:crest[side]}">${chosen}</span>
            <div><b>${place}</b><small>${destination}${!target&&q&&!transferHint?' &nbsp;·&nbsp; '+subtitle:''}</small></div>
            ${!target&&area?`<div class="iw-tally" title="Guard and Choir units within 220 m"><em>${area.human}</em><i></i><em>${area.alien}</em></div>`:''}
          </div>
          ${v.warning?`<p class="iw-notice">${v.warning}</p>`:''}
          ${blocked?confirm(v,alternative,fallback):confirm(v,continuing?'resume':order?'command':'deploy',cta)}
        </div>
        ${!order?deploymentKeys(v):continuing?'<div class="iw-under">Select another marker to change orders</div>':
          act('resume',(c.war.command||c.war.directive?'Keep current orders ':'Resume without orders ')+keycap(v,'M','View'),'iw-link iw-skip')}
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
function contribution(c:Campaign){
  const best=c.history.highlight(c.p.side)
  if(!best)return ''
  const {moment:m,seconds}=best
  const post=c.war.points[m.point]
  const n=m.cut||m.restored
  const action=m.kind==='secured'?'Your order at ':m.kind==='capture'?'You captured ':'You neutralised '
  const result=m.stopped?'Hold broken with '+m.stopped+'s left':n?(m.cut?'Cut off ':'Reconnected ')+n+(n===1?' sector':' sectors'):
    seconds?'Linked for '+clock(seconds):m.kind==='secured'?'Objective held':''
  const text=m.kind==='relay'?'You secured a road relay':action+post.name
  return act('highlight',`<span>★ ${clock(m.time)}</span><b>${text}${result?' <small>'+result+'</small>':''}</b>${arrow}`,
    'iw-highlight',undefined,'Review '+clock(m.time)+' · '+text+(result?' · '+result:''))
}
export function breakroom(v:View){
  const {c}=v
  const victory=v.phase==='results',won=c.war.score.winner===c.p.side
  return `<div class="iw-shadow iw-deep"></div>
    <section class="iw-respite">
      <div class="iw-standing">
      <div class="iw-over">${ticks} ${faction[c.p.side]} <i></i> ${clock(c.time)} ${longWar(c.war.score)?'<i></i> Campaign':''}</div>
      <h2>${victory?won?'Victory':'Defeat':'Paused'}</h2>
      ${victory&&v.subtitle?`<q class="iw-comm">${v.subtitle}</q>`:''}
      ${numbers(c)}${achievements(c)}
      <div class="iw-earned"><strong>${c.level}</strong> ${Math.floor(c.stats.points).toLocaleString('en-GB')} XP <i></i> Best streak ${c.stats.longest}</div>
      ${contribution(c)}
      </div>
      <div class="iw-decisions">
      ${victory?`<p>${faction[c.war.score.winner!]} ${controlWin(c.war.score)?'held nine linked sectors for 90 seconds.':'took Bornholm.'} Keep playing with scoring complete, or start a new battle.</p>
        ${confirm(v,'continue','Keep playing')}
        ${act('new','New battle','iw-wide')}`:
        `${confirm(v,'resume','Resume')}
        <div class="iw-pair">${act('map','Squad orders '+keycap(v,'M','View'),'iw-wide')}${act('redeploy','Redeploy '+keycap(v,'R','Y'),'iw-wide')}</div>
        <div class="iw-pair">${act('tips','Field manual '+keycap(v,'F1','X'),'iw-wide')}${act('settings','Settings '+keycap(v,'O','LB'),'iw-wide')}</div>`}
      ${act('history','Battle history '+keycap(v,'H'),'iw-wide')}
      ${act('exit','Return to racing '+arrow,'iw-link iw-home')}
      <p class="iw-notice">${v.saved?'Checkpoint saved. Return at deployment.':'Checkpoint unavailable on this device.'}</p>
      </div>
    </section>
    <aside class="iw-overview" aria-label="Island control">
      <div class="iw-over">${ticks}<span></span><b></b></div>
      <div class="iw-record-map"><canvas aria-label="Supplied territory on Bornholm"></canvas></div>
      <div class="iw-control-key"></div>
      <button type="button" class="iw-tape" data-iw="timeline" aria-label="Review linked sectors over time"><canvas class="iw-balance"></canvas><i></i></button>
      <div class="iw-scale"></div>
    </aside>`
}
export function help(v:View){
  const tab=v.help
  const head=`<div class="iw-plate"></div>${top(v,'Back')}
    <section class="iw-guide"><h2>Field manual</h2>
      <nav>${(['front','foot','ground','sky'] as const).map(k=>act('help-'+k,({front:'Front line',foot:'Infantry',ground:'Vehicles',sky:'Flight'}[k]),'iw-option',tab===k)).join('')}</nav>`
  const end=`${confirm(v,'back','Back')}</section>`
  if(tab==='front'){
    const touch=v.touch&&!v.pad
    const orders=touch?'Tap the map icon':'Press '+key(v.pad?'View':'M')
    const send=touch?'tap the order button':'confirm with '+key(v.pad?'A':'Enter')
    const drop=touch?'tap the wheel icon':'press '+key(v.pad?'D-pad →':'B')
    return `${head}
      <h4 class="iw-minihead">Win the island</h4>
      <p>The Guard’s HQ at Rønne Airfield (D) and the Choir’s at Svaneke (K) are permanent. Each sector linked to your HQ by friendly roads earns <strong>1 point per second</strong>. ${longWar(v.c.war.score)?'Reach <strong>18,000 points</strong> or hold <strong>nine linked sectors</strong> for 90 seconds. Cut an enemy junction to break the hold.':'First to <strong>4,500</strong> wins.'}</p>
      <h4 class="iw-minihead">Join a fight</h4>
      <p>Choose <strong>Front line</strong> or deploy at a filled marker. Neutral flags and road relays need friendly troops in position. On foot, face open ground within supply range and ${drop} for a vehicle drop.</p>
      <h4 class="iw-minihead">Give orders</h4>
      <p>You can also choose a hostile sector at deployment. <strong>Plan push</strong> shows your starting point in gold. Confirm to join your squad there or cancel to keep your current orders.</p>
      <p>${orders}, choose a sector and ${send}. If it’s behind enemy lines, your squad follows the <strong>gold arrows</strong> to the first reachable flag and advances as each road opens. Pins marked <strong>−</strong>, <strong>+</strong> or <strong>!</strong> show which sectors you can isolate, reconnect or protect.</p>
      <h4 class="iw-minihead">Cut the supply line</h4>
      <p>Capture flags next to a supplied sector by holding the circle on foot or in a ground vehicle. When you neutralise a junction, sectors with no other route to HQ lose income, deployment and resupply until reconnected.</p>
      <h4 class="iw-minihead">Secure road relays</h4>
      <p>Crews dismount to take a <strong>diamond</strong>, then push on. Holding one shortens reinforcement flights and can bring up armour. Drones need a ground crew to secure it. Only sectors score.</p>
      ${end}`
  }
  const bindings=tab==='foot'?[
    ['WASD','L stick','Move'],['Mouse','R stick','Look'],['Shift','LS','Sprint'],['C','B','Crouch'],
    ['Space','A','Jump'],['LMB','RT','Fire'],['RMB','LT','Aim'],['1–3','D-pad ↕','Change weapon'],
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
  return `${head}
      <div class="iw-table">${bindings.map(([k,a,t])=>`<div>${key(k)}${key(a)}<span>${t}</span></div>`).join('')}</div>
      <p>${tab==='foot'?'Hold the flag circle with your squad. Regroup by looking away from enemies and markers before using Spot. Recover health and ammunition at an uncontested flag linked to HQ.':tab==='ground'?'Take flags and diamond relays from your vehicle. Destroy enemy transports before they unload. Repair at an uncontested flag linked to HQ.':`Aim at the lead circle. After DECOY, wait for LOCK before firing again. Break and release decoys on warning. Approach the Mako landing gate below ${approachSpeed(v.g.career.options.units)}. The Talon can hover or recharge at an open gateway.`}</p>
      <p>${key(v.pad?'View':'M')} Squad orders &nbsp; ${key(v.pad?'Menu':'P')} Pause &nbsp; ${key('F3')} Performance &nbsp; ${key('N')} Sound &nbsp; ${key('F')} Full screen</p>
      ${v.pad?'':v.touch?'<p>Slide on the left to move. Tap Aim to keep aiming, or hold it while dragging. Drag Fire to track a target. Push forward fully to sprint or boost.</p>':
        `<p>Use the arrow keys to ${tab==='sky'?'steer':'look'}, hold ${key('V')} to aim and press ${key('Enter')} to fire.</p>`}
      ${end}`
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
