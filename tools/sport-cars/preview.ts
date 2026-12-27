import * as T from 'three/webgpu'
import { loadVehicle, type VehicleVisual, type VehicleQuality } from '../../src/render/vehicles'

import { Blades, ScreenShape } from '../../src/render/wipers'
const query=new URLSearchParams(location.search)
const width=Number(query.get('width'))||1000
const height=Number(query.get('height'))||562
const renderer=new T.WebGPURenderer({antialias:true,forceWebGL:query.has('gl')})
renderer.setSize(width,height)
renderer.setPixelRatio(1)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=1.07
document.body.appendChild(renderer.domElement)
await renderer.init()
const scene=new T.Scene()
const camera=new T.PerspectiveCamera(40,width/height,.024,800)

function lighting() {
  const panel=document.createElement('canvas')
  panel.width=1536;panel.height=768
  const p=panel.getContext('2d')!
  const sky=p.createLinearGradient(0,0,0,768)
  sky.addColorStop(0,'#5488ba')
  sky.addColorStop(.28,'#a8cded')
  sky.addColorStop(.48,'#fffae9')
  sky.addColorStop(.485,'#899898')
  sky.addColorStop(.52,'#7b7666')
  sky.addColorStop(1,'#646362')
  p.fillStyle=sky;p.fillRect(0,0,1536,768)
  let seed=5
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  for(let j=0;j<800;j++){
    const x=rnd()*1536
    const h=(.61+.28*Math.sin(.014*x)+.13*Math.sin(.037*x))*(10+rnd()*40)
    p.fillStyle=rnd()>.45?'#3e4c40':'#232f2d'
    p.beginPath()
    p.moveTo(x-3,394);p.lineTo(x,390-h);p.lineTo(x+4,394);p.fill()
  }
  for(const [x,y,w,h] of [[64,180,185,62],[462,274,288,46],[1034,277,302,26],[831,96,164,45]]){
    p.fillStyle='#fffbec'
    p.fillRect(x,y,w,h)
  }
  const skyTexture=new T.CanvasTexture(panel)
  skyTexture.colorSpace=T.SRGBColorSpace
  skyTexture.mapping=T.EquirectangularReflectionMapping
  scene.environment=skyTexture
  scene.environmentIntensity=1
  scene.background=skyTexture
  scene.backgroundBlurriness=.27
  scene.backgroundIntensity=.78
  scene.add(new T.HemisphereLight(0xc6deff,0xd4b485,.71))
  const sun=new T.DirectionalLight(0xffefd6,2.75)
  sun.position.set(6,7,-4)
  scene.add(sun)
  const rim=new T.DirectionalLight(0xfff9f2,1.31)
  rim.position.set(-5,3,7)
  scene.add(rim)
  const floor=new T.Mesh(new T.PlaneGeometry(32,32),new T.MeshStandardMaterial({color:0x777471,roughness:.72,metalness:.081}))
  floor.rotation.x=-Math.PI*.5;floor.position.y=-.011
  scene.add(floor)
  const obj=document.createElement('canvas')
  obj.width=128;obj.height=256
  const ctx=obj.getContext('2d')!
  const id=ctx.getImageData(0,0,128,256)
  for(let y=0;y<256;y++)for(let x=0;x<128;x++){
    const d=Math.pow(Math.abs(x-64)/46,5)+Math.pow(Math.abs(y-128)/100,5)
    id.data[4*(128*y+x)+3]=Math.min(236,245/(1+d*d*.58))
  }
  ctx.putImageData(id,0,0)
  const t=new T.CanvasTexture(obj)
  const m=new T.MeshBasicMaterial({map:t,color:0x000000,transparent:true,opacity:.84,depthWrite:false})
  const shadow=new T.Mesh(new T.PlaneGeometry(2.84,5.63),m)
  shadow.rotation.x=-Math.PI*.5;shadow.position.y=-.009;scene.add(shadow)
}
lighting()

