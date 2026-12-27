import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {world} from './world'
import {sample} from '../src/race/line'
import {Car,FIXED_DT} from '../src/drive/physics'
import {handlingModes} from '../src/profile'
import {surveyRoadside} from '../src/render/roadside'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {Obstacles} from '../src/world/obstacles'
import {makeTowns} from '../src/world/towns'
import {makeFarmsteads} from '../src/world/farmsteads'
import {fieldClearings} from '../src/world/clearings'

const {network,island}=world()
const solid=new Obstacles()
const towns=makeTowns(island,network,solid)
const geology=makeGeology(island,network,solid)
const flora=makeFlora(island,network,solid)
const reserved=fieldClearings(network)
const anchors=towns.plots.filter(p=>p.name==='farm')
const roads=network.roads.flatMap(r=>r.line.flatMap(p=>[-.45,0,.45].map(f=>{
  const {x,z}=sample(r.line,p.s,f*r.width)
  return {x,z,...island.ground(x,z)}
})))
const first=solid.count
const farms=makeFarmsteads(island,network,towns,solid,flora,geology)
const last=solid.count
const survey=surveyRoadside(island,network,solid)
const furniture=[...survey.posts,...survey.boards,...survey.strips.flatMap(s=>s.nodes)]

test('farmsteads leave the original road and cross-country race corridors open',()=>{
  assert.equal(farms.length,4)
  for(const {x,z,height,surface} of roads){
    assert.equal(island.height(x,z),height)
    assert.equal(island.surface(x,z),surface)
    const o=solid.at(x,z,2)
    assert.ok(!o||o.id<first||o.id>=last,'Obstructed road at '+x+', '+z)
  }
  for(const list of solid.bins.values())for(const o of list){
    if(o.id<first||o.id>=last)continue
    for(const u of [-o.hx,0,o.hx])for(const v of [-o.hz,0,o.hz]){
      const x=o.x+u*o.cos+v*o.sin,z=o.z-u*o.sin+v*o.cos
      assert.equal(reserved(x,z),false)
    }
  }
})

test('farm lanes have a continuous drivable surface, clear approaches and collision-matched props',()=>{
  for(const f of farms){
    for(const line of f.lanes)for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],dx=b.x-a.x,dz=b.z-a.z
      const n=Math.ceil(Math.hypot(dx,dz)*2)
      for(let j=0;j<=n;j++){
        const x=a.x+dx*j/n,z=a.z+dz*j/n
        assert.ok(['gravel','asphalt'].includes(island.surface(x,z)),f.name+' surface')
        assert.equal(solid.at(x,z,1.08),undefined,f.name+' clearance')
        if(j)assert.ok(Math.abs(island.height(x,z)-island.height(x-dx/n,z-dz/n))<.19,f.name+' grade')
        if(island.value(island.road,x,z)<120)for(const p of furniture){
          assert.ok((p.x-x)**2+(p.z-z)**2>1.3**2,f.name+' roadside obstruction')
        }
      }
    }
    for(const p of f.props){
      const offset=p.piece==='silos'?4.33:0
      assert.ok(solid.at(p.x+offset*Math.cos(p.yaw),p.z-offset*Math.sin(p.yaw)),f.name+' '+p.piece)
      if(p.piece==='tractor'||p.piece==='wagon')for(const s of [-1,1])for(const z of [-1,1]){
        const x=.74*s,y=island.height(p.x+Math.cos(p.yaw)*x+Math.sin(p.yaw)*z,p.z-Math.sin(p.yaw)*x+Math.cos(p.yaw)*z)
        assert.ok(Math.abs(p.y-y)<.035,'Tyre contact at '+f.name)
      }
    }
  }
})

test('every farm has a gravel court, solid buildings and an unobstructed timber gate',()=>{
  assert.ok(anchors.length>90)
  for(const p of anchors){
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    const at=(u:number,v:number)=>({x:p.x+p.scale*(c*u+s*v),z:p.z+p.scale*(-s*u+c*v)})
    const label='farm at '+Math.round(p.x)+', '+Math.round(p.z)
    // Keep the wings, rails, cart and hinged gate solid as the old
    // rectangular collision box is removed from the open court.
    for(const [u,v] of [[-4,-6],[13,1],[-16.42,4],[-12,10.66],[3,10.66],[7.6,7.27],[-6.77,9.66]]){
      const {x,z}=at(u,v)
      assert.ok(solid.at(x,z),label+' structure at '+u+', '+v)
    }
    for(const u of [-12,-4,0,5])for(const v of [0,4]){
      const {x,z}=at(u,v)
      assert.equal(solid.at(x,z,1),undefined,label+' court')
      assert.equal(island.surface(x,z),'gravel',label+' hardstanding')
    }
    for(let v=3;v<=15.6;v+=.5){
      const {x,z}=at(-4.6,v)
      assert.equal(solid.at(x,z,1),undefined,label+' gate')
      assert.equal(island.surface(x,z),'gravel',label+' apron')
    }
  }
})

test('the starter GT can enter and leave every farm under its own power',()=>{
  const controls={...handlingModes[1],steer:0,throttle:1,brake:0,handbrake:0}
  for(const p of anchors)for(const dir of [1,-1]){
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    const start=dir===1?15.6:4,goal=dir===1?4:15.6
    const x=p.x+p.scale*(-4.6*c+start*s),z=p.z+p.scale*(4.6*s+start*c)
    const car=new Car('gt').reset(x,z,-p.yaw+(dir===1?0:Math.PI),island.ground,0)
    const label=(dir===1?'entry':'exit')+' at '+Math.round(p.x)+', '+Math.round(p.z)
    let v=start
    for(let i=0;i<5.5/FIXED_DT&&dir*(v-goal)>0;i++){
      car.step(controls,island.ground)
      assert.equal(solid.solve(car),0,label+' collision')
      assert.ok(car.airTime<.11,label+' abrupt grade')
      v=((car.x-p.x)*s+(car.z-p.z)*c)/p.scale
    }
    assert.ok(dir*(v-goal)<=0,label+' blocked')
  }
})
