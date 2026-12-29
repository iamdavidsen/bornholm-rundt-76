import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {Island,STRIDE} from '../src/world/terrain'
import {treeStreams} from '../src/fieldData'
import {packFields} from '../tools/fieldPack'

const raw=(s:string)=>readFileSync(new URL('../public/world/'+s+'.bin.gz',import.meta.url))
test('static atlas preserves every height, cover and surface distance on the island',()=>{
  const bytes=raw('terrain')
  const src=Uint8Array.from(gunzipSync(bytes))
  assert.throws(()=>packFields(src.subarray(5),STRIDE))
  const data=packFields(src,STRIDE)
  const file=gzipSync(data,{level:5})
  const ref=new Island(src.buffer)
  const island=new Island(data.buffer,true)
  assert.ok(file.length<bytes.length)
  for(const name of ['elevation','cover','road','dirt'] as const){
    const same=Buffer.from(ref[name].buffer,ref[name].byteOffset,ref[name].byteLength).equals(
      Buffer.from(island[name].buffer,island[name].byteOffset,island[name].byteLength))
    assert.ok(same,name)
  }
})
test('restoring the grove is bit-for-bit reversible including corner order and padding',()=>{
  const bytes=raw('trees')
  const original=gunzipSync(bytes)
  const packed=treeStreams(Uint8Array.from(original).buffer,true)
  const file=gzipSync(packed)
  assert.ok(file.length<bytes.length)
  assert.ok(original.equals(treeStreams(packed.buffer)))
  assert.throws(()=>treeStreams(new ArrayBuffer(16)))
  assert.throws(()=>treeStreams(packed.buffer.slice(0,-12)))
})
