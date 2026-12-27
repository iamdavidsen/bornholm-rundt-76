import * as T from 'three/webgpu'
import {cameraPosition,positionGeometry,positionLocal,sin,smoothstep,texture,uniform,uv,varying,vec3} from 'three/tsl'
import {clamp,ease,random,TAU} from '../math'
import {PITCH,STRIDE,type Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import {playground as course,playgroundSpawn} from '../world/playground'
import {gust,windPhase} from './wind'
import {Parts,Scatter} from './scatter'

const {west,east,radius,mid,high,main,pos,uv:local}=course
const pale=0xfff0cc,chrome=0xc4bda9,navy=0x14252e,carbon=0x272927
const copper=0xea4d19,yellow=0xffb324

/** Broken-in lines of a few preceding cars. The cross-section has two
 * dark wheel channels, pale raised edges and a softer, offset second pair. */
function imprint(){
  const n=256,m=512,pixels=new Uint8Array(n*m*4)
  const rnd=random(11946)
  for(let j=0,k=0;j<m;j++){
    const a=TAU*(j+.5)/m
    const centre=.23*Math.sin(a)+.11*Math.sin(3*a+.83)+.066*Math.cos(7*a)
    const second=1.94*Math.sin(a+.75)+.26*Math.cos(4*a-.08)
    for(let i=0;i<n;i++,k+=4){
      const x=10*((i+.5)/n-.5)
      const gravel=rnd()-.5
      const d=Math.abs(Math.abs(x-centre)-.806)+gravel*.085
      const other=Math.abs(Math.abs(x-second)-.743)+gravel*.28
      const dark=ease((.328-d)/.18)
      const edge=ease((.424-d)/.125)*(1-dark)
      const soft=ease((.435-other)/.297)
      const interrupted=.65+.23*Math.cos(a*4+.16)+.12*Math.sin(a*19)
      const noise=1+gravel*.86
      pixels[k]=clamp((16+edge*68)*noise,0,255)
      pixels[k+1]=clamp((10+edge*44)*noise,0,255)
      pixels[k+2]=clamp((5+edge*28)*noise,0,255)
      pixels[k+3]=clamp((130*dark+73*edge+68*soft)*noise*interrupted,0,168)
    }
  }
  const map=new T.DataTexture(pixels,n,m)
  map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.anisotropy=4
  map.needsUpdate=true
  return map
}

/** Use the exact same triangles as the near landscape, even across a
 * launch lip. A regular ribbon would bridge the convex part of the jump. */
function ruts(island:Island){
  const vertices:number[]=[],normals:number[]=[],tex:number[]=[],ids:number[]=[]
  const length=east-west,circuit=length*2+TAU*radius
  function loop(u:number,v:number){
    const along=clamp(u,west,east)
    const d=radius-Math.hypot(u-along,v-mid)
    let s=u-west
    if(u>east)s=length+radius*(Math.atan2(v-mid,u-east)+Math.PI/2)
    else if(u<west)s=2*length+Math.PI*radius+radius*(Math.atan2(mid-v,west-u)+Math.PI/2)
    else if(v>mid)s=length+Math.PI*radius+east-u
    return {s,d}
  }
  const n=18
  for(let j=6380/PITCH;j<=6760/PITCH;j++)for(let i=1180/PITCH;i<=1660/PITCH;i++){
    const x=i*PITCH,z=j*PITCH
    const {u,v}=local(x+1,z+1)
    if(u< -483||u> -138||v> -66||v< -149)continue
    const c=loop(u,v)
    for(let pass=0;pass<2;pass++){
      if(pass===0?Math.abs(c.d)>6.6:Math.abs(v-high)>6.6||u< -470||u> -185)continue
      const q=vertices.length/3,h=island.elevation
      for(const [a,b] of [[0,0],[1,0],[0,1],[1,1]]){
        const xx=x+a*PITCH,zz=z+b*PITCH,k=i+a+(j+b)*STRIDE
        const p=local(xx,zz)
        let {s,d}=loop(p.u,p.v)
        if(pass===1){
          s=p.u-west+10
          d=p.v-high
        }else{
          if(c.s<circuit*.25&&s>circuit*.75)s-=circuit
          if(c.s>circuit*.75&&s<circuit*.25)s+=circuit
        }
        vertices.push(xx,h[k]*.005+.004,zz)
        const nx=(h[k-1]-h[k+1])*.005,nz=(h[k-STRIDE]-h[k+STRIDE])*.005
        const inv=1/Math.hypot(nx,nz,4)
        normals.push(nx*inv,4*inv,nz*inv)
        tex.push(.5+d*.1,s*n/circuit)
      }
      ids.push(q,q+2,q+1,q+1,q+2,q+3)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(tex,2))
  geometry.setIndex(ids)
  const material=new T.MeshLambertNodeMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-.16,polygonOffsetUnits:-1})
  const reach=uniform(135)
  const tap=texture(imprint())
  const fade=varying(smoothstep(.57,1,positionGeometry.sub(cameraPosition).length().div(reach)).oneMinus())
  material.colorNode=tap.rgb
  material.opacityNode=tap.a.mul(fade)
  const mesh=new T.Mesh(geometry,material)
  mesh.receiveShadow=true
  mesh.name='Rønne · twin earth ruts'
  mesh.renderOrder=-7
  return {mesh,reach}
}

