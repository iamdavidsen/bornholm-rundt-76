import {angle,type XYZ} from '../math'
import type {Island} from '../world/terrain'
import type {Obstacles} from '../world/obstacles'
import type {BattleContact,BattleExtra,BattleMaterial,BattlePlayer,BattleUnit,Side} from './battleTypes'
import {alive,kit} from './armature'
import {carrier,deckHeight} from '../world/flotilla'
import {onDeck,structures} from './deck'

const INF=Infinity
/** Entry time on a finite slab, or Infinity. Parallel rays can start inside. */
function box(x:number,y:number,z:number,dx:number,dy:number,dz:number,w:number,h:number,l:number){
  let a=0,b=INF
  if(Math.abs(dx)>1e-10){
    const t=-x/dx,d=w/Math.abs(dx);a=Math.max(a,t-d);b=Math.min(b,t+d)
  }else if(Math.abs(x)>w)return INF
  if(Math.abs(dz)>1e-10){
    const t=-z/dz,d=l/Math.abs(dz);a=Math.max(a,t-d);b=Math.min(b,t+d)
  }else if(Math.abs(z)>l)return INF
  if(a>b)return INF
  if(Math.abs(dy)>1e-10){
    const t=-y/dy,d=h/Math.abs(dy);a=Math.max(a,t-d);b=Math.min(b,t+d)
  }else if(Math.abs(y)>h)return INF
  return a>b?INF:a
}
function cylinder(x:number,y:number,z:number,dx:number,dy:number,dz:number,r:number,h:number){
  const u=x*dx+z*dz,v=dx*dx+dz*dz,w=x*x+z*z-r*r
  let a=0,b=INF
  if(v>1e-10){
    const d=u*u-v*w
    if(d<0)return INF
    const l=Math.sqrt(d)
    a=Math.max(0,(-u-l)/v);b=(l-u)/v
  }else if(w>0)return INF
  if(Math.abs(dy)>1e-10){
    const t=-y/dy,d=h/Math.abs(dy);a=Math.max(a,t-d);b=Math.min(b,t+d)
  }else if(Math.abs(y)>h)return INF
  return a>b?INF:a
}
function boundary(p:number,d:number,spacing:number){
  if(Math.abs(d)<1e-10)return INF
  return (spacing*(Math.floor(p/spacing)+(d>0?1:0))-p)/d
}

/** One scratch ray per battle. Scenery and terrain are shared by line of
 * sight, spill damage, the player's beam and every moving projectile. */
export class Sight {
  private x=0;private y=0;private z=0
  private dx=0;private dy=0;private dz=0
  private material:BattleMaterial='terrain'
  private side?:Side
  private limit=0
  private head=false
  private target=-2
  private epoch=0
  constructor(readonly island:Island,readonly obstacles:Obstacles){}

