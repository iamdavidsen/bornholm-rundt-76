/** Check both released packages independently of the Blender working files. */
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import {MeshoptDecoder} from 'meshoptimizer'

const assets=new URL('../../public/cars/',import.meta.url)
const coach=new URL('../../src/render/coach/',import.meta.url)
await MeshoptDecoder.ready

for(const [kind,id,number,count] of [['arrow',28,44,4],['estate',30,91,6]]){
  const packed=read(new URL(kind+'.glb',assets))
  const {spec,screen,numbers,drivers}=JSON.parse(read(new URL(kind+'.json',coach)))
  assert.equal(packed.toString('ascii',0,4),'glTF')
  assert.equal(packed.readUInt32LE(8),packed.length)
  const end=20+packed.readUInt32LE(12)
  const data=JSON.parse(packed.toString('utf8',20,end))
  const bin=packed.subarray(end+8)
  const {extras:profile}=data
  assert.equal(profile.base,id)
  assert.equal(profile.kind,kind)
  assert.equal(profile.stride,28)
  assert.equal(profile.quantize,12000)
  assert.equal(profile.mirrors.length,3)
  assert.deepEqual(numbers,[number,number+1])
  assert.equal(new Set(drivers).size,2)
  assert.deepEqual(profile.wheels,spec.wheels)
  assert.equal(spec.lamps.length,count)
  assert.equal(spec.exhausts.length,2)
  assert.equal(profile.lods.length,4)
  assert.equal(data.meshes.length,17)
  const atlas=data.bufferViews[profile.atlasView]
  const lead=bin.subarray(atlas.byteOffset,atlas.byteOffset+atlas.byteLength)
  const second=read(new URL((id+1)+'.webp',assets))
  for(const image of [lead,second]){
    assert.equal(image.toString('ascii',0,4),'RIFF')
    assert.equal(image.toString('ascii',8,12),'WEBP')
    assert.equal(image.readUInt32LE(4),image.length-8)
  }
  assert.ok(!lead.equals(second),'Race numbers must be distinct')
  assert.ok(spec.lamps.every(p=>p[2]<0))
  assert.ok(spec.exhausts.every(p=>p[2]>0))
  for(const [i,[x,y,z]] of spec.wheels.entries()){
    assert.equal(Math.abs(x)*2,i<2?spec.track:spec.rearTrack)
    assert.equal(y,spec.radius)
    assert.equal(Math.abs(z)*2,spec.wheelbase)
  }
  function unpack(index){
    const view=data.bufferViews[data.accessors[index].bufferView]
    const ext=view.extensions.EXT_meshopt_compression
    const raw=Buffer.alloc(view.byteLength)
    MeshoptDecoder.decodeGltfBuffer(raw,ext.count,ext.byteStride,
      bin.subarray(ext.byteOffset,ext.byteOffset+ext.byteLength),ext.mode,ext.filter)
    return raw
  }
  const triangles=[]
  for(const [level,lod] of profile.lods.entries()){
    let tally=0
    for(const [role,id] of Object.entries(lod)){
      const mesh=data.meshes[id]
      const {indices,attributes}=mesh.primitives[0]
      const positions=unpack(attributes.POSITION)
      const n=positions.length/profile.stride
      const ids=unpack(indices)
      assert.ok(n>0&&n<=65534)
      assert.equal(mesh.name,role)
      if(!level&&role==='body')assert.equal(screen.size,n)
      for(let i=0;i<ids.length;i+=2)assert.ok(ids.readUInt16LE(i)<n)
      for(let offset=0;offset<positions.length;offset+=profile.stride){
        const normal=[8,10,12].map(i=>positions.readInt16LE(offset+i)/32752)
        assert.ok(Math.abs(1-Math.hypot(...normal))<.002)
        const key=(positions.readUInt16LE(offset+24)>>13)+(positions.readUInt16LE(offset+26)>>13)*8
        assert.ok(profile.keys[key])
      }
      tally+=ids.length/6*(role==='wheel'?4:1)
    }
    assert.ok(!level||tally<triangles[level-1]*.5)
    triangles.push(tally)
  }
  const moved=new Set()
  for(const [offset,stride,n] of screen.spans){
    for(let arm=0;arm<2;arm++)for(let i=0;i<n;i++){
      const index=offset+i+arm*stride
      assert.ok(index>=0&&index<screen.size&&!moved.has(index))
      moved.add(index)
    }
  }
  assert.equal(moved.size,4070)
  assert.equal(screen.sill.length,22)
  console.log(kind,numbers,'GLB checked. Triangles per detail level',triangles,'wiper vertices',moved.size)
}

