import {world} from './world'
import {Career} from '../src/profile'
import {Session} from '../src/race/session'
import {Driver} from '../src/race/ai'
import {makeTowns} from '../src/world/towns'
import {makeFlora} from '../src/world/flora'
import {makeGeology} from '../src/world/geology'
import {Obstacles} from '../src/world/obstacles'
import {surveyRoadside} from '../src/render/roadside'
import {sample} from '../src/race/line'
const {network,island,events}=world()
const solid=new Obstacles()
const towns=makeTowns(island,network,solid)
makeGeology(island,network,solid)
makeFlora(island,network,solid)
const survey=surveyRoadside(island,network,solid)
console.log('Scenery',towns.plots.length,'buildings',solid.count,'solids',survey.strips.length,'strips')
let collisions=0
for(const edge of network.roads)for(const p of edge.line){
  const o=solid.at(p.x,p.z,Math.min(3.9,.45*edge.width))
  if(o&&collisions++<4)console.log('intrusion',edge.a,edge.b,p,o)
}
const career=new Career({getItem:()=>null,setItem:()=>{}})
career.data.current=+(process.argv[4]??0)
career.options.difficulty=+(process.argv[2]??0)
for(const e of events){
  if(process.argv[3]&&process.argv[3]!=='all'&&e.id!==process.argv[3])continue
  const race=new Session(e,career,island,solid)
  const driver=new Driver(e.line,4,.72,island.ground)
  const me=race.player
  let resets=0,stuck=0,last=0,off=0,hit=0
  for(let n=0;n<e.length*18+5000&&!me.finish;n++){
    const cmd=driver.update(me.car,me.s,race.cars,me.s)
    race.tick(cmd)
    if(race.impact>2)hit=Math.max(hit,race.impact)
    if(me.resets>resets||driver.needsReset){
      if(me.resets===resets)race.recover()
      if(resets<5)console.log(e.id,'reset',me.s.toFixed(),me.car.x.toFixed(),me.car.z.toFixed(),me.next)
      driver.reset(me.s);resets=me.resets
    }
    if(me.s>last+2.5){last=me.s;stuck=0}
    else if(++stuck>1600)break
  }
  console.log(e.id,'time',me.finish.toFixed(1),'position',race.position,'gates',me.next,'/',e.gates.length,'resets',me.resets,'AI',race.entrants.reduce((s,p)=>s+(p!==me?p.resets:0),0),'max impact',hit.toFixed(1))
  if(!me.finish)process.exitCode=1
}
console.log('Final cash',career.data.cash,'intrusions',collisions)

