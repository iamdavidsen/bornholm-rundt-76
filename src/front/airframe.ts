import * as T from 'three/webgpu'
import {attribute,mix,normalLocal,positionLocal,smoothstep,step,texture,uv,vec2} from 'three/tsl'

const navy='#102637',cream='#fff0c8',sea='#2ad4bd',gold='#ffb338',red='#ff562f'
type Brush=CanvasRenderingContext2D
function shape(g:Brush,colour:string,...xy:number[]){
  g.fillStyle=colour
  g.beginPath()
  for(let i=0;i<xy.length;i+=2)g.lineTo(xy[i],xy[i+1])
  g.closePath()
  g.fill()
}

/** An anchor cut out of a winged shield. Keep the centre open at the
 * crown so the three blades are legible from a low chase camera. */
function crest(g:Brush,x:number,y:number,r:number){
  g.save();g.translate(x,y);g.scale(r,r)
  for(const [colour,k] of [[navy,1.08],[cream,1],[navy,.913]] as const){
    g.save();g.scale(k,k)
    shape(g,colour,-.91,.54,0,1.01,.91,.54,.85,-.26,0,-1.03,-.85,-.26)
    g.restore()
  }
  shape(g,sea,-.11,.48,0,.78,.11,.48,.079,-.44,0,-.7,-.079,-.44)
  for(const s of [-1,1]){
    g.save();g.scale(s,1)
    shape(g,cream,.17,.29,.7,.54,.64,.319,.17,.096)
    shape(g,cream,.17,.008,.59,.19,.53,.019,.17,-.127)
    shape(g,sea,0,-.434,.424,-.154,.373,-.104,.676,-.062,.581,-.36,.536,-.29,0,-.739)
    g.restore()
  }
  g.restore()
}

/** Cut-metal M-31 and M-32 stencils match the existing fin registrations.
 * Paths keep the strokes and stencil breaks independent of system fonts. */
function serial(g:Brush,index:1|2,x:number,y:number,size:number,sign:number){
  g.save();g.translate(x,y);g.scale(size*sign,size);g.translate(-1.61,-.5)
  shape(g,cream,0,0,0,1,.23,1,.43,.58,.64,1,.88,1,.88,0,.665,0,.665,.61,.458,.235,.404,.235,.21,.61,.21,0)
  shape(g,cream,1,.417,1,.578,1.388,.578,1.388,.417)
  g.translate(1.51,0)
  shape(g,cream,0,1,.598,1,.735,.858,.735,.59,.618,.5,.735,.41,.735,.139,.598,0,
    0,0,0,.205,.48,.205,.518,.25,.518,.367,.46,.41,.129,.41,.129,.59,.46,.59,
    .518,.633,.518,.75,.48,.795,0,.795)
  g.translate(.871,0)
  if(index===1)shape(g,cream,.069,.798,.334,1,.584,1,.584,.184,.731,.184,.731,0,
    .103,0,.103,.184,.341,.184,.341,.755,.069,.588)
  else shape(g,cream,.012,1,.632,1,.763,.861,.763,.567,.683,.471,.231,.273,.231,.199,
    .763,.199,.763,0,.012,0,.012,.34,.086,.438,.542,.635,.542,.758,.504,.798,.012,.798)
  g.restore()
}

function cheek(g:Brush,index:1|2,sign:number){
  g.save()
  // Each half-row is a side elevation in metres, nose at the right.
  g.translate((sign===1?1024:0)+5.25*1024/12.5,(index-1)*128+.61*128/1.5)
  g.scale(1024/12.5,-128/1.5)
  // Twin nacelle flash, split by the intake lip.
  shape(g,navy,-4.91,-.071,-1.91,-.121,2.967,-.057,2.53,-.534,-.414,-.456,-4.6,-.159)
  shape(g,sea,-4.79,-.08,-1.92,-.13,2.898,-.07,2.824,-.146,-1.99,-.191)
  shape(g,cream,-4.2,-.18,.169,-.411,2.58,-.496,2.536,-.546,.34,-.479)
  for(let i=0;i<3;i++){
    const u=2.203-i*.184
    shape(g,i===0?gold:cream,u,-.203,u+.099,-.2,u-.105,-.432,u-.207,-.435)
  }
  crest(g,.574,-.303,.266)
  shape(g,red,2.53,-.597,3.019,-.088,2.893,-.537)
  shape(g,navy,2.67,-.526,2.939,-.223,2.855,-.481)
  // Cockpit flank, amber rescue arrow and radome warning stripe.
  shape(g,navy,3.375,.054,3.763,.208,6.17,.145,6.419,-.105,6.164,-.419,3.803,-.363)
  shape(g,sea,3.552,.064,3.845,.205,6.146,.149,6.235,.06)
  shape(g,cream,3.705,-.303,6.127,-.372,6.16,-.415,3.79,-.355)
  shape(g,gold,3.975,-.153,4.104,-.023,4.104,-.086,4.413,-.086,4.413,-.219,4.104,-.219,4.104,-.28)
  shape(g,navy,4.155,-.139,4.38,-.139,4.38,-.17,4.155,-.17)
  serial(g,index,5.25,-.139,.355,sign)
  shape(g,gold,6.255,.16,6.335,.16,6.569,-.093,6.29,-.431,6.203,-.431,6.48,-.093)
  g.restore()
}

