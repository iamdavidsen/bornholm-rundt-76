import {CanvasTexture,SRGBColorSpace,Vector3} from 'three/webgpu'
import {SPECS,type Body} from '../drive/spec'
import type {VehicleSpec} from './vehicles'

export const sweep=1.5*Math.PI

/** Silk-screen artwork and needle travel share one calibration. These are
 * Danish metric instruments, including the cars with an imported engine. */
type Style='classic'|'sector'|'ivory'|'ticks'|'ring'
interface Dial {
  rpm:number
  kmh:number
  interval:number
  style:Style
  plate:string
  mark:string
  trim:string
  lamp:Vector3
}

// Warm tungsten bulbs sit behind either smoked glass or a pale green gel.
const bulb=new Vector3(1,.591,.282),mint=new Vector3(.526,.872,.582),brass=new Vector3(1,.455,.198)
function kit(rpm:number,kmh:number,interval:number,style:Style,plate:string,mark:string,trim:string,lamp=bulb):Dial{
  return {rpm,kmh,interval,style,plate,mark,trim,lamp}
}
export const faces:Record<Body,Dial>={
  gt:    kit( 9000,270,30,'classic','#141719','#fff4d8','#edd093'),
  rs:    kit( 9000,260,20,'ring',   '#0c1820','#f4f9fa','#87d3ee',mint),
  rally: kit( 8000,240,30,'ticks',  '#1a1b19','#fffbee','#ffce46'),
  wedge: kit( 8000,300,30,'sector', '#211921','#ffe7c0','#ff904f',brass),
  dune:  kit( 9000,220,20,'sector', '#202128','#fff2c9','#ff823e'),
  pickup:kit( 7000,240,30,'ivory',  '#172221','#d5d0bb','#efb444'),
  sprint:kit(10000,220,20,'ring',   '#102323','#fffaed','#ffe76d',mint),
  muscle:kit( 7000,320,40,'classic','#291c1a','#ffdfb6','#e4a55d',brass),
  arrow: kit(11000,360,40,'ticks',  '#0c1a22','#d4fff7','#f9f2d8',mint),
  estate:kit( 8000,280,40,'ivory',  '#142521','#d1d4c3','#ff794d',mint),
}

// The competition cars have the warning band at noon. A glance up
// catches the upshift even with a glove across the right of the gauge.
const clocked=new Set<Body>(['rs','rally','wedge','sprint','arrow'])
export function clocking(body:Body){
  return clocked.has(body)?(.5-.94*SPECS[body].redline/faces[body].rpm)*sweep:0
}

// Rim, perforated spokes, enamel button, straight-ahead tape.
export const wheelTrim:Record<Body,[string,string,string,string]>={
  gt:    ['leather','alloy','paint','belt'],
  rs:    ['hide','graphite','blue','belt'],
  rally: ['black','steel','helmettrim','belt'],
  wedge: ['hide','graphite','paint','stripe'],
  dune:  ['hide','alloy','paint','stripe'],
  pickup:['leather','steel','paint','belt'],
  sprint:['graphite','alloy','paint','belt'],
  muscle:['leather','bronze','paint','belt'],
  arrow: ['black','graphite','paint','helmetstripe'],
  estate:['leather','graphite','stripe','ivory']
}

/** Created once, when a driver actually looks through the windscreen.
 * Source UVs occupy the lower half of the 1016 x 504 film detail panel.
 * Keep the original plate and calibration on devices without Canvas 2D. */
export function instrumentPrint(spec:VehicleSpec){
  if(typeof document==='undefined')return
  const panel=document.createElement('canvas')
  panel.width=768
  panel.height=384
  // One CPU print, uploaded once. A GPU-backed canvas can force a
  // synchronous readback when the first cockpit frame requests the map.
  const c=panel.getContext('2d',{alpha:false,willReadFrequently:true})
  if(!c)return
  screenPrint(c,spec)
  const texture=new CanvasTexture(panel)
  texture.name=spec.model+' '+spec.number+' / instruments'
  texture.colorSpace=SRGBColorSpace
  texture.repeat.set(2048/1016,2048/252)
  texture.offset.set(-4/1016,-1792/252)
  texture.flipY=false
  texture.anisotropy=4
  return texture
}

/** The donor film bases put the rev-counter on the left of the printed
 * sheet, even though its needle is on the right in the car. */
