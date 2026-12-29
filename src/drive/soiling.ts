import type {Surface} from './spec'

/** Soil is retained coverage. Dust is the dry fraction of that coating.
 * Both are replayed with the chassis, independent of camera or render rate. */
export interface RoadFilm {
  soil:number
  dust:number
}

interface Contact {
  surface:Surface
  grounded:boolean
  tread:number
  damp:number
  rain:number
}

const loose:Record<Surface,number>={asphalt:0,rock:.17,gravel:.73,grass:.91,sand:1}

/** Integrate pickup, wash-off and drying once per driving tick. Do not feed
 * the visual coating back into tyre grip or vehicle mass. A wheel spinning
 * in a rut can throw dirt even if the body is barely moving. */
export function roadFilm(car:Readonly<RoadFilm>&{speed:number,wheels:readonly Contact[]},dt:number):RoadFilm {
  let pickup=0,sediment=0,spray=0,rain=0,damp=0
  const pace=Math.min(1.6,Math.abs(car.speed)/26)
  for(const w of car.wheels){
    rain+=w.rain*.25
    if(!w.grounded)continue
    const throwRate=Math.max(0,Math.min(1.65,(Math.abs(w.tread)-.6)/25))
    const water=Math.max(w.damp,w.rain)
    damp+=water*.25
    if(w.surface==='asphalt')spray+=water*pace*.25
    const lifted=loose[w.surface]*(.75*throwRate+.25*pace)*(.026+.027*water)
    pickup+=lifted
    sediment+=lifted*(1-water)
  }
  if((pickup===0&&car.soil===0)||dt<=0)return car
  const wash=.004*pace+.016*rain+.092*spray
  const rate=pickup+wash
  const deposit=rate>0?-Math.expm1(-rate*dt):0
  const soil=car.soil+(rate>0?pickup/rate-car.soil:0)*deposit
  if(soil<.00001)return {soil:0,dust:0}
  // Fresh material takes the colour of the contact it came from. An old
  // clay stain dries in clean air and darkens again in a passing shower.
  const fresh=pickup>0?Math.min(1,(1-car.soil)*pickup*dt/soil):0
  const base=car.dust+(pickup>0?sediment/pickup-car.dust:0)*fresh
  const soak=Math.min(1,rain+spray)
  const dry=(.018+.016*pace)*(1-soak)*(1-damp)
  const exchange=dry+.71*soak
  const dust=exchange>0?base+(dry/exchange-base)*-Math.expm1(-exchange*dt):base
  return {soil,dust}
}