  private begin(p:XYZ,q:XYZ){
    this.x=p.x;this.y=p.y;this.z=p.z
    const x=q.x-p.x,y=q.y-p.y,z=q.z-p.z,d=Math.sqrt(x*x+y*y+z*z)
    this.limit=d
    this.side=undefined;this.target=-2;this.epoch=0;this.head=false
    if(!(d>1e-6&&d<1e6))return false
    this.dx=x/d;this.dy=y/d;this.dz=z/d
    return true
  }
  private sphere(x:number,y:number,z:number,r:number){
    const d=x*this.dx+y*this.dy+z*this.dz
    const w=x*x+y*y+z*z-r*r
    if(w<=0)return 0
    const v=d*d-w
    return d>=0||v<0?INF:-d-Math.sqrt(v)
  }
  private accept(t:number,id:number,epoch:number,side:Side,head=false){
    if(t>this.limit)return
    this.limit=t;this.material='unit';this.target=id;this.side=side;this.head=head;this.epoch=epoch
  }
  private actor(u:BattleUnit|BattlePlayer,footRay=false){
    const x=this.x-u.x,y=this.y-u.y,z=this.z-u.z
    const id='id' in u?u.id:-1,epoch='epoch' in u?u.epoch:0
    const ride='kind' in u?u.kind:u.ride??'foot'
    if(ride==='car'||ride==='jet'||ride==='fighter'||ride==='drone'){
      this.accept(this.sphere(x,y-(ride==='car'?.87:ride==='drone'?1.60:0),z,
        ride==='car'?1.53:ride==='jet'?4.2:ride==='fighter'?3.7:.53),id,epoch,u.side)
      return
    }
    const spec=kit[ride==='foot'?'rifle':ride]
    if(spec.length){
      const c=Math.cos(u.heading),s=Math.sin(u.heading)
      const l=x*c+z*s,f=x*s-z*c,dl=this.dx*c+this.dz*s,df=this.dx*s-this.dz*c
      const pitch=Math.tan(u.pitch??0),roll=Math.tan(u.roll??0)
      const low=ride==='skimmer'?.85:.06,high=ride==='skimmer'?spec.height:spec.height*.68
      const sy=y-l*roll-f*pitch,dy=this.dy-dl*roll-df*pitch
      let t=box(l,sy-(low+high)*.5,f,dl,dy,df,spec.radius,(high-low)*.5,spec.length*.5)
      if(high<spec.height)t=Math.min(t,cylinder(l,sy-(spec.height+high)*.5,f,dl,dy,df,
        spec.radius*.75,(spec.height-high)*.5))
      this.accept(t,id,epoch,u.side)
      return
    }
    const r=spec.radius*.56
    let h=spec.height-(u.crouch??0)*spec.duck,hx=x,hz=z
    if(footRay&&'kind' in u){
      // The visible helmet on FootRig leads the hips and settles lower
      // in stride. Match that pose for the player's sight without needing
      // rendered bones, which may be culled or a frame behind simulation.
      const stride=Math.min(1,(u.vx*u.vx+u.vz*u.vz)*.48)
      const lead=.11+.09*stride+.08*u.crouch,lateral=u.side==='human'?.055:0
      // Same torso yaw as FootRig. The lead follows the shoulders during
      // a turn, even while the lower body is still crossing the sight.
      const shoulders=u.heading+.74*angle(u.aimHeading-u.heading)
      const c=Math.cos(shoulders),s=Math.sin(shoulders)
      hx-=s*lead+c*lateral
      hz+=c*lead-s*lateral
      h-=.09*stride
    }
    const face=this.sphere(hx,y-(h-r),hz,r)
    const torso=cylinder(x,y-(h-r*1.52)*.5,z,this.dx,this.dy,this.dz,spec.radius,(h-r*1.52)*.5)
    this.accept(Math.min(face,torso),id,epoch,u.side,face<torso)
  }
  private scenery(){
    const {x,y,z,dx,dy,dz}=this
    if(y>215&&y+this.limit*dy>215)return
    // Quickly reject the offshore carrier from infantry traces inland.
    if(Math.abs(x-carrier.x)<this.limit+130&&Math.abs(z-carrier.z)<this.limit+185&&
      (y<42||y+dy*this.limit<42)){
      const plane=(deckHeight-y)/dy
      if(plane>=0&&plane<=this.limit&&onDeck(x+dx*plane,z+dz*plane)){
        this.limit=plane;this.material='deck';this.target=-2
      }
      for(const o of structures){
        const a=x-o.x,b=z-o.z,h=(o.top-o.y)*.5
        const hit=box(a*o.cos-b*o.sin,y-o.y-h,a*o.sin+b*o.cos,
          dx*o.cos-dz*o.sin,dy,dx*o.sin+dz*o.cos,o.hx,h,o.hz)
        if(hit<this.limit){this.limit=hit;this.material='wall';this.target=-2}
      }
    }
    const sx=dx<0?-1:1,sz=dz<0?-1:1
    let i=x>>5,j=z>>5,tx=boundary(x,dx,32),tz=boundary(z,dz,32)
    const ix=32/Math.abs(dx),iz=32/Math.abs(dz)
    for(;;){
      const obstacles=this.obstacles.bins.get(i+j*1024)
      if(obstacles)for(const o of obstacles){
        if(o.light||o.asset?.motion)continue
        const a=x-o.x,b=z-o.z,h=(o.top-o.y)*.5
        const t=o.hz?box(a*o.cos-b*o.sin,y-o.y-h,a*o.sin+b*o.cos,
          dx*o.cos-dz*o.sin,dy,dx*o.sin+dz*o.cos,o.hx,h,o.hz):
          cylinder(a,y-o.y-h,b,dx,dy,dz,o.hx,h)
        if(t<=this.limit){
          this.limit=t;this.material=o.kind;this.target=-2
        }
      }
      if(Math.min(tx,tz)>=this.limit)break
      if(tx<tz){i+=sx;tx+=ix}else{j+=sz;tz+=iz}
    }

    // Traversing both axes AND the diagonal boundaries visits every piece
    // of the game's exact 2 m triangulated terrain, even at shallow angles.
    let a=boundary(x,dx,2),b=boundary(z,dz,2),c=boundary(x+z,dx+dz,2)
    const da=2/Math.abs(dx),db=2/Math.abs(dz),dc=2/Math.abs(dx+dz)
    let prev=0,last=0,t=0
    for(;;){
      const u=x+t*dx,v=z+t*dz,h=y+t*dy
      if(h>215&&dy>=0)break
      const land=this.island.height(u,v)
      const water=this.island.waterline(u,v)
      const clearance=h-Math.max(land,water)
      if(clearance<=0){
        this.limit=last>0?prev+(t-prev)*last/(last-clearance):t
        this.material=land>=water?'terrain':'water';this.target=-2
        break
      }
      if(t>=this.limit)break
      last=clearance;prev=t;t=Math.min(this.limit,a,b,c)
      if(t===a)a+=da
      if(t===b)b+=db
      if(t===c)c+=dc
    }
  }

