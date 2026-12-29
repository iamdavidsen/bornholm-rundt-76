import {stripRows} from '../src/fieldData.ts'

/** Take the original atlas's second differences along each row and
 * store differences in the slope between rows, least significant plane
 * first. Boot inverts this while decoding the actual field in place. */
export function packFields(data:Uint8Array,stride:number){
  if(data.length%(5*stride))throw Error('Unexpected island dimensions')
  const n=data.length/5,out=new Uint8Array(data.length)
  const h=new Int16Array(data.buffer,data.byteOffset,n)
  const above=new Int16Array(stride),strip=stripRows*stride
  for(let base=0;base<n;base+=strip){
    const size=Math.min(n-base,strip)
    for(let start=0;start<size;start+=stride){
      let slope=0
      for(let i=0;i<stride;i++){
        const j=start+i
        slope=i<2?h[base+j]:slope+h[base+j]
        const d=(slope-above[i])<<16>>16
        above[i]=slope
        const code=(d<<1)^(d>>15)
        out[2*base+j]=code
        out[2*base+size+j]=code>>8
      }
    }
  }
  for(let field=2;field<5;field++){
    out.set(data.subarray(n*field,n*field+stride),n*field)
    for(let i=n*field+stride;i<n*(field+1);i++)out[i]=data[i]-data[i-stride]
  }
  return out
}
