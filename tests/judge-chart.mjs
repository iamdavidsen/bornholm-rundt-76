/**
 * Draw comparison traces from judge-dynamics.mjs without a graphics package.
 * Run from game/ with node tests/judge-chart.mjs [previous] current
 * Add --held to compare judge-held.mjs results instead, or --exit for
 * the no-handbrake exit and weight transfer tests from judge-exit.mjs.
 */
import {readFileSync,writeFileSync} from 'node:fs'
const labels=process.argv.slice(2).filter(a=>!a.startsWith('--'))
const oldName=labels.at(-2),name=labels.at(-1)||'current'
const held=process.argv.includes('--held')
const exits=process.argv.includes('--exit')
const read=id=>JSON.parse(readFileSync('artifacts/judge-'+(held?'held':exits?'exit':'dynamics')+'-'+id+'.json','utf8'))
const old=oldName?read(oldName):null, current=read(name)
const mode=current.mode||current.profiles?.[0]?.name||'Full assist'
const type={gt:'GT',rs:'RS',rally:'Rally',wedge:'Wedge'}
const cars=Object.keys(type)
const ink='#152C40',slate='#486076',line='#D3DCE4',paper='#F6F5F0',grey='#74808B'
const palette={gt:'#9D3022',rs:'#076685',rally:'#14714E',wedge:'#7643A1'}
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const fmt=(x,n=1)=>Number.isFinite(x)?x.toFixed(n):'—'
const percent=(n,d=0)=>fmt(n*100,d)+'%'
const svg=['<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1220" viewBox="0 0 1600 1220">']
const add=s=>svg.push(s)
function rect(x,y,w,h,fill,rx=0){
  add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`)
}
function text(x,y,s,size=18,fill=ink,weight=400,anchor='start') {
  add(`<text x="${x}" y="${y}" font-family="Liberation Sans, Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}">${esc(s)}</text>`)
}
function stroke(x1,y1,x2,y2,color=line,width=1,dash=''){
  add(`<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${color}" stroke-width="${width}" stroke-dasharray="${dash||'none'}" fill="none"/>`)
}
function key(x,y,color,label,dashed=false){
  stroke(x,y-5,x+31,y-5,color,3.8,dashed?'8 5':'')
  text(x+40,y,label,17,color,700)
}
function card(x,y,title,desc) {
  rect(x,y,742,350,'white',12)
  text(x+25,y+35,title,24,ink,700)
  text(x+25,y+64,desc,17,slate)
}
function graph(x,y,xs,ys,fx,fy,curves) {
  const left=x+84,top=y+101,right=x+706,bottom=y+300
  const X=value=>left+(right-left)*(value-xs[0])/(xs.at(-1)-xs[0])
  const Y=value=>bottom-(bottom-top)*(value-ys[0])/(ys.at(-1)-ys[0])
  for(const v of xs){
    stroke(X(v),top,X(v),bottom,line,.9)
    text(X(v),bottom+26,fx(v),16,slate,400,'middle')
  }
  for(const v of ys){
    stroke(left,Y(v),right,Y(v),line,1)
    text(left-12,Y(v)+6,fy(v),16,slate,400,'end')
  }
  stroke(left,top,left,bottom,slate,1)
  stroke(left,bottom,right,bottom,slate,1)
  for(const [color,arr,dots=false,old=false] of curves.filter(Boolean)){
    const points=arr.filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&a>=xs[0]-1e-4&&a<=xs.at(-1)+1e-4)
      .map(([a,b])=>[X(a),Y(b)])
    const pts=points.map(([a,b])=>fmt(a,2)+','+fmt(b,2)).join(' ')
    add(`<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${old?2.8:3.3}" stroke-dasharray="${old?'8 5':'none'}" stroke-linejoin="round" stroke-linecap="round"/>`)
    if(dots)for(const [a,b] of points)add(`<circle cx="${a}" cy="${b}" r="5" fill="${color}" stroke="white" stroke-width="1"/>`)
  }
}
function ticks(lo,hi,step) {
  const r=[]
  for(let i=lo;i<=hi+step*.001;i+=step)r.push(i)
  return r
}
const peak=(arr,key)=>Math.max(...arr.map(x=>x[key]))
const trace=(a,property,k,scale=1)=>a.traces[property].map(x=>[x.t*scale,x[k]])
const byCar=(a,k,id)=>a[k].filter(r=>r.body===id&&r.sign!==-1)
const dataAt=(id,k,ay)=>byCar(current,k,id).find(x=>x.ay===ay&&!x.fixedStick)
const tag=oldName?.toUpperCase()
rect(0,0,1600,1220,paper)
rect(0,0,1600,9,palette.gt)
text(48,52,'BORNHOLM RUNDT ’76     /     DRIVING REVIEW',19,slate,700)
text(1552,53,'Test build  '+name.toUpperCase()+(tag?'     /     Reference  '+tag:''),21,ink,700,'end')
if(exits) {
  text(48,103,'Can the throttle bring the rear round?',42,ink,700)
  key(996,102,palette.gt,'GT  '+mode)
  key(1184,102,palette.rs,'RS  '+mode)
  if(old)key(1370,102,grey,'GT  '+tag,true)
  for(const [x,surface,load] of [[48,'asphalt',.72],[810,'gravel',.52]]){
    const active=(data,id)=>data.traces[[id,surface,60,load,data.profiles?.[0]?.name||1].join('-')]
    const series=(data,id)=>active(data,id).filter(d=>d.t>=0&&d.t<=2).map(d=>[d.t,d.beta])
    const curves=[old&&[grey,series(old,'gt'),false,true],[palette.rs,series(current,'rs')],[palette.gt,series(current,'gt')]]
    const values=curves.filter(Boolean).flatMap(c=>c[1].map(p=>p[1]))
    const limit=Math.max(16,...values.map(Math.abs))
    const step=limit>50?20:limit>30?10:limit>20?5:4
    const top=Math.max(16,step*Math.ceil(Math.max(...values)/step))
    const bottom=Math.min(-step,step*Math.floor(Math.min(...values)/step))
    card(x,138,'Body sideslip on '+surface,
      'Start at 60 km/h and '+load+' g. Lift for 250 ms, then use full throttle from 0 to 1.4 s.')
    graph(x,138,ticks(0,2,.4),ticks(bottom,top,step),u=>fmt(u)+' s',u=>u+'°',curves)
  }
  card(48,508,'How the GT changes direction','At 72 km/h, switch from a 0.60 g right turn to the left. Each line starts at 100%.')
  key(135,596,palette.gt,'Yaw rate')
  key(274,596,palette.rs,'Lateral acceleration')
  key(501,596,palette.rally,'Body roll')
  const transfer=current.traces['gt-asphalt-change']
  const start=transfer.find(x=>x.t===0)
  const normalized=k=>transfer.filter(x=>x.t>=0&&x.t<=1).map(x=>[1000*x.t,x[k]/start[k]])
  graph(48,508,ticks(0,1000,200),ticks(-1.5,1.5,.5),x=>x+' ms',x=>percent(x),[
    [palette.gt,normalized('yaw')],[palette.rs,normalized('lateral')],[palette.rally,normalized('roll')]
  ])
  card(810,508,'How much GT roll reaches the screen?','Height difference across 1.30 m of rear bodywork in the 1080p chase camera.')
  key(894,596,palette.gt,'Complete view')
  key(1085,596,palette.rs,'Body roll alone')
  if(old)key(1290,596,grey,tag+' view',true)
  const camera=(a,k)=>trace(a,'gt-asphalt-change',k,1000)
  const span=Math.max(...transfer.map(x=>Math.max(Math.abs(x.leanPx),Math.abs(x.rollPx))))
  const bound=Math.max(15,Math.ceil(span/5)*5)
  graph(810,508,ticks(0,1000,200),ticks(-bound,bound,5),x=>x+' ms',x=>x+' px',[
    old&&[grey,camera(old,'leanPx'),false,true],[palette.rs,camera(current,'rollPx')],[palette.gt,camera(current,'leanPx')]
  ])
  rect(48,880,1504,278,'white',12)
  const xs=[76,344,515,690,855,995,1155,1348,1522]
  const title=['Car and surface','Stable starts','Peak slip','Extra slip','Slides','Spins','Throttle','Rear brakes','Key test']
  for(let i=0;i<xs.length;i++)text(xs[i],923,title[i],18,slate,700,i?'end':'start')
  for(const [n,r] of current.summary.filter(x=>x.mode===mode).entries()){
    const row=[type[r.body]+'  '+r.surface,r.n+' / 8',fmt(r.beta)+'°',fmt(r.extra)+'°',
      r.visible,r.spun,percent(r.meanGas),fmt(r.brakeMs,0)+' ms',fmt(r.kBeta)+'°']
    const y=973+50*n
    stroke(76,y-33,1522,y-33)
    for(let i=0;i<xs.length;i++)text(xs[i],y,row[i],21,i?ink:palette[r.body],i?400:700,i?'end':'start')
  }
  text(48,1194,'No handbrake. Extra slip compares full power with maintenance throttle. Rear brakes show mean time above 10 Nm. Key test shows peak slip after D, then W + D.',18,slate)
  add('</svg>')
  writeFileSync('artifacts/judge-exit-'+name+'.svg',svg.join('\n'))
} else if(held) {
  text(48,103,'What happens when D stays down?',42,ink,700)
  if(old) {
    key(1215,102,palette.rs,name.toUpperCase())
    key(1400,102,grey,tag,true)
  }
  const rs='rs-150-asphalt'
  const overTime=(x,y,k,ticksY,unit,scale=1)=>{
    graph(x,y,ticks(0,3,.5),ticksY,x=>fmt(x)+' s',x=>fmt(x,0)+unit,[
      old && [grey,trace(old,rs,k).map(([t,v])=>[t,v*scale]),false,true],
      [palette.rs,trace(current,rs,k).map(([t,v])=>[t,v*scale])]
    ])
  }
  card(48,138,'RS yaw rate','Start at 150 km/h with W and D held. A negative value means the nose turns left.')
  overTime(48,138,'yaw',ticks(-20,50,10),'°/s')
  card(810,138,'RS steering angle','Opposite lock from the steering assist can help stabilise a rear slide.')
  overTime(810,138,'steer',ticks(-12,12,4),'°')
  card(48,508,'RS sideslip','The difference between the direction of travel and where the car points.')
  overTime(48,508,'slip',ticks(-18,3,3),'°')
  card(810,508,'RS direction of travel','A steady rise shows the path curving right, even when body rotation varies.')
  overTime(810,508,'path',ticks(0,60,10),'°')
  rect(48,880,1504,278,'white',12)
  const xs=[76,365,570,750,946,1145,1330,1522]
  const titles=['Car','Lowest yaw rate','Peak slip','Rebound','Turn at 3 s','Exit speed','Yaw at exit','After release']
  for(let i=0;i<xs.length;i++)text(xs[i],923,titles[i],18,slate,700,i?'end':'start')
  for(const [n,id] of cars.entries()){
    const r=current.rows.find(x=>x.body===id&&x.kmh===150&&(x.mode?x.mode===mode:x.cornerHelp===1)&&x.surface==='asphalt')
    const exit=current.traces[id+'-150-asphalt'].find(x=>x.t===3)
    const row=[type[id],fmt(r.yawMin)+'°/s',fmt(r.peakSlip)+'°',fmt(r.rebound,2)+'°',fmt(r.path)+'°',
      fmt(r.exit)+' km/h',fmt(exit.yaw)+'°/s',fmt(r.postTurn)+'°']
    const y=973+50*n
    stroke(76,y-33,1522,y-33)
    for(let i=0;i<xs.length;i++)text(xs[i],y,row[i],21,i?ink:palette[id],i?400:700,i?'end':'start')
  }
  text(48,1194,mode+' on asphalt. Rebound measures the biggest leftward swing while steering right. The last column tracks heading for 1.25 s after release.',18,slate)
  add('</svg>')
  writeFileSync('artifacts/judge-held-'+name+'.svg',svg.join('\n'))
} else {
text(48,103,'Car response on dry asphalt',44,ink,700)
let keyX=old?850:1050
for(const id of cars) {key(keyX,100,palette[id],type[id]);keyX+=124}
if(old)key(keyX+4,100,grey,tag+' GT',true)

card(48,138,'GT steering response','100 km/h, aiming for 4 m/s² lateral acceleration. Time starts at half steering travel.')
key(135,226,palette.gt,'Yaw rate')
key(274,226,palette.rs,'Lateral acceleration')
if(old)key(498,226,grey,tag+' yaw rate',true)
const stepMax=Math.max(1.25,Math.ceil(peak(current.traces.gtStep,'yaw')*4)/4)
graph(48,138,ticks(0,1000,200),ticks(0,stepMax,.25),x=>x+' ms',x=>percent(x),[
  old && [grey,trace(old,'gtStep','yaw',1000),false,true],
  [palette.rs,trace(current,'gtStep','lat',1000)],
  [palette.gt,trace(current,'gtStep','yaw',1000)]
])

card(810,138,'Yaw rate after lifting off','Starting at 88 km/h on a 100 m circle. 100% tracks the original radius as speed falls.')
const liftMin=Math.min(.95,...cars.map(id=>Math.floor(Math.min(...current.traces[id+'Lift'].map(x=>x.yaw))*20)/20))
const liftMax=Math.max(1.30,...cars.map(id=>Math.ceil(peak(current.traces[id+'Lift'],'yaw')*10)/10))
graph(810,138,ticks(0,2,.4),ticks(liftMin,liftMax,.05),x=>fmt(x)+' s',x=>percent(x),[
  old && [grey,trace(old,'gtLift','yaw'),false,true],
  ...cars.map(id=>[palette[id],trace(current,id+'Lift','yaw')])
])

card(48,508,'Extra steering in a 100 m bend','Road-wheel angle above the low-speed geometric angle as cornering load rises.')
const extra=(a,id)=>byCar(a,'circles',id).filter(x=>x.stable).map(x=>[x.requested,x.extra])
const maxExtra=Math.max(1,Math.ceil(peak(current.circles.filter(x=>x.stable),'extra')*4)/4)
graph(48,508,[2,4,6,8],ticks(0,maxExtra,maxExtra>1.75?.5:.25),x=>x+' m/s²',x=>fmt(x,2)+'°',[
  old && [grey,extra(old,'gt'),true,true],...cars.map(id=>[palette[id],extra(current,id),true])
])

card(810,508,'GT steering taps with W held','Heading change one second after pressing the key at 115 km/h. '+mode+'.')
const tap=a=>byCar(a,'taps','gt').filter(x=>!x.repeat).map(x=>[x.ms,x.heading])
if(old) {
  key(895,596,palette.gt,name.toUpperCase())
  key(1040,596,grey,tag,true)
}
const baseline=old?tap(old):[]
graph(810,508,[100,150,200,250,300,375],ticks(0,Math.ceil(Math.max(...[...tap(current),...baseline].map(p=>p[1]))/4)*4,4),
  x=>x+' ms',x=>x+'°',[old && [grey,baseline,true,true],[palette.gt,tap(current),true]])

rect(48,880,1504,278,'white',12)
const xs=[76,344,515,680,869,1030,1192,1364,1522]
const titles=['Car','100–0 km/h','Grip','Body roll','Understeer','Yaw 90%','Lateral 90%','Yaw peak','Lift at 1 s']
for(let i=0;i<xs.length;i++)text(xs[i],923,titles[i],18,slate,700,i?'end':'start')
for(const [n,id] of cars.entries()){
  const br=byCar(current,'braking',id)[0],pad=byCar(current,'skidpad',id)[0]
  const a=byCar(current,'circles',id),step=dataAt(id,'transient',4),lift=dataAt(id,'lift',6)
  const gradient=a[0].stable&&a[2].stable?(a[2].extra-a[0].extra)*9.81/4:NaN
  const row=[type[id],fmt(br.m)+' m',fmt(pad.g,2)+' g',fmt(pad.roll,2)+'°',fmt(gradient,2)+'°/g',
    fmt(step.yaw90ms,0)+' ms',fmt(step.lateral90ms,0)+' ms',fmt(step.yawPeakPct)+'%',percent(lift.yaw1,1)]
  const y=973+50*n
  stroke(76,y-33,1522,y-33)
  for(let i=0;i<xs.length;i++)text(xs[i],y,row[i],21,i?ink:palette[id],i?400:700,i?'end':'start')
}
text(48,1194,'Grip and roll use a 45.72 m target radius. Yaw peak is overshoot. '+(current.mode?'Tests use the '+mode+' handling mode.':'Corner assist is off except for steering taps.'),18,slate)
add('</svg>')
writeFileSync('artifacts/judge-chart-'+name+'.svg',svg.join('\n'))
}
