import {MeshStandardNodeMaterial} from 'three/webgpu'
import {attribute,mix,vec2,vec3,vec4,positionWorld,texture,normalView,normalWorldGeometry,cameraViewMatrix,
  float,abs,max,smoothstep,fwidth,fract,floor,clamp,saturate,mrt,velocity} from 'three/tsl'
import {map} from './maps'
import {wetness} from './lighting'

/** One continuous terrain. Survey-aligned traffic, treads, paint and repairs
 * coexist with world-aligned minerals and natural cover through every bend. */
export async function makeGroundMaterial(){
  const [bitumen,aggregate,wear,field,rubble,granite,rockNormal,weather,cobble,meadowNormals,tread,rubber,foreshore]=await Promise.all([
    map('macadam',16),map('aggregate',16),map('worn',16),map('tussock',8),map('grus',16),
    map('granite'),map('cleavage'),map('weather'),map('setts',8),
    map('tussock-grain',8),map('ruts',16),map('race-wear',16),map('foreshore',12)
  ])
  const ground=new MeshStandardNodeMaterial({roughness:.88,metalness:0})
  ground.name='Granite, meadow, gravel and macadam'
  const color=attribute('meadow','vec3')
  const cover=attribute('cover','vec4')
  const track=attribute('track','vec4')
  const xy=positionWorld.xz
  const atmosphere=texture(weather,xy.div(83)).b
  const grain=texture(field,xy.div(6.7))
  const detail=texture(meadowNormals,xy.div(5.25))
  const water=texture(weather,xy.div(13.45))
  const shade=water.b.sub(.5)
  const rough=texture(aggregate,xy.div(4.5))
  const gritSample=texture(rubble,xy.div(3.7))
  const stone=gritSample.b
  const asphalt=texture(bitumen,xy.div(5.4)).r
  const noise=texture(weather,xy.div(4.75)).b.sub(.5)
  const grainFx=detail.b.sub(.50)
  const fescue=grain.rgb.mul(vec3(2.31,2.38,4.18)).clamp(.19,1.52)
  const variation=vec3(1,.954,.893).add(vec3(.81,.37,.056).mul(shade))
  const land=color.mul(grainFx.mul(1.3).add(.97).max(.31))
    .mul(atmosphere.mul(.68).add(.61)).mul(fescue).mul(variation)
  // Fine coastal sand has a wind-grooved surface above a smooth tide line.
  const beach=smoothstep(.08,.88,cover.w)
  const shell=texture(foreshore,xy.div(8.15).add(shade.mul(.016)))
  const dry=smoothstep(.155,1.58,positionWorld.y.add(shade.mul(.917)).add(noise.mul(.275)))
  // Pale sand still receives the baked contact shade beneath pines,
  // rocks and lighthouse masonry. Keep the tidal response independent.
  const duneLight=color.r.mul(.53).add(.654).clamp(.65,1)
  const sand=mix(vec3(.29,.215,.144),vec3(.72,.60,.421),dry)
    .mul(shell.b.sub(.49).mul(1.31).add(1).max(.45))
    .mul(atmosphere.mul(.471).add(.776)).mul(shade.mul(.32).add(1)).mul(duneLight)
  // Triplanar granite keeps the fissures in proportion above steep cuttings.
  const rockP=positionWorld.div(4.23)
  const weights=abs(normalWorldGeometry).pow(4)
  const axis=weights.div(weights.x.add(weights.y).add(weights.z).max(.001))
  const rockTex=texture(granite,rockP.xy).rgb.mul(axis.z)
    .add(texture(granite,rockP.zy).rgb.mul(axis.x)).add(texture(granite,rockP.xz).rgb.mul(axis.y))
  const slope=normalWorldGeometry.y.oneMinus()
  const cap=smoothstep(.031,.248,slope)
  const lichen=smoothstep(.083,.31,shade.add(grainFx.mul(.57)).sub(cap.mul(.17)))
  const rock=rockTex.mul(rockTex).mul(vec3(.79,.852,.91)).mul(atmosphere.mul(.74).add(.63))
    .mul(mix(vec3(1),vec3(.586,.767,.373),lichen))
  const exposure=cover.z.mul(cap.mul(.56).add(.44))
  const rockWeight=smoothstep(.04,.77,exposure.add(smoothstep(.183,.48,slope)).add(noise.mul(.49)).add(shade.mul(.71)))
  const pathTex=texture(cobble,xy.div(1.46)).rgb
  const pavers=pathTex.mul(pathTex).mul(vec3(.86,.95,1.08)).mul(atmosphere.mul(.27).add(.79))
  const built=smoothstep(.05,.71,cover.w.negate())
  const fieldColor=mix(mix(mix(land,sand,beach),rock,rockWeight),pavers,built)
  const asphaltEdge=cover.x.add(noise.mul(.22)).add(stone.sub(.48).mul(.17))
  const dirtEdge=cover.y.add(noise.mul(1.35)).add(grainFx.mul(.95)).add(shade.mul(1.5))
  const macadam=smoothstep(-.12,.14,asphaltEdge).oneMinus()
  const unsealed=max(smoothstep(-.88,.84,dirtEdge).oneMinus(),smoothstep(-.06,.78,asphaltEdge.add(shade.mul(.91))).oneMinus())
  const u=track.x.mul(.5).add(.5)
  const mask=texture(wear,vec2(u,track.y.div(64)))
  const polish=texture(rubber,vec2(u,track.y.div(117.3)))
  const rut=texture(tread,vec2(u.add(noise.mul(.0017)),track.y.div(42)))
  const wearAmount=track.w
  const mineral=stone.sub(.5)
  // Saw cuts where a crew has replaced a crumbling asphalt shoulder. Each
  // patch has a different start, length and depth into the lane. The two
  // sides are staggered and the repair fades below a few pixels. Reuse
  // existing samples for chipped edges and integrate with wet road shading.
  const side=saturate(track.x.add(.5))
  const bay=track.y.mul(1/13.71).add(side.mul(.451))
  const lot=floor(bay)
  const offset=fract(lot.mul(.618034).add(side.mul(.241)))
  const size=fract(lot.mul(.414214).add(side.mul(.783)))
  const lengthwise=abs(fract(bay).sub(.314).sub(offset.mul(.361))).mul(13.71)
    .sub(size.mul(1.09)).sub(.32)
  const across=cover.x.negate().sub(offset.mul(1.22)).sub(.52)
  const edge=max(lengthwise,across).add(noise.mul(.194)).add(mineral.mul(.123))
  const close=smoothstep(.096,.55,fwidth(track.y)).oneMinus().mul(saturate(track.z.mul(1.86)))
  const strength=close.mul(saturate(size.mul(2.42).sub(.31)))
  const patch=smoothstep(-.08,.031,edge).oneMinus().mul(strength)
  const joint=smoothstep(.023,.1,abs(edge)).oneMinus().mul(strength)
  const seam=max(mask.r,joint.mul(.54)).mul(wearAmount)
  const repair=max(mask.g,patch).mul(wearAmount)
  const patina=polish.g.mul(wearAmount)
  const wet=smoothstep(.39,.92,polish.b.mul(.51).add(atmosphere.mul(.47)).add(shade.mul(.31)).add(noise.mul(.19)))
  const dirt=smoothstep(.19,1.5,dirtEdge).oneMinus().mul(wearAmount)
  const wheelTrack=rut.g.mul(dirt)
  const mud=smoothstep(.42,.89,rut.b.add(shade.mul(.31))).mul(dirt)
  const grit=vec3(.255,.179,.104).mul(mineral.mul(float(2.74).sub(wheelTrack)).add(1).max(.23))
    .mul(atmosphere.mul(.65).add(.62)).mul(shade.mul(.4).add(1))
    .mul(mix(float(1),rut.r.mul(1.39).add(.39),dirt))
    .mul(mix(vec3(1.05,1,.95),vec3(.68,.73,.791),wheelTrack))
  const shoulder=mix(grit,vec3(.111,.092,.063).mul(stone.mul(2.14)),smoothstep(-.3,1.1,dirtEdge))
  const gravelMix=unsealed.mul(max(built.oneMinus(),smoothstep(-1.32,-.35,dirtEdge).oneMinus()))
  const surface=mix(fieldColor,shoulder,gravelMix)
  const tar=vec3(.516,.534,.566).mul(asphalt.mul(asphalt))
    .mul(atmosphere.mul(.46).add(.737)).mul(shade.mul(.38).add(1))
    .mul(float(1).sub(seam.mul(.84)).sub(repair.mul(.329)).sub(patina.mul(.37)).sub(polish.r.mul(wearAmount).mul(.81)).max(.181))
  const edgeSize=clamp(fwidth(cover.x).mul(.6),.016,.26)
  const sideline=smoothstep(float(.071).sub(edgeSize),edgeSize.add(.071),abs(cover.x.add(.38))).oneMinus()
  const local=abs(track.x)
  const fw=clamp(fwidth(track.x).mul(.65),.0025,.06)
  const center=smoothstep(float(.015).sub(fw),fw.add(.015),local).oneMinus()
  const dash=smoothstep(.22,.235,abs(fract(track.y.div(10)).sub(.5))).oneMinus()
  const double=smoothstep(float(.011).sub(fw),fw.add(.011),abs(local.sub(.026))).oneMinus()
  const painted=max(sideline,mix(center.mul(dash),double,smoothstep(.87,.99,track.z)))
    .mul(saturate(track.z.mul(1.9))).mul(smoothstep(.185,.417,asphalt.add(noise.mul(.47)).sub(seam.mul(.21))))
  const chalk=vec3(.638,.608,.516).mul(asphalt.mul(.62).add(.71)).mul(float(1).add(patch.mul(.285)).sub(joint.mul(.64)))
  const paved=mix(tar,chalk,painted)
  const base=mix(surface,paved,macadam)
  const beachWet=smoothstep(-.45,1.12,positionWorld.y)
  // Water hangs in worn lanes, along the lower edge of the crown and
  // in broad depressions. A steep grade sheds the standing water first.
  const level=smoothstep(.00035,.0059,slope).oneMinus()
  const drainage=smoothstep(.57,.936,local).mul(wearAmount)
  const basin=shade.mul(.666).add(noise.mul(.337)).add(atmosphere.sub(.5).mul(.291))
    .add(wet.mul(.118)).add(patina.mul(.085)).add(seam.mul(.061)).add(repair.mul(.098))
    .add(drainage.mul(.093)).sub(asphalt.sub(.39).mul(.097))
  const pool=smoothstep(.138,.224,basin).mul(level)
  const film=smoothstep(-.116,.165,basin).mul(.73).add(.21)
  const pavement=mix(float(.728),float(.48),film).sub(pool.mul(.092)).add(painted.mul(.21))
  const earth=mix(mix(float(.79),float(.921),beach),float(.698),rockWeight)
  const town=mix(earth,float(.616),built)
  const country=mix(town,float(.617).sub(mud.mul(.118)).sub(wheelTrack.mul(.105)),gravelMix)
  const absorb=mix(country,pavement,macadam)
  ground.colorNode=base.mul(beachWet.mul(.54).add(.46)).mul(mix(float(1),absorb,wetness))
  // The aggregate scan is almost uniformly rough. Keep the open summer
  // road matte at grazing angles. Concentrate the reflected sky in worn
  // wheel paths, sealed cracks and puddles.
  const roadRoughness=clamp(float(.429).add(rough.b.mul(.36))
    .sub(patina.mul(.162)).sub(wet.mul(.204)).sub(seam.mul(.184)).sub(repair.mul(.113)).add(painted.mul(.145)),.431,.93)
  const dirtRoughness=float(.915).sub(wheelTrack.mul(.21)).sub(mud.mul(.378)).add(mineral.mul(.24)).max(.369)
  const sandRoughness=mix(float(.29),float(.89),dry).add(noise.mul(.069))
  const fieldRoughness=mix(mix(float(.953).sub(rockWeight.mul(.21)),sandRoughness,beach),dirtRoughness,gravelMix)
  const cured=mix(fieldRoughness,roadRoughness,macadam)
  const gloss=mix(float(.453),float(.289),film).add(rough.b.sub(.93).mul(.37))
    .sub(pool.mul(.154)).add(painted.mul(.054))
  const pitted=mix(fieldRoughness.sub(rockWeight.mul(.213)),float(.395).sub(film.mul(.083)),built)
  const sodden=mix(pitted,dirtRoughness.mul(.79).sub(mud.mul(.116)),gravelMix).max(.211)
  ground.roughnessNode=mix(cured,mix(sodden,gloss,macadam),wetness)
  const rockBump=texture(rockNormal,rockP.xz).rg.mul(axis.y)
    .add(texture(rockNormal,rockP.zy).gr.mul(axis.x)).add(texture(rockNormal,rockP.xy).rg.mul(axis.z)).sub(.5)
  const roadBump=rough.rg.sub(.5)
  const shells=shell.rg.sub(.5).mul(dry.mul(1.21).add(.33))
  const micro=mix(mix(detail.rg.sub(.5).mul(1.12),shells,beach),rockBump.mul(1.26),rockWeight)
  const gravelBump=gritSample.rg.sub(.5).mul(float(1.22).sub(wheelTrack.mul(.62)).sub(mud.mul(.38)))
  const soil=mix(micro,gravelBump,gravelMix)
  const tarBump=roadBump.mul(float(.98).sub(wet.mul(.52)).sub(patina.mul(.16)))
  const bump=mix(soil,tarBump,macadam)
  const ripple=water.rg.sub(.5).mul(.008)
  const enamel=tarBump.mul(float(.652).sub(film.mul(.286))).mul(float(1).sub(pool.mul(.915))).add(ripple)
  const relief=mix(bump,enamel,macadam.mul(wetness))
  ground.normalNode=normalView.add(cameraViewMatrix.mul(vec4(relief.x,0,relief.y,0)).xyz).normalize()
  // The spare motion buffer channel carries only visible asphalt. A wet
  // reflection can never appear on car glass, white beach sand or foliage.
  const layer=macadam.mul(film.mul(.353).add(.068).add(pool.mul(.584))).mul(wetness)
  ground.mrtNode=mrt({velocity:vec4(velocity.xy,layer,1)})
  return ground
}

