// Mesh simplification happens on isolated materials. It cannot blend a plate
// into chrome or snap the outer tyre wall to the wheel-arch seam.
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { MeshoptSimplifier as simplify } from 'meshoptimizer'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const work = join(dirname(fileURLToPath(import.meta.url)), '.work')
const selected = process.argv.slice(2)
const models = selected.length ? selected : ['dune','pickup']
const names = ['hero','rival','road','distance']
const painted = new Set(['bodyprint','ink','instruments','pilotprint','sidewall','beam','brake','amber','ruby','reflector'])
const lamps = new Set(['beam','brake','reflector','amber'])
const reading = new Set(['ink','instruments','pilotprint','gearlabel'])
const essential = new Set(['paint','bodyprint','well','canopy','glass','brake','beam'])
await simplify.ready

function groups(piece) {
  const { vertices:v, indices:i } = piece
  const boxes = new Map()
  const byVertex = []
  for (let j=0; j<v.length; j+=9) {
    const uid = v[j+8]
    let box = boxes.get(uid)
    if (!box) {
      boxes.set(uid,box={lo:[10,10,10],hi:[-10,-10,-10],area:0})
    }
    byVertex.push(box)
    for (let q=0;q<3;q++) {
      box.lo[q] = Math.min(box.lo[q],v[j+q])
      box.hi[q] = Math.max(box.hi[q],v[j+q])
    }
  }
  for(let j=0;j<i.length;j+=3) {
    const a=9*i[j],b=9*i[j+1],c=9*i[j+2]
    const x=v[b]-v[a],y=v[b+1]-v[a+1],z=v[b+2]-v[a+2],
          u=v[c]-v[a],w=v[c+1]-v[a+1],h=v[c+2]-v[a+2]
    byVertex[i[j]].area+=.5*Math.hypot(y*h-z*w,z*u-x*h,x*w-y*u)
  }
  for(const g of boxes.values()) {
    const [x,y,z]=g.hi.map((k,j)=>k-g.lo[j])
    g.length=Math.hypot(x,y,z)
    g.girth=g.area/Math.max(.00001,g.length)
  }
  return byVertex
}

function keep(role,key,g,level) {
  if(role.startsWith('blade')||role.startsWith('link'))return level===0
  if(role==='stud')return level===0
  if(role==='arch')return level<3
  if(role==='detail')return level<2
  if(key==='badge'||key==='reg')return level<3
  if(level>=2&&((role==='cabin'&&['suit','hide','cloth'].includes(key))||
    (role==='helmet'&&['helmetpaint','visor','helmetstripe'].includes(key))))return g.length>.15&&g.girth>.04
  if (level>=2 && (role==='cabin'||role==='dashboard'||role==='lining'||role==='helmet'||role==='steering'||role.startsWith('sleeve')||role==='tach'||role==='speedo'||key==='lampglass')) return false
  if (level>0 && (role==='tach'||role==='speedo')) return false
  if (level===0 && (role==='tach'||role==='speedo'||reading.has(key))) return true
  if (key==='bodyprint'||key==='glass'||key==='sidewall') return true
  if (level<=1 && key==='ink') return true
  if (key==='thread' && level>0) return false
  const wheel = role==='wheel'
  const inside = !['exterior','screen','glass','deck','seal','lining'].includes(role) && !wheel
  const small = (level===0?.0027:level===1?.022:level===2?.067:.146) *
    (wheel?.69:essential.has(key)||lamps.has(key)?.35:inside?1.26:1.)
  const wire = [ .00067, .0045, .033, .082 ][level] *
    (wheel?.74:essential.has(key)||lamps.has(key)?.27:inside?1.24:1.)
  return g.length>small && g.girth>wire
}

