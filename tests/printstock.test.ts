import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

// Inspect the same byte volume the game samples. A generator or axis-order
// regression can be caught here without installing Blender on a player's PC.
const rgb=readFileSync(new URL('../src/render/printstock.bin',import.meta.url))
const size=41
function sample(r:number,g=r,b=r){
  const pos=[r,g,b].map(x=>Math.min(size-1.00001,Math.log2(1+128*x)*(size-1)/11))
  const [u,v,w]=pos.map(Math.floor)
  const [dx,dy,dz]=pos.map(t=>t-Math.floor(t))
  const result=[0,0,0]
  for(let z=0;z<2;z++)for(let y=0;y<2;y++)for(let x=0;x<2;x++){
    const weight=(x?dx:1-dx)*(y?dy:1-dy)*(z?dz:1-dz)
    const p=4*(u+x+size*(v+y+size*(w+z)))
    for(let i=0;i<3;i++)result[i]+=rgb[p+i]*weight
  }
  return result
}

test('the Bornholm print keeps shadow separation and a smooth highlight shoulder',()=>{
  assert.equal(rgb.length,4*size**3)
  const black=sample(0),shadow=sample(.01),mid=sample(.18),white=sample(1)
  assert.ok(black[0]>0&&shadow[1]>black[1]+6&&shadow[2]>shadow[0])
  assert.ok(mid.every(v=>v>109&&v<128))
  assert.ok(white[0]>white[2]&&white[0]<230)
  assert.ok(sample(2)[1]>white[1]+8&&sample(4)[1]>sample(2)[1]+6)
  let previous=0
  for(let i=0;i<=512;i++){
    const [r,g,b]=sample((2**(11*i/512)-1)/128)
    const luma=.2126*r+.7152*g+.0722*b
    assert.ok(luma>=previous-.1,`Reversed step at ${i}`)
    previous=luma
  }
})

test('warm enamel, vegetation and Baltic blues keep separate colour channels',()=>{
  const [red,gold,blue]=sample(1,.034,.008)
  assert.ok(red>200&&red<249&&gold>blue&&gold<80)
  const [r,g,b]=sample(.127,.29,.051)
  assert.ok(g>r&&r>b&&b>20)
  const sea=sample(.019,.2,.39)
  assert.ok(sea[2]>sea[1]+20&&sea[1]>sea[0]+40)
})
