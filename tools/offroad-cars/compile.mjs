// Portable, compressed glTF 2.0. Default marque art is embedded. Additional
// race numbers reuse the same four sets of geometry and replace one image.
import { readFileSync as read, writeFileSync as write, copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, crc32 } from 'node:zlib'
import { MeshoptEncoder } from 'meshoptimizer'

const here=dirname(fileURLToPath(import.meta.url))
const work=join(here,'.work')
const dest=join(here,'../../public/cars')
const tables=JSON.parse(read(join(work,'tables.json')))
const keys=tables.keys
const optics=new Set(['beam','brake','ruby','amber','reflector'])
const quantize=12000
const stride=28
const version='EXT_meshopt_compression'
const webp='EXT_texture_webp'
const coat='KHR_materials_clearcoat'
const clamp=(v,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v))
const pad=n=>Math.ceil(n/4)*4
const two=n=>String(n).padStart(2,'0')
const n32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
await MeshoptEncoder.ready
mkdirSync(dest,{recursive:true})

function tablePNG(colors) {
  function block(name,bytes) {
    const payload=Buffer.concat([Buffer.from(name),bytes])
    return Buffer.concat([n32(bytes.length),payload,n32(crc32(payload))])
  }
  const header=Buffer.concat([n32(8),n32(8),Buffer.from([8,2,0,0,0])])
  const pixels=Buffer.alloc(25*8)
  colors.forEach((v,i)=>pixels.set(v,25*Math.floor(i/8)+3*(i%8)+1))
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),block('IHDR',header),block('IDAT',deflateSync(pixels)),block('IEND',Buffer.alloc(0))])
}

function printUv(key,u,v,k) {
  // Corresponds to the film atlas regions in maps.py.
  if (key==='badge') return [u,.75*v]
  if (key==='reg') return [(.52+.20*u),(.755+.069*v)]
  if (key==='bodyprint') return [u,.75*v]
  if (key==='ink') return [(1028+(u-.5)*1008)/2048,(1540+v*1024)/2048]
  if (key==='pilotprint') return [(1028+u*504)/2048,(1844+v*512)/2048]
  if (key==='glovepalm') return [(1028+clamp(u)*248)/2048,(1884+clamp(v)*160)/2048]
  if (key==='sidewall'||key==='instruments') return [(4+1016*u)/2048,(1540+504*v)/2048]
  if (optics.has(key)||key==='gearlabel') return [(1541+64*(k%8)+54*u)/2048,(1541+64*Math.floor(k/8)+54*v)/2048]
  return [(1568+64*(k%8))/2048,(1568+64*Math.floor(k/8))/2048]
}

