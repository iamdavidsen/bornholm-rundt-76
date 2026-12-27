import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three/webgpu'
import {BalticDay} from '../src/render/skyClock'
import {SUN,activateLight,followLight,lightHours,selectLight,twilight} from '../src/render/lighting'
import {darkAt,patterns,type WeatherKind} from '../src/world/conditions'

const frame=(hour:number,kind:WeatherKind='clear',time=0)=>({
  hour,night:darkAt(hour),time,...patterns[kind]
})

test('the Bornholm summer sun rises in the east, transits the south and sets west',()=>{
  const day=new BalticDay()
  const sunrise=day.sample(frame(5)).sun.clone()
  const noon=day.sample(frame(12.6)).sun.clone()
  const sundown=day.sample(frame(20.2)).sun.clone()
  assert.ok(sunrise.x>.8&&Math.abs(sunrise.y)<.01)
  assert.ok(noon.z>.5&&noon.y>.7&&Math.abs(noon.x)<.001)
  assert.ok(sundown.x<-.8&&Math.abs(sundown.y)<.01)
  const night=day.sample(frame(0))
  assert.ok(night.moon.y>.2&&night.stars===1&&night.sunAmount===0)
  assert.ok(night.light.power>0&&night.light.power<1&&night.light.fill>.25)
  const key=night.light.direction.clone()
  assert.ok(day.sample(frame(24)).light.direction.distanceTo(key)<1e-8)
})

test('no discontinuities or below-ground shadow keys across a full cycle and weather range',()=>{
  const before=JSON.stringify(lightHours)
  const day=new BalticDay()
  for(const kind of Object.keys(patterns) as WeatherKind[]){
    const previous=day.sample(frame(0,kind)).light.direction.clone()
    let power=day.light.power
    for(let i=1;i<=1440;i++){
      const now=day.sample(frame(i/60,kind))
      const l=now.light
      assert.ok(l.direction.y>.15)
      assert.ok(Math.abs(l.direction.length()-1)<1e-9)
      assert.ok(previous.dot(l.direction)>.996)
      assert.ok(Math.abs(power-l.power)<.156)
      assert.ok(l.fill>0&&l.env>0&&l.power>0)
      assert.ok(l.shadow>=0&&l.shadow<=1)
      assert.ok(l.skyHeight>0&&l.skyHeight<Math.PI/2)
      for(const value of [...l.horizon,...l.haze,...l.waterLight,...l.sparkle,...l.groundLight]){
        assert.ok(Number.isFinite(value)&&value>=0)
      }
      previous.copy(l.direction)
      power=l.power
    }
  }
  assert.equal(JSON.stringify(lightHours),before)
})

test('sea fog limits visibility, storm cover mutes sun, parked probes follow weather changes',()=>{
  const day=new BalticDay(),mirror=new T.Scene(),key=new T.DirectionalLight(),hemi=new T.HemisphereLight()
  mirror.fog=new T.Fog(0xc3d3de,62,233)
  function apply(weather:WeatherKind,time:number){
    const f=frame(14,weather,time)
    day.sample(f)
    activateLight(day.light,f.night,day.sun,day.summerMix,day.stars,f.mist,time)
    return followLight(mirror,key,hemi,'mirror')
  }
  assert.equal(apply('clear',0),true)
  const clear=day.light.power
  assert.equal(apply('clear',.01),false)
  assert.equal(apply('clear',1),false)
  assert.equal(apply('fog',1),true)
  assert.ok(mirror.fog.near<15&&day.visibility<.3&&day.light.air>.005)
  assert.equal(apply('squall',1),true)
  assert.ok(day.light.power<.25*clear)
  assert.ok(SUN.equals(key.position)&&twilight.value===0)
  selectLight(0)
  assert.ok(followLight(mirror,key,hemi,'mirror'))
  assert.equal(mirror.fog.near,62)
  assert.equal(mirror.fog.far,233)
})
