import * as T from 'three/webgpu'
import {attribute,cameraPosition,dot,float,fract,floor,fwidth,mix,normalMap,normalWorldGeometry,positionGeometry,
  positionWorld,reflect,sin,smoothstep,step,texture,uv,varying,vec2,vec3,vec4} from 'three/tsl'
import {ease,mix as blend,random,sat} from '../math'
import {rainfall,twilight,wetness} from './lighting'
import type {StreetGlass} from './glass'

/** Tileable close-grained lime render. Its first two channels are the
 * slope of the plaster, the third is pigment and the last is erosion.
 * Bake once for the block, with no network or new model attributes. */
function finish(){
  const n=256,m=n-1
  const pix=new Uint8Array(n*n*4),relief=new Float32Array(n*n)
  const rand=random(739)
  const noise=Float32Array.from({length:n*n},()=>rand()-.5)
  function sample(x:number,y:number,d:number){
    const u=x/d,v=y/d,i=Math.floor(u),j=Math.floor(v)
    const p=ease(u-i),q=ease(v-j)
    const a=i*d,b=(a+d)&m,c=j*d*n,e=((j*d+d)&m)*n
    return blend(blend(noise[a+c],noise[b+c],p),blend(noise[a+e],noise[b+e],p),q)
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=x+y*n,grit=noise[i]
    const sand=sample(x,y,2)*.61+sample(x,y,4)*.43+sample(x,y,8)*.32
    const age=sample(x,y,32)*.65+sample(x,y,64)*.81+sample(x,y,16)*.39+sand*.47
    const pit=ease((age+grit*.17-.32)*8)
    relief[i]=grit*.121+sand*.23+age*.174-.213*pit
    pix[4*i+2]=255*sat(.5+grit*.37+sand*.33+age*.17-pit*.19)
    pix[4*i+3]=255*sat(.5+age*.625+grit*.134)
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const i=x+y*n
    pix[4*i]=255*sat(.5+relief[((x-1)&m)+y*n]-relief[((x+1)&m)+y*n])
    pix[4*i+1]=255*sat(.5+relief[x+((y-1)&m)*n]-relief[x+((y+1)&m)*n])
  }
  const sheet=new T.DataTexture(pix,n,n)
  sheet.name='Lime render • chalk and grit'
  sheet.wrapS=sheet.wrapT=T.RepeatWrapping
  sheet.magFilter=T.LinearFilter;sheet.minFilter=T.LinearMipMapLinearFilter
  sheet.generateMipmaps=true
  sheet.needsUpdate=true
  return sheet
}

/** The near streets share the original atlases and instance buffers. All
 * extra shading dies away before the fully baked elevations take over. */
