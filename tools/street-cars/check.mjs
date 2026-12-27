/** Validate the shipped files directly; no Blender or build scratch needed. */
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join,dirname} from 'node:path'
import {MeshoptDecoder} from 'meshoptimizer'

const game=join(dirname(fileURLToPath(import.meta.url)),'../..')
const cars=join(game,'public/cars')
await MeshoptDecoder.ready
for(const [kind,id,number,count] of [['sprint',24,11,2],['muscle',26,55,4]]){
  const packed=read(join(cars,kind+'.glb'))
  assert.equal(packed.toString('utf8',0,4),'glTF')
  assert.equal(packed.length,packed.readUInt32LE(8))
  const end=20+packed.readUInt32LE(12)
  const file=JSON.parse(packed.toString('utf8',20,end))
  const {spec,screen,numbers,drivers}=JSON.parse(read(join(game,'src/render/coach',kind+'.json')))
  const {lods,quantize,stride,base,mirrors,atlasView,pivots}=file.extras
  assert.deepEqual(numbers,[number,number+1])
  assert.equal(new Set(drivers).size,2)
  assert.equal(id,base)
  assert.equal(mirrors.length,3)
  assert.equal(spec.lamps.length,count)
  assert.equal(spec.exhausts.length,count/2)
  assert.equal(quantize,12000)
  assert.equal(stride,28)
  assert.equal(lods.length,4)
  assert.deepEqual(pivots.wheel.at,spec.wheels[1])
  const atlas=file.bufferViews[atlasView]
  const art=packed.subarray(end+8+atlas.byteOffset,end+8+atlas.byteOffset+atlas.byteLength)
  const mate=read(join(cars,(id+1)+'.webp'))
  for (const map of [art,mate]){
    assert.equal(map.toString('utf8',8,12),'WEBP')
    assert.equal(map.readUInt32LE(4),map.length-8)
  }
  assert(!mate.equals(art))
  const decoded=accessor=>{
    const ref=file.accessors[accessor]
    const ext=file.bufferViews[ref.bufferView].extensions.EXT_meshopt_compression
    assert.equal(ref.count,ext.count)
    const array=Buffer.alloc(ext.count*ext.byteStride)
    const offset=end+8+ext.byteOffset
    MeshoptDecoder.decodeGltfBuffer(array,ext.count,ext.byteStride,packed.subarray(offset,offset+ext.byteLength),ext.mode,ext.filter)
    return array
  }
  const tally=[]
  for(const [li,lod] of lods.entries()){
    if(!li)for(const p of ['tach','speedo','steering','sleeveL','sleeveR','helmet','wheel','glass','enamel','optics','body','cabin'])assert(p in lod)
    const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    let triangles=0
    for(const [name,index] of Object.entries(lod)){
      const part=file.meshes[index].primitives[0]
      const raw=decoded(part.attributes.POSITION)
      const idx=decoded(part.indices)
      triangles+=idx.length/6*(name==='wheel'?4:1)
      const n=raw.length/stride
      assert(n<=65534&&Number.isInteger(n))
      for(let j=0;j<idx.length;j+=2)assert(idx.readUInt16LE(j)<n)
      if(!li&&name==='body')assert.equal(screen.size,n)
      if(li>0)continue
      let radial=0
      for(let i=0;i<raw.length;i+=stride){
        const x=raw.readInt16LE(i)/quantize
        const y=raw.readInt16LE(i+2)/quantize
        const z=raw.readInt16LE(i+4)/quantize
        if(name==='wheel'){radial=Math.max(radial,Math.hypot(y,z));continue}
        for(const [j,a] of [x,y,z].entries()){
          const b=a+(pivots[name]?.at[j]??0)
          lo[j]=Math.min(lo[j],b);hi[j]=Math.max(hi[j],b)
        }
      }
      if(name==='wheel')assert(Math.abs(spec.radius-radial)<.003,'tyre radius')
    }
    tally.push(triangles)
    if(!li){
      assert(Math.abs(hi[0]-lo[0]-spec.width)<.003,'body width')
      assert(Math.abs(hi[2]-lo[2]-spec.length)<.008,'bumper span')
      assert(Math.abs(hi[1]-spec.height)<.003,'roof crown')
    }
  }
  assert(tally.every((v,i)=>v>0&&(!i||v<tally[i-1])))
  assert(tally[0]<300000&&tally[1]<60000&&tally[2]<9000&&tally[3]<3000)
  assert.equal(screen.spans.reduce((sum,v)=>sum+2*v[2],0),4070)
  console.log(kind,'#'+numbers.join('/#'),'triangles',tally.join(' / '))
}
