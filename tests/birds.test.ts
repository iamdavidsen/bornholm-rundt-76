import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {PerspectiveCamera,Vector3} from 'three/webgpu'
import {Birds} from '../src/render/birds'
import {Obstacles} from '../src/world/obstacles'

function coast(){
  const conditions={night:0,rain:0,damp:0,mist:0}
  const height=()=>-3
  const ground=Object.assign(()=>({height:-3,surface:'sand' as const}),{conditions})
  const land={ground,height,waterline:()=>0,wind:.25,rain:0}
  const camera=new PerspectiveCamera(72,1.8,.1,1700)
  camera.position.set(5057,3,2672)
  camera.lookAt(5057,15,2606)
  camera.updateMatrixWorld()
  return {land,camera,conditions}
}

test('one opaque flock stream, quiet after dark, in storms and under the air camera',()=>{
  const {land,camera,conditions}=coast()
  const birds=new Birds(land,new Obstacles())
  const {mesh}=birds
  const present=()=>{
    birds.update(camera,12)
    assert.equal(mesh.visible,mesh.geometry.drawRange.count>0)
    return mesh.visible
  }
  assert.ok(present())
  assert.equal(mesh.material.transparent,false)
  assert.equal(mesh.castShadow,false)
  assert.equal(mesh.geometry.groups.length,0)
  conditions.night=1
  assert.ok(!present())
  conditions.night=0;land.rain=.89
  assert.ok(!present())
  land.rain=0
  assert.ok(present())
  camera.position.y=90
  camera.lookAt(5057,0,2606)
  camera.updateMatrixWorld()
  assert.ok(!present())
})

test('a flight clears quay roofs, rigging and water, without touching the collision world',()=>{
  const {land}=coast(),solid=new Obstacles()
  const roof=solid.add('building',5056,0,2582,32,14,.32,20)
  const boats=[{name:'sailboat' as const,x:5088,y:0,z:2618,scale:1.55}]
  const birds=new Birds(land,solid,boats)
  const flocks=birds['flocks']
  const port=flocks.find(f=>f.x===5057)!
  let mast=0,building=0,coasting=0,flaps=0
  for(let i=0;i<1200;i++)for(const b of port.birds){
    b.sample(i/15,.43)
    const {x,y,z}=b.root
    assert.ok(y>7)
    if(b.stroke<.01)coasting++
    if(b.stroke>.89)flaps++
    if(solid.at(x,z,1)===roof){building++;assert.ok(y>roof.top+1)}
    if(Math.hypot(x-5088,z-2618)<4){mast++;assert.ok(y>13.4*1.55+1)}
  }
  assert.ok(mast&&building&&coasting&&flaps)
  assert.equal(solid.count,1)
  assert.equal(roof.top,20)
})

test('individuals keep their spacing through gusts, bank into turns and vary their wing beats',()=>{
  const {land}=coast()
  const flocks=new Birds(land,new Obstacles())['flocks']
  const port=flocks.find(f=>f.x===5057)!,field=flocks.find(f=>f.field)!
  assert.ok(field.birds[0].span<port.birds[0].span)
  assert.ok(field.birds[0].hz>port.birds[0].hz)
  for(const f of flocks){
    let distinct=false
    for(let i=0;i<130;i++){
      const time=i*.87,wind=.31+.23*Math.sin(.63*time)
      for(const b of f.birds){
        b.sample(time,wind)
        const speed=b.before.distanceTo(b.after)/.37
        assert.ok(speed>2&&speed<20)
        if(Math.abs(b.stroke-f.birds[0].stroke)>.74)distinct=true
      }
      for(let j=0;j<f.birds.length;j++)for(let k=0;k<j;k++)
        assert.ok(f.birds[j].root.distanceTo(f.birds[k].root)>1.65)
    }
    assert.ok(distinct)
  }
  const gull=port.birds[0]
  gull.sample(8,.1)
  const calm=gull.heading
  assert.ok(Math.sign(gull.bank)===Math.sign(port.omega))
  gull.sample(8,.7)
  assert.notEqual(gull.heading,calm)
})

test('replay seeks restore the wing pose and discard motion history from another shot',()=>{
  const {land,camera}=coast()
  const birds=new Birds(land,new Obstacles()),geometry=birds.mesh.geometry
  const point=new Vector3()
  function sample(t:number){
    birds.update(camera,t)
    const p=geometry.getAttribute('position'),q=geometry.getAttribute('prior')
    const points:number[]=[]
    let motion=0
    for(let i=0;i<geometry.drawRange.count;i++){
      const k=geometry.index!.getX(i)
      point.fromBufferAttribute(p,k)
      motion=Math.max(motion,Math.hypot(point.x-q.getX(k),point.y-q.getY(k),point.z-q.getZ(k)))
      points.push(point.y)
    }
    return {points,motion}
  }
  const open=sample(4.3)
  assert.ok(open.points.length>120)
  assert.equal(open.motion,0)
  const next=sample(4.3+1/60)
  assert.ok(next.motion>.03&&next.motion<.8)
  sample(200)
  assert.deepEqual(sample(4.3),open)
})
