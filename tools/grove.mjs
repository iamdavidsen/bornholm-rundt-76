/** Compact each nursery mesh and render an eight-view diffuse + irradiance impostor.
 * The bake runs offline in Node so a rebuild needs no browser or graphics driver.
 */
import {readFileSync as read, writeFileSync as write} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {MeshoptSimplifier as simplify} from 'meshoptimizer'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const work=join(dirname(fileURLToPath(import.meta.url)),'.work/forest')
const out=join(work,'next')
const data=JSON.parse(read(join(out,'grove.json'),'utf8'))
const ar=(name,type)=>new type(Uint8Array.from(read(join(work,name))).buffer)
const atlas=ar('shoots.rgba',Uint8Array)
const binary=[]
const stride=11
function writeModel(vertices,indices){
  if(vertices.length/stride>=65535)throw new Error('Nursery tree too large')
  binary.push(Buffer.from(new Uint32Array([vertices.length,indices.length]).buffer))
  binary.push(Buffer.from(vertices.buffer),Buffer.from(indices.buffer))
  if(indices.length%2)binary.push(Buffer.alloc(2))
  return {vertices,indices}
}

function trunk(id){
  const v=ar(id+'.wood',Float32Array),i=ar(id+'.faces',Uint32Array)
  const pine=id.startsWith('pine')
  const bush=id.startsWith('bush')
  // Protect all roots, the trunk silhouette and its continuous cylindrical UVs.
  const protectedVertices=new Uint8Array(v.length/stride)
  protectedVertices.fill(1,0,pine?55*17:(bush?17*12:33*23)+6*3*7)
  const target=Math.min(i.length,(bush?530:pine?2700:4220)*3)
  const [tri]=simplify.simplifyWithAttributes(i,v,stride,v,stride,
    [0,0,0,.0017,.0017,.0017],protectedVertices,target,.038,[])
  const [remap,n]=simplify.compactMesh(tri)
  const packed=new Float32Array(stride*n)
  for(let j=0;j<remap.length;j++){
    const a=remap[j]
    if(a<n)packed.set(v.subarray(j*stride,(j+1)*stride),a*stride)
  }
  return writeModel(packed,new Uint16Array(tri))
}
function leaves(id){
  const vertices=ar(id+'.shoots',Float32Array)
  const rows=id.startsWith('pine')?3:2
  const count=vertices.length/(rows*3*stride)
  const indices=new Uint16Array(count*12*(rows-1))
  for(let j=0;j<count;j++)for(let y=0;y<rows-1;y++){
    const p=(j*rows+y)*3
    indices.set([p,p+1,p+4,p,p+4,p+3,p+1,p+2,p+5,p+1,p+5,p+4],(j*(rows-1)+y)*12)
  }
  return writeModel(vertices,indices)
}
const samples=3,tile=256,w=tile*samples
const channels=7
const angles=Array.from({length:8},(_,j)=>Math.PI*j/4)
const sine=angles.map(Math.sin),cosine=angles.map(Math.cos)
function raster(entry,wood,foliage){
  const h=entry.height*samples
  const pixels=new Uint8ClampedArray(w*h*channels)
  const frame=new Uint8ClampedArray(8*tile*entry.height*channels)
  const depth=new Float32Array(w*h)
  const bark=entry.name.startsWith('pine')?[106,92,77]:[120,109,96]
  const centre=(entry.top+entry.bottom)*.5
  const radius=(entry.top-entry.bottom)*.5
  const elevation=.43,horizontal=Math.sqrt(1-elevation*elevation)
  const extent=radius*horizontal+entry.radius*elevation
  function render({vertices,indices},angle,isLeaf,sun=false){
    const c=Math.cos(angle),s=Math.sin(angle)
    const v=vertices.slice()
    for(let i=0;i<v.length;i+=stride){
      const x=v[i],z=v[i+2],nx=v[i+3],nz=v[i+5]
      v[i]=w*(.5+.5*(x*c-z*s)/entry.radius)
      const y=v[i+1]-centre,q=x*s+z*c
      v[i+1]=h*(.5-.5*(sun?(y*horizontal-q*elevation)/extent:y/radius))
      v[i+2]=sun?q*horizontal+y*elevation:q
      v[i+3]=nx*c-nz*s;v[i+5]=nx*s+nz*c
      // Convert per-vertex irradiance into the output colour space for this bake.
      for(let j=8;j<11;j++)v[i+j]=Math.sqrt(Math.max(0,v[i+j]))
    }
    for(let i=0;i<indices.length;i+=3){
      const a=indices[i]*stride,b=indices[i+1]*stride,d=indices[i+2]*stride
      const x=v[a],y=v[a+1],bx=v[b]-x,by=v[b+1]-y,dx=v[d]-x,dy=v[d+1]-y
      const det=bx*dy-by*dx
      if(Math.abs(det)<.00001)continue
      const x0=Math.max(0,Math.floor(Math.min(x,v[b],v[d])))
      const x1=Math.min(w,Math.ceil(Math.max(x,v[b],v[d])))
      const y0=Math.max(0,Math.floor(Math.min(y,v[b+1],v[d+1])))
      const y1=Math.min(h,Math.ceil(Math.max(y,v[b+1],v[d+1])))
      for(let j=y0;j<y1;j++)for(let k=x0;k<x1;k++){
        const u=((k+.5-x)*dy-(j+.5-y)*dx)/det
        const l=(bx*(j+.5-y)-by*(k+.5-x))/det
        const t=1-u-l
        if(u<0||l<0||t<0)continue
        const off=j*w+k
        const z=v[a+2]*t+v[b+2]*u+v[d+2]*l
        if(z<depth[off])continue
        let col=bark,tex=0
        if(isLeaf){
          const tx=(v[a+6]*t+v[b+6]*u+v[d+6]*l)*2048|0
          const ty=(1-v[a+7]*t-v[b+7]*u-v[d+7]*l)*2048|0
          tex=4*(ty*2048+tx);col=atlas
          if(col[tex+3]<102)continue
        }
        depth[off]=z
        if(sun)continue
        const p=off*channels
        pixels[p+3]=255
        for(let q=0;q<3;q++){
          const intensity=v[a+8+q]*t+v[b+8+q]*u+v[d+8+q]*l
          pixels[p+q]=col[tex+q]*intensity
          const normal=v[a+3+q]*t+v[b+3+q]*u+v[d+3+q]*l
          pixels[p+4+q]=normal*126+128
        }
      }
    }
  }
  // Sample the transmission of the whole tree at eight solar azimuths.
  // Fit the first circular harmonic in the facing plane of the billboard.
  // This includes light lost to *other* branches, avoiding the abrupt change
  // in brightness when a tree leaves the live shadow map.
  const maps=angles.map(angle=>{
    depth.fill(-Infinity)
    render(wood,angle,false,true)
    render(foliage,angle,true,true)
    return depth.slice()
  })
  function irradiance(view){
    const bias=.012*radius
    for(let i=0;i<depth.length;i++){
      const z=depth[i]
      if(z===-Infinity)continue
      const p=i*channels
      const nx=(pixels[p+4]-128)/126
      const ny=(pixels[p+5]-128)/126
      const nz=(pixels[p+6]-128)/126
      const x=((i%w+.5)/w-.5)*2*entry.radius
      const y=(.5-((i/w|0)+.5)/h)*2*radius
      let total=0,right=0,front=0
      for(let j=0;j<8;j++){
        const c=cosine[j],s=sine[j]
        const v=x*s+z*c
        const u=(.5+.5*(x*c-z*s)/entry.radius)*w|0
        const t=(.5-.5*(y*horizontal-v*elevation)/extent)*h|0
        const map=maps[(view+j)&7],off=t*w+u
        const ray=v*horizontal+y*elevation+bias
        const visibility=((map[off]<=ray)+(map[off+2]<=ray)+(map[off+2*w]<=ray)+(map[off-1-w]<=ray))*.25
        const facing=(nx*s+nz*c)*horizontal+ny*elevation
        const incident=Math.max(0,.25+.75*facing)+Math.max(0,-facing)*.28+.055
        const value=incident*visibility
        total+=value;right+=s*value;front+=c*value
      }
      pixels[p+4]=128+right*51
      pixels[p+5]=total*42
      pixels[p+6]=128+front*51
    }
  }
  const sum=new Float32Array(channels)
  for(let j=0;j<8;j++){
    pixels.fill(0);depth.fill(-Infinity)
    const angle=Math.PI*j/4
    render(wood,angle,false)
    render(foliage,angle,true)
    irradiance(j)
    for(let y=0;y<entry.height;y++)for(let x=0;x<tile;x++){
      sum.fill(0)
      const off=(y*8*tile+j*tile+x)*channels
      for(let oy=0;oy<samples;oy++)for(let ox=0;ox<samples;ox++){
        const p=((y*samples+oy)*w+x*samples+ox)*channels
        for(let q=0;q<channels;q++)sum[q]+=pixels[p+q]
      }
      if(sum[3]>0)for(let q=0;q<channels;q++){
        frame[off+q]=q===3?sum[q]/(samples*samples):sum[q]*255/sum[3]
      }
    }
  }
  write(join(work,entry.name+'.canopy'),frame)
}
await simplify.ready
for(const entry of data){
  const wood=trunk(entry.name),foliage=leaves(entry.name)
  console.log(entry.name,wood.indices.length/3,foliage.indices.length/3,'triangles in wood and foliage')
  raster(entry,wood,foliage)
}
write(join(out,'trees.bin.gz'),gzipSync(Buffer.concat(binary),{level:8}))
