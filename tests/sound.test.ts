import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Car } from '../src/drive/physics'
import { bearing, weights } from '../src/audio/motor'
import { rainLevels, surfaceMix, roadPressure, newLanding } from '../src/audio/driving'
import { passTime } from '../src/audio/roadside'
import { motors, dryClips, stereoClips } from '../src/audio/bank'
import { showers } from '../src/audio/showers'
import { GameAudio } from '../src/audio'

test('road and wind pressure keep rising through the final gear', () => {
  const at=(kmh:number)=>roadPressure(kmh/3.6)
  assert.equal(at(0),0)
  assert.ok(at(200)>1.95*at(100) && at(280)>1.15*at(200))
  for(let speed=1;speed<=320;speed++){
    const change=at(speed)-at(speed-1)
    assert.ok(change>0 && change<.012,'pressure step at '+speed+' km/h')
  }
})

test('engine bandwidth crossfades conserve power in each open and closed intake pair', () => {
  for (const profile of Object.values(motors)) {
    for (let rpm=650;rpm<=8550;rpm+=17) {
      const voices = profile.map((_,i) => weights(rpm,i,profile))
      for (const layer of [voices.slice(0,6),voices.slice(6)]) {
        const energy = layer.reduce((n,x) => n+x*x,0)
        assert.ok(Math.abs(energy-1) < 1e-8)
        assert.ok(layer.filter(x=>x>.001).length<=2)
      }
    }
    for (const [name,rpm] of profile) {
      const cycles = dryClips[name][1] / 32000 * rpm / 120
      assert.ok(Math.abs(cycles-Math.round(cycles)) < 1e-6)
      assert.ok(Number.isInteger(dryClips[name][1]*441/320))
    }
  }
})

test('lossless driving banks match the PCM fallbacks and fit all ten cars and weather in 11 MB', () => {
  let total = 0, fallback = 0
  for (const [bank,channels,hz,table] of [
    ['paddock',1,32000,dryClips],['island',2,24000,stereoClips]
  ] as const) {
    const wav=readFileSync(new URL('../public/sound/'+bank+'.wav',import.meta.url))
    fallback+=wav.length
    assert.equal(wav.toString('ascii',0,4),'RIFF')
    assert.equal(wav.toString('ascii',8,12),'WAVE')
    assert.equal(wav.readUInt16LE(22),channels)
    assert.equal(wav.readUInt32LE(24),hz)
    assert.equal(wav.readUInt16LE(34),16)
    const length=wav.readUInt32LE(40)/(channels*2)
    assert.equal(length*channels*2+44,wav.length)
    const flac=readFileSync(new URL('../public/sound/'+bank+'.flac',import.meta.url))
    total+=flac.length
    assert.ok(flac.length<wav.length && flac.length<8_000_000)
    assert.equal(flac.toString('ascii',0,4),'fLaC')
    assert.equal(flac[4]&127,0)
    assert.equal(flac.readUIntBE(5,3),34)
    // FLAC STREAMINFO reports rate, channels, bit depth and sample count
    // in one 64-bit word, followed by the checksum of interleaved PCM.
    const info=flac.readBigUInt64BE(18)
    assert.equal(info>>44n,BigInt(hz))
    assert.equal((info>>41n)&7n,BigInt(channels-1))
    assert.equal((info>>36n)&31n,15n)
    assert.equal(info&((1n<<36n)-1n),BigInt(length))
    assert.deepEqual(flac.subarray(26,42),createHash('md5').update(wav.subarray(44)).digest())
    let end=0
    for (const [start,count] of Object.values(table)) {
      assert.ok(start>end && count>0 && start+count<length)
      end=start+count
    }
  }
  const storm=readFileSync(new URL('../public/sound/rain.ogg',import.meta.url))
  total+=storm.length
  fallback+=storm.length
  assert.equal(storm.toString('ascii',0,4),'OggS')
  const head=storm.indexOf('OpusHead')
  assert.ok(head>0)
  assert.equal(storm[head+9],2)
  const preSkip=storm.readUInt16LE(head+10)
  const frames=Number(storm.readBigUInt64LE(storm.lastIndexOf('OggS')+6))-preSkip
  let end=0
  for(const [key,[start,count]] of Object.entries(showers)){
    const loop=['downfall','glass','roof'].includes(key)
    assert.ok(start-end>=4800 && count>(loop?15:.45)*48000)
    if(!loop)assert.ok(count<1.6*48000)
    end=start+count
  }
  assert.ok(frames-end>=4800)
  assert.equal(Object.keys(motors).length,10)
  assert.ok(fallback>5e6 && fallback<16e6)
  assert.ok(total<11e6 && fallback-total>5e6)
})