function stake(){
  const p=new Parts()
  p.pole(0,.036,0,.138,.152,carbon,.119)
    .pole(0,.418,0,.084,.783,pale,.063)
    .pole(0,.185,0,.091,.109,navy,.087)
    .pole(0,.416,0,.081,.226,copper,.076)
    .pole(0,.695,0,.074,.148,copper,.068)
    .pole(0,.817,0,.068,.026,chrome,.057)
  return p.build()
}
function flagstaff(){
  const p=new Parts()
  for(let i=0;i<2;i++)p.pole(0,.079+i*.152,0,.288,.149,carbon,.286,14)
  p.pole(0,2.76,0,.058,5.91,pale,.036,10)
    .pole(0,5.724,0,.061,.061,yellow,.054,8)
    .pole(0,.439,0,.078,.297,navy,.068)
    .box(.631,5.51,0,1.324,.049,.043,chrome)
  for(let j=0;j<5;j++)p.pole(0,1.31+1.049*j,0,.060,.044,chrome)
  return p.build()
}
function bendSign(){
  const p=new Parts()
  p.pole(0,.436,0,.066,.991,0x806340,.059)
    .box(0,.918,0,1.508,.526,.061,navy)
    .box(0,.918,.035,1.487,.503,.023,pale)
    .box(0,.918,.052,1.455,.472,.022,copper)
  for(let i=-1;i<=1;i++)for(const s of [-1,1]){
    p.box(.461*i,.918+s*.102,.071,.275,.102,.018,pale,0,0,-s*.826)
  }
  for(const s of [-1,1])p.box(s*.66,.918,.066,.036,.036,.026,chrome)
  return p.build()
}

/** Vintage printed pennants. One low arrow on teal cloth, two tall
 * arrows on vermilion cloth. The colour and the glyph both encode line. */
function pennant(tall:boolean){
  const paper=document.createElement('canvas')
  paper.width=256;paper.height=1024
  const p=paper.getContext('2d')!
  const cream='#fff2d6',dark='#13202a',color=tall?'#d44516':'#006e6a'
  p.fillStyle=color;p.fillRect(0,0,256,1024)
  p.fillStyle=dark;p.fillRect(0,0,256,210);p.fillRect(0,781,256,243)
  for(let row=0;row<3;row++)for(let col=0;col<8;col++){
    p.fillStyle=(row+col)%2?dark:cream
    p.fillRect(col*32,928+row*32,32,32)
  }
  p.textAlign='center';p.fillStyle=cream
  p.font='italic 900 48px sans-serif'
  p.fillText('RØNNE',128,78,221)
  p.font='900 88px sans-serif';p.fillText('76',128,171)
  p.font='italic 900 80px sans-serif';p.fillText('HOP',128,873,211)
  for(let j=0;j<(tall?2:1);j++){
    const y=tall?312+j*177:389
    p.fillStyle=cream
    p.beginPath()
    p.moveTo(23,y+105);p.lineTo(128,y);p.lineTo(233,y+105)
    p.lineTo(233,y+185);p.lineTo(128,y+84);p.lineTo(23,y+185)
    p.closePath();p.fill()
  }
  p.fillStyle='#ffbc39'
  for(let i=0;i<3;i++)p.fillRect(0,718+i*17,256,9)
  p.strokeStyle='#e3d4b8';p.setLineDash([6,3]);p.lineWidth=1.1;p.strokeRect(7,9,242,1003)
  const map=new T.CanvasTexture(paper)
  map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  const material=new T.MeshStandardNodeMaterial({map,side:T.DoubleSide,roughness:.82})
  const q=uv().x,v=uv().y
  const phase=windPhase.mul(3.9).sub(q.mul(6.6)).add(v.mul(5.2)).add(tall?1.3:0)
  const ripple=sin(phase).add(sin(phase.mul(1.77)).mul(.27))
  const free=q.mul(v.oneMinus())
  const wave=free.mul(gust).mul(ripple)
  material.positionNode=positionLocal.add(vec3(wave.mul(.025),wave.mul(.043),wave.mul(.228)))
  material.forceSinglePass=true
  return {geometry:new T.PlaneGeometry(1.258,4.11,9,21).translate(.65,3.426,.036),material}
}

