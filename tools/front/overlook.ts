/** Bake distant land cover at four metres per texel from the same graded
 * relief, tree line, road and housing survey used at ground level.
 * From game/ run node --import tsx tools/front/overlook.ts with ImageMagick.
 * Alpha stores inverse town light intensity. No external atlas is used. */
import {mkdirSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {island,obstacles} from '../../tests/defence-terrain'
import {WIDTH,DEPTH,STRIDE} from '../../src/world/terrain'
import {random,clamp,sat} from '../../src/math'

const unit=4,w=WIDTH/unit,h=DEPTH/unit
const swatches=[0x514b39,0x748040,0xa69548,0x414f35,0xd4bf93,0x786a5d,0x958572,0x8c8f4e,0x9a8b7b,0xbe9a51]
const data=new Uint8ClampedArray(w*h*4)
const {elevation,cover,road,dirt,shade}=island
const rng=random(0xcc186)
const tone=(i:number,color:number,value:number,alpha=255)=>{
  data[i]=value*(color>>16)
  data[i+1]=value*((color>>8)&255)
  data[i+2]=value*(color&255)
  data[i+3]=alpha
}
const plot=Float32Array.from({length:64*84},()=>rng())
const seed=(ix:number,iz:number)=>plot[(ix*53+iz*496+10823)%plot.length]
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const x=i*unit+2,z=j*unit+2,k=(j*2+1)*STRIDE+i*2+1,s=(i+j*w)*4
  const kind=cover[k],e=elevation[k]*.005
  const slope=Math.hypot(elevation[k-1]-elevation[k+1],elevation[k-STRIDE]-elevation[k+STRIDE])*.00125
  const forest=kind===3,field=kind===1||kind===7||kind===2||kind===9
  let colour=swatches[kind]
  let exposure=(1-shade[k]*.00255)*(1+(rng()-.5)*(forest?.48:.12))
  if(field){
    // Crop rotation, tramlines and hedgerows. Changes of orientation and
    // soil tone track the patchwork boundaries, including strips of hay.
    const sector=seed(Math.floor(x/560),Math.floor(z/481))
    const a=sector*1.89+.31
    const u=x*Math.sin(a)-z*Math.cos(a)+357
    const v=x*Math.cos(a)+z*Math.sin(a)
    const lot=seed((u/134)|0,(v/205)|0)
    const cut=1.09+Math.sin((lot<.63?u:v)*.46)*.052
    exposure*=(.807+.308*lot)*cut
    if(Math.abs(u%134)<2.78||Math.abs(v%205)<2.85)exposure*=.81
    if(lot<.14&&kind===1)colour=0x9b8b48
    if(lot>.76&&kind===7)colour=0x6a8141
  }
  if(slope>.29&&e>1.3){colour=0x796c5e;exposure*=.96}
  if(e<.83&&e>-.66&&kind!==6&&kind!==5)colour=z>5150?0xc4bda2:0x9a8e74
  if(e<-.66)colour=0x3f584f
  const lit=kind===6&&road[k]<31&&rng()>.774
  if(road[k]<7){colour=0x5d5c56;exposure=.997+rng()*.135}
  else if(dirt[k]<12){colour=0xa29072;exposure=.924+rng()*.131}
  tone(s,colour,exposure,lit?146:255)
}

const seen=new Set<number>()
for(const bucket of obstacles.bins.values())for(const o of bucket){
  if(seen.has(o.id))continue
  seen.add(o.id)
  if(o.kind==='tree'&&o.asset){
    const t=o.asset
    const i=Math.floor(t.x/unit),j=Math.floor(t.z/unit)
    const crown=t.scale>1.1?1.54:1.04
    for(let b=-1;b<=1;b++)for(let a=-1;a<=1;a++){
      if(a*a+b*b>crown*crown)continue
      const x=i+a,z=j+b,k=(z*2+1)*STRIDE+x*2+1
      if(x<0||x>=w||z<0||z>=h||road[k]<9||dirt[k]<9)continue
      tone((x+z*w)*4,rng()>.57?0x405737:0x455433,.72+.58*rng()+a*.082-b*.082)
    }
  }
  if(o.kind!=='building'||o.hx<1||o.hz<1)continue
  const roof=[0xac6141,0x91482c,0x99583e,0xb45327,0x624f42,0x645b55,0xb59f7e][Math.floor(rng()*7)]
  const r=Math.ceil(o.radius/unit)+1,m=Math.floor(o.x/unit),n=Math.floor(o.z/unit)
  for(let j=Math.max(0,n-r);j<=Math.min(h-1,n+r);j++){
    for(let i=Math.max(0,m-r);i<=Math.min(w-1,m+r);i++){
      const dx=i*unit+2-o.x,dz=j*unit+2-o.z
      const a=dx*o.cos-dz*o.sin,b=dx*o.sin+dz*o.cos
      const k=(i+j*w)*4
      if(Math.abs(a)<=o.hx&&Math.abs(b)<=o.hz){
        const face=(o.hx>o.hz?b:a)>0
        tone(k,roof,(face?1.23:.755)+.16*rng(),rng()>.79?clamp(253-rng()*230,35,206):255)
      }else if(Math.max(Math.abs(a)-o.hx,Math.abs(b)-o.hz)<3){
        const light=sat(.71+(dx-dz)*.025)
        for(let l=0;l<3;l++)data[k+l]*=light
      }
    }
  }
}
mkdirSync('artifacts/front',{recursive:true})
const raw='artifacts/front/overlook.rgba'
writeFileSync(raw,data)
execFileSync('magick',['-size',w+'x'+h,'-depth','8','rgba:'+raw,'-quality','88',
  '-define','webp:method=4','public/front/overlook.webp'],{timeout:50000})
