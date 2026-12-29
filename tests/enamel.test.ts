import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {Color,type Mesh,Vector4} from 'three/webgpu'
import {loadVehicle,VEHICLES} from '../src/render/vehicles'

test('body finishes are isolated per hero and keep printed, accent and wheel materials intact',async t=>{
  const saved=globalThis.createImageBitmap
  let decoded=0
  globalThis.createImageBitmap=async()=>{decoded++;return {width:256,height:256,close(){}}}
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
  const neutral=new Vector4(0,0,0,0)
  for(const spec of VEHICLES){
    const hero=await loadVehicle(spec.id)
    const other=await loadVehicle(spec.id)
    const rival=await loadVehicle(spec.id,'rival')
    try{
      const shell=hero.root.getObjectByName('enamel') as Mesh
      const {enamel,race}=shell.userData
      const idle=other.root.getObjectByName('enamel')!.userData
      const npc=rival.root.getObjectByName('body')!.userData
      assert.equal(race.paint,idle.race.paint)
      assert.notEqual(enamel,idle.enamel)
      assert.deepEqual(enamel,neutral)
      const slots=keys.get(spec.body)!
      const marked=slots.filter((_,k)=>race.table.image.data[4*k+3]===128)
      assert.deepEqual(marked.sort(),['bodyprint','paint'])
      assert(!slots.some((_,k)=>npc.race.table.image.data[4*k+3]===128))
      const count=decoded
      const {paint,table}=race
      const versions=[paint.version,table.version]
      hero.setEnamel(0x137166,'metallic')
      rival.setEnamel(0xebe1bb,'satin')
      const target=new Color(0x137166)
      assert.deepEqual(enamel,new Vector4(target.r,target.g,target.b,2))
      assert.deepEqual(idle.enamel,neutral)
      assert.deepEqual(npc.enamel,neutral)
      for(const [level,distance] of [1,26,65,136].entries()){
        hero.update({cameraDistance:distance})
        assert.equal(hero.lod,level)
        const group=hero.body.children.find(c=>c.visible&&c.getObjectByName('body'))
        assert.equal(group!.getObjectByName('body')!.userData.enamel,enamel)
      }
      assert.deepEqual(hero.root.getObjectByName('Wheel')!.userData.enamel,neutral)
      hero.setCockpit(true)
      assert.equal(hero.lod,0)
      hero.setEnamel(0,'satin')
      assert.deepEqual(enamel,new Vector4(0,0,0,-1))
      hero.setEnamel(0xffffff)
      assert.deepEqual(enamel,new Vector4(1,1,1,1))
      hero.setEnamel()
      assert.deepEqual(enamel,neutral)
      const rear=hero.rearModel()
      assert.equal(rear.userData.enamel,enamel)
      rear.material.dispose()
      assert.equal(race.paint,paint)
      assert.equal(race.table,table)
      assert.deepEqual([paint.version,table.version],versions)
      assert.equal(decoded,count)
    }finally{hero.dispose();other.dispose();rival.dispose()}
  }
})
