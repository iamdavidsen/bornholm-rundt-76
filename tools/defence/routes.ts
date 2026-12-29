/** Resurvey authored fields after intentional changes to the island layout.
 * Run from game/ with node --import tsx tools/defence/routes.ts. The game
 * rechecks the smaller accepted list when the optional invasion activates. */
import {writeFileSync} from 'node:fs'
import {net,island,obstacles} from '../../tests/defence-terrain'
import {sample} from '../../src/race/line'
import {clearPatrol,type Circuit} from '../../src/world/defence'
import {fieldClearings} from '../../src/world/clearings'
import {random,distSq,shuffled,type XZ} from '../../src/math'

const reserved=fieldClearings(net)
const r=random(31173)
const paths:Circuit[]=[],centres:XZ[]=[]
for(const [l,rad,spacing] of [[154,23,890],[108,19,778],[73,16,703],[56,14,655],[102,0,655],[69,0,644]]){
  for(const e of shuffled(net.roads,r)){
    if(e.kind==='street'||e.length<76)continue
    for(let s=33+r()*60;s<e.length-34;s+=19+r()*42){
      const p=sample(e.line,s)
      if(centres.some(q=>distSq(p,q)<spacing**2))continue
      for(const dir of r()<.5?[-1,1]:[1,-1]){
        const a=sample(e.line,s-l/2),b=sample(e.line,s+l/2)
        const h=Math.round(Math.atan2(b.x-a.x,-b.z+a.z)*10000)*.0001
        const length=Math.floor(l*(.86+r()*.29)),radius=rad?(rad+Math.floor(r()*5))*dir:0
        const front=length*.5
        const margin=(e.width*.5+6.86+r()*17)*dir
        const x=p.x-Math.sin(h)*front+Math.cos(h)*margin
        const z=p.z+Math.cos(h)*front+Math.sin(h)*margin
        const path:Circuit=[+x.toFixed(1),+z.toFixed(1),+h.toFixed(4),length,radius]
        if(!clearPatrol(path,island,obstacles,reserved))continue
        centres.push(p);paths.push(path)
        break
      }
    }
  }
}
paths.sort((a,b)=>Math.hypot(a[0]-5690,a[1]-4620)-Math.hypot(b[0]-5690,b[1]-4620))
writeFileSync('src/world/defence-routes.json','[\n'+paths.map(a=>'  '+JSON.stringify(a)).join(',\n')+'\n]\n')
console.log('Clear routes',paths.length)