function strategy(role,key,level,n) {
  let mul,limit=1e6
  if(role.startsWith('blade')||role.startsWith('link')||role==='stud'||key==='badge'||key==='reg')return n
  if(level>=2&&(role==='cabin'||role==='helmet'))return Math.max(108,Math.floor(n/3*(level===2?.034:.02))*3)
  if(role==='detail'&&key==='tread')return Math.floor(n/[2.98, 20, 45, 98][level]/3)*3
  if(role==='detail')return Math.max(3,3*Math.floor(n/3*[.87,.12,.064,.03][level]))
  if(role==='arch'||role==='exterior')return Math.max(3,3*Math.floor(n/3*[key==='paint'||key==='bodyprint'?1:.87,.224,.080,.041][level]))
  if(role==='wheel'&&level===0&&key!=='tread')return n
  if(role==='wheel'&&key==='tread')return Math.floor(n/[2.98, 13, 30, 75][level]/3)*3
  if(level<2 && (role==='deck'||role==='seal'))return n
  if(level===0 && role.startsWith('sleeve') && key!=='suit')return Math.max(3,Math.floor(n/6)*3)
  if(level===0 && role==='steering' && key!=='glovepalm')return n
  // Keep the diameters of the seals, lamp rims, grille bars and shut lines.
  // Under motion even one collapsed cross-section makes a bright trim
  // piece read as a row of flashing triangles. Reduce the broad panels
  // where curvature and surface derivatives constrain the result instead.
  if(level===0 && (role==='screen'||role==='glass'||role==='exterior') && key!=='bodyprint') return n
  if (role==='wheel') {
    mul=(['tread','tyre','sidewall','wheelpaint','alloy'].includes(key) ? [.54,.121,.023,.011] : [.39,.064,.01,.004])[level]
    if (n<1300) mul*=1.24
    if (key==='sidewall') mul=[1,.30,.076,.031][level]
  } else if (role==='glass') {
    mul=(key==='glass' ? [1,.25,.059,.03] : [1,.12,0,0])[level]
  } else if (role==='exterior'||role==='screen'||role==='deck'||role==='seal') {
    mul=[1,.134,.023,.009][level]
    if (key==='bodyprint') mul=[.57,.156,.039,.018][level]
    if (key==='well'||key==='paint') mul=[1,.19,.034,.017][level]
    if (key==='ink'||key==='stripe') mul=[.92,.47,.12,.07][level]
    if (lamps.has(key)) mul=[1,.3,.094,.047][level]
    if (role==='screen'&&key!=='bodyprint') mul=[1,.19,.041,.016][level]
    if (role==='screen'&&key==='ink') mul=[1,.72,.24,.1][level]
  } else if (role==='cabin') {
    mul=key==='suit'||key==='thread'?[.172,.028,0,0][level]:[.30,.063,0,0][level]
    if (key==='instruments'||key==='ink') mul=[1,.45,0,0][level]
    if (n<1700) mul*=1.4
    if (key==='cage'||key==='graphite'||key==='mirrorfilm') mul=[.722,.105,0,0][level]
  } else if (role==='dashboard') {
    mul=['instruments','ink','hide'].includes(key)?[1,.091,0,0][level]:[.861,.041,0,0][level]
    if(key==='instrumenttrim'||key==='paneltrim')mul=[1,.062,0,0][level]
  } else if(role==='lining') {
    mul=[1,.085,0,0][level]
  } else if (role==='helmet') {
    mul=[.401,.062,0,0][level]
    if (key==='pilotprint') mul*=2.
  } else if (role==='steering') {
    mul=[.772,.045,0,0][level]
    if (key==='glovepalm') limit=[7700,350,0,0][level]
  } else if (role.startsWith('sleeve')) {
    mul=[.284,.076,0,0][level]
    limit=[2700,90,0,0][level]
  } else mul=level===0?.62:0.
  if(key==='mirrorfilm')mul=[1.,.345,.10,.043][level]
  return Math.min(n,Math.max(3,Math.floor(Math.min(limit,n/3*mul))*3))
}

