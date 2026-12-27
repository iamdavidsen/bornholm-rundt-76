import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'

export interface Exposure {
  vertices:Float32Array
  joints:Uint8Array
  indices:Uint16Array[]
}

/** One shared vertex pool per section. The 12 byte records have signed
 * positions in millimetre-scale local coordinates, an octahedral normal
 * and four material weights. All seams share a global quantization grid. */
export async function decodeStone(data:ArrayBuffer){
  await MeshoptDecoder.ready
  const head=new DataView(data)
  let cursor=0
  function word(){const n=head.getInt32(cursor,true);cursor+=4;return n}
  function bytes(n:number){const a=new Uint8Array(data,cursor,n);cursor+=n;return a}
  if(word()!==0x34374842)throw Error('Incorrect granite data. Reload the page to try again.')
  const models=word(),sections=word(),plantCount=word()
  const roots=new Float32Array(data,cursor,plantCount*4).slice()
  cursor+=roots.byteLength
  function read():Exposure{
    const x=word(),y=word(),z=word(),count=word()
    const block=new Uint8Array(count*12)
    MeshoptDecoder.decodeVertexBuffer(block,count,12,bytes(word()))
    const short=new Int16Array(block.buffer),oct=new Int8Array(block.buffer)
    const vertices=new Float32Array(count*6)
    const joints=new Uint8Array(count*4)
    for(let i=0,k=0;i<count;i++,k+=6){
      vertices[k]=x+short[k]/512
      vertices[k+1]=y+short[k+1]/512
      vertices[k+2]=z+short[k+2]/512
      const u=oct[k*2+6]/127,v=oct[k*2+7]/127
      const nz=1-Math.abs(u)-Math.abs(v),t=Math.max(0,-nz)
      const nx=u+(u<0?t:-t),ny=v+(v<0?t:-t)
      const inv=1/Math.sqrt(nx*nx+ny*ny+nz*nz)
      vertices[k+3]=nx*inv
      vertices[k+4]=ny*inv
      vertices[k+5]=nz*inv
      for(let j=0;j<4;j++)joints[4*i+j]=block[2*k+8+j]
    }
    const indices=Array.from({length:3},()=>{
      const count=word(),a=new Uint16Array(count)
      MeshoptDecoder.decodeIndexBuffer(new Uint8Array(a.buffer),count,2,bytes(word()))
      return a
    })
    return {vertices,joints,indices}
  }
  const scans=Array.from({length:models},read)
  const faces=Array.from({length:sections},read)
  if(cursor!==data.byteLength)throw Error('Incomplete granite data.')
  return {roots,scans,faces}
}