export function createPlayground(island:Island,solid:Obstacles){
  const scene=new Scatter('Rønne · western dirt course')
  const marks=ruts(island)
  const matte=new T.MeshStandardMaterial({vertexColors:true,roughness:.66,metalness:.081})
  const model=(name:string,geometry:T.BufferGeometry,distance:number,r:number)=>
    scene.model(name,[{geometry,material:matte}],distance,r,64)
  const peg=model('Retroreflective route stake',stake(),152,1)
  const staff=model('Training pennant',flagstaff(),351,7)
  const arrow=model('Return bend',bendSign(),214,2)
  const short=scene.model('Low hop',[pennant(false)],351,7,10)
  const tall=scene.model('High jump',[pennant(true)],351,7,10)
  const angle=playgroundSpawn.heading
  const rnd=random(471416)
  const furniture=solid.furniture
  function set(u:number,v:number,heading:number,what:'stake'|'arrow'|'short'|'tall'){
    const {x,z}=pos(u,v),y=island.height(x,z)
    const yaw=-heading
    const flag=what==='short'||what==='tall'
    const pole=scene.place(flag?staff:what==='arrow'?arrow:peg,x,y,z,yaw)
    const cloth=flag?scene.place(what==='short'?short:tall,x,y,z,yaw):null
    furniture.add(flag?'mast':'bollard',x,y,z,yaw,(p,q)=>{
      scene.move(pole,p,q)
      if(cloth)scene.move(cloth,p,q)
    })
  }
  for(const u of [-455,-338]){
    set(u,-150.6,angle-.12,'tall')
    set(u,-134.31,angle-.11,'tall')
    set(u,-132.57,angle+.08,'short')
    set(u,-116.7,angle-.16,'short')
  }
  for(const u of [-437,-417,-409,-402,-385,-369,-351,-329,-320,-313,-291,-271]){
    for(const v of [-149.2,-117.3])set(u+rnd()*.54,v+rnd()*.44,angle,'stake')
  }
  for(const u of [-431,-357,-316,-295]){
    set(u,-133.2,angle,'stake')
  }
  for(const side of [1,-1]){
    const center=side===1?east:west
    for(let i=1;i<=7;i++){
      const a=i*Math.PI/8
      const r=radius-6.1
      set(center+side*r*Math.sin(a),mid-side*r*Math.cos(a),angle+a+(side<0?Math.PI:0),'stake')
      if(i===2||i===4||i===6&&side>0){
        const yaw=angle+a+(side<0?Math.PI:0)-.44
        set(center+side*(radius+6.6)*Math.sin(a),mid-side*(radius+6.6)*Math.cos(a),yaw,'arrow')
      }
    }
  }
  for(const side of [-1,1])for(const u of [-416,-383,-352,-319,-282]){
    set(u,course.reverse+side*(4.88+rnd()*.66),angle+Math.PI,'stake')
  }
  scene.group.add(marks.mesh)
  const center=pos((west+east)/2,mid)
  function update(camera:T.Camera,_t:number,scale:number,visibility:number){
    const range=Math.min(scale,visibility)
    const p=camera.position
    scene.group.visible=Math.hypot(p.x-center.x,p.z-center.z)<218+366*range
    if(!scene.group.visible)return
    marks.reach.value=clamp(127*range,58,139)
    scene.update(camera,range)
  }
  return {group:scene.group,update}
}