function reduce(p,l) {
  const {role,key,vertices:v,indices:i,groups}=p
  const chosen=new Uint32Array(i.length)
  let n=0
  for(let j=0;j<i.length;j+=3) {
    if(!keep(role,key,groups[i[j]],l)) continue
    chosen[n++]=i[j]; chosen[n++]=i[j+1]; chosen[n++]=i[j+2]
  }
  if (!n) return null
  let indices=chosen.subarray(0,n)
  const target=strategy(role,key,l,n)
  if (n>target) {
    const flags=['Sparse','Regularize']
    if (l===0 && (key==='bodyprint'||key==='glass'||key==='instruments'||key==='instrumenttrim')) flags.push('LockBorder')
    if (l>0 || !painted.has(key)) flags.push('Prune')
    if (l>=2 || (!painted.has(key)&&key!=='glass'&&l===1)) flags.push('Permissive')
    const attr=new Float32Array(p.nv*5)
    for (let j=0;j<p.nv;j++) {
      attr[j*5]=v[j*9+3];attr[j*5+1]=v[j*9+4];attr[j*5+2]=v[j*9+5]
      attr[j*5+3]=v[j*9+6];attr[j*5+4]=v[j*9+7]
    }
    const w=key==='bodyprint'||key==='glass'?.039:role==='wheel'?.021:.008
    const u=lamps.has(key)||key==='ruby'?.02:painted.has(key)?.24:0
    const maxError=key==='bodyprint'?[.003,.008,.016,.03][l]:[.10,.14,.42,.8][l]
    const [out]=simplify.simplifyWithAttributes(indices,v,9,attr,5,[w,w,w,u,u],null,target,maxError,flags)
    if (out.length) indices=out
    else if (!essential.has(key)&&!lamps.has(key)) return null
  }
  const [remap,nv]=simplify.compactMesh(indices)
  const rows=new Float32Array(nv*9)
  // The compact remap only covers indices through the last referenced
  // vertex. Never copy a discarded trailing vertex into destination zero.
  for(let j=0;j<remap.length;j++) {
    const k=remap[j]
    if (k===0xffffffff || k>=nv) continue
    rows.set(v.subarray(9*j,9*j+8),9*k)
    rows[9*k+8]=p.base+j
  }
  return {role,key,vertices:rows,indices,nv,ni:indices.length}
}

for (const name of models) {
  const dir=join(work,name)
  const source=JSON.parse(read(join(dir,'source.json')))
  const raw=read(join(dir,'source.bin'))
  const chunks=[]
  const lod=[]
  let offset=0,base=0
  for(const p of source.pieces) {
    p.vertices=new Float32Array(raw.buffer,raw.byteOffset+p.offset,9*p.nv)
    p.indices=new Uint32Array(raw.buffer,raw.byteOffset+p.offset+36*p.nv,p.ni)
    p.groups=groups(p)
    p.base=base
    base+=p.nv
  }
  const kept=new Uint8Array(base)
  for(let l=0;l<names.length;l++) {
    const pieces=[]
    const totals={}
    for(const src of source.pieces) {
      const buf=reduce(src,l)
      if(!buf) continue
      const {role,key,vertices:v,indices:i,nv,ni}=buf
      for(let j=8;j<v.length;j+=9)kept[v[j]]=1
      pieces.push({role,key,offset,nv,ni})
      chunks.push(Buffer.from(v.buffer,v.byteOffset,v.byteLength),Buffer.from(i.buffer,i.byteOffset,i.byteLength))
      offset+=v.byteLength+i.byteLength
      totals[role]=(totals[role]||0)+ni/3
    }
    lod.push({name:names[l],pieces})
    const count=Object.values(totals).reduce((a,b)=>a+b,0)+3*totals.wheel
    console.log(name,names[l],count,'triangles',JSON.stringify(totals))
  }
  console.log(kept.reduce((a,b)=>a+b,0),'vertices retained over all levels')
  write(join(dir,'reduced.json'),JSON.stringify(lod))
  write(join(dir,'reduced.bin'),Buffer.concat(chunks))
  write(join(dir,'used.bin'),kept)
}
