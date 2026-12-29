export const WIDTH=8192, DEPTH=9216, PITCH=2, STRIDE=WIDTH/PITCH+1

/** Compression layout used only by the static build. Splitting the
 * height planes in strips allows an in-place decode with about 512 KiB of
 * scratch space and identical 5 mm heights at every suspension sample. */
export const stripRows=128

export function restoreFields(h:Int16Array,stride:number){
  const n=h.length,strip=stride*stripRows
  const data=new Uint8Array(h.buffer,h.byteOffset,5*n)
  const low=new Uint8Array(Math.min(n,strip))
  for(let base=0;base<n;base+=strip){
    const size=Math.min(n-base,strip)
    low.set(data.subarray(base*2,base*2+size))
    // The high plane stays ahead of the write cursor until the last cell.
    for(let start=0;start<size;start+=stride){
      let sum=0
      for(let j=start;j<start+stride;j++){
        const point=base+j,code=low[j]|data[base*2+size+j]<<8
        sum+=(code>>1)^-(code&1)
        h[point]=sum+(point<stride?0:h[point-stride])
      }
    }
  }
  for(let field=2;field<5;field++){
    for(let i=field*n+stride;i<(field+1)*n;i++)data[i]+=data[i-stride]
  }
}

export function treeStreams(data:ArrayBuffer,encode=false){
  const bytes=new Uint8Array(data),head=new DataView(data)
  let offset=0
  while(offset<data.byteLength){
    const count=head.getUint32(offset,true),tri=head.getUint32(offset+4,true)
    offset+=8
    if(!count||count%11||!tri||tri%3||offset+count*4+tri*2>bytes.length)throw Error('Incomplete grove data')
    const block=bytes.slice(offset,offset+count*4)
    for(let i=0,k=0;i<44;i++)for(let j=i;j<block.length;j+=44,k++){
      if(encode)bytes[offset+k]=block[j]
      else bytes[offset+j]=block[k]
    }
    offset+=count*4
    const ix=new Uint16Array(data,offset,tri)
    if(encode)for(let j=tri-1;j>0;j--)ix[j]-=ix[j-1]
    else for(let j=1;j<tri;j++)ix[j]+=ix[j-1]
    offset+=((tri+1)&~1)*2
  }
  if(offset!==bytes.length)throw Error('Unexpected grove length')
  return bytes
}
