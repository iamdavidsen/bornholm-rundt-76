import * as T from 'three/webgpu'
import {ease,mix,sat} from '../math'
import type {SkyFrame} from '../world/conditions'
import {lightHours,type Hour} from './lighting'

/** These are display-referred lamp tints and scene-linear scattering
 * radiances. Interpolate the latter in linear RGB, not in sRGB. */
const midnight:Hour={
  direction:new T.Vector3(),key:0x96b7f4,power:.552,sky:0x95b2e8,ground:0x8791b5,
  fill:.416,env:.147,shadow:.42,softness:3.72,fog:0x354460,water:0x132745,probe:.754,
  horizon:[.029,.046,.09],cloud:[.045,.084,.162],ambient:[.0021,.0044,.011],
  veil:[0,0,0],halo:[0,0,0],glow:0,band:[.024,.012,.014],
  haze:[.023,.032,.066],sunHaze:[0,0,0],air:.000882,mie:.000122,
  waterLight:[.063,.105,.197],sparkle:[.211,.325,.553],groundLight:[.061,.081,.157],
  fogNear:-.035,fogFar:.231,skyHeight:.36
}
const sunset:Hour={
  direction:new T.Vector3(),key:0xff9f62,power:2.86,sky:0xb6cbf9,ground:0xefaf9f,
  fill:.987,env:.425,shadow:.884,softness:3.14,fog:0xca9994,water:0x405773,probe:.907,
  horizon:[.534,.323,.278],cloud:[1.452,1.028,.989],ambient:[.029,.039,.068],
  veil:[1.114,.316,.079],halo:[2.146,.689,.178],glow:1.168,band:[1.024,.229,.037],
  haze:[.358,.295,.355],sunHaze:[.762,.234,.064],air:.000643,mie:.00114,
  waterLight:[.764,.624,.651],sparkle:[1.626,.371,.097],groundLight:[.587,.452,.459],
  fogNear:-.056,fogFar:.157,skyHeight:.183
}
const [summer,golden,blue]=lightHours
const latitude=55*Math.PI/180,declination=16*Math.PI/180
const equator=Math.cos(declination),pole=Math.sin(declination)
const north=Math.sin(latitude),east=Math.cos(latitude)
const numbers=['power','fill','env','probe','shadow','softness','glow','air','mie','fogNear','fogFar'] as const
const tints=['key','sky','ground','fog','water'] as const
const spectra=['horizon','cloud','ambient','veil','halo','band','haze','sunHaze','waterLight','sparkle','groundLight'] as const
const ca=new T.Color(),cb=new T.Color()

/** Original summer, golden and blue grades anchored to solar elevation.
 * Each continuous day is a long Baltic summer day. The visible sun can
 * pass below the horizon. Keep its shadow proxy above the tree line and
 * fade shadows while the key swings round to moonlight. */
export class BalticDay {
  readonly light:Hour={...midnight,direction:new T.Vector3()}
  readonly sun=new T.Vector3()
  readonly moon=new T.Vector3()
  readonly overcast=new T.Vector3()
  shade=0
  stars=0
  moonlight=0
  sunAmount=1
  visibility=1
  skyHeight=0
  summerMix=0
  constructor(){
    for(const k of spectra)this.light[k]=[0,0,0]
  }
  private palette(a:Hour,b:Hour,f:number){
    const l=this.light
    for(const k of numbers)l[k]=mix(a[k],b[k],f)
    for(const k of tints)l[k]=ca.setHex(a[k]).lerp(cb.setHex(b[k]),f).getHex()
    for(const k of spectra){
      const from=a[k],to=b[k],rgb=l[k]
      for(let i=0;i<3;i++)rgb[i]=mix(from[i],to[i],f)
    }
  }
  sample(frame:SkyFrame){
    const h=(frame.hour-12.6)*Math.PI/12
    const tilt=equator*Math.cos(h)
    const s=this.sun.set(-equator*Math.sin(h),north*pole+east*tilt,north*tilt-east*pole)
    const y=s.y,az=Math.atan2(s.x,-s.z)
    const night=ease((-.071-y)/.164),summerMix=ease((y-.141)/.318)
    this.summerMix=summerMix
    if(y<-.071)this.palette(blue,midnight,night)
    else if(y<0)this.palette(sunset,blue,ease(-y/.071))
    else if(y<.141)this.palette(sunset,golden,ease(y/.141))
    else this.palette(golden,summer,summerMix)
    const l=this.light
    const moon=ease((.01-y)/.164)
    const transit=4*moon*(1-moon)
    const a=az+Math.PI*moon
    this.moon.set(-s.x,-s.y,-s.z)
    const altitude=Math.max(.157,mix(y,-y,moon))
    const rim=Math.sqrt(1-altitude*altitude)
    l.direction.set(Math.sin(a)*rim,altitude,-Math.cos(a)*rim)
    l.skyHeight=mix(Math.max(.185,Math.asin(y)),.426,moon)
    this.stars=ease((-.097-y)/.119)
    this.moonlight=ease((-.018-y)/.156)
    this.sunAmount=ease((y+.015)/.019)
    this.skyHeight=y

    // Maritime low cloud desaturates incident light, softens tree shadows
    // and reduces the sun's specular image. Fog chiefly affects distance.
    const {cloud,rain,mist}=frame
    const cover=sat(cloud*.89+rain*.131+mist*.26)
    const grey=this.shade=ease(cover)
    const fog=mist**1.5
    const flux=1-grey*.927
    l.shadow*=flux*(1-transit*.951)
    l.softness+=grey*2.7
    l.power*=flux*(1-.67*transit)
    l.fill*=1+grey*(.823-.366*night)+.216*transit
    l.env*=1-grey*.441
    l.probe*=1-grey*.07
    l.key=ca.setHex(l.key).lerp(cb.setHex(0xcfdcec),grey*.856).getHex()
    l.sky=ca.setHex(l.sky).lerp(cb.setHex(0xe6eaf2),grey*.473).getHex()
    l.fog=ca.setHex(l.fog).lerp(cb.setHex(0xb1baba),grey*.47*(1-night)).getHex()
    const strength=mix(mix(.298,.737,ease((y+.091)/.486)),.058,night)
      *(1-rain*(.692-.267*night)+mist*.201)
    this.overcast.set(strength*(.786-night*.274-rain*.113),strength*(.889-night*.146-rain*.056),strength)
    for(let i=0;i<3;i++){
      const colour=this.overcast.getComponent(i)
      l.horizon[i]=mix(l.horizon[i],colour,grey*.959)
      l.haze[i]=mix(l.haze[i],colour,grey*.811)
      l.waterLight[i]*=1-.455*grey
      l.groundLight[i]*=1-.242*grey
      l.veil[i]*=flux
      l.band[i]*=flux
      l.halo[i]*=flux
      l.sunHaze[i]*=flux
      l.sparkle[i]*=flux*(1-.83*transit)
    }
    l.glow*=flux
    l.air+=.00523*fog+.00123*rain
    l.mie*=flux
    this.visibility=1/(1+2.94*fog+1.01*rain)
    return this
  }
}