export function frontage(source:T.MeshStandardNodeMaterial,glass:StreetGlass){
  const m=source.clone()
  m.name='Bornholm • close lime render and crown glass'
  const detail=finish()
  m.addEventListener('dispose',()=>detail.dispose())
  const map=source.map!
  // Coordinates from tools/architecture/atlas.py. Each part belongs
  // entirely to one padded island, so classify it at the vertices.
  const extent=vec2(4096,2048),pixel=uv().mul(extent)
  const band=(x:number,y:number,w:number,h:number)=>{
    const a=step(vec2(x,y),pixel).sub(step(vec2(x+w,y+h),pixel))
    return a.x.mul(a.y)
  }
  const select=varying(vec4(
    band(1280,880,416,416),band(1664,1712,96,168),
    band(0,600,1280,760).add(band(1280,1296,768,416)),band(0,1360,1280,264)))
  const world=positionWorld,local=positionGeometry
  const seed=attribute('limewash','vec4').w
  const surface=vec2(local.x.add(local.z).add(seed.mul(3.21)),local.y)
  const toEye=cameraPosition.sub(world),distance=toEye.length()
  const near=smoothstep(12,37,distance).oneMinus()
  const wall=select.z.mul(near),paint=select.w.mul(near)
  const profile=wall.add(paint.mul(.49))
  const grit=texture(detail,surface.mul(1.37))
  const wash=texture(detail,surface.mul(vec2(.635,.213)))
  const runs=texture(detail,surface.mul(vec2(1.73,.143)).add(wash.a.mul(.044))).a
  const splash=smoothstep(.02,.81,local.y.sub(wash.a.mul(.457)).add(grit.b.mul(.138))).oneMinus()
  const patina=wash.a.mul(.643).add(runs.mul(.55)).add(grit.a.mul(.286))
  const stain=smoothstep(.782,1.121,patina).mul(splash.mul(.26).add(.166))
  const chips=smoothstep(.97,1.19,patina.add(grit.b.sub(.49).mul(.36))).mul(.417)
  const strength=grit.b.sub(.485).mul(.64).add(runs.sub(.5).mul(.24))
    .sub(stain).sub(splash.mul(.264)).sub(wetness.mul(.134)).mul(profile).add(1)
  const plaster=(source.colorNode as T.Node<'vec3'>).mul(strength)
  const pigment=vec3(.39,.313,.209).mul(grit.b.add(.552))
  m.colorNode=mix(plaster,pigment,chips.mul(profile))
  const courses=texture(source.normalMap!)
  const grain=grit.rg.sub(.5).mul(profile.mul(.406))
  m.normalNode=normalMap(vec3(courses.rg.add(grain),courses.b),vec2(.75,-.75))
  const rough=texture(source.roughnessMap!).g
  m.roughnessNode=rough.add(profile.mul(grit.b.sub(.5).mul(.29).sub(wetness.mul(.215)))).clamp(.07,1)

  // A virtual second surface behind the sash. Each of the sixteen
  // furnished rooms keeps its own curtains and evening occupancy.
  const n=normalWorldGeometry,v=toEye.normalize()
  const face=dot(n,v).abs().min(1),glance=face.oneMinus()
  const across=vec3(n.z,0,n.x.negate())
  const q=pixel.sub(vec2(1288,888)).mul(.01)
  const shift=vec2(dot(v,across).negate(),v.y).mul(.219)
  const inset=fract(q).add(shift).clamp(.026,.974)
  const coords=floor(q).add(inset).mul(100).add(vec2(1288,888)).div(extent)
  const room=texture(map,coords).rgb.mul(vec3(2.68,2.29,1.93)).mul(select.x)
  const fade=smoothstep(.16,.76,face).mul(.83).add(.17)
  const day=twilight.oneMinus()

  // Cotton café curtains on some smaller windows. A scalloped hem,
  // picked threads and pleats sit immediately behind the glass. Use
  // projected width to avoid putting this linen across a shop display.
  const flat=fract(q)
  const domestic=smoothstep(39,57,fwidth(pixel.x).div(fwidth(surface.x).max(.0001)))
  const linen=step(.628,fract(dot(floor(q),vec2(.385,.672)).add(seed.mul(1.759))))
  const x=flat.x.add(shift.x.mul(.072)),stitch=x.mul(121.71)
  const hem=flat.y.sub(.648).add(sin(x.mul(38.1)).mul(.021))
  const thread=sin(stitch).mul(.079).add(sin(stitch.mul(.47)).mul(.106))
  const lace=smoothstep(.003,.007,hem).mul(smoothstep(.012,.019,hem).oneMinus())
  const folds=smoothstep(-.002,.003,hem).mul(thread.add(.268)).add(lace.mul(.485))
  const cloth=domestic.mul(linen).mul(folds).mul(smoothstep(4,9,distance).oneMinus()).mul(select.x)
  const daylight=mix(room,vec3(.143,.126,.112),cloth)

  // Slight optical waviness and wet runs break up the reflected eaves.
  const cells=surface.mul(vec2(49.6,35.87))
  const seedDrop=texture(detail,floor(cells).add(.5).div(256)).level(float(0))
  const bead=fract(cells).sub(.104).sub(fract(seedDrop.rg.mul(51.77)).mul(.792))
  const rim=dot(bead,bead).div(fract(seedDrop.b.mul(21.3)).mul(.117).add(.042).pow(2))
  const wet=smoothstep(.21,1.07,rim).oneMinus().mul(rainfall.x)
    .mul(smoothstep(.06,.27,fwidth(cells.x)).oneMinus()).mul(smoothstep(.17,.61,seedDrop.b))
  const drops=bead.mul(wet.mul(.79))
  const shiftX=drops.x.add(wash.a.sub(.5).mul(.009))
  const shiftY=drops.y.add(runs.sub(.5).mul(.007))
  const ray=reflect(v.negate(),n).add(across.mul(shiftX)).add(vec3(0,shiftY,0)).normalize()
  // Project a soft broken roofline onto the pane using the street's
  // elevation atlas. Keep the sky and brick reflected at optical depth
  // so they move against the curtains as the eye passes the window.
  const sky=mix(vec3(.147,.189,.218),vec3(.067,.115,.194),smoothstep(.056,.57,ray.y))
  const open=select.x.add(select.y).mul(near)
  const road=glass.reflection(ray,sky,open,map,source.roughnessMap!)
  const clear=day.mul(.927).add(.073).mul(rainfall.x.mul(-.326).add(1))
  const light=road.mul(glance.mul(.516).add(.55)).mul(clear)
    .add(vec3(.091,.11,.123).mul(wet).mul(clear)).mul(select.x.add(select.y))
  m.emissiveNode=(source.emissiveNode as T.Node<'vec3'>).add(light.add(daylight.mul(day).mul(fade)).mul(near))
  return m
}