class Geometry {
  constructor(role,pivot) {
    this.role=role
    this.pivot=pivot
    this.rows=[]
    this.indices=[]
    this.wipers=new Map()
  }
  vertex(key,x,y,z,nx,ny,nz,u,v,shade,surface=[0,0,1,0]) {
    const k=keys.indexOf(key)
    if (k<0) throw Error(key)
    let tex=printUv(key,u,v,k)
    if (key==='mirrorfilm'){
      const center=Math.abs(x)<.3
      tex=center?[(1284+248*u)/2048,(1884+66*(1.-v))/2048]:
        [((x>0?1412:1284)+120*u)/2048,(1962+80*(1.-v))/2048]
      shade=.89
    }
    const normal=Math.hypot(nx,ny,nz)
    if (normal<.001) {nx=0;ny=1;nz=0}
    else {nx/=normal;ny/=normal;nz/=normal}
    let color=[shade,shade,shade]
    if(this.role==='glass') {
      if(key==='glass'){
        color=[.033,.070,.089]
        surface[3]=surface[3] ? 170 : 0
      } else {
        color=z>0 ? [.177,.006,.003] : [.413,.366,.282]
        surface[3]=z>0 ? 85 : 255
      }
      tex=[u,v]
    } else if(this.role==='optics') {
      surface[3]=surface[3] ? (key==='beam'?255:170) : (key==='brake'?85:0)
    } else if(this.role==='wheel'){
      surface[3]=['tread','tyre','sidewall'].includes(key)?255:128
    } else if(['cabin','steering','sleeveL','sleeveR','helmet'].includes(this.role)){
      surface[0]=['hide','leather','glove','glovepalm'].includes(key)?255:0
      surface[1]=['suit','cloth','web','weft','thread','belt'].includes(key)?255:0
      surface[2]=key==='instruments'?255:0
      surface[3]=['mirrorfilm','gearlabel','ink','instruments','pilotprint'].includes(key)?255:0
    }
    const slotX=(k%8)+.5+(optics.has(key)?.787*(u-.5):0)
    const slotY=Math.floor(k/8)+.5+(optics.has(key)?.787*(v-.5):0)
    this.rows.push([x-this.pivot[0],y-this.pivot[1],z-this.pivot[2],nx,ny,nz,...tex,...color,slotX,slotY,...surface])
  }
  copy(piece,raw,shade,wear) {
    const base=this.rows.length
    const {role,key,nv,ni,offset}=piece
    if(role.startsWith("blade")||role.startsWith("link"))this.wipers.set(role+key,[base,nv])
    const v=new Float32Array(raw.buffer,raw.byteOffset+offset,nv*9)
    const i=new Uint32Array(raw.buffer,raw.byteOffset+offset+nv*36,ni)
    for (let j=0;j<v.length;j+=9) {
      const id=v[j+8],o=id*4
      this.vertex(key,v[j],v[j+1],v[j+2],v[j+3],v[j+4],v[j+5],v[j+6],v[j+7],shade[id],
                  [wear[o],wear[o+1],wear[o+2],wear[o+3]])
    }
    for (const id of i) this.indices.push(base+id)
  }
  // Tires below ~25 pixels need round silhouettes more than tiny screws.
  // Generate closed, concentric LOD wheels instead of pruning each spoke.
  distantWheel(origin,width,segments) {
    const [ox,oy,oz]=origin,s=Math.sign(ox),R=oy
    const rings=[
      ['tyre',-.97,.001,-1,0],['tyre',-.97,.95,-.45,.89],
      ['tread',.75,1,0,1],['sidewall',.93,.949,.48,.88],
      ['sidewall',1,.736,1,0],['sidewall',.95,.619,1,0],['alloy',.97,.585,1,0],
      ['wheelpaint',.8,.519,.82,-.48],['wheelpaint',.94,.013,1,0],
    ]
    for(let n=0;n<rings.length-1;n++) {
      const base=this.rows.length
      for (let j=0;j<segments;j++) {
        const a=j*2*Math.PI/segments, b=Math.cos(a),c=s*Math.sin(a)
        for(let l=0;l<=1;l++) {
          const [k,x,r,dx,dr]=rings[n+l]
          this.vertex(rings[n][0],ox+s*x*width,oy+R*r*b,oz+R*r*c,dx*s,dr*b,dr*c,.25-.25*r*c*s,.25-.25*r*b,
            n===7?(j%2 ? .237:.842):n===6?.79:.84)
        }
        const u=base+j*2,v=base+((j+1)%segments)*2
        this.indices.push(u,v,u+1,u+1,v,v+1)
      }
    }
  }
  encode() {
    const src=Uint32Array.from(this.indices)
    if (src.some(i=>i>=this.rows.length)) throw Error('Out-of-range index '+this.role)
    const [ids,n]=MeshoptEncoder.reorderMesh(src,true,true)
    if(this.wipers.size){
      const spans=[]
      for(const tag of this.wipers.keys()){
        const type=tag.startsWith('blade')?'blade':'link'
        if(tag[type.length]!=='L')continue
        const material=tag.slice(type.length+1)
        const [start,count]=this.wipers.get(type+'L'+material)
        const [second,b]=this.wipers.get(type+'R'+material)
        if(count!==b)throw Error('Mismatched blades')
        const ranges=[]
        for(let i=0;i<count;i++){
          const a=ids[start+i],b1=ids[second+i]
          const previous=ranges.at(-1)
          if(a>=n||b1>=n)throw Error('Missing wiper vertex')
          if(previous&&previous[0]+previous[2]===a&&previous[1]===b1-a)previous[2]++
          else ranges.push([a,b1-a,1,type==='link'?1:0])
        }
        // Collapse spatially adjacent meshopt ranges, including shuffled sections.
        const sorted=ranges.sort((a,b)=>a[0]-b[0])
        for(const row of sorted){
          const prev=spans.at(-1)
          if(prev&&prev[0]+prev[2]===row[0]&&prev[1]===row[1]&&prev[3]===row[3])prev[2]+=row[2]
          else spans.push(row)
        }
      }
      this.screen={spans,size:n}
    }
    const data=Buffer.alloc(n*stride)
    const lo=[1e6,1e6,1e6],hi=[-1e6,-1e6,-1e6]
    for (let i=0;i<ids.length;i++) {
      if (ids[i]>=n) continue
      const t=ids[i]*stride
      const v=this.rows[i]
      for(let j=0;j<3;j++) {
        const pos=Math.round(v[j]*quantize)
        if (!Number.isFinite(pos))throw Error('Nonfinite coordinate')
        lo[j]=Math.min(lo[j],pos);hi[j]=Math.max(hi[j],pos)
        data.writeInt16LE(pos,t+j*2)
        data.writeInt16LE(Math.round(v[j+3]*2047)*16,t+8+j*2)
        data[t+20+j]=Math.round(255*clamp(v[j+8]))
      }
      data.writeUInt16LE(Math.round(65535*clamp(v[6])),t+16)
      data.writeUInt16LE(Math.round(65535*clamp(v[7])),t+18)
      data.writeUInt16LE(Math.round(v[11]*8192),t+24)
      data.writeUInt16LE(Math.round(v[12]*8192),t+26)
      // Reuse alignment padding in the two SHORT VEC3s. Standard glTF
      // importers see the unaltered attributes; the realtime materials get
      // four additional UNORM8 masks with no change to the stream stride.
      data[t+6]=v[13];data[t+7]=v[14];data[t+14]=v[15];data[t+15]=v[16]
    }
    if (n>65534)throw Error('Split draw '+this.role+' ('+n+' vertices)')
    return {data,n,lo,hi,index:Uint16Array.from(src)}
  }
}

