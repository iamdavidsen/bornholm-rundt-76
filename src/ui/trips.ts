import {prizePaint,cssColour} from '../paint'
import type {Drive} from '../race/drive'
import {tripDestination,tripRoad,type Trip} from '../race/trips'
import {clamp,distance} from '../math'
import {bars,button,icon,optDistance,tool} from './elements'

/** One preview for a stationary car. Panning or inspecting a different
 * postcard should never change the GPS or pay out a visit. */
export class TravelMap {
  readonly next:number
  readonly approach
  readonly approachLength:number
  readonly replay:boolean
  private readonly bounds
  constructor(readonly d:Drive,readonly trip:Trip){
    const previous=d.career.data.trips[trip.id]
    this.replay=previous?.next===trip.stops.length
    this.next=this.replay?0:previous?.next??0
    const target=tripDestination(trip,this.next)
    const road=tripRoad(d.net,d.car,trip,this.next)
    const last=road.at(-1)
    this.approachLength=last?last.s+distance(last,target):distance(d.car,target)
    this.approach=[...road,target]
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
    for(const line of [trip.stops,...trip.legs])for(const {x,z} of line){
      left=Math.min(left,x);right=Math.max(right,x)
      top=Math.min(top,z);bottom=Math.max(bottom,z)
    }
    this.bounds={left,right,top,bottom}
  }
  fit(w:number,h:number,unit:number){
    const {left,right,top,bottom}=this.bounds
    const zoom=clamp(Math.min(w*.74/(right-left),h*.66/(bottom-top))/unit,1,6)
    return {cx:(left+right)*.5,cz:(top+bottom)*.5,zoom}
  }
  card(spot:number){
    const {d,trip,next}=this,c=d.career
    const paint=prizePaint(trip.id)
    const {name,region,stops,length,note}=trip,p=stops[spot]
    const n=d.trips.indexOf(trip),active=d.trip===trip
    const verb=active?'Keep driving':this.replay?'Drive again':next?'Resume trip':'Start trip'
    const progress=c.data.trips[trip.id]
    const count=d.trips.filter(t=>c.data.trips[t.id]?.done).length
    const road=trip.gravel<50?'All tarmac':optDistance(trip.gravel,c)+' gravel'
    const rows=stops.map((s,i)=>{
      const complete=i<next||(this.replay&&progress?.done)
      const leg=trip.legs[i-1]
      const gap=i===next?optDistance(this.approachLength,c):complete?'Visited':
        leg?optDistance(leg.at(-1)!.s,c):'Start'
      return `<li><button data-action="stop-${i}" class="${i===next?'next':complete?'seen':''}"
        aria-pressed="${i===spot}" title="View ${s.name}"><b>${complete&&i!==next?icon('check'):i+1}</b>
        <span>${s.name}</span><small>${i===next?icon('guide'):''}${gap}</small></button></li>`
    }).join('')
    return `<section class="road-trip">
      <div class="map-tabs">${tool('previous','left','Previous trip')}<strong>Road trip &nbsp; ${n+1} / ${d.trips.length}</strong>${tool('next','right','Next trip')}</div>
      <figure><img alt="${p.name}" src="./sights/${p.id}.webp" width="900" height="400" decoding="async">
        <figcaption class="kicker">${progress?.done?icon('check'):bars}${region}</figcaption>
        ${paint?`<small class="new-colour" style="--pigment:${cssColour(paint)}" title="${progress?.done?'Paint unlocked':'Finish the trip to unlock this paint'}">${progress?.done?icon('check'):icon('enamel')}${paint.name}</small>`:''}
        <span>${p.name}</span>
      </figure>
      <h3>${name}</h3>
      <div class="trip-summary">${icon('route')} ${optDistance(length,c)} <i></i> ${road}</div>
      <p>${note}</p>
      <ol aria-label="View a stop">${rows}</ol>
      <div class="trip-actions">
        ${button('depart',verb,'arrow','Enter','primary')}
        ${active?tool('parkTrip','pause','Pause trip'):''}
        ${button('trips','Landmarks','sight','T','bare')}
        <small>${count} of ${d.trips.length} complete</small>
      </div>
    </section>`
  }
  legend(){
    return `<span style="color:#ffca44">${icon('guide')}To next stop</span><span style="color:#7defee">${icon('route')}Road trip</span>`
  }
}
