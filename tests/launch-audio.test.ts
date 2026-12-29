import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {GameAudio} from '../src/audio'
import {loadFiles,type FileRequests} from '../src/audio/voices'

test('a failed island transfer retries independently of the engine and wet effects',async t=>{
  const names:string[]=[],files:FileRequests={}
  let offline=true
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    const name=url.split('/').pop()!
    names.push(name)
    if(offline&&name.startsWith('island.'))throw Error('dropped transfer')
    return new Response(new Uint8Array([9]))
  })
  await assert.rejects(loadFiles(files),/dropped transfer/)
  offline=false
  const [a,b]=await Promise.all([loadFiles(files),loadFiles(files)])
  assert.deepEqual(names,['paddock.flac','island.flac','rain.ogg','island.wav','island.flac'])
  assert.equal(a[0].data,b[0].data)
  assert.equal(a[1].data,b[1].data)
  assert.equal(a[2],b[2])
})

// Only a decoder is available before the gesture. Creating the output graph
// or calling resume() in preload would fail this test.
function desktop(t:TestContext){
  const device={deviceMemory:8,maxTouchPoints:0,connection:{saveData:false},userAgentData:{mobile:false}}
  const tab={hidden:false}
  const calls={requests:0,contexts:0,suspended:0,closed:0,decoded:0}
  const settings={deny:false,rate:48000}
  class Context {
    sampleRate=settings.rate
    state='suspended'
    constructor(){calls.contexts++}
    async suspend(){
      calls.suspended++
      if(settings.deny)throw Error('requires a gesture')
    }
    async close(){this.state='closed';calls.closed++}
    async decodeAudioData(data:ArrayBuffer){
      assert.equal(this.state,'suspended')
      calls.decoded++
      const numberOfChannels=new Uint8Array(data)[0]
      return {duration:194,sampleRate:100,numberOfChannels,getChannelData:()=>new Float32Array(19400)}
    }
  }
  const globals={navigator:device,document:tab,AudioContext:Context,matchMedia:()=>({matches:false})}
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>{
      if(old)Object.defineProperty(globalThis,key,old)
      else Reflect.deleteProperty(globalThis,key)
    })
  }
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    calls.requests++
    return new Response(new Uint8Array([url.endsWith('paddock.flac')?1:2]))
  })
  return {calls,device,tab,settings}
}

test('the first drive shares one suspended decoder and leaves output for a gesture',async t=>{
  const {calls}=desktop(t)
  const sound=new GameAudio()
  sound.setPaused(true)
  await Promise.all([sound.preload(),sound.preload()])
  assert.equal(sound.capture(),undefined)
  await sound.preload()
  assert.deepEqual(calls,{requests:3,contexts:1,suspended:1,closed:0,decoded:3})
  sound.dispose()
  sound.dispose()
  assert.equal(calls.closed,1)
})

test('silent launches skip transfers and constrained or hidden desktops keep only compressed files',async t=>{
  const {calls,device,tab}=desktop(t)
  const sound=new GameAudio()
  sound.setMuted(true)
  await sound.preload()
  sound.setVolume(0)
  sound.setMuted(false)
  await sound.preload()
  assert.equal(calls.requests,0)
  sound.setVolume(.84)
  tab.hidden=true
  await sound.preload()
  tab.hidden=false
  device.deviceMemory=4
  await sound.preload()
  device.deviceMemory=8
  device.connection.saveData=true
  await sound.preload()
  device.connection.saveData=false
  device.maxTouchPoints=5
  await sound.preload()
  device.maxTouchPoints=0
  device.userAgentData.mobile=true
  await sound.preload()
  assert.equal(calls.requests,3)
  assert.equal(calls.contexts,0)
  sound.dispose()
})

test('an unavailable warm start releases its context and preserves the fetched files',async t=>{
  const {calls,settings}=desktop(t)
  const sound=new GameAudio()
  settings.deny=true
  await sound.preload()
  settings.deny=false
  settings.rate=96000
  await sound.preload()
  assert.deepEqual(calls,{requests:3,contexts:2,suspended:2,closed:2,decoded:0})
  settings.rate=44100
  await sound.preload()
  sound.dispose()
  assert.deepEqual(calls,{requests:3,contexts:3,suspended:3,closed:3,decoded:3})
})
