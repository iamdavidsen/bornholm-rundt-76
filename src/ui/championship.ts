import type {Drive} from '../race/drive'
import type {Career} from '../profile'
import {difficulty} from '../profile'
import {championships,finished,points,table,teamPrize,grid,type Championship,type EntrySheet} from '../race/championship'
import {VEHICLES} from '../render/vehicles'
import {eventPlan} from '../world/conditions'
import {skySummary,weatherMark} from './forecast'
import {routeBadge} from './routeBadge'
import {icon,button,bank,money,ordinal,back,optDistance,bars,stamp} from './elements'

const pad=(i:number)=>String(i).padStart(2,'0')
function number(id:number){
  const v=VEHICLES[id]
  return `<b class="roundel" style="--paint:${v.color}"><span>${v.number}</span></b>`
}
function cards(c:Career,selected:number){
  return championships.map((cup,i)=>{
    const rec=c.data.season[cup.id],run=rec?.entry
    const status=run&&!finished(cup,run)?'Round '+(run.rounds.length+1)+' / '+cup.events.length:
      rec?.best?'Best · '+ordinal(rec.best):cup.events.length+' rounds'
    return `<button type="button" class="cup-poster" aria-pressed="${i===selected}" data-action="cup-${i}" style="--accent:${cup.tint}">
      <img src="./season/${cup.id}.webp" alt="" width="1184" height="740"/>
      ${rec?.title?`<span class="cup-medal">${icon('cup')}${difficulty[rec.title-1].name}</span>`:''}
      <span class="cup-caption"><small>${status}</small><b>${cup.name}</b></span></button>`
  }).join('')
}
function calendar(d:Drive,cup:Championship,run?:EntrySheet){
  const current=run?.rounds.length??0
  return cup.events.map((id,i)=>{
    const event=d.events.find(e=>e.id===id)!,sky=eventPlan(id)
    const result=run?.rounds[i]
    return `<div class="cup-round${i===current?' next':''}">
      <small>${pad(i+1)}</small>${routeBadge(event)}
      <div><b>${event.name}</b><span>${event.place} &nbsp; · &nbsp; ${optDistance(event.length,d.career)}</span></div>
      ${result?`<span class="cup-rank">${ordinal(result.order.indexOf(run!.driver)+1)}<span>${stamp(result.time)}</span></span>`:
        `<span class="cup-sky">${icon(weatherMark(sky))}${skySummary(sky)}</span>`}
    </div>`
  }).join('')
}