const rearTarget=new T.RenderTarget(480,128)
const rearScene=new T.Scene()
const rearCamera=new T.OrthographicCamera(-1.875,1.875,.5,-.5,.1,10)
rearCamera.position.z=-2
rearCamera.lookAt(0,0,0)
function mirrorTest(){
  if(!rearScene.children.length) {
    // Red on the driver's left, green on the right, blue at the top.
    for (const [x,y,w,h,c] of [[-.9375,0,1.875,1,0xda2811],[.9375,0,1.875,1,0x24b756],
      [0,.38,3.75,.24,0x2a88f1],[0,-.425,3.75,.15,0xfce446],[0,.0,.065,.75,0xffffff]]) {
      const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({side:T.DoubleSide,color:c}))
      m.position.set(x,y,-rearScene.children.length*.1)
      rearScene.add(m)
    }
  }
  renderer.setRenderTarget(rearTarget)
  renderer.render(rearScene,rearCamera)
  renderer.setRenderTarget(null)
  return rearTarget.texture
}

let vehicle:VehicleVisual|undefined
let lastQuality:VehicleQuality
async function take(id=28, angle='front', level=0, quality:VehicleQuality='hero', steer=.0, brake=.0, lights=false, dist=0) {
  if(!vehicle||vehicle.spec.id!==id||lastQuality!==quality) {
    if(vehicle)vehicle.dispose()
    vehicle=await loadVehicle(id,quality)
    lastQuality=quality
    scene.add(vehicle.root)
  }
  const car=vehicle
  car.setCockpit(angle.startsWith('cabin')||angle.startsWith('mirror'))
  car.setMirror(angle.startsWith('mirror')?mirrorTest():null)
  car.update({steer,distance:dist,brake,lights,rpm:5823,speed:41.5,cameraDistance:[6,19,55,145][level]})
  camera.fov=35
  if(angle==='front') {
    camera.position.set(3.43,1.494,-4.87)
    camera.lookAt(0,.655,-.16)
  } else if (angle==='nose') {
    camera.position.set(-1.75,1.52,-4.105)
    camera.lookAt(0,.582,-1.03)
  } else if (angle==='tail') {
    camera.position.set(-1.56,1.23,4.228)
    camera.lookAt(0,.598,1.002)
  } else if (angle==='rear') {
    camera.position.set(-3.54,1.394,4.69)
    camera.lookAt(0,.592,.19)
  } else if(angle==='side'){
    camera.position.set(-5.65,1.106,.02)
    camera.lookAt(0,.637,0)
  } else if(angle==='near'){
    camera.position.set(-2.772,.748,3.892)
    camera.lookAt(-.26,.62,.56)
  } else if(angle==='chase'){
    camera.fov=66
    camera.position.set(0,2.05,5.04)
    camera.lookAt(0,.32,-1.7)
  } else if(angle==='bird'){
    camera.position.set(.10,6,-.18)
    camera.lookAt(0,0,0)
  } else if (angle==='cabin'){
    camera.fov=62
    camera.position.fromArray(car.spec.eyes)
    camera.rotation.set(-6*Math.PI/180,0,0)
  } else if (angle==='cabin2'||angle==='mirror'){
    camera.fov=64
    camera.position.fromArray(car.spec.eyes).add(new T.Vector3(0,-.045,.09))
    camera.rotation.set(-9*Math.PI/180,0,0)
  } else if (angle==='cabin3'||angle==='mirrorR'){
    camera.fov=62
    camera.position.fromArray(car.spec.eyes).add(new T.Vector3(.08,-.027,.085))
    camera.rotation.set(-9*Math.PI/180,-.6,0)
  } else if (angle==='notes'){
    car.setCockpit(true)
    camera.fov=27
    camera.position.fromArray(car.spec.eyes).add(new T.Vector3(.423,-.076,.007))
    camera.lookAt(.326,car.spec.dash[1]-.058,car.spec.dash[2]+.072)
  } else if (angle==='rain'){
    car.setCockpit(true)
    camera.fov=66
    camera.position.fromArray(car.spec.eyes).add(new T.Vector3(.056,-.035,.112))
    camera.rotation.set(-8*Math.PI/180,0,0)
  } else if (angle==='dash'){
    car.setCockpit(true)
    camera.fov=40
    camera.position.fromArray(car.spec.eyes)
    camera.lookAt(...car.spec.dash)
  } else if (angle==='wheel') {
    camera.fov=35
    camera.position.set(-1.91,.54,1.91)
    camera.lookAt(-.85,.373,1.21)
  } else throw Error('Unknown view')
  const blades=angle==='rain' ? new Blades(car.windshieldTrim!,new ScreenShape(car.spec.body)):null
  blades?.pose(1.034)
  camera.updateProjectionMatrix()
  renderer.info.reset()
  renderer.render(scene,camera)
  const {drawCalls:calls,triangles:tris}=renderer.info.render
  await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
  blades?.dispose()
  return {id,level:car.lod,calls,tris,
          textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries}
}

