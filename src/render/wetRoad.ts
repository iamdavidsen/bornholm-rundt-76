import type * as T from 'three/webgpu'
import {Break,Fn,If,Loop,dot,float,getScreenPositionAndDepth,getViewPosition,int,mix,reflect,
  smoothstep,uniform,unpackRGBToNormal,uv,vec2,vec3,vec4} from 'three/tsl'
import {eclipse,rainfall,twilight,wetness} from './lighting'

/** Screen-space reflections for a damp road. Only the wet part of the road
 * carries a positive mask in velocity.b. Reuse the pre-existing lighting
 * resolve, depth, normals and motion instead of mirroring the whole island.
 * Geometry beyond the frame falls back to the material's rough HDR sky. */
export function wetRoad(camera:T.PerspectiveCamera,lit:T.Node<'vec4'>,beauty:T.TextureNode,
  depth:T.TextureNode,normals:T.TextureNode,flow:T.TextureNode,enabled:T.Node<'float'>){
  const inv=uniform(camera.projectionMatrixInverse)
  const worldToView=uniform(camera.matrixWorldInverse)
  const projection=uniform(camera.projectionMatrix)
  // WebGPU maps a point D metres ahead to A - B / D. Both A and B
  // change when the driver switches to the short near plane in the
  // cockpit. Measure the reflection range and hit thickness in metres.
  const row=vec4(0,0,-1,0).mul(projection)
  const a=row.z,b=row.w
  const limit=a.sub(b.mul(1/63))
  const bias=b.mul(.000071)
  return Fn(()=>{
    const at=uv()
    const rgb=lit.rgb.toVar()
    If(wetness.mul(enabled).greaterThan(.035),()=>{
      const wet=flow.sample(at).level(float(0)).b.toVar()
      const z=depth.sample(at).level(float(0)).r.toVar()
      If(wet.greaterThan(.033).and(z.lessThan(limit)),()=>{
        const n=unpackRGBToNormal(normals.sample(at).level(float(0)).rgb).normalize().toVar()
        const p=getViewPosition(at,z,inv).toVar()
        const view=p.normalize().toVar()
        const ray=reflect(view,n).toVar()
        // Project both ends once. Hardware depth is linear along this
        // projected segment. Bias distance toward the near end to resolve
        // wheels, rear lamps and the underside close to the camera.
        const origin=vec3(at,z)
        const reach=float(32).min(p.z.negate().mul(.89).div(ray.z.max(.001)))
        const end=getScreenPositionAndDepth(p.add(ray.mul(reach)),projection).toVar()
        const delta=end.sub(origin).toVar()
        const hit=float(0).toVar()
        const lo=float(0).toVar()
        const hi=float(1).toVar()
        const sampleDepth=(q:T.Node<'vec3'>)=>depth.sample(q.xy).level(float(0)).r
        Loop({start:int(1),end:int(13),type:'int',condition:'<'},({i})=>{
          const k=float(i).mul(1/12)
          const t=k.mul(k.mul(.59).add(.41)).toVar()
          const q=origin.add(delta.mul(t)).toVar()
          const d=sampleDepth(q).toVar()
          If(q.z.greaterThan(d.add(bias)),()=>{
            hi.assign(t)
            hit.assign(1)
            Break()
          })
          lo.assign(t)
        })
        If(hit.greaterThan(0),()=>{
          // Refine crossings without an extra full-frame blur or a second
          // history buffer. The temporal resolver will filter this with GI.
          Loop(3,()=>{
            const t=hi.add(lo).mul(.5).toVar()
            const q=origin.add(delta.mul(t)).toVar()
            If(q.z.greaterThan(sampleDepth(q)),()=>{hi.assign(t)}).Else(()=>{lo.assign(t)})
          })
          const q=origin.add(delta.mul(hi)).toVar()
          const d=sampleDepth(q).toVar()
          const gap=q.z.sub(d).mul(b).div(a.sub(q.z).mul(a.sub(d)).max(.0000001))
          // A depth crossing on a back-facing polygon is typically the
          // silhouette of an unrelated car or a curb hiding the road.
          const surface=unpackRGBToNormal(normals.sample(q.xy).level(float(0)).rgb)
          const front=smoothstep(.026,.419,dot(surface,ray)).oneMinus()
          const coverage=smoothstep(.48,2.13,gap).oneMinus().mul(front)
          const edge=q.xy.min(q.xy.oneMinus())
          const bound=smoothstep(.001,.043,edge.x.min(edge.y))
          const fade=smoothstep(29,63,p.z.negate()).oneMinus().mul(smoothstep(.68,1,hi).oneMinus())
          const grazing=float(1).add(dot(n,view)).clamp(0,1)
          // Standing water is much more reflective toward the horizon.
          // Widen the lobe for a broken film or active rain. A short
          // reflection under a tyre stays attached to its contact patch.
          const fresnel=grazing.mul(grazing).mul(.56).add(grazing.mul(.112)).add(.134)
          const strength=wet.mul(fresnel)
          const weight=strength.mul(bound).mul(coverage).mul(fade)
          const span=smoothstep(.005,.309,hi).mul(.73).add(.27)
          const spread=vec2(.00077,.0064).mul(float(1.31).sub(wet).add(rainfall.x.mul(.6))).mul(span)
          const tap=(coord:T.Node<'vec2'>)=>beauty.sample(coord).level(float(0)).rgb.min(8.5)
          const coarse=tap(q.xy.add(spread)).add(tap(q.xy.sub(spread)))
          const soft=spread.mul(vec2(-.791,.396))
          const fine=tap(q.xy.add(soft)).add(tap(q.xy.sub(soft)))
          const reflection=tap(q.xy).mul(.34).add(fine.mul(.219)).add(coarse.mul(.111))
          rgb.assign(mix(rgb,reflection,weight))
        }).ElseIf(eclipse.w.greaterThan(1).and(twilight.greaterThan(.03)),()=>{
          // The nearest 32 m remain in charge of car and street reflections.
          // For a clear ray, intersect a small distant disc around the breach
          // and sample the actual HDR image, keeping its animated colours.
          const gate=worldToView.mul(vec4(eclipse.xyz,1)).xyz.toVar()
          const arm=gate.sub(p),path=dot(arm,ray)
          const miss=arm.sub(ray.mul(path)).length().div(eclipse.w)
          If(path.greaterThan(32).and(miss.lessThan(1.59)).and(gate.z.lessThan(-32)),()=>{
            const q=getScreenPositionAndDepth(p.add(ray.mul(path)),projection).toVar()
            const edge=q.xy.min(q.xy.oneMinus())
            const visible=sampleDepth(q).greaterThan(a.sub(b.div(gate.z.negate().mul(.68))))
            If(visible.and(edge.x.min(edge.y).greaterThan(.008)),()=>{
              const falloff=smoothstep(.45,1.59,miss).oneMinus()
              const sheen=wet.mul(twilight).mul(falloff).mul(.34)
              const tap=(coord:T.Node<'vec2'>)=>beauty.sample(coord).level(float(0)).rgb.min(3.2)
              const smear=vec2(.00067,.0061)
              const reflection=tap(q.xy).mul(.52).add(tap(q.xy.add(smear)).add(tap(q.xy.sub(smear))).mul(.24))
              rgb.assign(mix(rgb,reflection,sheen))
            })
          })
        })
      })
    })
    return vec4(rgb,1)
  })()
}