function wing(g:Brush,index:1|2){
  g.save()
  g.translate((index-1)*1024,256+4.8*76.8)
  g.scale(1024/6,-76.8)
  // Swept maritime bands follow the clipped W planform. The broad
  // trailing ends stay visible when the wings are nearly edge-on.
  shape(g,navy,1.64,1.48,2.414,.91,4.95,-3.38,4.861,-4.78,3.55,-4.78)
  shape(g,sea,2.39,1.024,2.81,.68,5.06,-3.1,4.93,-3.616)
  shape(g,cream,2.85,.674,3.05,.552,5.145,-2.975,5.055,-3.1)
  shape(g,gold,1.764,1.257,1.953,1.045,3.87,-4.91,3.695,-4.91)
  shape(g,navy,1.329,.935,1.444,.877,3.293,-4.827,3.16,-4.827)
  crest(g,3.43,-2.092,.807)
  // A single bar for the lead, two for its wingmate.
  for(let i=0;i<index;i++){
    const a=4.09+i*.277
    shape(g,cream,a,-3.993,a+.135,-3.993,a-.043,-3.472,a-.178,-3.472)
  }
  // Control surface boundaries break the band like hinged panels.
  for(const [x,y] of [[2.27,-4.51],[3.77,-4.135],[4.32,-4.26]]){
    shape(g,'#112436b3',x,y,x+.024,y,x+.024,y+.535,x,y+.535)
    shape(g,'#fff0c880',x+.024,y,x+.042,y,x+.042,y+.535,x+.024,y+.535)
  }
  shape(g,navy,1.824,3.86,2.95,2.63,2.95,1.03,2.286,1.03)
  shape(g,sea,1.917,3.693,2.114,3.48,2.489,1.086,2.358,1.086)
  shape(g,cream,2.44,3.1,2.543,2.95,2.828,1.085,2.72,1.085)
  g.restore()
}

let atlas:T.CanvasTexture|undefined
function insignia(){
  if(atlas)return atlas
  const c=document.createElement('canvas')
  c.width=2048;c.height=1024
  const g=c.getContext('2d')!
  for(const index of [1,2] as const){
    cheek(g,index,-1);cheek(g,index,1);wing(g,index)
  }
  atlas=new T.CanvasTexture(c)
  atlas.name='Island Guard • maritime wing'
  atlas.colorSpace=T.SRGBColorSpace
  atlas.anisotropy=8
  return atlas
}

/** Paint in the existing skin shader. Only the two playable meshes use
 * this material. The shared squadron geometry, weathering, raised fin
 * artwork, lights, weapons and articulated gear remain independent. */
export function dressMako(o:T.Mesh,index:1|2){
  const material=(o.material as T.MeshStandardNodeMaterial).clone()
  const base=material.colorNode as T.Node<'vec3'>
  const p=positionLocal,region=attribute('properties76','vec4').w
  // Tile 6's alloy UV separates the wing lofts from the body and ducts.
  const wings=step(uv().y,.55)
  const side=vec2(p.z.negate().add(5.25).div(25).clamp(.004,.494).add(step(0,p.x).mul(.5)),
    p.y.sub(.61).div(12).clamp(-.12,-.005).add(1-(index-1)*.125))
  const plan=vec2(p.x.abs().div(12).add((index-1)*.5),p.z.negate().sub(4.8).mul(.075).add(.75))
  const ink=texture(insignia(),mix(side,plan,wings))
  const face=mix(smoothstep(.22,.55,normalLocal.x.abs()),smoothstep(.15,.55,normalLocal.y),wings)
  const paint=step(region.sub(6).abs(),.01).mul(face).mul(ink.a)
  // Retain the baked occlusion, panel seams, metal and surface wear.
  const shade=base.g.mul(3.35).clamp(.19,1.27)
  material.colorNode=mix(base,ink.rgb.mul(shade),paint)
  material.name='Island Guard • M-3'+index
  o.material=material
}
