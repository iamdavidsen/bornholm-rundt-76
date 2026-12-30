import * as T from 'three/webgpu'
import {random,TAU} from '../math'

/** One shared printing plate, built on first use. Both cabins move
 * needles and the horizon under the rim instead of redrawing the atlas. */
export const plates={
  velocity:0,height:1,engine:2,boost:3,sky:4,radar:5,climb:6,trim:7,
  speed:8,elevation:9,cells:10,drive:11,field:12,sonar:13,veil:14,sigil:15,
  gear:16,thrust:17,low:18,lock:19,counter:20,identity:21,release:22,hazard:23,
  glyph:24,wake:25,flare:26,break:27,rotate:28,radio:29,datum:30,bearing:31
} as const
const {cos,sin,PI}=Math
const pitch=256

export function flightPrint(){
  const page=document.createElement('canvas')
  page.width=8*pitch
  page.height=4*pitch
  const p=page.getContext('2d',{alpha:false})!
  const rng=random(0x197601)
  function line(x:number,y:number,a:number,b:number,w:number,c:string){
    p.strokeStyle=c;p.lineWidth=w
    p.beginPath()
    p.moveTo(x,y);p.lineTo(a,b);p.stroke()
  }
  function ring(radius:number,w:number,c:string,from=0,to=TAU){
    p.beginPath()
    p.arc(0,0,radius,from-PI/2,to-PI/2)
    p.lineWidth=w;p.strokeStyle=c;p.stroke()
  }
  function spoke(a:number,r:number,m:number,w:number,c:string){
    const x=sin(a),y=-cos(a)
    line(x*r,y*r,x*m,y*m,w,c)
  }
  function word(label:string,x:number,y:number,size:number,c:string,mono=false){
    p.textAlign='center';p.textBaseline='middle'
    p.font='bold '+size+'px '+(mono?'monospace':'Arial, sans-serif')
    p.fillStyle=c
    p.fillText(label,x,y)
  }
  function glyph(n:number,x:number,y:number,s:number,c:string){
    p.save()
    p.translate(x,y)
    p.scale(s,s)
    line(-.82,.38,0,-.8,.12,c)
    line(0,-.8,.82,.38,.12,c)
    if(n&1)line(-.53,.1,.54,.1,.116,c)
    if(n&2)line(-.14,-.27,.14,-.27,.11,c)
    if(n&4)line(0,.01,0,.91,.099,c)
    if(n&8){
      line(-.81,.38,0,.67,.112,c)
      line(.81,.38,0,.67,.112,c)
    }
    p.restore()
  }
  function dial(n:number,count:number,step:number,label:string,alien:boolean){
    const ink=alien?'#ffc9df':'#f6ead1'
    const pale=alien?'#b28bcd':'#88d2c1'
    const hot=alien?'#ff428e':'#f68147'
    const k=alien?'#291329':'#131e23'
    const bg=p.createRadialGradient(-23,-19,20,0,0,127)
    bg.addColorStop(0,k);bg.addColorStop(.72,alien?'#23122c':'#0e171c')
    bg.addColorStop(1,'#04080a')
    p.fillStyle=bg;p.fillRect(-128,-128,256,256)
    const span=1.5*PI,a=-span/2
    ring(117,2,pale)
    ring(110,1.35,ink,a,-a)
    ring(86,5,hot,-a-span*.142,-a)
    ring(86,3.8,pale,a,a+span*.26)
    for(let i=0;i<=count*5;i++){
      const v=i/(count*5),theta=a+span*v
      const mark=i%5===0
      spoke(theta,109,mark?91:101,mark?3.5:1.55,ink)
      if(!mark)continue
      const x=sin(theta)*72,y=-cos(theta)*72
      if(alien)glyph(i/5+1,x,y,10.6,ink)
      else if(n===plates.climb){
        const rate=step*(i/5-count/2)
        word((rate>0?'+':'')+rate,x,y,15,ink)
      }else word(String(step*i/5),x,y,step>=100?15:19,ink)
    }
    if(!alien){
      word(label,0,36,14,pale,true)
      word(n===0?'IAS':n===1?'H':n===2?'N1':n===3?'AB':'V',0,-32,12,'#b8c2bc',true)
      line(-19,48,19,48,1.6,'#75746a')
      word('M • 76',0,91,9,'#989384',true)
      ring(16,3,'#334541')
    }else{
      ring(50,1,'#923670')
      ring(55,4,hot,1.7,2.4);ring(55,4,hot,-2.4,-1.7)
      glyph(n+1,0,84,20,hot)
      spoke(PI,32,49,2,pale)
      ring(20,1,pale)
    }
    const glass=p.createLinearGradient(0,-126,0,96)
    glass.addColorStop(0,'rgba(124,155,192,.27)')
    glass.addColorStop(.4,'rgba(140,184,199,.04)')
    glass.addColorStop(1,'rgba(41,58,87,.03)')
    p.beginPath()
    p.moveTo(-124,16);p.bezierCurveTo(-65,-22,64,-31,128,34)
    p.lineTo(128,-128);p.lineTo(-128,-128);p.closePath()
    p.fillStyle=glass;p.fill()
  }
  function horizon(alien:boolean){
    const bg=p.createLinearGradient(0,-106,0,106)
    bg.addColorStop(0,alien?'#110a31':'#173e62')
    bg.addColorStop(.48,alien?'#573877':'#5f9dc0')
    bg.addColorStop(.499,alien?'#b171ec':'#b0d1d1')
    bg.addColorStop(.5,alien?'#8f1455':'#925537')
    bg.addColorStop(.56,alien?'#53163b':'#986642')
    bg.addColorStop(1,alien?'#140e23':'#392724')
    p.fillStyle=bg;p.fillRect(-128,-128,256,256)
    const tint=alien?'#ffbcd5':'#fff2e1'
    line(-128,0,128,0,1.5,tint)
    for(let i=-9;i<=9;i++)if(i!==0){
      const y=i*250/18
      const span=i%3===0?20:12
      line(-span,y,span,y,1,tint)
      line(-6,y-250/36,6,y-250/36,.7,tint)
      if(i%3===0){
        if(!alien)word(String(Math.abs(i*10)),-30,y,6,tint,true)
        else glyph(Math.abs(i),-27,y,4.7,tint)
      }
    }
  }
  function search(alien:boolean){
    const ink=alien?'#ff81b3':'#51e7b5',dark=alien?'#54163e':'#114638'
    const glow=p.createRadialGradient(0,0,0,0,0,128)
    glow.addColorStop(0,dark);glow.addColorStop(.82,alien?'#270d21':'#062b24');glow.addColorStop(1,'#02080a')
    p.fillStyle=glow;p.fillRect(-128,-128,256,256)
    for(let i=0;i<36;i++)spoke(TAU*i/36,i%9===0?95:i%3===0?101:109,115,2,ink)
    for(let i=1;i<=4;i++)ring(i*26,i===4?1.8:1.55,i===4?ink:alien?'#973262':'#1c7d5e')
    for(let i=0;i<4;i++)spoke(i*PI/2,15,104,1.5,dark)
    line(0,-9,7,5,3,ink);line(0,-9,-7,5,3,ink)
    if(alien)glyph(13,0,88,10,ink)
    else word('1 KM',0,87,11,ink,true)
    for(let j=0;j<3200;j++){
      const a=TAU*rng(),r=116*rng()**.5
      p.fillStyle=ink
      p.globalAlpha=.142*rng()
      p.fillRect(sin(a)*r,-cos(a)*r,1.5,1.5)
    }
    p.globalAlpha=1
  }
  function plaque(i:number){
    const warm='#fff0c1'
    if(i===plates.identity){
      p.fillStyle='#0a1116';p.fillRect(-128,-128,256,256)
      p.strokeStyle='#bac1b2';p.lineWidth=3;p.strokeRect(-117,-116,234,232)
      word('MAKO   V',0,-67,46,'#ece8d8',true)
      line(-112,-27,112,-27,4,'#a4a78d')
      word('ISLAND GUARD',0,8,26,'#d3d9d4',true)
      word('BR • 076',0,61,33,'#74dfcc',true)
    }else if(i===plates.release){
      p.fillStyle='#752813';p.fillRect(-128,-128,256,256)
      word('PULL',0,-34,61,warm,true)
      word('RELEASE',0,32,42,warm,true)
    }else if(i===plates.hazard){
      p.fillStyle='#0c1317';p.fillRect(-128,-128,256,256)
      for(let j=-4;j<8;j++)line(58*j-123,-128,58*j-206,128,29,'#e0ad4a')
    }else if(i===plates.sigil||i>=plates.glyph&&i<=plates.rotate){
      glyph(i===plates.sigil?15:(i-plates.glyph)*3+2,0,0,82,'#ffb0ca')
      ring(106,4,'#ce5384',.37,2.6);ring(106,4,'#ce5384',-2.6,-.37)
    }else if(i===plates.radio){
      word('124.80',0,-11,53,'#fdbb65',true)
      line(-100,48,100,48,2,'#956543')
    }else if(i===plates.datum){
      for(let n=0;n<6;n++)line(-94+n*38,-72,-94+n*38,72,n===0||n===5?5:3,'#d59e68')
    }else if(i===plates.bearing){
      for(let j=0;j<=12;j++){
        const x=-126+j*21
        line(x,-96,x,j%3?5:35,2,'#cfdbc1')
        if(!(j%3))word(String(j*3),x,76,20,'#cfdbc1',true)
      }
    }else{
      const k=i-plates.gear
      const colour=['#45ead2','#ff9956','#ff5446','#ff5835','#5bcabe'][k]??'#a4997d'
      p.fillStyle=colour;p.fillRect(-128,-128,256,256)
      p.save();p.scale(1,1.99)
      word(['GEAR','BOOST','LOW','LOCK','FLARE'][k]??'SYS',0,2,57-(k===1||k===4?8:0),'#0c1114',true)
      p.restore()
    }
  }
  for(let i=0;i<32;i++){
    p.save()
    p.translate((i%8)*pitch+128,(i>>3)*pitch+128)
    p.beginPath();p.rect(-128,-128,256,256);p.clip()
    p.fillStyle='#0b1014';p.fillRect(-128,-128,256,256)
    switch(i){
      case plates.velocity:dial(i,9,100,'KM/H',false);break
      case plates.height:dial(i,6,100,'M',false);break
      case plates.engine:dial(i,10,10,'RPM %',false);break
      case plates.boost:dial(i,10,10,'BOOST',false);break
      case plates.climb:dial(i,8,10,'M/S',false);break
      case plates.trim:dial(i,6,5,'TRIM',false);break
      case plates.speed:dial(i,9,1,'',true);break
      case plates.elevation:dial(i,6,1,'',true);break
      case plates.cells:dial(i,10,1,'',true);break
      case plates.drive:dial(i,8,1,'',true);break
      case plates.sky:case plates.field:horizon(i===plates.field);break
      case plates.radar:case plates.sonar:search(i===plates.sonar);break
      default:plaque(i)
    }
    p.restore()
  }
  const sheet=new T.CanvasTexture(page)
  sheet.flipY=false
  sheet.anisotropy=4
  sheet.colorSpace=T.SRGBColorSpace
  sheet.name='Mako and Vesper • instrument lacquer'
  return sheet
}
