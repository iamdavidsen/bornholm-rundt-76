// Encode one indexed, opaque draw per LOD and a second pivoted draw for
// turning sails. Compressor input is the tagged, UV-mapped Blender capture.
import { readFileSync as read, writeFileSync as write, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MeshoptEncoder as encoder, MeshoptSimplifier as simplifier } from 'meshoptimizer'

const here = dirname(fileURLToPath(import.meta.url))
const work = process.env.ARCHITECTURE_WORK || join(here, '.work')
const out = process.env.ARCHITECTURE_CHECK ? join(here,'.work','rebuilt') : resolve(here,'../../public/architecture')
await Promise.all([encoder.ready, simplifier.ready])
const source = JSON.parse(read(join(work,'source.json')))
const want = process.argv.slice(2)
const names = want.length ? want : Object.keys(source).filter(name=>!name.endsWith('-sails'))
const towns = new Set(['house1','house2','house3','house4','house5','house6','inn','bakery','smokehouse',
    'apotek','boghandel','radio','vaerksted','keramik','fisk','stadsgaard','vognport','altan'])
const ships = new Set(['cutter','cutter2','sailboat','sailboat_open'])
const quays = new Set(['klippebris','havnekran','kornlager','bagfyr','nicolai','gudhjem','pakhus','baadehavn',
    'sildehuset','havnekontor','ishus','davit','gods','garn','jolle','varevogn','lastvogn','redning','sildekasser','landgang'])
const stride = 11
const align = size => (size+3)&~3
const buffer = array => new Uint8Array(array.buffer, array.byteOffset, array.byteLength)

function parse(name,lod) {
    const bytes=read(join(work,name+'.'+lod))
    const nv=bytes.readUInt32LE(0)
    const ni=bytes.readUInt32LE(4)
    const v=new Float32Array(bytes.buffer,bytes.byteOffset+8,nv*stride)
    const start=bytes.byteOffset+8+nv*stride*4
    const ix=new Uint32Array(bytes.buffer,start,ni)
    const groups=new Uint8Array(bytes.buffer,start+ni*4,ni/3)
    return {v,ix,groups,nv,ni}
}

function island(u,v) {
    const x=u*4096,y=v*2048
    if(x>=2048)return 50
    if(x<1280) {
        if(y<600)return 0
        if(y<1360)return 1
        if(y<1624)return 2
        return x<732?3:4
    }
    if(y<480)return x<1680?5:6
    if(y<880)return x<1680?7:8
    if(y<1296)return x<1696?9:10
    if(y<1712)return 11
    return 12+Math.floor((x-1280)/96)+Math.floor((y-1712)/168)*8
}
function factor(name,lod,group) {
    const near=lod==='near'
    if(group===4||group===2)return 1
    if(quays.has(name)){
        if(name==='nicolai')return (near?[.526,.215,1,.53,1]:[.176,.108,0,.24,1])[group]
        if(name==='klippebris')return (near?[.598,.28,1,.71,1]:[.297,.111,0,.39,1])[group]
        return (near?[.81,.449,1,.715,1]:[.411,.138,0,.38,1])[group]
    }
    if(towns.has(name)) {
        if(!near)return [1,.38,1,1,1][group]
        return [.95,.513,1,.947,1][group]
    }
    if(ships.has(name))return (near?[.819,.486,1,1,1]:[.376,.132,0,1,1])[group]
    if(name==='hammershus')return (near?[1,.167,1,.49,1]:[1,.06,0,.228,1])[group]
    if(name==='farm')return (near?[.612,.461,1,.423,1]:[.148,.069,0,.169,1])[group]
    if(name==='churchyard')return (near?[.47,.473,1,.747,1]:[.294,.211,0,.477,1])[group]
    if(name.endsWith('-sails'))return 1
    if(name==='church')return (near?[.914,.567,1,1,1]:[.619,.292,0,.828,1])[group]
    return (near?[.892,.582,1,.853,1]:[.594,.238,0,.576,1])[group]
}

