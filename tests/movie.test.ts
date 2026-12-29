import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {withDuration} from '../src/render/movie'
import {tap} from '../src/audio/recording'

test('a live WebM gains a duration without altering the track table or payload',async()=>{
  // Minimal EBML header, open segment, Info with 1 ms timestamp scale
  // and a track identifier. The rest of the blob stands in for frames.
  const bytes=new Uint8Array(512)
  bytes.set([0x1a,0x45,0xdf,0xa3,0x80,0x18,0x53,0x80,0x67,1,255,255,255,255,255,255,255,
    0x15,0x49,0xa9,0x66,0x99,0x2a,0xd7,0xb1,0x83,0x0f,0x42,0x40,0x4d,0x80,0x86,
    ...new TextEncoder().encode('Chrome'),0x57,0x41,0x86,...new TextEncoder().encode('Chrome'),
    0x16,0x54,0xae,0x6b])
  for(let i=51;i<bytes.length;i++)bytes[i]=i%256
  const blob=()=>new Blob([bytes],{type:'video/webm'})
  const take=await withDuration(blob(),3270.75)
  const fixed=new Uint8Array(await take.arrayBuffer())
  assert.equal(fixed.length,523)
  assert.equal(fixed[21],0x99+11)
  assert.deepEqual([...fixed.slice(47,50)],[0x44,0x89,0x88])
  assert.equal(new DataView(fixed.buffer).getFloat64(50),3270.75)
  assert.deepEqual(fixed.slice(58),bytes.slice(47))
  assert.equal(await withDuration(take,7000),take)
  for(const candidate of [new Blob([bytes],{type:'video/mp4'}),blob().slice(0,40,'video/webm')]){
    assert.equal(await withDuration(candidate,3000),candidate)
  }
  for(const index of [0,4,9,21,28,47]){
    bytes[index]^=1
    const unknown=blob()
    assert.equal(await withDuration(unknown,2000),unknown)
    bytes[index]^=1
  }
})

test('the game mix recording tap disconnects only its side branch, once',()=>{
  let linked=0,stopped=0,closed=0
  class Track extends EventTarget{
    readyState='live'
    stop(){stopped++;this.readyState='ended'}
  }
  const track=new Track()
  const sink={stream:{getAudioTracks:()=>[track],getTracks:()=>[track]}}
  const mixer={
    connect(node:unknown){assert.equal(node,sink);linked++},
    disconnect(node:unknown){assert.equal(node,sink);linked--}
  } as unknown as GainNode
  const session=(state:string)=>tap({state,createMediaStreamDestination:()=>sink} as unknown as AudioContext,mixer,()=>closed++)
  assert.equal(session('suspended'),undefined)
  const stream=session('running')!
  assert.equal(linked,1)
  assert.equal(stream.track,track)
  track.dispatchEvent(new Event('ended'))
  stream.stop()
  assert.deepEqual([linked,stopped,closed],[0,1,1])
})
