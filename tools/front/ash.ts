/** Bake optical depth and incident light for wind-blown smoke.
 * From game/ run node --import tsx tools/front/ash.ts with ImageMagick.
 * These channels are linear volume data, not a colour image. */
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {random,ease,mix,sat} from '../../src/math'

const side=160,depth=94,width=side*4,area=side**2
const rgba=new Uint8ClampedArray(width*side*6*4)
const rng=random(675)
const field=Float32Array.from({length:64**3},()=>rng()-.5)
function sample(x:number,y:number,z:number){
  const u=Math.floor(x),v=Math.floor(y),w=Math.floor(z)
  const a=ease(x-u),b=ease(y-v),c=ease(z-w)
  const x0=u&63,x1=(u+1)&63,y0=(v&63)<<6,y1=((v+1)&63)<<6,z0=(w&63)<<12,z1=((w+1)&63)<<12
  const p=y0+z0,q=y1+z0,r=y0+z1,s=y1+z1
  return mix(mix(mix(field[p+x0],field[p+x1],a),mix(field[q+x0],field[q+x1],a),b),
    mix(mix(field[r+x0],field[r+x1],a),mix(field[s+x0],field[s+x1],a),b),c)
}
function curl(x:number,y:number,z:number){
  let amp=.62,value=0
  for(let k=0;k<6;k++){
    value+=amp*sample(x,y,z)
    const p=x
    x=x*1.77+z*1.13+7.13
    z=z*1.77-p*1.13+6.78
    y=y*2.08+4.57
    amp*=.55
  }
  return value
}
const density=new Float32Array(area*depth)
const dirs=[new Float32Array(area),new Float32Array(area),new Float32Array(area)]
const exposure=new Float32Array(area*depth)
function shape(tile:number){
  const f=tile>=4?1.52:1
  for(let j=0;j<depth;j++)for(let v=0;v<side;v++)for(let u=0;u<side;u++){
    const x=(u+.5)*2/side-1,y=(v+.5)*2/side-1,z=(j+.5)*2/depth-1
    const k=j*area+v*side+u
    const d2=x*x+y*y+z*z
    if(d2>.94){density[k]=0;continue}
    const a=tile*11.44+x*3*f,b=y*3*f,c=z*3*f
    const outer=sample(a*.53,b*.53,c*.53)
    const noise=curl(a+outer*.47,b+outer*.48,c+outer)
    const n=sample(a*.75+noise,b*.75,c*.75+noise)
    const radius=Math.sqrt(d2)
    const limit=.594-radius+.638*noise+.313*outer+.158*n
    density[k]=ease((.96-radius)*5)*ease((limit+.142)*3.58)*(.65+.38*n+.39*noise)
  }
}
// Integrate toward the viewer once, then along all six axial directions.
// Store the first moment of unoccluded light. The game's actual sun vector
// in each sprite's local basis selects the lit faces as the camera moves.
function bake(tile:number){
  shape(tile)
  const opacity=new Float32Array(area)
  const mass=new Float32Array(area*depth)
  for(const d of dirs)d.fill(0)
  for(let k=0;k<density.length;k++){
    const j=k%area
    const weight=mass[k]=(1-opacity[j])*(1-Math.exp(-density[k]*.225))
    opacity[j]+=weight
  }
  for(const [axis,stride] of [1,side,area].entries()){
    const n=axis===2?depth:side
    const sigma=.228*depth/n
    for(const dir of [-1,1]){
      const step=stride*dir
      for(let j=0;j<density.length;j++){
        const k=dir>0?j:density.length-1-j
        const first=(Math.floor(j/stride)%n)===0
        const transmission=first?1:exposure[k-step]
        exposure[k]=transmission*Math.exp(-density[k]*sigma)
        dirs[axis][k%area]+=dir*mass[k]*transmission
      }
    }
  }
  for(let i=0;i<area;i++){
    const out=4*((tile%4)*side+(i%side)+width*((tile>>2)*side+Math.floor(i/side)))
    const inv=1/Math.max(.05,opacity[i])
    for(let k=0;k<3;k++)rgba[out+k]=127.5+127.5*dirs[k][i]*inv
    rgba[out+3]=255*opacity[i]
  }
}
for(let t=0;t<8;t++)bake(t)
// A seamless upward convection loop below the eight unlit volumes.
// R is emissivity, G is the incandescent core, A is optical thickness.
// Each rising flow reaches exactly the same state at both ends of a cycle.
function flame(frame:number){
  const t=frame/16
  const flow=(x:number,y:number,z:number,speed:number)=>
    mix(curl(x,y-speed*t,z),curl(x,y+speed*(1-t),z),ease(t))
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const x=(i+.5)*2/side-1,y=1-(j+.5)/side
    const out=4*((frame%4)*side+i+width*(((frame>>2)+2)*side+j))
    const a=flow(x*2.7,y*3.48,7.23,2.1)
    const u=x+a*(.23+y*.78)
    const b=flow(u*5.2,y*4.82,1.73,3.8)
    const swirl=flow((u+b*.22)*9.77,y*8.46+a*.6,5.17,6.12)
    const mass=.714-Math.abs(u)*.802-y*.91+b*.79+swirl*.37
    const seal=ease((.951-Math.abs(x))*5.16)*ease((y-.015)*11.8)*ease((.97-y)*3.94)
    const heat=sat(mass*1.65+.19+.73*swirl)
    rgba[out]=255*sat(.193+heat*.86)
    rgba[out+1]=255*heat**3.61
    rgba[out+2]=0
    rgba[out+3]=255*seal*ease((mass+.019)*6.52)
  }
}
for(let k=0;k<16;k++)flame(k)
mkdirSync('artifacts/wartake',{recursive:true})
const raw='artifacts/wartake/ash.rgba'
writeFileSync(raw,rgba)
execFileSync('magick',['-size',width+'x'+(side*6),'-depth','8','rgba:'+raw,'-quality','96',
  '-define','webp:method=6','public/front/ash.webp'],{timeout:20000})
