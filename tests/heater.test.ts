import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import type {Mesh} from 'three/webgpu'
import {loadVehicle,VEHICLES} from '../src/render/vehicles'
import {Blades,ScreenShape} from '../src/render/wipers'

test('only the seven heated backlights get filtered wires, with the original wiper rig intact',async t=>{
  // Decode the shipped models and exercise the real assembly path. No
  // browser, GPU or image decoder is needed to inspect the shared meshes.
  t.mock.method(globalThis,'fetch',async(path:string)=>{
    assert.match(path,/^\/cars\/[a-z\d-]+\.(?:webp|glb)$/)
    return new Response(new Uint8Array(readFileSync(new URL('../public'+path,import.meta.url))))
  })
  const saved=globalThis.createImageBitmap
  globalThis.createImageBitmap=async()=>({width:256,height:256,close(){}})
  t.after(()=>{globalThis.createImageBitmap=saved})
  const heated=['gt','rs','rally','wedge','muscle','sprint','estate']
  for(const body of new Set(VEHICLES.map(s=>s.body))){
    const hero=await loadVehicle(VEHICLES.find(s=>s.body===body)!.id)
    try{
      const glass=hero.root.getObjectByName('glass') as Mesh
      const {surface,uv,position}=glass.geometry.attributes
      const rows=new Set<number>(),columns=new Set<number>()
      let pane=0
      for(let i=0;i<position.count;i++){
        const gauge=surface.getW(i)
        if(gauge<=0||gauge>=.15)continue
        assert.ok(position.getZ(i)>.1&&gauge<.14,body)
        rows.add(uv.getY(i))
        columns.add(uv.getX(i))
        pane++
      }
      const rear=heated.includes(body)
      assert.equal(pane,rear?17*43:0,body)
      assert.equal(rows.size,rear?17:0)
      assert.equal(columns.size,rear?43:0)
      const trim=hero.windshieldTrim!,source=trim.geometry
      const {position:p,uv1}=source.attributes
      // The film alloy table also uses bronze on the exposed Dune
      // hardware. Never delete those faces along with the heaters.
      let bronze=0
      for(const i of source.index!.array){
        if(p.getY(i)>.79&&Math.floor(uv1.getX(i)*8)===0&&Math.floor(uv1.getY(i)*8)===1)bronze++
      }
      assert.equal(bronze>0,body==='dune',body)
      const blades=new Blades(trim,new ScreenShape(body))
      blades.pose(1.48)
      blades.dispose()
      assert.equal(trim.geometry,source)
      hero.setCockpit(true)
      assert.equal(glass.visible,false)
      hero.setCockpit(false)
      assert.equal(glass.visible,true)
    }finally{hero.dispose()}
  }
})