  clear(from:XYZ,to:XYZ){
    if(!this.begin(from,to))return true
    const d=this.limit
    this.scenery()
    return this.limit>=d-.015
  }

  trace(from:XYZ,to:XYZ,source:number,side:Side|undefined,units:BattleUnit[],player:BattlePlayer|undefined,
      extra:BattleExtra[],hullsOnly=false):BattleContact|undefined{
    if(!this.begin(from,to))return
    const initial=this.limit
    this.scenery()
    const {x,z,dx,dz}=this
    const xmin=Math.min(x,x+dx*this.limit)-4.9,xmax=Math.max(x,x+dx*this.limit)+4.9
    const zmin=Math.min(z,z+dz*this.limit)-4.9,zmax=Math.max(z,z+dz*this.limit)+4.9
    // Keep friendly interception and the AI's shot volumes stable. The
    // shoulder lean only changes where a player can tag a hostile helmet.
    const footRay=source===-1&&player?.ride==='foot'
    for(const u of units){
      if(u.id===source||hullsOnly&&!u.vehicle||u.x<xmin||u.x>xmax||u.z<zmin||u.z>zmax||!alive(u))continue
      this.actor(u,footRay&&u.side!==player.side)
    }
    if(source!==-1&&player&&player.hp>0&&(!hullsOnly||player.ride&&player.ride!=='foot'))this.actor(player)
    for(const e of extra)if(e.id!==source&&e.radius>0){
      const b=e.box,ex=x-e.x,ey=this.y-e.y,ez=z-e.z
      if(!b){
        this.accept(this.sphere(ex,ey,ez,e.radius),e.id,e.epoch??0,e.side)
        continue
      }
      // A spherical car can engulf the eye of a player beside its door,
      // blocking even a shot aimed away from it. Follow the actual hull.
      const c=Math.cos(b.heading),s=Math.sin(b.heading)
      const l=ex*c+ez*s,f=ex*s-ez*c,dl=dx*c+dz*s,df=dx*s-dz*c
      const pitch=Math.tan(b.pitch??0),roll=Math.tan(b.roll??0)
      const d=box(l,ey-l*roll-f*pitch,f,dl,this.dy-dl*roll-df*pitch,df,b.width*.5,b.height*.5,b.length*.5)
      const v=e.wing
      const wing=v?box(l,ey-v.up,f+v.aft,dl,this.dy,df,v.halfSpan,v.halfHeight,v.halfChord):INF
      this.accept(Math.min(wing,d),e.id,e.epoch??0,e.side)
    }
    if(this.limit>=initial&&this.target===-2)return
    const d=this.limit
    return {x:x+dx*d,y:this.y+this.dy*d,z:z+dz*d,distance:d,material:this.material,
      target:this.target,epoch:this.epoch,head:this.head,friendly:this.side!==undefined&&this.side===side}
  }
}
