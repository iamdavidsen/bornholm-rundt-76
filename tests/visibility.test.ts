import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three/webgpu'
import {Horizon,Visibility,activeView} from '../src/render/visibility'
import {WIDTH,DEPTH,PITCH,STRIDE} from '../src/world/terrain'
import type {BuildingPlot} from '../src/world/towns'

const land=(height:number)=>{
  const elevation=new Int16Array(STRIDE*(1+DEPTH/PITCH))
  elevation.fill(200*height)
  return {elevation,height:()=>height}
}
test('a skyline blocks the whole extent or it leaves it visible',()=>{
  const island=land(2)
  const eye=new T.Vector3(4000,5,4000)
  for(let j=1900;j<=2100;j++)for(let i=1900;i<=2100;i++){
    const dx=Math.abs(i-2000),dz=Math.abs(j-2000)
    if(Math.max(dx,dz)>28&&Math.max(dx,dz)<48&&!(j<2000&&dx<=1))
      island.elevation[i+STRIDE*j]=3600
  }
  const h=new Horizon(island)
  h.begin(eye,1.28)
  for(const [x,z] of [[4200,4000],[3994,4230],[3770,4000],[4200,4200],[3800,3800],[4200,3800]]){
    assert.ok(h.hidden(x,14,z,7),'missing ridge at '+x+' / '+z)
    assert.equal(h.hidden(x,100,z,7),false)
  }
  assert.equal(h.hidden(4000,13,3780,9),false,'a narrow valley must remain visible')
  assert.equal(h.hidden(4076,12,4000,25),false,'the near side touches the ridge')
  assert.equal(h.hidden(4040,4,4000,3),false)
  assert.ok(h.columns>0)
  h.begin(eye.setY(60),1.28)
  assert.equal(h.hidden(4200,14,4000,7),false,'high camera sees past ridge')
  h.begin(eye.set(4000,5,4000),.54)
  assert.ok(h.hidden(4200,14,4000,7))
})
test('an inset opaque house floor can occlude, but open landmark bounds cannot',()=>{
  const island=land(2)
  const eye=new T.Vector3(4000,3,4000)
  const plot:BuildingPlot={name:'house1',x:4024,y:2,z:4000,yaw:0,width:12,depth:6.4,scale:1,street:true}
  const tower:BuildingPlot={...plot,x:3976,name:'vandtaarn'}
  const h=new Horizon(island,[plot,tower])
  h.begin(eye,1.28)
  assert.ok(h.hidden(4120,4,4000,3))
  assert.equal(h.hidden(3880,4,4000,3),false)
  assert.equal(h.hidden(4120,10,4000,3),false)
  assert.equal(h.hidden(4120,4,4000,32),false)
  assert.equal(h.hidden(4120,4,4050,3),false)
})
test('shadow and driving views have independent conservative extents',()=>{
  const c=new T.PerspectiveCamera(54,16/9,.05,1600)
  c.position.set(4100,3,4000)
  const sun=new T.DirectionalLight()
  sun.position.set(4100,23,4140);sun.target.position.set(4100,0,3960)
  Object.assign(sun.shadow.camera,{left:-79,right:79,bottom:-79,top:79})
  const v=new Visibility(land(2),[])
  v.begin(c,sun,1.28)
  assert.ok(v.casts(new T.Vector3(4100,7,4010),5),'caster behind projects into view')
  assert.equal(v.casts(new T.Vector3(4250,7,4030),5),false,'caster outside shadow map')
  assert.ok(v.aim(0,-80,80)>.95)
  c.rotation.y=Math.PI
  v.begin(c,sun,1.28)
  assert.equal(v.aim(0,-80,80),0)
  assert.ok(v.aim(0,80,80)>.95)
  assert.equal(activeView(c),v)
  v.enabled=false
  v.begin(c,sun,1.28)
  assert.equal(activeView(c),undefined)
})
test('a single low inlet limits the inland sea skip conservatively',()=>{
  const island=land(4)
  island.elevation[2040+2000*STRIDE]=-100
  const h=new Horizon(island)
  const p=new T.Vector3(4000,6,4000)
  assert.ok(h.dryRadius(p)>0&&h.dryRadius(p)<80)
  assert.equal(h.dryRadius(p.setX(4079)),0)
  assert.equal(h.dryRadius(p.set(WIDTH-1,4,DEPTH-1)),0)
})

test('group rejection agrees with individual crown tests across ridges and azimuth seams',()=>{
  const island=land(2)
  const eye=new T.Vector3(4000,5,4000)
  for(let j=1960;j<2040;j++)for(let i=1960;i<2040;i++){
    const dx=Math.abs(i-2000),dz=Math.abs(j-2000)
    if(Math.max(dx,dz)>28&&i%13!==1)island.elevation[i+STRIDE*j]=3600
  }
  const h=new Horizon(island)
  h.begin(eye,1.28)
  let blocked=0,clear=0,partial=0
  for(let i=0;i<360;i++){
    const a=i/180*Math.PI,x=4000+650*Math.sin(a),z=4000-650*Math.cos(a)
    for(const low of [1,280]){
      const group=h.enclosure(x,z,low,low+12,44)
      if(!group){partial++;continue}
      if(group>0)blocked++
      else clear++
      for(const dx of [-32,0,32])for(const dz of [-32,0,32])for(const y of [low,low+12]){
        assert.equal(h.hidden(x+dx,y,z+dz,10),group>0)
      }
    }
  }
  assert.ok(clear>0&&blocked>0&&partial>0)
})
