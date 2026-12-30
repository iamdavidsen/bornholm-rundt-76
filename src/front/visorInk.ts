import {Vector3} from 'three/webgpu'
import {clamp,TAU,type XYZ} from '../math'
import type {BattleLens} from './lens'
import type {View} from './panels'
import {crest} from './sides'

export const paper='#fff6df',white='#ffffff',ink='#06141d',gold='#ffd880',warning='#ff8257',mist='#d3e2e4'
export const pane='#06141ede',line='#e6fffa5c',shadow='#02101cc2'
export const top=-Math.PI*.5
export const {min,max,abs,round,ceil,floor,cos,sin,atan2,hypot}=Math
export const kmh=(metres:number)=>Math.round(metres*3.6)
export const countdown=(n:number)=>(Math.ceil(n*10)*.1).toFixed(1)+'s'
type Align='center'|'left'|'right'
export type Pen=CanvasRenderingContext2D
const fonts=new Map<number,string>()
function face(size:number,weight:number){
  const key=size*1000+weight
  let value=fonts.get(key)
  if(!value){
    value=(weight===900?'italic ':'')+weight+' '+size+'px Montserrat, sans-serif'
    fonts.set(key,value)
  }
  return value
}

/** Positions are in logical instrument units. The optical projection uses
 * the complete world viewport even when the scene itself is upscaled. */
export class Ink {
  readonly g:Pen
  w=1;h=1
  cx=0;cy=0
  ax=0;ay=0
  left=0;edge=0
  unit=1
  thin=1
  touch=false
  pad=false
  slim=false
  short=false
  mobile=false
  team:string=crest.human
  z=0;x=0;y=0
  focal=0
  lens!:BattleLens
  private vec=new Vector3()
  private px=1
  constructor(readonly canvas:HTMLCanvasElement){
    this.g=canvas.getContext('2d',{alpha:true})!
  }
  clear(){
    const {g,canvas}=this
    g.setTransform(1,0,0,1,0,0)
    g.clearRect(0,0,canvas.width,canvas.height)
  }
  begin(v:View,lens:BattleLens){
    const {canvas,g}=this
    const width=max(1,canvas.clientWidth),height=max(1,canvas.clientHeight)
    const density=min(devicePixelRatio||1,Math.sqrt(1_730_000/(width*height)))
    const w=round(width*density),h=round(height*density)
    if(w!==canvas.width)canvas.width=w
    if(h!==canvas.height)canvas.height=h
    this.clear()
    const size=max(.79,min(width/1540,height/928))
    this.w=width/size;this.h=height/size
    this.cx=this.w*.5;this.cy=this.h*.5
    this.px=density*size
    this.unit=size
    this.thin=max(.93,1/this.px)
    this.pad=v.pad;this.touch=v.touch&&!v.pad
    this.slim=this.w<1190;this.short=this.h<712
    this.mobile=this.slim||this.short||this.touch
    this.team=crest[v.c.p.side]
    this.left=clamp(this.w*.022,10,52)
    this.edge=clamp(this.h*.029,9,38)
    this.lens=lens
    this.ax=this.cx*(1+lens.cross.x)
    this.ay=this.cy*(1-lens.cross.y)
    this.focal=this.cy/Math.tan(lens.camera.fov*Math.PI/360)
    g.setTransform(w/this.w,0,0,h/this.h,0,0)
    g.textBaseline='middle'
    g.globalAlpha=1
    g.lineJoin='round'
  }
  project(p:XYZ,height=0){
    const t=this.vec.set(p.x,p.y+height,p.z).project(this.lens.camera)
    this.x=this.cx*(1+t.x);this.y=this.cy*(1-t.y);this.z=t.z
    return t.z>=-1&&t.z<=1&&abs(t.x)<1&&abs(t.y)<1
  }
  text(label:string,x:number,y:number,size:number,color=paper,weight=700,align:Align='center',outline=false,limit?:number){
    const g=this.g
    g.font=face(size,weight);g.textAlign=align
    if(outline){
      g.strokeStyle=shadow;g.lineWidth=max(this.thin*2.15,size*.148)
      g.strokeText(label,x,y,limit)
    }
    g.fillStyle=color;g.fillText(label,x,y,limit)
  }
  width(label:string,size:number,weight=700){
    const g=this.g
    g.font=face(size,weight)
    return g.measureText(label).width
  }
  path(color:string,width=1,outline=false){
    const g=this.g
    if(outline){
      g.strokeStyle=shadow;g.lineWidth=width+this.thin*2.3;g.stroke()
    }
    g.strokeStyle=color;g.lineWidth=width;g.stroke()
  }
  box(x:number,y:number,w:number,h:number,color:string,push=0){
    const g=this.g
    g.fillStyle=color
    if(!push){g.fillRect(x,y,w,h);return}
    g.beginPath();g.moveTo(x+push,y);g.lineTo(x+w+push,y)
    g.lineTo(x+w-push,y+h);g.lineTo(x-push,y+h);g.closePath();g.fill()
  }
  dot(x:number,y:number,r:number,color:string,outline=false){
    const g=this.g
    g.beginPath();g.arc(x,y,r,0,TAU)
    if(outline){g.strokeStyle=shadow;g.lineWidth=this.thin*2.6;g.stroke()}
    g.fillStyle=color;g.fill()
  }
  ring(x:number,y:number,r:number,color:string,width=1,start=top,end=top+TAU,outline=false){
    const g=this.g
    g.beginPath();g.arc(x,y,r,start,end)
    this.path(color,width,outline)
  }
  key(pc:string,pad:string){
    return this.touch?'':this.pad?pad:pc
  }
  /** One short message per line. The key stays boxed while its action
   * can contract on portrait screens. */
  prompt(label:string,x:number,y:number,limit:number,size:number,key='',color=paper){
    const k=key?max(size*1.52,this.width(key,size-2,800)+12):0
    const space=key?k+size*.58:0
    const w=min(limit,this.width(label,size,700)+space+size*2),h=size*2.18
    this.box(x-w*.5,y-h*.5,w,h,pane,h*.094)
    if(key){
      const ix=x-w*.5+size*.69
      this.box(ix,y-size*.72,k,size*1.39,color)
      this.text(key,ix+k*.5,y,size-2,ink,800)
    }
    this.text(label,x+space*.5,y+.2,size,color,700,'center',false,max(1,w-space-size*1.42))
  }
}
