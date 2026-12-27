import {ease} from '../math'
import {tide} from '../race/tide'
import type {Network} from './network'
import {PITCH, STRIDE, type Island} from './terrain'

/** In the Dueodde aerials the pale headland folds into tongues of dune
 * behind a flat foreshore. Offset those folds in the physics heightfield
 * itself. Stay clear of water, forest roots, roads and the event corridor. */
export function shapeBeaches(island:Island,net:Network){
  const west=2432,north=7104,w=2656,h=928,size=w*h
  const {cover,road,dirt,elevation,shade}=island
  const dist=new Float32Array(size)
  const cells:number[]=[],tidal:number[]=[],smoothed:number[]=[]
  const origin=island.cell(west,north)
  for(let j=1;j<h-1;j++){
    const row=origin+j*STRIDE
    for(let i=1;i<w-1;i++){
      const k=row+i
      if(cover[k]!==4||road[k]<=36||dirt[k]<=33||shade[k]>12)continue
      if(elevation[k]<304){
        if(elevation[k]<229)tidal.push(k)
        continue
      }
      const x=west+i*PITCH,z=north+j*PITCH
      if((x-6689)**2+(z-8778)**2<14**2)continue
      const q=j*w+i
      dist[q]=75
      cells.push(q)
    }
  }
  // Bridge the 2 m raster steps in the wet ribbon where the original
  // survey alternates abruptly between solid land and deep water.
  const taps=[1,4,6,4,1]
  for(const k of tidal){
    let h=0
    for(let b=-2;b<=2;b++)for(let a=-2;a<=2;a++){
      h+=Math.max(-217,elevation[k+STRIDE*b+a])*taps[a+2]*taps[b+2]
    }
    const a=ease((229-elevation[k])/125)
    smoothed.push(Math.round(elevation[k]*(1-a)+h*a/256))
  }
  for(let i=0;i<tidal.length;i++)elevation[tidal[i]]=smoothed[i]
  for(const p of tide(net)){
    const u=Math.round((p.x-west)/PITCH),v=Math.round((p.z-north)/PITCH)
    const radius=p.width*.5+3.45,n=Math.floor(radius/PITCH)
    for(let t=-n;t<=n;t++)for(let s=-n;s<=n;s++){
      if((s*s+t*t)*PITCH*PITCH>radius**2)continue
      dist[(v+t)*w+u+s]=0
    }
  }
  const corner=Math.SQRT2*PITCH
  for(const q of cells)dist[q]=Math.min(dist[q],dist[q-1]+PITCH,dist[q-w]+PITCH,
    dist[q-w-1]+corner,dist[q-w+1]+corner)
  for(let idx=cells.length-1;idx>=0;idx--){
    const q=cells[idx]
    dist[q]=Math.min(dist[q],dist[q+1]+PITCH,dist[q+w]+PITCH,
      dist[q+w-1]+corner,dist[q+w+1]+corner)
  }
  for(const q of cells){
    const j=(q/w)|0,i=q-j*w,k=origin+j*STRIDE+i
    const x=west+i*PITCH,z=north+j*PITCH
    // Tangent to the southern coast, rotating around Dueodde.
    const u=.85*x+.51*z,v=.85*z-.51*x
    const flank=ease((dist[q]-1.5)/17)*ease((elevation[k]*.005-1.6)/2.75)
    if(flank<=0)continue
    const phase=v*.129+1.12*Math.sin(u*.059+v*.025)+.58*Math.cos(.055*v-.13*u)
    const ridge=.5+.5*Math.sin(phase+.19*Math.sin(phase+.3))
    const breadth=.55+.23*Math.cos(.059*u-.064*v)+.22*Math.sin(.033*u+.103*v)
    const rise=(.74+3.54*ridge)*(.54+breadth*.66)+.39*Math.sin(.192*u+.062*v)
    elevation[k]+=Math.round(200*rise*flank)
  }
}
