import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {Vector3,Vector4,type Mesh} from 'three/webgpu'
import {Car} from '../src/drive/physics'
import {loadVehicle,VEHICLES} from '../src/render/vehicles'
import {Blades,ScreenShape} from '../src/render/wipers'

test('Sandpil and Brok axles meet all four moving hubs through roll, rebound and steering',async t=>{
  t.mock.method(globalThis,'fetch',async(path:string)=>
    new Response(new Uint8Array(readFileSync(new URL('../public'+path,import.meta.url)))))
  const saved=globalThis.createImageBitmap
  globalThis.createImageBitmap=async()=>({width:256,height:256,close(){}})
  t.after(()=>{globalThis.createImageBitmap=saved})
  for(const body of ['dune','pickup','gt'] as const){
    const spec=VEHICLES.find(v=>v.body===body)!
    const hero=await loadVehicle(spec.id)
    const mate=await loadVehicle(spec.teammate)
    try{
      const trim=hero.windshieldTrim!,source=trim.geometry
      const {stroke,position}=source.attributes
      assert.equal(source,mate.windshieldTrim!.geometry)
      if(body==='gt'){assert.equal(stroke,undefined);continue}
      const blades=new Blades(trim,new ScreenShape(body))
      blades.pose(1.11)
      assert.deepEqual(trim.geometry.attributes.stroke.array,stroke.array)
      const mounts=spec.wheels.map(([x,y,z],k)=>{
        const hub:number[]=[]
        for(let i=0;i<position.count;i++){
          if(Math.abs(position.getX(i)-x)>.0001||Math.abs(position.getZ(i)-z)>.042)continue
          if(Math.hypot(position.getY(i)-y,position.getZ(i)-z)<.05){
            assert.equal(stroke.getComponent(i,k),1)
            hub.push(i)
          }
        }
        assert.ok(hub.length>=6)
        return hub
      })
      const car=new Car(body),q=trim.userData.links
      const previous=new Vector4(0,0,0,0)
      for(const sign of [-1,1,0]){
        const rack=Math.tan(.681*sign)
        const wheels=car.wheels.map((w,k)=>({
          spin:4.7*k,steer:k<2?Math.atan2(spec.wheelbase*rack,spec.wheelbase-w.right*rack):0,
          offset:!sign?0:((k&1?1:-1)*sign>0?w.bump+.015:-w.hanging-.029)
        }))
        hero.update({wheels,pitch:.32,roll:-.33*sign})
        hero.root.updateMatrixWorld()
        assert.deepEqual(q.previous,previous)
        previous.copy(q.stroke)
        for(const [k,hub] of mounts.entries()){
          const center=new Vector3()
          for(const i of hub)center.add(new Vector3().fromBufferAttribute(position,i))
          center.divideScalar(hub.length)
          center.y+=q.stroke.getComponent(k)
          const rim=hero.wheels[k].axle.getObjectByName('Wheel') as Mesh
          assert.ok(trim.localToWorld(center).distanceTo(rim.getWorldPosition(new Vector3()))<1e-5)
          // Express the moving link ends in the spinning rim's own
          // coordinates, including its rear axle width and inner sidewall.
          const inner=rim.geometry.boundingBox!.min.x
          const point=new Vector3()
          for(let i=0;i<position.count;i++){
            const influence=stroke.getComponent(i,k)
            if(!influence)continue
            point.fromBufferAttribute(position,i)
            point.y+=influence*q.stroke.getComponent(k)
            rim.worldToLocal(trim.localToWorld(point))
            const radius=Math.hypot(point.y,point.z)
            assert.ok(point.x<inner||radius<spec.radius*.468||radius>spec.radius)
          }
        }
      }
      assert.equal(mate.windshieldTrim!.userData.links.stroke.lengthSq(),0)
      blades.dispose()
      assert.equal(trim.geometry,source)
    }finally{hero.dispose();mate.dispose()}
  }
})
