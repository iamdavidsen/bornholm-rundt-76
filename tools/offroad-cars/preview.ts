import * as T from 'three/webgpu'
import { VEHICLES, loadVehicle, type VehicleVisual, type VehicleQuality } from '../../src/render/vehicles'

import { Blades, ScreenShape } from '../../src/render/wipers'
const cars = VEHICLES.filter(v=>v.body==='dune'||v.body==='pickup')
if (cars.length!==4 || cars.some((v,i)=>v.id!==20+i || v.teammate!==(v.id^1)))
  throw Error('Expected the two off-road teams in slots 20 to 23')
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
let lineupCars:VehicleVisual[]=[]
let lastQuality:VehicleQuality
function clearStage() {
  vehicle?.dispose()
  vehicle=undefined
  for (const car of lineupCars) car.dispose()
  lineupCars=[]
}

async function take(id=20, angle='front', level=0, quality:VehicleQuality='hero', steer=.0, brake=.0, lights=false, dist=0) {
  if(!vehicle||vehicle.spec.id!==id||lastQuality!==quality) {
    clearStage()
    vehicle=await loadVehicle(id,quality)
    lastQuality=quality
    scene.add(vehicle.root)
  }
  const car=vehicle
  car.setCockpit(angle.startsWith('cabin')||angle.startsWith('mirror'))
  car.setMirror(angle.startsWith('mirror')?mirrorTest():null)
  car.update({steer,distance:dist,brake,lights,rpm:5823,speed:41.5,cameraDistance:[6,19,55,145][level]})
  camera.fov=id>=22?31:29
  const amount=id>=22?1.128:.91
  if(angle==='front') {
    camera.position.set(3.43*amount,2.1*amount,-4.87*amount)
    camera.lookAt(0,.85*amount,-.08)
  } else if (angle==='rear') {
    camera.position.set(-3.54*amount,2.1*amount,4.69*amount)
    camera.lookAt(0,.82*amount,.08)
  } else if(angle==='side'){
    camera.position.set(-5.65*amount,1.302*amount,.02)
    camera.lookAt(0,.851*amount,0)
  } else if(angle==='near'){
    camera.position.set(-2.772,.748,3.892)
    camera.lookAt(-.26,.62,.56)
  } else if(angle==='chase'){
    camera.fov=66
    camera.position.set(0,2.05,5.04)
    camera.lookAt(0,.32,-1.7)
  } else if(angle==='bird'){
    camera.position.set(.10,11.3,-.18)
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
  camera.updateProjectionMatrix()
  renderer.info.reset()
  renderer.render(scene,camera)
  const {drawCalls:calls,triangles:tris}=renderer.info.render
  await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
  return {id,level:car.lod,calls,tris,
          textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries}
}

async function check(){
  const start=performance.now()
  clearStage()
  const fleet=await Promise.all(cars.map(s=>loadVehicle(s.id,s.id%2===0?'hero':'rival')))
  const corners=[{steer:.315,spin:-2.1,offset:.034},{steer:.39,spin:-2.2,offset:.026},
                  {steer:0,spin:-2.3,offset:-.016},{steer:0,spin:-2.35,offset:-.022}]
  const output=[]
  for(const car of fleet) {
    if (car.quality==='hero') {
      const trim=car.windshieldTrim
      if (!trim) throw Error('Missing screen on '+car.spec.model)
      const shell=trim.geometry, before=shell.getAttribute('position').array.slice()
      const blades=new Blades(trim,new ScreenShape(car.spec.body))
      const p=trim.geometry.getAttribute('position').array
      for (let k=1;k<=32;k++) blades.pose(1.521*k/32)
      let moving=0
      for (let i=0;i<p.length;i+=3) {
        const distance=Math.hypot(p[i]-before[i],p[i+1]-before[i+1],p[i+2]-before[i+2])
        if (!Number.isFinite(distance)||distance>.94) throw Error('Detached wiper')
        if (distance>.001) moving++
      }
      if (moving<400 || moving>600) throw Error('Check blade spans on '+car.spec.model)
      blades.pose(0)
      if (p.some((v,i)=>Math.abs(v-before[i])>.000003)) throw Error('Wiper did not park')
      blades.dispose()
      if (trim.geometry!==shell) throw Error('Lost team shell')
    }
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
    const {width,height,length}=car.spec
    if(before!==1||car.root.children[0]!==car.body||Math.abs(spans.z-length)>.035||
       Math.abs(spans.x-width)>.055||Math.abs(spans.y-height)>.035||Math.abs(bounds.min.y)>.03)
      throw Error('Bounds mismatch '+JSON.stringify(bounds))
    output.push([car.spec.id,car.spec.number,...spans.toArray().map(n=>Number(n.toFixed(3)))])
    car.dispose()
    car.dispose()
  }
  return {timeMs:Math.round(performance.now()-start),vehicles:output}
}
async function glb() {
  const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js')
  const {MeshoptDecoder}=await import('three/addons/libs/meshopt_decoder.module.js')
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  const report:Record<string,number[]>={}
  for(const name of ['dune','pickup']) {
    const data=await loader.loadAsync('/cars/'+name+'.glb')
    if(data.scenes.length!==4)throw Error('Missing LOD in '+name)
    const meshes=new Set<T.BufferGeometry>()
    const materials=new Set<T.Material>()
    report[name]=data.scenes.map(s=>{
      let total=0
      s.traverse(o=>{
        if(!(o instanceof T.Mesh))return
        const geom:T.BufferGeometry=o.geometry
        meshes.add(geom)
        materials.add(o.material)
        const attr=geom.getAttribute('position')
        const ix=geom.getIndex()
        if(!ix||!attr||ix.count%3)throw Error('Missing geometry')
        for(let i=0;i<ix.count;i++)if(ix.getX(i)>=attr.count)throw Error('Invalid index')
        total+=ix.count/3
      })
      if(total<1000)throw Error('Incomplete geometry')
      return total
    })
    for (const g of meshes)g.dispose()
    for (const m of materials) {
      for (const value of Object.values(m))if(value instanceof T.Texture)value.dispose()
      m.dispose()
    }
  }
  return report
}

async function lineup() {
  clearStage()
  lineupCars=await Promise.all(cars.map(s=>loadVehicle(s.id,'hero')))
  lineupCars.forEach((v,id)=>{
    v.root.position.set((id-1.5)*3.05,0,id<2?-.4:.35)
    v.root.rotation.y=-.29
    v.update({lights:id%2===0,steer:.09})
    scene.add(v.root)
  })
  camera.position.set(1.7,4.2,-11.8)
  camera.fov=40
  camera.lookAt(0,.64,-.25)
  camera.updateProjectionMatrix()
  renderer.render(scene,camera)
  renderer.info.reset()
  renderer.render(scene,camera)
  const {drawCalls:calls,triangles:tris}=renderer.info.render
  await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
  return {count:lineupCars.length,calls,tris,textures:renderer.info.memory.textures}
}
Object.assign(window,{take,check,glb,lineup,ready: true,backend:renderer.backend.constructor.name})
