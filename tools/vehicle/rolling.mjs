/**
 * Polar exposures of the original ten wheel faces. Run from game/ with
 * node tools/vehicle/rolling.mjs. ImageMagick is used only as a WebP codec.
 * The body files are read-only inputs. No fixed-colour car image is baked.
 */
import {readFileSync,statSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {MeshoptDecoder} from 'meshoptimizer'

const root=join(dirname(fileURLToPath(import.meta.url)),'../../public/cars')
const cars=['gt','rs','rally','wedge','dune','pickup','sprint','muscle','arrow','estate']
const width=256,rows=128,bands=5,period=width-2,maxRadius=.4096
const atlasWidth=width*2,atlasHeight=rows*bands*Math.ceil(cars.length/2)
const result=Buffer.alloc(atlasWidth*atlasHeight*4)
const side=1024,axis=side*.5,ppm=axis/maxRadius
const byte=x=>Math.round(Math.max(0,Math.min(1,x))*255)
const linear=Float32Array.from({length:256},(_,i)=>i<=10?i/(255*12.92):((i/255+.055)/1.055)**2.4)
await MeshoptDecoder.ready
const scratch=mkdtempSync(join(tmpdir(),'bornholm-wheel-'))
const pixels=join(scratch,'raw')
process.on('exit',()=>{
  if(existsSync(pixels))unlinkSync(pixels)
  rmdirSync(scratch)
})

function decode(car){
  const raw=readFileSync(join(root,car+'.glb'))
  const size=raw.readUInt32LE(12),base=size+28
  const gltf=JSON.parse(raw.subarray(20,20+size).toString())
  const {keys,atlasView,lods,stride,quantize,orm}=gltf.extras
  function read(accessor){
    const data=gltf.bufferViews[gltf.accessors[accessor].bufferView].extensions.EXT_meshopt_compression
    const {count,byteOffset,byteLength,byteStride,mode,filter}=data
    const bytes=Buffer.alloc(count*byteStride)
    MeshoptDecoder.decodeGltfBuffer(bytes,count,byteStride,raw.subarray(base+byteOffset,base+byteOffset+byteLength),mode,filter)
    return bytes
  }
  const {attributes,indices}=gltf.meshes[lods[0].wheel].primitives[0]
  const v=read(attributes.POSITION),tris=read(indices)
  const points=[]
  for(let i=0;i<v.length;i+=stride){
    const slot=(v.readUInt16LE(i+24)>>13)+8*(v.readUInt16LE(i+26)>>13)
    points.push({x:v.readInt16LE(i)/quantize,
      y:v.readInt16LE(i+2)/quantize*ppm+axis-.5,z:v.readInt16LE(i+4)/quantize*ppm+axis-.5,
      ao:v[i+20]/255,u:v.readUInt16LE(i+16)/65535,v:v.readUInt16LE(i+18)/65535,
      key:keys[slot],metal:orm[slot][2]/255})
  }
  const view=gltf.bufferViews[atlasView]
  writeFileSync(pixels,raw.subarray(base+view.byteOffset,base+view.byteOffset+view.byteLength))
  const image=execFileSync('magick',['webp:'+pixels,'-alpha','off','-resize','1024x1024!','-depth','8','rgb:-'],{
    maxBuffer:1024**2*4,timeout:15000})
  return {points,indices:new Uint16Array(tris.buffer,tris.byteOffset,tris.byteLength/2),image}
}

// Orthographic visibility of the instrumented outer (+X) side. The
// original 3D tyre, hub, valve, brake and lip still produce the silhouette,
// foreshortening, contact, shadow and lighting at runtime.
function raster(car){
  const {points,indices,image}=decode(car)
  const depth=new Float32Array(side*side).fill(-1)
  const pixels=new Float32Array(side*side*4)
  for(let i=0;i<indices.length;i+=3){
    const a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]]
    const s=b.y-a.y,t=b.z-a.z,u=c.y-a.y,v=c.z-a.z
    const det=s*v-t*u
    if(Math.abs(det)<.001)continue
    const loY=Math.ceil(Math.min(a.y,b.y,c.y)),hiY=Math.floor(Math.max(a.y,b.y,c.y))
    const loZ=Math.ceil(Math.min(a.z,b.z,c.z)),hiZ=Math.floor(Math.max(a.z,b.z,c.z))
    for(let z=loZ;z<=hiZ;z++)for(let y=loY;y<=hiY;y++){
      const m=((y-a.y)*v-(z-a.z)*u)/det,n=((z-a.z)*s-(y-a.y)*t)/det
      const l=1-m-n
      if(Math.min(m,n,l)<0)continue
      const k=z*side+y,x=a.x*l+b.x*m+c.x*n
      if(x<depth[k])continue
      depth[k]=x
      const shade=a.ao*l+b.ao*m+c.ao*n
      const inkX=(a.u*l+b.u*m+c.u*n)*1024,inkY=(a.v*l+b.v*m+c.v*n)*1024
      const start=3*(Math.floor(inkX)+1024*Math.floor(inkY))
      const glow=.239*linear[image[start]]+.679*linear[image[start+1]]+.082*linear[image[start+2]]
      // Retain separate coefficients for paint and bronze. Team mates
      // use the actual swatches in their own liveries in the shader.
      const paint=a.key==='wheelpaint',bronze=a.key==='bronze'
      pixels[k*4]=paint||bronze?0:glow*shade
      pixels[k*4+1]=paint?shade:0
      pixels[k*4+2]=bronze?shade:0
      pixels[k*4+3]=a.metal
    }
  }
  return pixels
}

