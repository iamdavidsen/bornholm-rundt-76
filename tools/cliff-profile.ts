/** Sample exactly the same terrain triangles and road offsets as the game. */
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {world} from '../tests/world'
import {makeGeology} from '../src/world/geology'
import {makeTowns} from '../src/world/towns'
import {Obstacles} from '../src/world/obstacles'
import {STRIDE,PITCH} from '../src/world/terrain'
import {cuttings,section} from '../src/world/cliffs'

const {network,island}=world()
const solid=new Obstacles()
makeTowns(island,network,solid)
makeGeology(island,network,solid)
const out=process.argv[2]
const x=1070,z=650,w=420,h=750
const ground=new Int16Array(w*h*2),cover=new Uint8Array(w*h)
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const k=x/PITCH+i+(z/PITCH+j)*STRIDE
  cover[i+j*w]=island.cover[k]
  ground[(i+j*w)*2]=island.elevation[k]
  ground[(i+j*w)*2+1]=Math.min(island.road[k],island.dirt[k])
}
const list=cuttings(network)
list.push({...list[0],side:1,start:47,end:328,rise:-22})
const cuts=list.map((cut,i)=>{
  const rows=[]
  for(let s=Math.max(2,cut.start-41);s<=cut.end+42;s+=.5){
    const {x,z,dx,dz,foot}=section(cut,s)
    const b=cut.line[0].width*.5
    rows.push([s,x,z,dx,dz,foot,island.height(x-b*dx,z-b*dz)])
  }
  return {rows,quarry:cut.quarry,rise:cut.rise,side:cut.side,transverse:false,id:i}
})
// The quarry opens across the direction of travel at the jump. Its
// cross-cut is steep in the longitudinal direction of the road section.
const transverse=[]
for(let x=1230;x<=1278;x+=.5){
  const z=1739
  transverse.push([x,x,z,0,1,6.12+.39*Math.sin(x*.29),island.height(x,z)])
}
cuts.push({rows:transverse,quarry:true,rise:23,side:1,transverse:true,id:cuts.length})
writeFileSync(join(out,'profile.json'),JSON.stringify({x,z,w,h,step:PITCH,cuts}))
writeFileSync(join(out,'bed.raw'),ground)
writeFileSync(join(out,'cover.raw'),cover)