export function screenPrint(c:CanvasRenderingContext2D,spec:VehicleSpec){
  const {body}=spec
  const {rpm,kmh,interval,style,plate,mark,trim}=faces[body]
  const redline=SPECS[body].redline/rpm
  const classic=style==='classic',ivory=style==='ivory',bars=style==='sector',detail=style==='ring'
  const warning='#ff5128',ink=ivory?'#141713':mark
  const block=style==='ticks'
  let offset=0
  const angle=(a:number)=>(a-.5)*sweep-.5*Math.PI
  const band=(r:number,w:number,color:string,low=0,high=1,fixed=false)=>{
    c.strokeStyle=color
    c.lineWidth=w
    c.beginPath()
    const turn=fixed?0:offset
    c.arc(0,0,r,angle(low)+turn,angle(high)+turn)
    c.stroke()
  }
  const text=(s:string,x:number,y:number,size:number,width:number,colour:string,font='bold')=>{
    c.fillStyle=colour
    c.font=font+' '+size+'px Arial, sans-serif'
    c.fillText(s,x,y,width)
  }
  c.fillStyle=plate
  c.fillRect(0,0,768,384)
  c.textAlign='center'
  c.textBaseline='middle'
  for(const speed of [false,true]){
    offset=speed?0:clocking(body)
    c.save()
    c.translate(speed?576:192,192)
    const limit=speed?kmh:rpm/1000
    const major=speed?interval:1
    const steps=speed?kmh/(major===40?10:5):limit*5
    const spacing=steps/(limit/major)
    const tall=ivory||limit/major<=9
    const sparse=speed&&interval===20
    if(ivory)band(137,90,mark,-.046,1.046)
    if(classic){
      band(92,2,trim,-1/6,7/6)
      band(89,2,'#565552',-1/6,7/6)
    }
    if(bars)band(165,body==='wedge'?15:24,trim,-.012,1.012)
    if(detail)band(150,4,trim,-.027,1.027)
    if(!speed){
      // Amber begins with the shift prompt. Red begins at the limiter.
      band(168,16,'#ffb121',redline*.94,redline)
      band(168,bars?27:16,warning,redline,1.012)
      if(!ivory)band(150,4,warning,redline,1.012)
    }
    for(let i=0;i<=steps;i++){
      const high=i%spacing===0
      const labeled=high&&(!sparse||i%(2*spacing)===0||i===steps)
      const t=i/steps,a=angle(t)+offset,x=Math.cos(a),y=Math.sin(a)
      const red=!speed&&t>=redline
      const shift=!speed&&t>=.94*redline
      const r=labeled?151:high?157:165
      c.beginPath()
      c.moveTo(x*r,y*r)
      c.lineTo(x*177,y*177)
      c.strokeStyle=shift?'#180d0a':bars?plate:block&&high?trim:ink
      c.lineWidth=high?(block?9:5):2
      c.stroke()
      if(labeled){
        const label=String(Math.round(limit*t))
        const size=speed?(tall?33:31):39
        const reach=speed&&(limit/major>=11||i===steps)?45:52
        const position=speed?124:label.length>1?119:125
        text(label,x*position,y*position,size,reach,red&&!ivory?warning:ink,bars?'italic bold':'bold')
      }
    }
    const model=(speed?spec.team:spec.model).split(' ')[0].toUpperCase()
    const badge=body==='arrow'||bars?'italic bold':'bold'
    if(detail)band(86,3,trim,.38,.62,true)
    text(model,0,-50,24,121,trim,badge)
    text(speed?'KM / H':'× 1000 / MIN',0,54,16,128,mark)
    if(speed){
      c.fillStyle='#353637'
      c.fillRect(-57,79,114,32)
      c.fillStyle='#0c0e0e'
      c.fillRect(-56,82,112,28)
      text('BH '+String(spec.number).padStart(2,'0')+'·76',0,97,19,98,'#fffae8')
    }else if(!classic&&!detail){
      band(88,5,trim,.396,.604,true)
    }
    c.restore()
  }
}

// Boss artwork in millimetres. Two cars reuse one continuous bent stroke
// from the film wheel. The others reuse three straight enamel inlays.
export const crests:Partial<Record<Body,number[][]>>={
  wedge:[[-16,11],[-12,11],[-8,4],[-3,-8],[3,-8],[8,4],[12,11],[16,11]],
  arrow:[[-11,-12],[-11,0],[-11,11],[-8,11],[8,-11],[11,-11],[11,0],[11,12]],
  rally:[[-10,-13],[-10,13],[-6,-1],[11,13],[-6,1],[11,-13]],
  dune:[[-15,-10],[0,13],[0,13],[15,-10],[-15,-10],[15,-10]],
  pickup:[[-10,-10],[10,-10],[-16,0],[16,0],[-10,10],[10,10]],
  sprint:[[-11,-10],[-3,12],[-11,-11],[12,-11],[-3,-3],[12,-3]],
  estate:[[-10,-8],[10,13],[-10,13],[10,-8],[-12,-14],[12,-14]]
}
