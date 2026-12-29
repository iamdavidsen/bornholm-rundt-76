import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {InstancedMesh} from 'three/webgpu'
import {island,net,events,obstacles,towns,courtyards} from './defence-terrain'
import {sample} from '../src/race/line'
import {distance} from '../src/math'
import {parkedCars,parkingSpace} from '../src/world/parking'
import {deliveries,fountains} from '../src/world/markets'
import {promenade} from '../src/render/promenade'
import {wires} from '../src/render/festoons'

const street=promenade(island,net,towns,obstacles,courtyards)
const gates=events.flatMap(e=>e.gates.map(g=>sample(e.line,g.s)))
const addr=(x:number,z:number)=>Math.round(x)+' / '+Math.round(z)

test('shop parking has tyre contact, outside the road, entry lanes and gate approaches',()=>{
  assert(parkedCars.length>=100)
  for(const p of parkedCars){
    const {x,z,sedan,yaw}=p,n=addr(x,z)
    const {roll,pitch,y,residual}=parkingSpace(island,p)
    assert(residual<.013,n+' tyre above ground')
    assert(Math.max(Math.abs(roll),Math.abs(pitch))<.095,n+' slope')
    const body=obstacles.at(x,z)
    assert(body&&body.x===x&&body.z===z&&body.kind==='wall',n+' collider')
    assert(gates.every(g=>distance(p,g)>11),n+' timing gate')
    for(const lane of courtyards.lanes){
      assert(distance(lane[0],p)>10&&distance(lane[lane.length-1],p)>10,n+' entrance')
    }
    const c=Math.cos(yaw),s=Math.sin(yaw)
    for(const i of [-1,0,1])for(const j of [-1,-.5,0,.5,1]){
      const u=i*(sedan?.896:.79),v=j*(sedan?2.16:1.824)
      const a=x+c*u+s*v,b=z-s*u+c*v
      assert.equal(island.land(a,b),'town',n)
      assert(island.shoulder(a,b)>2.6,n+' kerb')
      assert(Math.abs(island.height(a,b)-y-u*roll-v*pitch)<.116,n+' apron')
      for(const fixture of obstacles.furniture.nearby(a,b,1.3)){
        const width=fixture.kind==='bench'?1.25:.25
        assert(distance({x:a,z:b},fixture.position)>width+.36,n+' market furniture')
      }
      const neighbours=obstacles.bins.get((a>>5)+(b>>5)*1024)!
      for(const q of neighbours){
        if(q===body)continue
        const dx:number=a-q.x,dz:number=b-q.z
        assert(q.hz?Math.abs(dx*q.cos-dz*q.sin)>=q.hx+.34||Math.abs(dx*q.sin+dz*q.cos)>=q.hz+.34:
          Math.hypot(dx,dz)>=q.hx+.34,n+' obstruction '+q.kind)
      }
    }
  }
})

test('there is room to drive past the fountains, service vehicles and overhead decorations',()=>{
  for(const [name,x,z] of deliveries){
    assert(towns.placements.some(p=>p.name===name&&p.x===x&&p.z===z))
    assert.equal(obstacles.at(x,z)?.kind,'wall')
  }
  for(const p of fountains){
    const o=obstacles.at(p.x,p.z)
    assert(o&&o.hz===0&&o.hx===p.radius)
    for(let i=0;i<32;i++){
      const a=i*Math.PI/16,u=p.x+p.radius*Math.cos(a),v=p.z+p.radius*Math.sin(a)
      assert(island.shoulder(u,v)>2.25,p.name)
      assert(island.height(u,v)<island.height(p.x,p.z)+.129,p.name+' rim buried')
    }
  }
  for(const [x,y,z,u,v,w] of wires){
    for(const [a,b,c] of [[x,y,z],[u,v,w]]){
      const o=obstacles.at(a,c)
      assert(o?.kind==='building'&&o.top>b+.83,addr(a,c)+' roof tie')
    }
    for(let i=0;i<=40;i++){
      const t=i/40,a=x+t*(u-x),b=z+t*(w-z)
      if(island.shoulder(a,b)>=1.56)continue
      const clearance=y+t*(v-y)-2.764*t*(1-t)-.53-island.height(a,b)
      assert(clearance>4.33,addr(a,b)+' overhead')
      assert(gates.every(g=>distance({x:a,z:b},g)>8.9),addr(a,b)+' near a gate')
    }
  }
})

test('both parked cars and both fountains use one mesh at each detail level',()=>{
  for(const [name,attribute] of [['Siv 900','lacquer'],['Vinga 18','lacquer'],
    ['Nexø Torv','finish'],['Store Torv','finish'],['Rundt • festoon','tie']]){
    const meshes=street.group.children.filter(m=>m.name===name)
    assert.equal(meshes.length,attribute==='tie'?1:2,name)
    const triangles=meshes.map(m=>{
      assert(m instanceof InstancedMesh)
      const g=m.geometry
      const extra=attribute==='finish'?['flow']:[]
      for(const key of ['position','normal','color',attribute,...extra]){
        assert.equal(g.attributes[key].count,g.attributes.position.count,name+' '+key)
        assert(g.attributes[key].array.every(Number.isFinite),name+' '+key)
      }
      return g.index!.count/3
    })
    if(triangles.length>1)assert(triangles[1]<triangles[0])
    assert(Math.max(...triangles)<22500,name)
    if(attribute==='finish')assert(triangles[1]<3600,name+' far')
  }
})