class Glb {
  constructor(kind,info) {
    this.bytes=[]
    this.offset=0
    this.unpacked=0
    this.info=info
    const flags=[version,'KHR_mesh_quantization',webp]
    const orm=tables.orm[kind]
    this.json={
      asset:{version:'2.0',generator:'Bornholm Rundt 1976 / original film vehicle conversion'},
      scene:0,scenes:[],nodes:[],meshes:[],materials:[],images:[],accessors:[],
      samplers:[{magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071},{magFilter:9728,minFilter:9728,wrapS:33071,wrapT:33071}],
      textures:[],buffers:[],bufferViews:[],extensionsUsed:[...flags,coat],extensionsRequired:flags,
      extras:{kind,base:info.base,quantize,stride,keys,orm,pivots:info.pivots,mirrors:info.mirrors,
        widthRatio:info.widthRatio,wheels:info.wheels,lods:[]}
    }
    const livery=this.raw(read(join(work,two(info.base)+'.webp')))
    const tint=tablePNG(orm)
    const beam=tablePNG(keys.map(k=>({beam:[232,171,74],brake:[65,1,0],ruby:[31,0,0],hot:[218,49,6],reflector:[106,83,36]})[k]||[0,0,0]))
    const j=this.json
    j.extras.atlasView=livery
    j.images.push({mimeType:'image/webp',bufferView:livery},{mimeType:'image/png',bufferView:this.raw(tint)},{mimeType:'image/png',bufferView:this.raw(beam)})
    j.textures.push({sampler:0,extensions:{[webp]:{source:0}}},{sampler:1,source:1},{sampler:1,source:2})
    j.materials.push({
      name:'Racing enamel, metal trim and cockpit',doubleSided:true,
      pbrMetallicRoughness:{baseColorTexture:{index:0},metallicRoughnessTexture:{index:1,texCoord:1}},
      emissiveFactor:[1,1,1],emissiveTexture:{index:2,texCoord:1},
      extensions:{[coat]:{clearcoatFactor:.67,clearcoatTexture:{index:1,texCoord:1},clearcoatRoughnessFactor:.162}}
    },{
      name:'Glazing and fluted lenses',doubleSided:true,alphaMode:'BLEND',
      pbrMetallicRoughness:{baseColorFactor:[1,1,1,.284],metallicFactor:.37,roughnessFactor:.112}
    })
  }
  append(data) {
    const start=this.offset
    this.bytes.push(data)
    if(pad(data.length)>data.length) this.bytes.push(Buffer.alloc(pad(data.length)-data.length))
    this.offset+=pad(data.length)
    return start
  }
  raw(data) {
    return this.json.bufferViews.push({buffer:0,byteOffset:this.append(data),byteLength:data.length})-1
  }
  packed(data,count,size,mode) {
    const encoded=MeshoptEncoder.encodeGltfBuffer(data,count,size,mode)
    const ext={buffer:0,byteOffset:this.append(encoded),byteLength:encoded.length,byteStride:size,count,mode,filter:'NONE'}
    const target=mode==='ATTRIBUTES'?34962:34963
    const view={buffer:1,byteOffset:this.unpacked,byteLength:data.length,target,extensions:{[version]:ext}}
    if(target===34962)view.byteStride=size
    this.unpacked+=pad(data.length)
    return this.json.bufferViews.push(view)-1
  }
  mesh(geo) {
    const {data,n,lo,hi,index}=geo.encode()
    const vertices=this.packed(data,n,stride,'ATTRIBUTES')
    const elements=this.packed(new Uint8Array(index.buffer),index.length,2,'TRIANGLES')
    const accessor=(type,componentType,byteOffset,extra={})=>this.json.accessors.push({
      bufferView:vertices,byteOffset,componentType,normalized:true,count:n,type,...extra
    })-1
    const attr={
      POSITION:accessor('VEC3',5122,0,{min:lo,max:hi}),
      NORMAL:accessor('VEC3',5122,8),
      TEXCOORD_0:accessor('VEC2',5123,16),
      COLOR_0:accessor('VEC3',5121,20),
      TEXCOORD_1:accessor('VEC2',5123,24)
    }
    const indexAccessor=this.json.accessors.push({bufferView:elements,componentType:5123,count:index.length,type:'SCALAR'})-1
    return this.json.meshes.push({
      name:geo.role,primitives:[{attributes:attr,indices:indexAccessor,material:geo.role==='glass'?1:0}]
    })-1
  }
  add(level,parts) {
    const info=this.info
    const spec={}
    const j=this.json
    const node=n=>j.nodes.push(n)-1
    const cabin=[]
    const wheels=[]
    const scale=32767/quantize
    for (const p of parts.values()) {
      const mesh=this.mesh(p)
      if(p.screen)Object.assign(this.info.coach.screen,p.screen)
      spec[p.role]=mesh
      if(p.role==='wheel'){
        for(let i=0;i<4;i++) {
          const name=['FL','FR','RL','RR'][i]
          const w=i>=2?info.widthRatio:1
          const spin=node({name:'Axle '+name,children:[node({
            name:'Rim '+name,rotation:i%2?[0,0,0,1]:[0,1,0,0],scale:[scale*w,scale,scale],mesh
          })]})
          wheels.push(node({name:'Steer '+name,translation:info.wheels[i],children:[spin]}))
        }
      } else {
        cabin.push(node({name:p.role,translation:p.pivot,scale:[scale,scale,scale],mesh}))
      }
    }
    const body=node({name:'Suspension',children:[...cabin,...wheels]})
    const root=node({name:info.body+' / '+level,children:[body]})
    j.scenes.push({name:level,nodes:[root]})
    j.extras.lods.push(spec)
  }
  write(name) {
    const j=this.json
    j.buffers=[{byteLength:this.offset},{byteLength:this.unpacked,extensions:{[version]:{fallback:true}}}]
    const raw=Buffer.from(JSON.stringify(j))
    const json=Buffer.concat([raw,Buffer.alloc(pad(raw.length)-raw.length,32)])
    const header=Buffer.alloc(20)
    const binary=Buffer.alloc(8)
    header.write('glTF')
    header.writeUInt32LE(2,4)
    header.writeUInt32LE(28+json.length+this.offset,8)
    header.writeUInt32LE(json.length,12)
    header.write('JSON',16)
    binary.writeUInt32LE(this.offset)
    binary.write('BIN\0',4)
    const bytes=Buffer.concat([header,json,binary,...this.bytes])
    write(name,bytes)
    console.log(this.info.body,'GLB',Math.round(bytes.length/1024),'KiB',Math.round(this.unpacked/1024),'KiB geometry',j.meshes.length,'meshes')
  }
}