function reduce(name,lod) {
    const {v,ix,groups,nv}=parse(name,lod)
    const buckets=new Map()
    const near=lod==='near'
    // Simplify within individual material sheets, preventing interpolation
    // through an unrelated region of the shared texture atlas.
    for(let i=0;i<ix.length;i+=3) {
        const at=ix[i]*stride
        const part=island(v[at+6],v[at+7])
        const key=groups[i/3]*100+part
        let group=buckets.get(key)
        if(!group)buckets.set(key,group=[])
        group.push(ix[i],ix[i+1],ix[i+2])
    }
    const attr=new Float32Array(nv*8)
    for(let j=0;j<nv;j++)for(let q=0;q<8;q++)attr[j*8+q]=v[j*stride+3+q]
    const reduced=[]
    for(const [key,details] of buckets) {
        let ids=Uint32Array.from(details)
        const group=Math.floor(key/100)
        // The small crown glass quads are separate panes. Collapsing
        // even one edge exposes a triangular hole in the sash.
        const glazing=key%100===9
        const scale=glazing?1:factor(name,lod,group)
        if(scale<1&&details.length>66) {
            const goal=Math.max(24,Math.round(scale*details.length/3)*3)
            const surface=group===3
            const an=near?.0028:.0017
            const at=surface?.076:.012
            const ac=near?.009:.0028
            const error=near?(surface?.075:.097):.297
            const flags=['Sparse','Permissive']
            if(group===1 || (name==='farm'&&!near))flags.push('Prune')
            const [cut]=simplifier.simplifyWithAttributes(ids,v,stride,attr,8,
                [an,an,an,at,at,ac,ac,ac],null,goal,error,flags)
            if(cut.length>=3)ids=cut
        }
        reduced.push(ids)
    }
    const indices=new Uint32Array(reduced.reduce((sum,row)=>sum+row.length,0))
    let off=0
    for(const g of reduced){indices.set(g,off);off+=g.length}
    const [remap,count]=encoder.reorderMesh(indices,true,false)
    const positions=new Float32Array(count*3)
    const normals=new Int8Array(count*4)
    const uv=new Uint16Array(count*2)
    const color=new Uint16Array(count*4)
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
    for(let j=0;j<nv;j++) {
        const k=remap[j]
        if(k>=count)continue
        const p=j*stride
        for(let q=0;q<3;q++) {
            const x=v[p+q]
            min[q]=Math.min(min[q],x)
            max[q]=Math.max(max[q],x)
            positions[3*k+q]=x
            normals[4*k+q]=Math.round(127*v[p+3+q])
            color[4*k+q]=Math.round(65535*v[p+8+q])
        }
        color[4*k+3]=65535
        for(let q=0;q<2;q++)uv[k*2+q]=Math.round(v[p+6+q]*65535)
    }
    return { count, positions, normals, uv, color, min, max, indices:count<65535?Uint16Array.from(indices):indices }
}

