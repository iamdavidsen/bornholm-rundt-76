import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import * as T from 'three/webgpu'
import {SUN,followLight,lakeLight,lakeSparkle,lightHours,probeLight,selectLight,sunDirection,twilight} from '../src/render/lighting'

test('lighting choices move the shared sky and preserve the original summer light',()=>{
  const day=selectLight(0)
  assert.equal(twilight.value,0)
  assert.deepEqual(SUN.toArray(),new T.Vector3(.74,.47,-.66).normalize().toArray())
  assert.equal(day.key,0xffe8c5)
  assert.equal(day.power,5.2)
  assert.equal(day.env,.639)
  assert.equal(day.fill,.652)
  const golden=selectLight(1)
  assert.equal(twilight.value,.16)
  assert.ok(golden.direction.y>0&&golden.direction.y<day.direction.y*.58)
  assert.ok(SUN.equals(golden.direction)&&sunDirection.value.equals(SUN))
  assert.ok(lakeSparkle.value.x>lakeSparkle.value.z*3)
  const dusk=selectLight(2)
  assert.equal(twilight.value,1)
  assert.ok(dusk.glow===0&&dusk.power<day.power)
  assert.ok(lakeLight.value.z>lakeLight.value.x)
  assert.ok(dusk.fill>.6&&dusk.shadow<day.shadow)
  for(const light of lightHours){
    assert.ok(Math.abs(light.direction.length()-1)<1e-8)
    // Tree caster bounds divide by the key's elevation.
    assert.ok(light.direction.y>.1)
  }
  assert.equal(selectLight(17),day)
  assert.equal(probeLight(),1)
  assert.deepEqual(lakeLight.value.toArray(),[1,1,1])
  assert.deepEqual(lakeSparkle.value.toArray(),[1,.82,.59])
})

test('the reflection and rear mirror refresh once per change and return to Summer',()=>{
  for(const kind of ['mirror','probe'] as const){
    const scene=new T.Scene(),key=new T.DirectionalLight(),hemi=new T.HemisphereLight()
    const tint=new T.Color()
    scene.fog=new T.Fog(0xc3d3de,62,233)
    const update=()=>followLight(scene,key,hemi,kind,tint)
    for(const i of [0,1,2,0]){
      const light=selectLight(i)
      assert.ok(update())
      assert.ok(!update())
      assert.ok(key.position.equals(light.direction))
      assert.ok(hemi.intensity>0&&key.intensity>0)
      if(kind==='mirror'){
        assert.equal(scene.fog.color.getHex(),light.fog)
        assert.equal(tint.getHex(),light.water)
        const rotation=scene.environmentRotation
        assert.ok(lightHours[0].direction.clone().applyEuler(rotation).distanceTo(SUN)<1e-8)
        assert.ok(new T.Vector3(0,1,0).applyEuler(rotation).y>.95)
      }
    }
    assert.equal(key.intensity,kind==='mirror'?3.83:3.65)
    assert.equal(hemi.intensity,kind==='mirror'?1.39:1.64)
  }
})
