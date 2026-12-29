import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {unpack,buildings} from '../src/assets'

function stream(data:Uint8Array){
  const copy=Uint8Array.from(data)
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(q){
      q.enqueue(copy.subarray(0,0))
      q.enqueue(copy.subarray(0,1))
      q.enqueue(copy.subarray(1,2))
      for(let i=2;i<copy.length;i+=977)q.enqueue(copy.subarray(i,i+977))
      q.close()
    }
  })
}

test('direct, split and transparently decoded assets retain every byte',async()=>{
  const data=Uint8Array.from({length:197518},(_,i)=>(i*31.4+i*i)%251)
  for(const a of [data,gzipSync(data)]){
    for(const n of [undefined,data.length])assert.deepEqual(new Uint8Array(await unpack(stream(a),n)),data)
    await assert.rejects(unpack(stream(a),data.length-1))
    await assert.rejects(unpack(stream(a),data.length+1))
  }
  await assert.rejects(unpack(stream(gzipSync(data).subarray(0,82))))
})

test('town batch separates models and rejects a cut or duplicated GLB',()=>{
  const pack=(b:string)=>{
    const dir=JSON.stringify([['farm',12],[b,16]])
    const bin=Buffer.alloc(8+dir.length+28)
    bin.write('B76A')
    bin.writeUInt32LE(8+dir.length,4)
    bin.write(dir,8)
    for(const [offset,n] of [[8+dir.length,12],[20+dir.length,16]]){
      bin.write('glTF',offset)
      bin.writeUInt32LE(2,offset+4)
      bin.writeUInt32LE(n,offset+8)
    }
    return Uint8Array.from(bin).buffer
  }
  const bytes=pack('mill'),models=buildings(bytes)
  assert.deepEqual([...models.keys()],['farm','mill'])
  assert.deepEqual(models.get('mill'),bytes.slice(-16))
  assert.throws(()=>buildings(pack('farm')))
  assert.throws(()=>buildings(bytes.slice(0,-1)))
})