function pack(name) {
    const E='EXT_meshopt_compression',I='EXT_texture_webp'
    const extensions=[E,I,'KHR_mesh_quantization']
    const gltf={
        asset:{version:'2.0',generator:'Bornholm Rundt • road architecture'},
        extensionsUsed:extensions,extensionsRequired:extensions,
        scene:0,scenes:[{name:'Road',nodes:[]},{name:'Distance',nodes:[]}],
        meshes:[],nodes:[],accessors:[],bufferViews:[],buffers:[],
        images:['Baltic','Courses','Enamel','Panes'].map(k=>({uri:k+'.webp',mimeType:'image/webp'})),
        samplers:[{magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071}],
        textures:[0,1,2,3].map(source=>({sampler:0,extensions:{[I]:{source}}})),
        materials:[{name:'Baltic • fired clay and lime',doubleSided:true,
          pbrMetallicRoughness:{baseColorTexture:{index:0},metallicRoughnessTexture:{index:2}},
          normalTexture:{index:1,scale:.75},emissiveTexture:{index:3},emissiveFactor:[.46,.36,.19]}],
    }
    const chunks=[]
    let cursor=0,expanded=0
    function add(array,count,size,mode,ctype,type,normalized,range={}) {
        const bytes=buffer(array)
        const encoded=encoder.encodeGltfBuffer(bytes,count,size,mode,0)
        const index=gltf.bufferViews.length
        const attributes=mode==='ATTRIBUTES'
        gltf.bufferViews.push({
            buffer:1,byteOffset:expanded,byteLength:bytes.length,
            ...(attributes?{byteStride:size,target:34962}:{target:34963}),
            extensions:{[E]:{buffer:0,byteOffset:cursor,byteLength:encoded.length,byteStride:size,count,mode}},
        })
        gltf.accessors.push({bufferView:index,componentType:ctype,count,type,...(normalized?{normalized:true}:{}),...range})
        const segment=Buffer.alloc(align(encoded.length))
        segment.set(encoded)
        chunks.push(segment)
        cursor+=segment.length
        expanded+=align(bytes.length)
        return index
    }
    const stats={near:0,far:0}
    function node(source,lod,key) {
        const d=reduce(source,lod)
        const mesh=gltf.meshes.length
        const attrs={
            POSITION:add(d.positions,d.count,12,'ATTRIBUTES',5126,'VEC3',false,{min:d.min,max:d.max}),
            NORMAL:add(d.normals,d.count,4,'ATTRIBUTES',5120,'VEC3',true),
            TEXCOORD_0:add(d.uv,d.count,4,'ATTRIBUTES',5123,'VEC2',true),
            COLOR_0:add(d.color,d.count,8,'ATTRIBUTES',5123,'VEC3',true),
        }
        const b=d.indices.BYTES_PER_ELEMENT
        const indices=add(d.indices,d.indices.length,b,'TRIANGLES',b===2?5123:5125,'SCALAR',false)
        gltf.meshes.push({name:key+'Mesh',primitives:[{attributes:attrs,indices,material:0}]})
        gltf.scenes[lod==='near'?0:1].nodes.push(gltf.nodes.length)
        const instance={name:key,mesh}
        if(source.endsWith('-sails')) {
            const k=name==='aarsdale'?.825:1
            instance.translation=[0,19.04*k,4.59*k]
            instance.rotation=[Math.sin(-.059),0,0,Math.cos(-.059)]
        }
        gltf.nodes.push(instance)
        stats[lod]+=d.indices.length/3
    }
    for(const lod of ['near','far']) {
        node(name,lod,lod)
        if(name==='mill'||name==='aarsdale')node(name+'-sails',lod,lod+'Sails')
    }
    gltf.buffers=[{byteLength:cursor},{byteLength:expanded,extensions:{[E]:{fallback:true}}}]
    const json=Buffer.from(JSON.stringify(gltf))
    const header=Buffer.alloc(20+align(json.length)+8,32)
    header.writeUInt32LE(0x46546c67,0)
    header.writeUInt32LE(2,4)
    header.writeUInt32LE(header.length+cursor,8)
    header.writeUInt32LE(align(json.length),12)
    header.writeUInt32LE(0x4e4f534a,16)
    header.set(json,20)
    header.writeUInt32LE(cursor,header.length-8)
    header.writeUInt32LE(0x004e4942,header.length-4)
    const binary=Buffer.concat([header,...chunks])
    write(join(out,name+'.glb'),binary)
    console.log(name.padEnd(16),String(stats.near).padStart(6),'near',String(stats.far).padStart(6),'far',
                (binary.length/1024).toFixed(1)+' KiB')
    return {...stats,decoded:expanded,file:binary.length,min:source[name].min,max:source[name].max}
}

const results={}
for(const name of names)results[name]=pack(name)
const sets=Object.values(results)
const bytes=sum=>sets.reduce((n,r)=>n+sum(r),0)
const textures=['Baltic','Enamel','Panes','Courses'].reduce((s,key)=>s+statSync(join(out,key+'.webp')).size,0)
console.log('Transfer including maps',((bytes(r=>r.file)+textures)/1048576).toFixed(2),'MiB')
console.log('Geometry buffers',(bytes(r=>r.decoded)/1048576).toFixed(2),'MiB')
if(!want.length)write(join(work,'build.json'),JSON.stringify(results,null,2))

