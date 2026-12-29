import * as T from 'three/webgpu'
import {categories} from '../race/events'
import {random} from '../math'

const ink='#102735',cream='#fff1cc',sun='#ffb530',red='#dd351f',orange='#f8781e'
type Surface=CanvasRenderingContext2D
export type Rect=readonly [number,number,number,number]
type Label=(p:Surface,w:number,h:number)=>void

/** Period screen printing. Keep the principal team liveries, event colours
 * and the slanted three-stripe signature of the game's wordmark in one atlas.
 * Generous gutters keep mip levels from borrowing an unrelated logo. */
export function racePrint(){
  const c=document.createElement('canvas'),p=c.getContext('2d')!
  c.width=2048;c.height=1536
  const signs:Record<string,Rect>={}
  function rect(x:number,y:number,w:number,h:number,color:string){
    p.fillStyle=color;p.fillRect(x,y,w,h)
  }
  function type(word:string,x:number,y:number,width:number,size:number,color:string,weight=900){
    p.save()
    p.textAlign='center';p.font=`italic ${weight} ${size}px Montserrat, sans-serif`
    p.fillStyle=color;p.translate(x,y)
    p.scale(width/Math.max(1,p.measureText(word).width),1)
    p.fillText(word,0,0);p.restore()
  }
  function rake(x:number,y:number,w:number,h:number,color:string,slant=.38){
    p.save();p.translate(x,y);p.transform(1,0,-slant,1,slant*h*.5,0)
    rect(-w*.5,0,w,h,color);p.restore()
  }
  function stripe(x:number,y:number,width:number,h:number){
    for(const [j,color] of [red,orange,sun].entries())rake(x+(j-1)*width,y,width+1,h,color)
  }
  function check(x:number,y:number,w:number,h:number,n:number,m:number){
    rect(x,y,w,h,cream)
    for(let i=0;i<n;i++)for(let j=0;j<m;j++)if((i+j)%2===0){
      rect(x+i*w/n,y+j*h/m,w/n+.3,h/m+.3,ink)
    }
  }
  function press(key:string,x:number,y:number,w:number,h:number,label:Label){
    p.save();p.translate(x,y);p.beginPath();p.rect(0,0,w,h);p.clip();label(p,w,h)
    // Narrow folded hem, metal rivets, and darkened corners on printed vinyl.
    const hem=p.createLinearGradient(0,0,0,h)
    hem.addColorStop(0,'#0007');hem.addColorStop(.043,'#fff2')
    hem.addColorStop(.19,'#fff0');hem.addColorStop(.87,'#0000')
    hem.addColorStop(.975,'#0003');hem.addColorStop(1,'#0007')
    p.fillStyle=hem;p.fillRect(0,0,w,h)
    if(w>240)for(const edge of [8,w-8])for(const v of [10,h-10]){
      p.beginPath();p.arc(edge,v,3,0,2*Math.PI);p.fillStyle='#504f48';p.fill()
      p.beginPath();p.arc(edge-1,v-.9,1.35,0,2*Math.PI);p.fillStyle=cream;p.fill()
    }
    p.restore()
    signs[key]=[(x+2)/c.width,1-(y+h-2)/c.height,(x+w-2)/c.width,1-(y+2)/c.height]
  }
  rect(0,0,c.width,c.height,ink)
  for(const [n,title] of ['START','FINISH','BORNHOLM'].entries()){
    press(title,8,8+n*193,1386,175,(_p,w,h)=>{
      const finish=n===1
      rect(0,0,w,h,ink)
      for(const side of [-1,1]){
        const at=w/2+side*585
        if(finish)check(at-108,0,218,h,5,4)
        else{
          rect(at-112,0,224,h,cream)
          stripe(at,19,43,h-38)
        }
        const tip=w/2+side*434
        rake(tip,0,73,h,red)
        rake(tip-side*54,0,37,h,orange)
        rake(tip-side*83,0,19,h,sun)
      }
      type(title,w/2-3,137,n===2?651:n===1?562:533,143,cream)
      rect(433,152,521,4,orange)
    })
  }
  const makers=[
    ['SUND','#c83422',cream],['SKARV','#155174','#f5eede'],['VARDE','#ffbc24',ink],
    ['ISLEV','#422857','#fcaa34'],['MØLLER','#0a523c','#f4e3bb'],['RAVN',cream,'#b42523'],
    ['BIRK','#ef541d',ink],['NØRBY',ink,cream],['BAK & Co','#167b7e','#faefa8']
  ]
  makers.forEach(([word,paper,dye],i)=>{
    // Fit the fork on the same sheet. A 76 cm grid advert still gets
    // over 130 vertical texels per metre at the reduced row pitch.
    press('ad'+i,1412,8+i*116,622,104,(_p,w,height)=>{
      const h=132
      p.scale(1,height/h)
      rect(0,0,w,h,paper)
      if(i%3===0){
        for(const y of [26,54,82])rake(78-(y-26)*.405,y,74,19,dye)
        type(word,349,104,417,106,dye)
      }else if(i%3===1){
        rect(0,9,w,5,dye);rect(0,h-14,w,5,dye)
        type(word,305,101,449,95,dye)
        for(const x of [37,572])rake(x+6,32,20,68,dye)
      }else{
        type(word,309,108,407,113,dye)
        for(const x of [41,565])for(let j=0;j<2;j++)rake(x+j*19,28,12,76,dye)
      }
    })
  })
  // The split is signed in black on reflective turquoise and amber.
  // Cut the square arrows for the apex out of the same approach boards.
  const loose='#65e8dc',paved='#ffc35a'
  for(const [i,way] of ['gravel','tarmac'].entries()){
    const tint=i?paved:loose,x=1412+i*318
    press(way,x,1052,304,66,(_p,w,h)=>{
      rect(0,0,w,h,tint)
      rect(0,0,52,h,ink)
      type('76',25,49,41,43,cream)
      type(way.toUpperCase(),149,49,164,45,ink)
      for(const x of [251,272]){
        rake(x,12,14,22,ink,-.67)
        rake(x,33,14,22,ink,.67)
      }
    })
    const sign=i?192:0
    press(way+'Road',x,1130,304,116,(_p,w,h)=>{
      rect(0,0,w,h,tint)
      rect(sign,0,112,h,ink)
      const centre=i?95:207
      type(way.toUpperCase(),centre,58,162,58,ink)
      rect(centre-84,66,168,3,ink)
      type(i?'FAST ROAD':'35 KM/H',centre,103,i?147:133,39,ink)
      const arrow=i?[[56,11],[99,60],[70,60],[70,99],[42,99],[42,60],[13,60]]:
        [[8,46],[55,10],[55,32],[94,32],[94,99],[66,99],[66,59],[55,59],[55,82]]
      p.fillStyle=tint;p.beginPath()
      for(const [u,v] of arrow)p.lineTo(sign+u,v)
      p.closePath();p.fill()
    })
    signs[way+'Arrow']=[(x+sign+3)/c.width,1-1243/c.height,(x+sign+109)/c.width,1-1133/c.height]
  }
  press('split',1412,1258,220,66,(_p,w,h)=>{
    rect(0,0,w,h,paved)
    p.scale(w/300,1)
    rake(0,0,245,h,loose)
    type('SPLIT',66,50,95,46,ink)
    type('SECOND',201,50,143,46,ink)
    check(280,0,22,h,2,6)
  })
  press('merge',1644,1258,174,66,(_p,w,h)=>{
    rect(0,0,w,h,paved)
    rake(0,0,w,h,loose)
    type('MERGE',85,52,144,51,ink)
  })
  for(const [i,d] of ['200','120'].entries()){
    press('fork'+d,1830+i*108,1258,96,66,(_p,w,h)=>{
      rect(0,0,w,h,ink)
      type(d+' m',47,50,82,46,cream)
    })
  }
  // Vertical panels are printed horizontally and quarter-turned on the rig.
  const markers=[['control','#d9fc45'],['crossControl',categories.cross.color],
    ...Object.entries(categories).map(([id,q])=>[id,q.color]),['timing',cream],['post',sun]]
  markers.forEach(([id,tint],i)=>{
    press(id,8+(i%2)*700,591+Math.floor(i/2)*148,684,132,(_p,w,h)=>{
      rect(0,0,w,h,tint)
      rect(4,4,w-8,6,ink);rect(4,h-10,w-8,6,ink)
      rect(0,0,106,h,ink)
      type('76',51,98,83,87,cream)
      if(i<2){
        type('CHECKPOINT',328,95,388,75,ink)
        for(let k=0;k<2;k++){
          p.save();p.translate(549+k*49,66);p.beginPath()
          p.moveTo(0,-45);p.lineTo(27,-45);p.lineTo(62,0)
          p.lineTo(27,45);p.lineTo(0,45);p.lineTo(36,0);p.fillStyle=ink;p.fill();p.restore()
        }
      }else{
        type(id==='timing'?'RUNDT':'BORNHOLM',328,99,id==='timing'?340:389,85,ink)
        check(554,0,132,h,4,4)
      }
    })
  })
  for(const [n,turn] of ['left','right'].entries())for(const [i,d] of ['100','50'].entries()){
    press(turn+d,8+176*(n*2+i),1330,156,190,(_p,w,h)=>{
      rect(0,0,w,h,cream);rect(6,6,w-12,h-12,ink)
      type(d,w*.49,79,w*.72,76,cream)
      p.save();p.translate(w*.5,131);if(n)p.scale(-1,1)
      p.fillStyle=sun;p.beginPath()
      p.moveTo(-54,0);p.lineTo(-5,-38);p.lineTo(-5,-14)
      p.lineTo(51,-14);p.lineTo(51,14);p.lineTo(-5,14);p.lineTo(-5,38)
      p.closePath();p.fill();p.restore()
    })
  }
  press('mako',990,1346,762,153,(_p,w,h)=>{
    rect(0,0,w,h,ink)
    rect(0,0,139,h,'#8de6da')
    type('29',66,110,111,97,ink)
    type('MAKO',362,119,349,115,cream)
    const jet=[[568,71],[602,62],[582,25],[606,25],[632,59],[652,56],[628,9],[652,9],
      [692,57],[731,66],[746,76],[731,87],[692,96],[652,144],[628,144],[652,97],
      [632,94],[606,128],[582,128],[602,91],[568,82]]
    p.fillStyle='#8de6da';p.beginPath()
    for(const [x,y] of jet)p.lineTo(x,y)
    p.closePath();p.fill()
    rake(166,0,22,h,red)
  })
  press('eclipse',1766,1346,266,153,(_p,w,h)=>{
    rect(0,0,w,h,ink)
    rect(0,0,49,h,'#ff9877')
    p.scale(.35,1)
    type('76',66,110,111,97,ink)
    type('THIRD LIGHT',379,109,410,85,cream)
    p.fillStyle='#ff9877'
    p.beginPath();p.arc(667,76,53,0,2*Math.PI);p.fill()
    p.fillStyle=ink
    p.beginPath();p.arc(672,74,45,0,2*Math.PI);p.fill()
  })
  // An unfimbriated Dannebrog with correct hoist and fly proportions.
  rect(720,1330,246,192,'#c71630')
  rect(721+12*6,1342,24,168,'#fffaf2')
  rect(721,1342+72,222,24,'#fffaf2')
  signs.flag=[721/c.width,1-1510/c.height,943/c.width,1-1342/c.height]
  // Lay a small screen of ink flecks over the atlas without reading all
  // three million pixels back from the graphics driver on first load.
  const tile=document.createElement('canvas'),rng=random(760606)
  tile.width=tile.height=128
  const brush=tile.getContext('2d')!,grain=brush.createImageData(128,128)
  const pixels=grain.data
  for(let i=0;i<pixels.length;i+=4){
    const value=(rng()-.51)*14
    pixels[i]=pixels[i+1]=pixels[i+2]=value>0?255:0
    pixels[i+3]=Math.abs(value)
  }
  brush.putImageData(grain,0,0)
  p.fillStyle=p.createPattern(tile,'repeat')!
  p.fillRect(0,0,c.width,c.height)
  // Solid parts and light lenses sample a reserved dot. Keep it clear
  // of the Third Light entry, even on the smallest screw heads.
  rect(1994,1508,40,24,'#ffffff')
  signs.white=[2014/c.width,1-1520/c.height,2014/c.width,1-1520/c.height]
  const map=new T.CanvasTexture(c)
  map.name='Bornholm Rundt • event screen prints'
  map.anisotropy=8;map.colorSpace=T.SRGBColorSpace
  return {map,signs}
}
