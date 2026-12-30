import * as T from 'three/webgpu'
import {Headlights} from './headlights'
import {BreakFX} from './breakFX'
import {Reflection} from './probe'
import {RearMirror} from './mirror'
import {map} from './maps'
import {createFilm} from './film'
import {Landscape} from './landscape'
import {atmosphere} from './weather'
import {Visibility} from './visibility'
import {ContactShadows} from './contact'
import {makeFarmsteads} from '../world/farmsteads'
import {createFarmsteads} from './farmsteads'
import {shapeBeaches} from '../world/beach'
import {Birds} from './birds'
import {shapeShore} from '../world/shore'
import {makeNorth} from '../world/north'
import {createNorth} from './north'
import {makeUplands} from '../world/uplands'
import {createUplands} from './uplands'
import {makeHarbours} from '../world/harbours'
import {createHarbours} from './harbours'
import {makeTowns} from '../world/towns'
import {makeMarkets} from '../world/markets'
import {makeHeritage} from '../world/heritage'
import {createHeritage} from './heritage'
import {createPlayground} from './playground'
import {preparePlayground} from '../world/playground'
import {makeFlora} from '../world/flora'
import {createAirfield} from './airfield'
import {prepareAirfield} from '../world/airfield'
import {Obstacles} from '../world/obstacles'
import {makeMeadow} from './meadow'
import {promenade} from './promenade'
import {makeStone} from './granite'
import {makeGeology} from '../world/geology'
import {createRoadside} from './roadside'
import {makeGrove} from './grove'
import {loadArchitecture} from './architecture'
import type {Network} from '../world/network'
import type {Island} from '../world/terrain'

export async function createStage(canvas:HTMLCanvasElement,island:Island,net:Network) {
  const renderer=new T.WebGPURenderer({
    canvas,antialias:false,alpha:false,powerPreference:'high-performance',
    forceWebGL:new URLSearchParams(location.search).has('webgl')
  })
  await renderer.init()
  const backend=(renderer.backend as {isWebGPUBackend?:boolean}).isWebGPUBackend?'WebGPU':'WebGL 2'
  renderer.toneMapping=T.ACESFilmicToneMapping
  renderer.toneMappingExposure=1.02
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.PCFShadowMap
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(54,innerWidth/innerHeight,.085,3500)
  const resize=()=>{
    renderer.setPixelRatio(Math.min(devicePixelRatio,7168/Math.max(innerWidth,innerHeight)))
    renderer.setSize(innerWidth,innerHeight,false)
    camera.aspect=innerWidth/innerHeight
    camera.updateProjectionMatrix()
  }
  resize()
  window.addEventListener('resize',resize)
  const obstacles=new Obstacles()
  const towns=makeTowns(island,net,obstacles)
  // Keep the island's deterministic vegetation and boulders independent of
  // local harbour and airfield earthworks. Both clear only their own plots.
  const geology=makeGeology(island,net,obstacles)
  const flora=makeFlora(island,net,obstacles)
  const ports=makeHarbours(island,net,towns,obstacles,flora,geology)
  const summits=makeUplands(island,net,obstacles,flora,geology)
  const headland=makeNorth(island,net,towns,obstacles,flora,geology)
  const farmlands=makeFarmsteads(island,net,towns,obstacles,flora,geology)
  shapeBeaches(island,net)
  shapeShore(island,net,obstacles,flora,geology)
  prepareAirfield(island,obstacles,flora)
  preparePlayground(island,net,obstacles,flora)
  const courtyards=makeHeritage(island,net,towns,obstacles,flora,geology)
  makeMarkets(island,towns,obstacles)
  const [terrain,sky,architecture,grove,meadow,stone,roadside,harbours,uplands,north,farms,heritage]=await Promise.all([
    Landscape.create(island,net),atmosphere(scene,island,backend==='WebGPU'),loadArchitecture(towns.placements),
    makeGrove(flora,island),makeMeadow(island,obstacles,net),makeStone(geology),createRoadside(island,net,obstacles),createHarbours(ports),createUplands(summits),createNorth(headland),createFarmsteads(farmlands),createHeritage(scene,courtyards)
  ])
  const field=createAirfield(island)
  const track=createPlayground(island,obstacles)
  const streets=promenade(island,net,towns,obstacles,courtyards)
  obstacles.linkWild(island,flora,geology)
  const birds=new Birds(island,obstacles,towns.boats)
  const debris=new BreakFX(obstacles.breakables)
  scene.add(debris.mesh,debris.foliage,birds.mesh)
  const shadows=new ContactShadows(island)
  scene.add(farms.group,north.group,uplands.group,harbours.group,field.group,track.group,terrain.group,architecture.group,grove.group,shadows.mesh,meadow.group,streets.group,stone.group,roadside.group)
  const visibility=new Visibility(island,towns.plots)
  const dir=new T.Vector3()
  const film=createFilm(renderer,scene,camera,backend==='WebGPU',sky.stock,sky.sun)
  const headlights=new Headlights(scene,island,streets.lanterns,film.cinematic,ports)
  const probe=new Reflection(renderer,scene,island,towns,obstacles)
  probe.enabled=backend==='WebGPU'&&!new URLSearchParams(location.search).has('noprobe')
  const mirror=new RearMirror(!new URLSearchParams(location.search).has('nomirror')?{
    renderer,scene,terrain:terrain.group,architecture:architecture.group,places:towns.placements,
    flora,trees:grove.group,canopy:await map('canopy'),weather:await map('weather'),shadows:shadows.mesh
  }:undefined)
  function render(t:number,scale=film.distance,motion=0){
    const p=camera.position
    camera.getWorldDirection(dir)
    terrain.update(p.x,p.z,scale)
    sky.update(p,dir,t,scale)
    visibility.begin(camera,sky.sun,scale)
    terrain.cull(visibility)
    sky.cull(visibility.enabled?visibility.horizon.dryRadius(p):0)
    architecture.update(camera,t,scale,sky.visibility)
    harbours.update(camera,t,scale,sky.visibility)
    uplands.update(camera,t,scale,sky.visibility)
    north.update(camera,t,scale,sky.visibility)
    farms.update(camera,t,scale,sky.visibility)
    streets.update(camera,t,scale)
    heritage.update(camera,t,scale)
    field.update(camera,t,scale)
    track.update(camera,t,scale,sky.visibility)
    stone.update(camera,scale)
    roadside.update(camera,t,scale)
    grove.update(camera,scale,t,film.cinematic?renderer.domElement.width*renderer.domElement.height*film.scale**2:0)
    debris.update(p)
    meadow.update(camera,t,scale)
    birds.update(camera,t,scale,sky.visibility)
    mirror.render()
    film.render(t,motion)
  }
  return {film,probe,mirror,headlights,visibility,landscape:terrain,field,birds,wake:meadow.wake,renderer,backend,scene,camera,terrain,sky,towns,architecture,obstacles,grove,shadows,roadside,resize,render}
}
export type Stage=Awaited<ReturnType<typeof createStage>>
