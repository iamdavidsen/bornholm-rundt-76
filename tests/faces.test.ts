import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {Vector3,type Mesh,type Texture} from 'three/webgpu'
import {SPECS} from '../src/drive/spec'
import {setups,setupSpec} from '../src/drive/setups'
import {faces,clocking,sweep} from '../src/render/faces'
import {loadVehicle,VEHICLES} from '../src/render/vehicles'

test('the 32 crew plates are local, lazy and calibrated at the redline, in every setup',async t=>{
  const saved=globalThis.createImageBitmap,dom=Object.getOwnPropertyDescriptor(globalThis,'document')
  const labels:string[]=[],arcs:number[]=[]
  let prints=0
  const screen={
    translate(){},save(){},restore(){},stroke(){},beginPath(){},moveTo(){},lineTo(){},fillRect(){},
    fillText(s:string){labels.push(s)},
    arc(x:number,y:number,r:number,a:number){arcs.push(a)}
  }
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement(tag:string){
    assert.equal(tag,'canvas')
    prints++
    return {getContext(){return screen}}
  }}})
  globalThis.createImageBitmap=async()=>({width:256,height:256,close(){}})
  t.after(()=>{
    globalThis.createImageBitmap=saved
    if(dom)Object.defineProperty(globalThis,'document',dom)
    else Reflect.deleteProperty(globalThis,'document')
  })
  t.mock.method(globalThis,'fetch',async(path:string)=>
    new Response(new Uint8Array(readFileSync(new URL('../public'+path,import.meta.url)))))
  for(const spec of VEHICLES){
    const {id,model,body}=spec
    const before=prints
    const hero=await loadVehicle(id),rival=await loadVehicle(id,'rival')
    const {rpm,kmh}=faces[body],{redline}=SPECS[body]
    let releases=0
    try{
      assert.ok(rpm>redline&&redline>.75*rpm,model)
      for(const setup of setups)assert.ok(kmh>setupSpec(body,setup).gears[4],model)
      const cabin=hero.root.getObjectByName('cabin') as Mesh
      const {race}=cabin.userData
      // The physical tip, not only the pivot, points up at half sweep.
      for(const key of ['tach','speedo']){
        const {position:p}=(hero.root.getObjectByName(key) as Mesh).geometry.attributes
        let min=Infinity,max=-Infinity
        for(let i=0;i<p.count;i++)if(p.getY(i)>.05){
          min=Math.min(min,p.getX(i))
          max=Math.max(max,p.getX(i))
        }
        assert.ok(Math.abs((min+max)*.5)<.00015,model)
      }
      assert.equal(race.instruments,hero.livery)
      assert.equal(prints,before)
      labels.length=arcs.length=0
      hero.setCockpit(true)
      const print=race.instruments as Texture
      print.addEventListener('dispose',()=>releases++)
      assert.equal(prints,before+1)
      assert.notEqual(print,hero.livery)
      assert.ok(labels.includes(spec.team.split(' ')[0].toUpperCase()))
      assert.ok(labels.includes(model.split(' ')[0].toUpperCase()))
      assert.ok(labels.includes('BH '+String(spec.number).padStart(2,'0')+'·76'))
      assert.ok(labels.includes(String(kmh))&&labels.includes(String(rpm/1000)))
      const offset=clocking(body)
      assert.ok(arcs.some(a=>Math.abs(a+Math.PI*.5-(redline/rpm-.5)*sweep-offset)<1e-6))
      const check=(part:string,position:number,clock=0)=>{
        const v=new Vector3(0,1,0).applyQuaternion(hero.root.getObjectByName(part)!.quaternion)
        const phi=(Math.min(position,1)-.5)*sweep+clock
        assert.ok(v.distanceTo(new Vector3(Math.sin(phi),Math.cos(phi),0))<1e-6,model)
      }
      for(const [rev,speed] of [[0,0],[.5,.5],[redline/rpm,.83],[1.09,-.21],[.4,1.3]]){
        hero.update({rpm:rpm*rev,speed:speed*kmh/3.6})
        check('tach',rev,offset)
        check('speedo',Math.abs(speed))
      }
      hero.setCockpit(false)
      hero.setCockpit(true)
      assert.equal(prints,before+1)
      assert.equal(race.instruments,print)
    }finally{
      hero.dispose()
      rival.dispose()
    }
    assert.equal(releases,1)
  }
})