export function league(cup:Championship,entry:EntrySheet){
  const {drivers,teams}=table(cup,entry)
  const team=VEHICLES[entry.driver].team
  const rows=drivers.map(({id,score,places},i)=>{
    const car=VEHICLES[id]
    const me=id===entry.driver
    return `<div class="league-driver${me?' mine':''}"><span>${i+1}</span>${number(id)}
      <b>${me?'You':car.driver}</b><small>${car.team}</small>
      <span>+${points[places.at(-1)!]}</span><b>${score}</b></div>`
  }).join('')
  return `<div class="league">
    <div class="league-top kicker"><span>Driver standings</span><span>Round &nbsp; / &nbsp; Pts</span></div>${rows}
    <div class="league-teams">${teams.map(({name,score},i)=>`<div class="${name===team?'mine':''}"><b>${i+1} &nbsp;${name}</b><span>${score} pts</span></div>`).join('')}</div>
    </div>`
}
export function cupHub(d:Drive,index:number,scores:boolean,replace:boolean){
  const c=d.career,cup=championships[index]
  const rec=c.data.season[cup.id],entry=rec?.entry
  const count=entry?.rounds.length??0,done=entry&&finished(cup,entry)
  const live=entry&&!done&&!replace?entry:null
  const driver=live?VEHICLES[live.driver]:c.car
  const won=championships.filter(item=>c.data.season[item.id]?.title).length
  const lead=entry&&table(cup,entry).drivers[0].id===entry.driver
  const difficultyChoice=`<div class="switches">${difficulty.map(({name},j)=>`<button data-action="difficulty-${j}" class="${c.options.difficulty===j?'on':''}">${name}</button>`).join('')}</div>`
  const next=live?`Round ${count+1}${count?' · Start P'+(grid(cup,live).indexOf(live.driver)+1):''}`:done?'Race again':'Enter championship'
  return `<main class="cup-shell" style="--accent:${cup.tint}"><div class="cup-room">
    <div class="pane-title">${back()}<span class="kicker">${bars} Bornholm Motor Club &nbsp; / &nbsp; 1976</span>${bank(c)}</div>
    <div class="cup-title"><h2>Championships</h2>${button('trials','Time trials','watch','U','bare')}<b>${icon('cup')} ${won} / ${championships.length} <span>titles</span></b></div>
    <nav class="cup-posters" aria-label="Championships">${cards(c,index)}</nav>
    <section class="cup-overview">
      <div>
        <div class="cup-subtitle"><div class="kicker">${icon('sprint')} ${cup.tag}</div>
          ${count?button('cupTable',scores?'Schedule':'Standings',scores?'route':'cup','','bare'):''}</div>
        ${scores&&entry&&count?league(cup,entry):calendar(d,cup,entry)}
      </div>
      <div class="cup-entry">
        ${replace?`<div class="kicker">${icon('reset')} Start over?</div>
          <p>Replace your progress in ${cup.name} with a new entry. Keep your winnings and previous titles.</p>`:
          `<div class="kicker">${icon('cup')} Driver ${money(cup.prize)} &nbsp; / &nbsp; Team ${money(teamPrize(cup))}</div>
          <p>${live&&count?(lead?'You lead the championship. ':'')+'The last result sets the grid in reverse order. Both drivers score for the team.':cup.story}</p>`}
        <div class="entry">${number(driver.id)}
          <div><small>${driver.team} &nbsp; / &nbsp; ${live?difficulty[live.difficulty].name:'Your entry'}</small><b>${driver.model}</b></div>
          ${live?icon('lock'):button('garage','','garage','G','tool','Switch car')}</div>
        ${live?'':difficultyChoice}
        <div class="cup-go">${button('cupStart',replace?'Confirm restart':next,'arrow','Enter','primary')}</div>
        ${live?button('cupReplace','Restart championship','reset','','subtle'):replace?button('cupReplace','Cancel','x','','subtle'):
          `<span class="cup-note">One car and difficulty for the whole series.</span>`}
      </div>
    </section>
  </div></main>`
}

export function cupResult(d:Drive){
  const s=d.session!,q=s.result!,key=s.event.special!
  if(key.kind!=='cup')throw Error('Missing championship')
  const cup=championships.find(c=>c.id===key.id)!,entry=d.career.data.season[cup.id]!.entry!
  const done=finished(cup,entry)
  const {drivers,teams}=table(cup,entry)
  const place=drivers.findIndex(d=>d.id===entry.driver)+1
  const team=teams[0].name===VEHICLES[entry.driver].team
  const achievement=place===1?'Champion':team?'Team champions':ordinal(place)+' overall'
  const payout=(text:string,amount:number)=>`<div><span>${text}</span><b>${money(amount)}</b></div>`
  return `<div class="veil"></div><div class="dialog cup-finish" style="--accent:${cup.tint}">
    <div class="pane-title"><div class="kicker">${bars} ${cup.name} &nbsp; / &nbsp; ${done?'Final standings':'Round '+entry.rounds.length+' of '+cup.events.length}</div>${bank(d.career)}</div>
    <h2>${done?achievement:q.place===1?'Round victory':ordinal(q.place)+' place'}</h2>
    <div class="cup-verdict">
      <div>${league(cup,entry)}
        <p>${done?'Ties go to the most wins, then the better finish in the last round.':'Order at your finish. The next grid starts in reverse order.'}</p>
      </div>
      <div class="earnings"><small>${s.event.name} &nbsp; / &nbsp; ${ordinal(q.place)}</small><h3>${stamp(q.time)}</h3>
        ${payout('Race payout',q.base)}
        ${done&&place===1?payout('Driver title',cup.prize):''}
        ${done&&team?payout('Team title',teamPrize(cup)):''}
        <div class="pay-total"><span>Total</span><b>+${money(q.total)}</b></div>
        ${button('nextRound',done?'Championships':'Next round','arrow','Enter','primary')}
        ${button('watch','Watch replay','cameraView','V')}
        ${button('finish','Free roam','exit','Esc','bare')}
      </div>
    </div>
  </div>`
}