function build(kind) {
  const dir=join(work,kind)
  const info=JSON.parse(read(join(dir,'source.json')))
  const levels=JSON.parse(read(join(dir,'reduced.json')))
  const raw=read(join(dir,'reduced.bin'))
  const ao=read(join(dir,'ao.bin'))
  const wear=read(join(dir,'finish.bin'))
  if(ao.length!==wear.length||wear.length!==info.pieces.reduce((n,p)=>n+4*p.nv,0))throw Error('Stale occlusion or finish data '+kind)
  const shade=new Float32Array(ao.buffer,ao.byteOffset,ao.length/4)
  const glb=new Glb(kind,info)
  for(const [l,lod] of levels.entries()) {
    const parts=new Map()
    for(const source of lod.pieces) {
      const p={...source}
      let role=p.role
      if(l>=2&&role==='wheel')continue
      if(l===0 && (['screen','exterior','deck','seal','arch','stud','detail'].includes(role)||role.startsWith('blade')||role.startsWith('link'))) {
        if(['bodyprint','paint','stripe','blue'].includes(p.key))role='enamel'
        else if(['shadow','well'].includes(p.key))role='cabin'
        else if(optics.has(p.key))role='optics'
        else role='body'
      } else if(l===0 && ['cabin','lining','dashboard'].includes(role)) role='cabin'
      else if((l>0&&role!=='wheel'&&role!=='glass')||l>=2)role='body'
      if(l>=2&&p.key==='glass')p.key='canopy'
      if(!parts.has(role))parts.set(role,new Geometry(role,info.pivots[role]?.at||[0,0,0]))
      parts.get(role).copy(p,raw,shade,wear)
    }
    if(l>=2) {
      const width={dune:.151,pickup:.161}[kind]
      info.wheels.forEach((loc,i)=>parts.get('body').distantWheel(loc,width*(i>=2?info.widthRatio:1),l===2?18:12))
    }
    glb.add(lod.name,parts)
  }
  console.log('Windshield',info.coach.screen.size,'vertices',info.coach.screen.spans)
  write(join(here,'../../src/render/coach',kind+'.json'),JSON.stringify(info.coach,null,2)+'\n')
  glb.write(join(dest,kind+'.glb'))
  copyFileSync(join(work,two(info.base+1)+'.webp'),join(dest,two(info.base+1)+'.webp'))
}

const models=process.argv.slice(2)
for (const name of models.length ? models : ['dune','pickup'])build(name)
