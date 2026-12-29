import {MeshStandardNodeMaterial,SRGBColorSpace} from 'three/webgpu'
import {attribute,mix,vec2,vec3,vec4,positionWorld,texture,normalView,normalWorldGeometry,cameraViewMatrix,
  float,abs,max,smoothstep,fwidth,fract,floor,clamp,saturate,mrt,velocity,sin} from 'three/tsl'
import {map} from './maps'
import {wetness} from './lighting'

/** One continuous terrain. Survey-aligned traffic, treads, paint and repairs
 * coexist with world-aligned minerals and natural cover through every bend. */
export async function makeGroundMaterial(){
  const [bitumen,aggregate,wear,field,rubble,granite,rockNormal,weather,cobble,meadowNormals,tread,rubber,foreshore]=await Promise.all([
    map('macadam',16),map('aggregate',16),map('worn',16),map('tussock',8),map('grus',16),
    map('outcrop',8),map('gneiss',8),map('weather'),map('setts',8),
    map('tussock-grain',8),map('ruts',16),map('race-wear',16),map('foreshore',12)
  ])
  granite.colorSpace=SRGBColorSpace
  const ground=new MeshStandardNodeMaterial({roughness:.88,metalness:0})
  ground.name='Granite, meadow, gravel and macadam'
  const color=attribute('meadow','vec3')
  const growth=attribute('growth','float')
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
  const variation=vec3(.977,1.012,1.08).add(vec3(.79,.43,.188).mul(shade))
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
  // Carry the same gneiss and pegmatite seams from the sculpted walls
  // down onto bedrock. A little slow warping interrupts the tile grid.
  const rockP=positionWorld.div(5.43).add(vec3(.067,.097,-.061).mul(shade))
  const weights=abs(normalWorldGeometry).pow(4)
  const axis=weights.div(weights.x.add(weights.y).add(weights.z).max(.001))
  const rockTex=texture(granite,rockP.xy).rgb.mul(axis.z)
    .add(texture(granite,rockP.zy).rgb.mul(axis.x)).add(texture(granite,rockP.xz).rgb.mul(axis.y))
  const slope=normalWorldGeometry.y.oneMinus()
  const cap=smoothstep(.031,.248,slope)
  const lichen=smoothstep(.081,.287,shade.add(grainFx.mul(.54)).add(growth.mul(.37)).sub(cap.mul(.14)))
  const rock=rockTex.mul(vec3(.711,.736,.784)).mul(atmosphere.mul(.968).add(.442))
    .mul(mix(vec3(1),vec3(.629,.824,.346),lichen))
  const exposure=cover.z.mul(cap.mul(.56).add(.44))
  const rockWeight=smoothstep(.04,.77,exposure.add(smoothstep(.183,.48,slope)).add(noise.mul(.49)).add(shade.mul(.71)))
  const pathTex=texture(cobble,xy.div(1.46)).rgb
  const pavers=pathTex.mul(pathTex).mul(vec3(.86,.95,1.08)).mul(atmosphere.mul(.27).add(.79))
  const built=smoothstep(.05,.71,cover.w.negate())
  // Wind-carved tongues of sand and mats of heather. Keep the same
  // growth field as the instanced plants beyond their last visible LOD.
  const matting=smoothstep(.028,.799,growth.add(noise.mul(.74)).add(grainFx.mul(.47)))
    .mul(growth.mul(4.3).min(1)).mul(smoothstep(.095,.27,slope).oneMinus())
  const thatch=mix(vec3(.114,.129,.054),vec3(.22,.216,.119),beach).mul(fescue)
    .mul(grainFx.mul(1.48).add(.93).max(.27)).mul(atmosphere.mul(.77).add(.56))
    .mul(variation)
  const coverColor=mix(mix(mix(land,sand,beach),rock,rockWeight),thatch,matting)
  const fieldColor=mix(coverColor,pavers,built)
  const asphaltEdge=cover.x.add(noise.mul(.22)).add(stone.sub(.48).mul(.17))
  const dirtEdge=cover.y.add(noise.mul(1.35)).add(grainFx.mul(.95)).add(shade.mul(1.5))
  const macadam=smoothstep(-.12,.14,asphaltEdge).oneMinus()
  const unsealed=max(smoothstep(-.88,.84,dirtEdge).oneMinus(),smoothstep(-.06,.78,asphaltEdge.add(shade.mul(.91))).oneMinus())
  const u=track.x.mul(.5).add(.5)
  // Sections dry, oxidise and get relaid at different times. Stretch
  // the survey coordinate continuously so identical repairs never march
  // down successive 64 m bays. Paint remains at the measured spacing.
  const length=track.y
  const condition=texture(weather,xy.div(837)).level(float(3.8)).b
  const age=smoothstep(.243,.661,condition.add(atmosphere.sub(.5).mul(.351)))
  const wander=sin(length.mul(.041)).mul(.019).add(sin(length.mul(.077)).mul(.013))
  const mask=texture(wear,vec2(u,length.mul(1/68.27).add(sin(length.mul(.022)).mul(.159))))
  const polish=texture(rubber,vec2(u.add(wander),length.div(117.3)))
  const rut=texture(tread,vec2(u.add(wander.mul(.66)).add(noise.mul(.0067)),
    length.div(43.6).sub(sin(length.mul(.039)).mul(.112))))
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
  const seam=max(mask.r.mul(age.mul(.824).add(.176)),joint.mul(.69)).mul(wearAmount)
  const repair=max(mask.g.mul(age.mul(.672).add(.328)),patch).mul(wearAmount)
  const patina=polish.g.mul(.73).add(mask.b.mul(.27)).mul(wearAmount)
  const wet=smoothstep(.39,.92,polish.b.mul(.51).add(atmosphere.mul(.47)).add(shade.mul(.31)).add(noise.mul(.19)))
  const dirt=smoothstep(.19,1.5,dirtEdge).oneMinus().mul(wearAmount)
  const wheelTrack=rut.g.mul(dirt)
  const mud=smoothstep(.42,.89,rut.b.add(shade.mul(.31))).mul(dirt)
  const gravelTone=mix(vec3(.186,.154,.111),vec3(.287,.195,.116),age)
  const grit=gravelTone.mul(mineral.mul(float(2.63).sub(wheelTrack.mul(.69))).add(1).max(.23))
    .mul(atmosphere.mul(.65).add(.62)).mul(shade.mul(.4).add(1))
    .mul(mix(float(1),rut.r.mul(1.39).add(.39),dirt))
    .mul(mix(vec3(1.05,1,.95),vec3(.68,.73,.791),wheelTrack))
  const shoulder=mix(grit,vec3(.111,.092,.063).mul(stone.mul(2.14)),smoothstep(-.3,1.1,dirtEdge))
  const gravelMix=unsealed.mul(max(built.oneMinus(),smoothstep(-1.32,-.35,dirtEdge).oneMinus()))
  const surface=mix(fieldColor,shoulder,gravelMix)
  // Fresh binder is cooler and darker. The wheel paths polish through
  // dust while wind blows fines back across the last few decimetres.
  const mineralHue=mix(vec3(.382,.423,.473),vec3(.566,.564,.562),age)
  const worn=mineralHue.mul(asphalt.mul(asphalt))
    .mul(atmosphere.mul(.42).add(.754)).mul(shade.mul(.39).add(1))
    .mul(float(1).sub(seam.mul(.786)).sub(repair.mul(.36)).sub(patina.mul(.422)).sub(polish.r.mul(wearAmount).mul(.712)).max(.195))
  const dust=smoothstep(-.891,.245,asphaltEdge.add(shade.mul(.887)).add(noise.mul(.42)))
    .mul(age.mul(.333).add(.118)).mul(built.oneMinus())
  const tar=mix(worn,shoulder,dust)
  const edgeSize=clamp(fwidth(cover.x).mul(.6),.016,.26)
  const sideline=smoothstep(float(.071).sub(edgeSize),edgeSize.add(.071),abs(cover.x.add(.38))).oneMinus()
  const local=abs(track.x)
  const fw=clamp(fwidth(track.x).mul(.65),.0025,.06)
  const center=smoothstep(float(.015).sub(fw),fw.add(.015),local).oneMinus()
  const dash=smoothstep(.22,.235,abs(fract(track.y.div(10)).sub(.5))).oneMinus()
  const double=smoothstep(float(.011).sub(fw),fw.add(.011),abs(local.sub(.026))).oneMinus()
  const fragment=asphalt.add(noise.mul(.38)).add(mineral.mul(.139))
    .sub(seam.mul(.22)).sub(age.mul(.051)).sub(dust.mul(.137))
  // The nearest survey can change from one road to another across a
  // triangle at a fork. A legitimate change in road chainage is close to
  // walking distance. Suppress false centre lines across a survey jump.
  const span=fwidth(xy.x).add(fwidth(xy.y)).max(.0001)
  const jump=smoothstep(span.mul(1.43),span.mul(1.91),fwidth(track.y))
  const clear=smoothstep(.817,2.117,cover.x.negate()).mul(jump.oneMinus())
  const painted=max(sideline,mix(center.mul(dash),double,smoothstep(.87,.99,track.z)).mul(clear))
    .mul(saturate(track.z.mul(1.9))).mul(smoothstep(.147,.384,fragment))
  const chalk=vec3(.641,.622,.544).mul(asphalt.mul(.689).add(.681))
    .mul(float(1).add(patch.mul(.25)).sub(joint.mul(.64)).sub(dust.mul(.23)))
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
  const roadRoughness=clamp(float(.392).add(rough.b.mul(.36)).add(age.mul(.058))
    .sub(patina.mul(.177)).sub(wet.mul(.189)).sub(seam.mul(.17)).sub(repair.mul(.103)).add(painted.mul(.142)),.431,.93)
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
  const turf=detail.rg.sub(.5).mul(1.12)
  const micro=mix(mix(mix(turf,shells,beach),rockBump.mul(1.26),rockWeight),turf,matting)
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

