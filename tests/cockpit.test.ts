import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import type {Mesh} from 'three/webgpu'
import {loadVehicle,VEHICLES} from '../src/render/vehicles'

test('driver lighting is local to the viewed car and follows both original instrument plates',async t=>{
  const saved=globalThis.createImageBitmap
  globalThis.createImageBitmap=async()=>({width:256,height:256,close(){}})
  t.after(()=>{globalThis.createImageBitmap=saved})
  const keys=new Map<string,string[]>()
  t.mock.method(globalThis,'fetch',async(path:string)=>{
    const data=readFileSync(new URL('../public'+path,import.meta.url))
    if(path.endsWith('.glb')){
      const {extras}=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)))
      keys.set(extras.kind,extras.keys)
    }
    return new Response(new Uint8Array(data))
  })
  for(const body of new Set(VEHICLES.map(s=>s.body))){
    const id=VEHICLES.find(spec=>spec.body===body)!.id
    const hero=await loadVehicle(id),other=await loadVehicle(id)
    try{
      const dash=hero.root.getObjectByName('cabin') as Mesh
      const {geometry,material}=dash
      const {race}=dash.userData
      const parked=other.root.getObjectByName('cabin') as Mesh
      const tach=hero.root.getObjectByName('tach')!
      const speedo=hero.root.getObjectByName('speedo')!
      const {surface,uv}=geometry.attributes
      const plates=new Set<number>()
      for(let j=0;j<uv.count;j++){
        // Two primary gauges share the lower half of the 1016 x 504
        // details panel. Auxiliary dials and labels sit above them.
        if(surface.getZ(j)>.9&&uv.getY(j)*2048>1540+.51*504){
          plates.add(Math.floor((uv.getX(j)*2048-4)/508))
        }
      }
      assert.deepEqual([...plates].sort(),[0,1],body)
      // Spoke holes use the existing split wall vertices for machined
      // edges. Both sides of each 12-sided opening must be present.
      const steering=hero.root.getObjectByName('steering') as Mesh
      const {uv1,normal}=steering.geometry.attributes
      const slot=keys.get(body)!.indexOf('instrumenttrim')
      let edges=0
      for(let j=0;j<normal.count;j++){
        if((uv1.array[2*j]>>13)+(uv1.array[2*j+1]>>13)*8!==slot)continue
        const norm=Math.hypot(normal.getX(j),normal.getY(j),normal.getZ(j))
        assert.ok(Math.abs(norm-1)<.01,body)
        edges++
      }
      assert.equal(edges,9*12*2,body)
      assert.equal(race.cockpit,0)
      hero.setCockpit(true)
      assert.equal(race.cockpit,1)
      assert.equal(parked.userData.race.cockpit,0)
      assert.ok(tach.visible&&speedo.visible)
      hero.update({lights:true,rpm:5000,speed:150/3.6})
      assert.equal(race.lamps.plate,1)
      const heading=tach.quaternion.clone()
      assert.ok(heading.angleTo(speedo.quaternion)<1e-6,body)
      hero.update({lights:false,rpm:7500,speed:75/3.6})
      assert.equal(race.lamps.plate,0)
      assert.ok(heading.angleTo(tach.quaternion)>1)
      assert.ok(heading.angleTo(speedo.quaternion)>1)
      hero.setCockpit(false)
      assert.equal(race.cockpit,0)
      assert.ok(!tach.visible&&!speedo.visible)
      assert.equal(dash.material,material)
      assert.equal(dash.geometry,geometry)
    }finally{
      hero.dispose()
      other.dispose()
    }
  }
})