// Integrate each circular shutter in linear light. Sigma matches the
// second moment of a box shutter with a slight softening at the edges.
const kernels=Array.from({length:bands},(_,i)=>{
  const sigma=.337*.133*2**i*period/(2*Math.PI)
  const k=Math.min(period>>1,Math.ceil(sigma*3.35))
  const taps=Array.from({length:2*k+1},(_,n)=>Math.exp(-.5*((n-k)/sigma)**2))
  const sum=taps.reduce((a,b)=>a+b)
  return taps.map((v,n)=>[n-k,v/sum])
})
for(const [id,name] of cars.entries()){
  const image=raster(name)
  const row=new Float32Array(period*4)
  const column=id%2*width,top=(id>>1)*rows*bands
  for(let y=0;y<rows;y++){
    row.fill(0)
    for(let a=0;a<period*6;a++){
      const angle=Math.PI*2*((a+.5)/(period*6)-.5)
      const u=Math.cos(angle),v=Math.sin(angle)
      for(let j=0;j<4;j++){
        const r=(y+(j+.5)/4)*axis/rows
        const src=(Math.floor(axis+u*r)+side*Math.floor(axis+v*r))*4
        const dst=Math.floor(a/6)*4
        for(let c=0;c<4;c++)row[dst+c]+=image[src+c]/24
      }
    }
    for(let b=0;b<bands;b++){
      const taps=kernels[b]
      for(let x=0;x<width;x++){
        let luma=0,paint=0,bronze=0,metal=0
        for(const [delta,w] of taps){
          const i=4*((x-1+period+delta)%period)
          luma+=row[i]*w;paint+=row[i+1]*w;bronze+=row[i+2]*w;metal+=row[i+3]*w
        }
        const d=((top+y+b*rows)*atlasWidth+column+x)*4
        result[d]=byte(Math.sqrt(luma))
        result[d+1]=byte(paint)
        result[d+2]=byte(bronze)
        result[d+3]=1+Math.round(.996*byte(metal))
      }
    }
  }
}
const destination=join(root,'rolling.webp')
writeFileSync(pixels,result)
execFileSync('magick',['-size',atlasWidth+'x'+atlasHeight,'-depth','8','rgba:'+pixels,
  '-define','webp:lossless=true','-quality','82',destination],{timeout:30000})
console.log(cars.length,'wheel profiles',atlasWidth,atlasHeight,statSync(destination).size)
