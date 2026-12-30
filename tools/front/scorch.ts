/** Regenerate with node --import tsx tools/front/scorch.ts (ImageMagick).
 * The channels are independent scalar masks. Preserve their separation
 * by using lossless WebP and keep alpha above zero on broken panes. */
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {ease,mix as blend,random,sat,TAU} from '../../src/math'

const {abs,cos,sin,min,max,sqrt,floor:down}=Math
const width=1024,height=512

/** One wrap of a 12.8 m street elevation. R = carbon, G = lost render,
 * B = exposed brick, mortar and impact relief. The fourth channel is
 * an independent sheet of eight fractured casements. Neutral grey
 * preserves the original pane, darker cuts a hole, lighter catches sun. */
function scour(){
  const ink=new Uint8ClampedArray(width*height*4)
  const rand=random(32829)
  const grit=Float32Array.from({length:width*height},()=>rand()-.5)
  function noise(x:number,y:number,dx:number,dy:number){
    const u=x/dx,v=y/dy,i=down(u),j=down(v)
    const p=ease(u-i),q=ease(v-j)
    const a=dx*i,b=(a+dx)&1023,c=j*dy*width,d=((j*dy+dy)&511)*width
    return blend(blend(grit[a+c],grit[b+c],p),blend(grit[a+d],grit[b+d],p),q)
  }
  for(let y=0;y<height;y++){
    const v=y/80,base=Math.max(0,1-v*.77)
    const lift=sat((v-.64)*.35),fade=ease((6.3-v)*.39)
    const centre=2.93+lift*(.48+.38*sin(v*.87))
    for(let x=0;x<width;x++){
      const u=x/80,i=x+y*width,k=i*4
      const sand=grit[i],grain=noise(x,y,4,4)*.79+sand*.32
      const runs=noise(x,y,8,64)*.62+noise(x,y,2,16)*.36
      const clumps=noise(x,y,32,32)*.85+noise(x,y,16,16)*.57+grain*.39
      const warp=noise(x,y,64,128)*.72+clumps*.37
      const a=abs(u-centre+warp*.56)
      const b=abs(u-9.78+.203*v+warp*.47)
      // Carbon fans up from two openings. Wind leaves fine vertical
      // fingers of deposit well above the rough, chalky impact cores.
      const plume=max(1.37-a*(.73-lift*.22)-max(0,1.4-v)*.44-lift*.27,
        1.22-b*.91-abs(1.57-v)*.227)
      const ash=sat((plume+warp*.61+runs*.41+grain*.18)*fade+base*(.53+clumps*.75))
      const tear=max(1.12-a*.79-abs(v-1.22)*1.07,
        1.06-b*.85-abs(v-1.37)*1.39,.96-abs(u-6.2)*1.25-abs(v-.78)*1.62)
      const broken=tear+clumps*.71+grain*.51+runs*.2
      const row=down(y/5.38)
      const offset=x+((row&1)*9.5),block=down(offset/19)
      const mortar=min(y-row*5.38,offset-block*19)+grain*.267
      const kiln=grit[(block+row*131)&1023]
      const clay=.27+.154*kiln+grain*.185
      const course=mortar<.52?.628+grain*.19:mortar<1.26?clay*.41:clay
      ink[k]=255*ash*(.971+.121*sand)
      ink[k+1]=255*ease((broken-.247)*10)
      ink[k+2]=255*(broken<.435?.819+sand*.21:broken<.528?.082+grain*.039:course)
      ink[k+3]=128
    }
  }

  // Draw subpixel fissures with a dark side and a sun-facing lip.
  function line(x:number,y:number,u:number,v:number,pane:boolean,strength:number){
    const dx=u-x,dy=v-y,n=max(1,Math.ceil(max(abs(dx),abs(dy))*1.36))
    for(let i=0;i<n;i++){
      const a=down(x+i*dx/n),b=down(y+i*dy/n)
      if(a<0||a>=width-1||b<0||b>=height-1)continue
      const k=(a+b*width)*4
      if(pane){
        ink[k+3]=max(ink[k+3],128+127*strength)
        ink[k+7]=min(ink[k+7],128-109*strength)
      }else{
        ink[k+1]=255*strength;ink[k+2]=6
        ink[k+5]=133*strength;ink[k+6]=197
      }
    }
  }
  // Clusters, rather than an even sprinkling of single pockmarks.
  for(let i=0;i<9;i++){
    let x=25+i*108+rand()*39,y=62+rand()*103+(i===6?116:0)
    const rise=(rand()-.5)*12,count=3+down(rand()*6)
    for(let j=0;j<count;j++){
      const r=2.5+rand()**3*6.4
      x+=5+rand()*12;y+=rise+rand()*15-7.5
      if(rand()<.21){
        let a=x,b=y,theta=rand()*TAU
        for(let l=0;l<9;l++){
          theta+=rand()*.95-.48
          const c=a+cos(theta)*6,d=b+sin(theta)*6
          line(a,b,c,d,false,.76-.064*l)
          a=c;b=d
        }
      }
      for(let b=down(y-2*r);b<=y+2*r;b++)for(let a=down(x-2*r);a<=x+2*r;a++){
        if(a<0||a>=width||b<0||b>=height)continue
        const dx=(a-x)*.891/r,dy=(b-y)/r
        const d=sqrt(dx*dx+dy*dy)*(1+rand()*.522-.233)
        const k=(a+b*width)*4
        if(d>1.16){
          ink[k]=max(ink[k],131*sat(2.14-d))
          continue
        }
        ink[k+1]=255*ease((1.16-d)*6.9)
        ink[k+2]=d<.34?2:d<.739?min(247,88-102*dy+rand()*37):188+rand()*58
      }
    }
  }

  // Facets radiate around irregular missing centres. Connect just a
  // few neighbouring spokes so each sheet breaks into unequal shards.
  for(let tile=0;tile<8;tile++){
    const ox=(tile&3)*256,oy=(tile>>2)*256
    const x=79+rand()*98,y=70+rand()*116,n=11+tile
    const gap=tile===0?2:tile===1?10:17+rand()*66
    const root=Array.from({length:n},()=>gap*(.41+rand()*.87))
    const edge=(a:number)=>{
      const h=(a/TAU+1)*n,k=down(h)
      return blend(root[k%n],root[(k+1)%n],h-k)
    }
    for(let j=2;j<254;j++)for(let i=2;i<254;i++){
      const u=i-x,v=j-y,d=sqrt(u*u+v*v)-edge(Math.atan2(v,u))
      if(d<1.9)ink[((i+ox)+(j+oy)*width)*4+3]=d<0?0:226
    }
    let previous:[number,number][]=[]
    for(let i=0;i<n;i++){
      let a=(i+rand()*.8)*TAU/n
      const r=edge(a),limit=82+rand()*194
      let u=x+ox+r*cos(a),v=y+oy+r*sin(a)
      const nodes:[number,number][]=[]
      for(let j=0;j<13&&r+j*18<limit;j++){
        a+=rand()*.37-.185
        const c=u+18*cos(a),d=v+18*sin(a)
        if(c<ox+3||c>ox+252||d<oy+3||d>oy+252)break
        line(u,v,c,d,true,.62+rand()*.375)
        if(previous[j]&&rand()<.26)line(previous[j][0],previous[j][1],c,d,true,.51)
        nodes.push([c,d])
        u=c;v=d
      }
      previous=nodes
    }
  }
  for(let i=0;i<ink.length;i+=4){
    ink[i]&=252
    ink[i+2]=ink[i+1]?ink[i+2]&252:0
    ink[i+3]=32+ink[i+3]*.75
  }
  return ink
}

mkdirSync('artifacts/wartake',{recursive:true})
const raw='artifacts/wartake/scorch.rgba'
writeFileSync(raw,scour())
execFileSync('magick',['-size',width+'x'+height,'-depth','8','rgba:'+raw,
  '-define','webp:lossless=true','-define','webp:method=6','public/front/scorch.webp'],{timeout:20000})
