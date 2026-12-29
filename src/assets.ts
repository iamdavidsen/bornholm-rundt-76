/** Local development, maintenance tools and the distributed site use the
 * same model data. A host might already have decoded Content-Encoding. */
export const compressedSite=import.meta.env?.PROD===true

/** Start inflating as bytes arrive. A .gz can be transparent on one host
 * and a literal file on another. Probe the magic, even if split over chunks. */
export async function unpack(body:ReadableStream<Uint8Array<ArrayBuffer>>,expected?:number){
  const reader=body.getReader(),head=new Uint8Array(2)
  const prefix:Uint8Array<ArrayBuffer>[]=[]
  let n=0
  while(n<2){
    const chunk=await reader.read()
    if(chunk.done)break
    if(!chunk.value.length)continue
    head.set(chunk.value.subarray(0,2-n),n)
    n+=chunk.value.length
    prefix.push(chunk.value)
  }
  const bytes=new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(ctrl){for(const p of prefix)ctrl.enqueue(p)},
    async pull(ctrl){
      const item=await reader.read()
      if(item.done)ctrl.close()
      else ctrl.enqueue(item.value)
    },
    cancel:reason=>reader.cancel(reason)
  })
  const raw=head[0]===31&&head[1]===139?bytes.pipeThrough(new DecompressionStream('gzip')):bytes
  if(!expected)return new Response(raw).arrayBuffer()
  // The island unpacks to 94 MB. Write into the final heightfield buffer
  // instead of building a second copy in a Response.
  const dst=new Uint8Array(expected),source=raw.getReader()
  let cursor=0
  for(;;){
    const {value,done}=await source.read()
    if(done)break
    if(cursor+value.length>expected){await source.cancel();throw Error('Surplus island data')}
    dst.set(value,cursor)
    cursor+=value.length
  }
  if(cursor!==expected)throw Error('Incomplete island data')
  return dst.buffer
}

export async function binary(url:string,expected?:number){
  const res=await fetch(url)
  if(!res.ok||!res.body)throw Error('Missing '+url+' ('+res.status+')')
  return url.endsWith('.gz')?unpack(res.body,expected):res.arrayBuffer()
}

export function buildings(data:ArrayBuffer){
  const index=new DataView(data)
  if(index.byteLength<8||index.getUint32(0)!==0x42373641)throw Error('Missing building index')
  let cursor=index.getUint32(4,true)
  const list:[string,number][]=JSON.parse(new TextDecoder().decode(new Uint8Array(data,8,cursor-8)))
  const files=new Map<string,ArrayBuffer>()
  for(const [name,size] of list){
    if(size<12||cursor+size>data.byteLength||index.getUint32(cursor)!==0x676c5446||
       index.getUint32(cursor+8,true)!==size||files.has(name))throw Error('Invalid building model '+name)
    files.set(name,data.slice(cursor,cursor+size))
    cursor+=size
  }
  if(cursor!==data.byteLength)throw Error('Invalid building pack')
  return files
}
