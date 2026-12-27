/** Compare the same keyboard and analogue transients across handling revisions.
 * node --import tsx tests/judge-feel.mjs <label>
 */
import {mkdirSync,writeFileSync} from 'node:fs'
import {chosen,modes,aids} from './judge-modes.mjs'
import {Car,SPECS,FIXED_DT as dt,steeringLock} from '../src/drive/physics.ts'
import {world} from './world.ts'
import {sample} from '../src/race/line.ts'
const label=process.argv[2]||'current'
mkdirSync('artifacts',{recursive:true})
const deg=180/Math.PI
const tick=s=>Math.round(s/dt)
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const g0=9.81
const cmd=(throttle=0,steer=0,brake=0)=>({throttle,steer,brake,handbrake:false,...aids(chosen)})
const flat=()=>({height:0,surface:'asphalt'})
const coast=cmd(),gas=cmd(1),brake=cmd(0,0,1)
const round=(_,x)=>typeof x==='number'?+x.toFixed(3):x
const print=rows=>console.table(JSON.parse(JSON.stringify(rows,round)))
const list=Object.keys(SPECS)
function transient(body,kmh,amount,time,gasPedal=0,brakePedal=0) {
  const c=new Car(body).reset(0,0,0,flat,kmh/3.6)
  const turn=cmd(gasPedal,amount,brakePedal)
  let rack50=0,rack90=0,g30=0,g60=0,yaw10=0,yawMax=0,rollMax=0,pitchMax=0,slipMax=0,gMax=0,rack10=0,unwind=0
  let headAtRelease=0,vAtRelease=0,offsetAtRelease=0,pathAtRelease=0,head300=0,dx300=0,head100=0,dx100=0
  let outerLoad=.5,radius=Infinity,pathRadius=Infinity
  for(let i=1;i<=tick(time+1.5);i++){
    const a=c.vx,b=c.vz,h=c.heading
    c.step(i<=tick(time)?turn:coast,flat)
    const ay=((c.vx-a)*Math.cos(h)+(c.vz-b)*Math.sin(h))/dt/g0
    const ratio=c.steer/steeringLock(c.spec.wheelbase,c.speed)
    const lateral=c.wheels[0].load+c.wheels[2].load
    outerLoad=Math.max(outerLoad,lateral/(g0*c.spec.mass))
    const path=Math.atan2(c.vx,-c.vz)
    if(!rack50&&ratio>=.5)rack50=i*dt
    if(!rack90&&ratio>=.9)rack90=i*dt
    if(!g30&&ay>=.3)g30=i*dt
    if(!g60&&ay>=.6)g60=i*dt
    if(!yaw10&&c.yawRate*deg>=10)yaw10=i*dt
    if(i>tick(time)&&!rack10&&ratio<.1)rack10=i*dt-time
    if(i>tick(time)&&!unwind&&Math.abs(c.yawRate)*deg<2&&Math.abs(ay)<.1)unwind=i*dt-time
    yawMax=Math.max(yawMax,c.yawRate*deg)
    gMax=Math.max(gMax,ay)
    rollMax=Math.max(rollMax,c.roll*deg)
    pitchMax=Math.max(pitchMax,Math.abs(c.pitch)*deg)
    slipMax=Math.max(slipMax,Math.abs(c.slip)*deg)
    if(i===tick(time)){
      headAtRelease=c.heading*deg;vAtRelease=c.speed*3.6;offsetAtRelease=c.x;pathAtRelease=path*deg
      radius=c.speed/Math.max(1e-5,c.yawRate)
      const directionRate=Math.abs(wrap(path-Math.atan2(a,-b)))/dt
      pathRadius=c.speed/Math.max(1e-5,directionRate)
    }
    if(i===tick(.3)){head300=c.heading*deg;dx300=c.x}
    if(i===tick(.1)){head100=c.heading*deg;dx100=c.x}
  }
  return {body,kmh,amount,time,gasPedal,brakePedal,rack50,rack90,g30,g60,yaw10,yawMax,rollMax,pitchMax,slipMax,gMax,rack10,unwind,headAtRelease,vAtRelease,offsetAtRelease,pathAtRelease,head300,dx300,head100,dx100,outerLoad,radius,pathRadius,headEnd:c.heading*deg,xEnd:c.x}
}
function straight(body) {
  const c=new Car(body).reset(0,0,0,flat)
  let pitch=0,real=0,launchG=0,brakeG=0,dive=0,front=0,rear=0,t100=0,t50=0,brakeT=0
  while(c.speed*3.6<100&&real<12){
    const v=c.speed
    c.step(gas,flat);real+=dt
    if(!t50&&c.speed*3.6>=50)t50=real
    launchG=Math.max(launchG,(c.speed-v)/dt/g0)
    pitch=Math.max(pitch,c.pitch*deg)
    rear=Math.max(rear,(c.wheels[2].load+c.wheels[3].load)/(c.spec.mass*g0))
  }
  t100=real
  const z=c.z
  while(c.speed>.15&&brakeT<8) {
    const v=c.speed
    c.step(brake,flat);brakeT+=dt
    if(v>1)brakeG=Math.max(brakeG,(v-c.speed)/dt/g0)
    front=Math.max(front,(c.wheels[0].load+c.wheels[1].load)/(c.spec.mass*g0))
    dive=Math.max(dive,-c.pitch*deg)
  }
  return {body,t50,t100,launchG,brakeG,brakeT,braking:z-c.z,pitch,dive,rear,front}
}
const requirements=[]
const {events}=world()
for(const event of events) {
  let strongest=0,approach=0,tightest=Infinity,worstS=0
  for(let d=0;d<Math.min(800,event.length-25);d+=2){
    const a=sample(event.line,d),b=sample(event.line,d+20)
    const bend=Math.abs(wrap(b.heading-a.heading))
    const radius=20/Math.max(1e-4,bend)
    if(radius<tightest){tightest=radius;worstS=d+10}
    if(d===0)approach=a.width
    strongest=Math.max(strongest,bend*deg)
  }
  requirements.push({event:event.id,width:approach,tightest,worstS,strongest,vAt1g:Math.sqrt(tightest*g0)*3.6,vAt08g:Math.sqrt(tightest*.8*g0)*3.6})
}
const launches=list.map(straight)
const eventsTest=list.flatMap(body=>[30,60,90,120,150].flatMap(k=>[.5,1].flatMap(a=>[.10,.25,.5,1].map(t=>transient(body,k,a,t)))))
const trail=list.flatMap(body=>[60,90,120,150].flatMap(k=>[[1,0],[0,0],[0,.65],[0,1]].map(([gas,b])=>transient(body,k,1,1,gas,b))))
print(launches)
print(eventsTest.filter(r=>r.body==='gt'&&r.time===1).map(({kmh,amount,rack90,g30,g60,yawMax,rollMax,gMax,head100,head300,dx300,headAtRelease,pathAtRelease,rack10,unwind})=>({kmh,amount,rack90,g30,g60,yawMax,rollMax,gMax,head100,head300,dx300,headAtRelease,pathAtRelease,rack10,unwind})))
print(trail.filter(r=>r.body==='gt').map(({kmh,gasPedal,brakePedal,headAtRelease,vAtRelease,radius,offsetAtRelease,pathAtRelease})=>({kmh,gasPedal,brakePedal,headAtRelease,vAtRelease,radius,offsetAtRelease,pathAtRelease})))
print(requirements)
writeFileSync('artifacts/judge-feel-'+label+'.json',JSON.stringify({label,mode:chosen.name,launches,eventsTest,trail,requirements},round))
