import {Car,FIXED_DT as dt,SPECS,type Body,type Ground,type Surface} from '../src/drive/physics'
const ground=(surface:Surface):Ground=>()=>({height:0,surface})
const dry=ground('asphalt'), field=ground('grass'), sand=ground('sand')
const input={steer:0,throttle:1,brake:0,handbrake:0,stability:.44,cornerHelp:0,manual:false}
const stop={...input,throttle:0,brake:1,stability:1}
function coast(body:Body){
  const c=new Car(body).reset(0,0,0,dry,SPECS[body].gears[0]*.955/3.6)
  let peak=0
  for(let i=0;i<360;i++){
    c.step({...input,throttle:.222},dry)
    if(c.gear===2)peak=Math.max(peak,c.longitudinal)
  }
  return +peak.toFixed(2)
}
function performance(body:Body,g:Ground){
  const c=new Car(body).reset(0,0,0,g)
  let t50=0,t100=0,at9=0,at14=0,at25=0
  for(let i=0;i<60/dt;i++){
    c.step(input,g)
    if(!t50&&c.speed*3.6>=50)t50=(i+1)*dt
    if(!t100&&c.speed*3.6>=100)t100=(i+1)*dt
    if(i===9/dt)at9=c.speed*3.6
    if(i===14/dt)at14=c.speed*3.6
    if(i===25/dt)at25=c.speed*3.6
    if(g!==dry&&i>=25/dt)break
  }
  return {t50:+t50.toFixed(2),t100:+t100.toFixed(2),top:Math.round(c.speed*3.6),at9:Math.round(at9),at14:Math.round(at14),at25:Math.round(at25)}
}
function test(b:Body){
  const a=performance(b,dry),f=performance(b,field),s=performance(b,sand)
  const c=new Car(b).reset(0,0,0,dry,100/3.6)
  for(let i=0;i<10/dt&&c.speed>.1;i++)c.step(stop,dry)
  const brake=-c.z
  for(let i=0;i<1.12/dt;i++)c.step(stop,dry)
  const reverse=c.forwardSpeed
  c.reset(0,0,0,dry)
  for(let i=0;i<5/dt;i++)c.step({...input,manual:true},dry)
  const v1=c.speed*3.6
  c.transmission.shift(1,c.forwardSpeed)
  for(let i=0;i<3/dt;i++)c.step({...input,manual:true},dry)
  const v2=c.speed*3.6
  return {body:b,v50:a.t50,v100:a.t100,top:a.top,brake:+brake.toFixed(1),off9:f.at9,off14:f.at14,off:f.at25,sand:s.at25,reverse:+reverse.toFixed(2),cut1:+(v1-c.spec.gears[0]).toFixed(2),cut2:+(v2-c.spec.gears[1]).toFixed(2),pick:coast(b)}
}
console.table((Object.keys(SPECS) as Body[]).map(test))