async function check(){
  const start=performance.now()
  vehicle?.dispose()
  vehicle=undefined
  const fleet=await Promise.all([28,29,30,31].map(id=>loadVehicle(id,id%2?'rival':'hero')))
  const corners=[{steer:.315,spin:-2.1,offset:.034},{steer:.39,spin:-2.2,offset:.026},
                  {steer:0,spin:-2.3,offset:-.016},{steer:0,spin:-2.35,offset:-.022}]
  const output=[]
  for(const car of fleet) {
    car.update({wheels:corners,heave:.019,roll:.13,pitch:-.027,rpm:6411,brake:.793})
    car.wheels.forEach((v,i)=>{
      if(Math.abs(v.steer.position.y-car.spec.radius-corners[i].offset)>1e-6||v.steer.rotation.y!==-corners[i].steer||v.axle.rotation.x!==corners[i].spin)throw Error('Incorrect wheel transform')
    })
    car.root.position.y=74.1
    car.root.rotation.y=-2.158
    car.update({wheels:corners,heave:.033,roll:-.655,pitch:.321})
    car.root.updateMatrixWorld(true)
    car.wheels.forEach((v,i)=>{
      const pivot=new T.Vector3().fromArray(car.spec.wheels[i])
      pivot.y+=corners[i].offset
      const center=car.body.worldToLocal(v.axle.getWorldPosition(new T.Vector3()))
      const up=new T.Vector3().setFromMatrixColumn(v.steer.matrixWorld,1)
      const normal=new T.Vector3().setFromMatrixColumn(car.body.matrixWorld,1)
      if(center.distanceTo(pivot)>1e-6||up.dot(normal)<.999999||v.steer.parent!==car.body)
        throw Error('Wheel no longer follows its suspension mount')
    })
    car.root.position.y=0
    car.root.rotation.y=0
    for (const [meters,n] of [[6,car.quality==='hero'?0:1],[25,1],[58,2],[145,3],[6,car.quality==='hero'?0:1]]){
      car.update({cameraDistance:meters,wheels:corners})
      if(car.lod!==n)throw Error('Wrong LOD')
    }
    if(car.quality==='hero'){
      const trim=car.windshieldTrim!
      const parked=trim.geometry
      const blades=new Blades(trim,new ScreenShape(car.spec.body))
      const pos=trim.geometry.getAttribute('position')
      const rest=parked.getAttribute('position')
      const v=new T.Vector3(),q=new T.Vector3()
      for(const angle of [1.046,.44,0]){
        blades.pose(angle)
        let active=0
        for(let i=0;i<pos.count;i++){
          v.fromBufferAttribute(pos,i)
          q.fromBufferAttribute(rest,i)
          const distance=v.distanceTo(q)
          if(!Number.isFinite(distance) || distance>.99)throw Error('Invalid wiper displacement')
          if(distance>.006)active++
        }
        if(angle && (active<1700||active>4070))throw Error('Invalid wiper coverage '+active)
      }
      blades.dispose()
      if(trim.geometry!==parked)throw Error('Lost original trim')
    }
    const before=car.root.children.length
    const bounds=new T.Box3()
    car.update({distance:0,heave:0,roll:0,pitch:0,steer:0,lights:false,brake:0})
    car.root.updateMatrixWorld(true)
    car.root.traverseVisible(node=>{
      if(node instanceof T.Mesh){
        const geom=node.geometry
        if(geom.attributes.position.count===0||!geom.boundingBox||!Number.isFinite(geom.boundingBox.min.y))throw Error('Missing bounds')
        bounds.union(geom.boundingBox.clone().applyMatrix4(node.matrixWorld))
      }
    })
    const spans=bounds.getSize(new T.Vector3())
    if(before!==1||car.root.children[0]!==car.body||spans.z<3.65||spans.z>5.1||spans.x<1.6||spans.x>2.25||spans.y<1||spans.y>1.6||Math.abs(bounds.min.y)>.03)throw Error('Bounds mismatch '+JSON.stringify(bounds))
    output.push([car.spec.id,car.spec.number,...spans.toArray().map(n=>Number(n.toFixed(3)))])
    car.dispose()
    car.dispose()
  }
  return {timeMs:Math.round(performance.now()-start),vehicles:output}
}
Object.assign(window,{take,check,ready:true,backend:renderer.backend.constructor.name})