test('fall, roof and screen impacts vary independently of the wet road',()=>{
  const parked=rainLevels(1,0,1,false,0)
  const chase=rainLevels(1,0,0,false,0)
  const running=rainLevels(1,45,1,false,0)
  const behind=rainLevels(0,40,1,false,1)
  assert.ok(parked.roof>chase.roof*4 && parked.wash<chase.wash*.3)
  assert.equal(parked.roof,running.roof)
  assert.ok(running.glass>parked.glass*1.6)
  assert.ok(rainLevels(1,0,0,true,0).roof>chase.roof)
  assert.deepEqual(rainLevels(1,-12,1,false,0),parked)
  assert.deepEqual(rainLevels(0,45,1,false,0),{wash:0,roof:0,glass:0})
  assert.ok(behind.wash===0 && behind.roof===0 && behind.glass>0)
})

test('right-hand direction follows the camera and Doppler reverses on passage', () => {
  const listener=new Car(), other=new Car('rs')
  other.x=4
  assert.ok(bearing(listener,other,0).right>.99)
  assert.ok(bearing(listener,other,Math.PI).right<-.99)
  other.x=0; other.z=4
  assert.ok(bearing(listener,other,Math.PI/2).right>.99)
  other.vz=-40
  assert.ok(bearing(listener,other,0).factor>1.1)
  other.z=-4
  assert.ok(bearing(listener,other,0).factor<.9)
  listener.vz=-40
  assert.equal(bearing(listener,other,0).factor,1)
  const coincident=bearing(listener,listener,0)
  assert.ok(Object.values(coincident).every(Number.isFinite))
})

test('one wheel on a gravel shoulder localizes the spray and flight removes contact', () => {
  const driver=new Car()
  const tarmac=surfaceMix(driver)
  assert.equal(tarmac.paved,1)
  assert.equal(tarmac.gravel,0)
  driver.wheels[0].surface='gravel'
  const shoulder=surfaceMix(driver)
  assert.ok(shoulder.stonePan<-.7)
  assert.equal(shoulder.gravel,.25)
  assert.equal(shoulder.paved,.75)
  driver.wheels[1].surface='gravel'
  assert.equal(surfaceMix(driver).stonePan,0)
  driver.grounded=false
  const flight=surfaceMix(driver)
  assert.equal(flight.paved+flight.loose+flight.gravel,0)
})

test('stones are confined to the hard shoulder and wet sand keeps its own texture',()=>{
  const c=new Car()
  for(const w of c.wheels){w.surface='sand';w.damp=1}
  const beach=surfaceMix(c)
  assert.equal(beach.stone,0)
  assert.equal(beach.sand,1)
  assert.ok(beach.loose>.7&&beach.water>0&&beach.water<.2)
  c.wheels[0].surface=c.wheels[2].surface='grass'
  assert.equal(surfaceMix(c).stone,0)
  c.wheels[1].surface=c.wheels[3].surface='gravel'
  const split=surfaceMix(c)
  assert.equal(split.stone,.5)
  assert.ok(split.stonePan>0&&split.loosePan<0)
  c.grounded=false
  const flight=surfaceMix(c)
  assert.equal(flight.water+flight.sand+flight.stone,0)
})

test('the first loaded wheel can signal a soft landing once across frame rates',()=>{
  for(const rate of [20,24,30,40,60,120])for(let phase=0;phase<12;phase++){
    const decay=Math.exp(-10/rate)
    const impact=1.6*decay**(phase/12)
    assert.ok(newLanding(impact,0,.57))
    assert.ok(!newLanding(impact*decay,impact,.57))
    assert.ok(!newLanding(impact,impact,.57))
  }
  assert.ok(!newLanding(0,0,1.8))
  assert.ok(!newLanding(.4,0,.06))
  assert.ok(newLanding(2,0,.08))
})

test('pressure peaks coincide with the closest pass and never fire for a parallel car', () => {
  const approach = passTime(-4,-6,0,50)
  assert.ok(approach)
  assert.equal(approach.distance,4)
  assert.equal(approach.time,.12)
  assert.equal(passTime(-4,-6,0,-50),undefined)
  assert.equal(passTime(-4,-6,0,0),undefined)
  assert.equal(passTime(-42,-6,0,50),undefined)
})

test('the game stays playable with audio unavailable or after disposal', async () => {
  const sound=new GameAudio()
  sound.setMuted(true)
  sound.setPaused(true)
  sound.setVolume(.48)
  await sound.resume()
  sound.setMuted(false)
  sound.setPaused(false)
  sound.cue('count')
  sound.update(new Car())
  sound.dispose()
  sound.dispose()
  await sound.preload()
  await sound.resume()
})
