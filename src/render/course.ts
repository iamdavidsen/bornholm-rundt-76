import {RaceDay,type Review} from './raceDay'
import * as T from 'three/webgpu'
import {splitSide,type SplitPlan,type SplitWay} from '../race/split'
import type {Drive} from '../race/drive'
import {sample,type RouteSample} from '../race/line'
import type {Island} from '../world/terrain'
import {ease,sat} from '../math'
import {pacePlan,PACE_STEP} from '../race/pace'
import {BRAKE_RATIO,brakeLimit} from '../race/brakeGuide'
import type {CarSpec} from '../drive/spec'

/** Small terrain-conforming chevrons, coloured by braking distance and lateral grip. */
class RacingLine {
  readonly mesh:T.Mesh
  private count=58
  private points=new T.BufferAttribute(new Float32Array(this.count*12*3),3).setUsage(T.DynamicDrawUsage)
  private colours=new T.BufferAttribute(new Float32Array(this.count*12*4),4).setUsage(T.DynamicDrawUsage)
  private tint=new T.Color()
  private free=new T.Color('#ffcd56')
  private fast=new T.Color('#61f5ec')
  private slow=new T.Color('#ffab39')
  private brake=new T.Color('#ff3626')
  constructor(private ground:Island){
    const g=new T.BufferGeometry()
    const indices:number[]=[]
    for(let i=0;i<this.count;i++){
      const n=i*12
      // A dark edge keeps a thin strip of colour visible on sunlit paint.
      for(let j=0;j<6;j++){
        const k=(j+1)%6
        indices.push(n+j,n+j+6,n+k+6,n+j,n+k+6,n+k)
      }
      for(const k of [0,1,5,1,4,5,1,2,4,2,3,4])indices.push(n+k)
    }
    g.setIndex(indices);g.setAttribute('position',this.points);g.setAttribute('color',this.colours)
    const ink=new T.MeshBasicMaterial({vertexColors:true,transparent:true,side:T.DoubleSide,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-6,depthWrite:false,toneMapped:false,forceSinglePass:true})
    // On the opaque scene alpha stores transmission for the later bloom
    // composite. Draw above the lamp flares (3), below the windscreen (5).
    // Colours and depth still blend against actual traffic and spray.
    ink.blending=T.CustomBlending
    ink.blendSrcAlpha=T.ZeroFactor
    ink.blendDstAlpha=T.OneMinusSrcAlphaFactor
    this.mesh=new T.Mesh(g,ink)
    this.mesh.frustumCulled=false;this.mesh.renderOrder=4
    this.mesh.name='Brake guide'
  }
  update(line:RouteSample[],s:number,speed:number,tyres:CarSpec,guide=false,fork?:SplitPlan,way?:SplitWay){
    const plan=pacePlan(line,this.ground.damp,this.ground.rain,tyres)
    const wet=ease((this.ground.damp-.15)/.7)
    let n=0
    const end=line.at(-1)!.s
    for(let k=0;k<this.count;k++){
      const i=Math.floor(s/PACE_STEP)+k
      const at=i*PACE_STEP
      if(at<=s+.4||at>end-1)continue
      const approach=fork?ease((at-fork.fork+197)/60):0
      if(way==='gravel'&&!approach)continue
      const lane=fork?splitSide(fork,way,at):0
      const p=sample(line,at,lane*1.12),d=at-s
      // Counter foreshortening without changing the guide's metre marks.
      const relief=ease((d-9)/54)
      const width=(guide?.46:p.offRoad?.83:.64-.15*Math.abs(lane))*(1+relief*.034)
      let lift=.046
      if(p.offRoad&&this.ground.surface(p.x,p.z)==='grass'){
        const cover=this.ground.land(p.x,p.z)
        lift=(cover==='wheat'||cover==='grain')?1.02:.52
      }
      const a=Math.sin(p.heading),b=Math.cos(p.heading)
      const opacity=(way==='gravel'?approach:1)*(guide?.8+.18*wet:.91+.08*wet)*ease((d-.4)/5)*(1-ease((d-94)/108))
      if(opacity<.003)continue
      const caution=speed/brakeLimit(plan,at,speed)
      const tint=this.tint.copy(guide?this.free:this.fast)
      if(way==='tarmac')tint.lerp(this.free,approach)
      if(guide)tint.lerp(this.brake,sat((caution-BRAKE_RATIO)/.14))
      else{
        tint.lerp(this.slow,sat((caution-.88)/.14)).lerp(this.brake,sat((caution-BRAKE_RATIO)/.08))
      }
      const boost=1.42
      for(let j=0;j<6;j++){
        const side=j===0||j===5?-width:j===2||j===3?width:0
        const u=((j===1||j===4?.72:0)+(j<3?0:-.43))*(1+relief*.32)
        const x=p.x+b*side+a*u,z=p.z+a*side-b*u
        const v=n*12+j,outer=side*(1.14+.047*wet)
        const edge=u+(j<3?1:-1)*(.104+.034*wet)-(side!==0?.096+.022*wet:0)
        const ex=p.x+b*outer+a*edge,ez=p.z+a*outer-b*edge
        this.points.setXYZ(v,x,this.ground.height(x,z)+lift,z)
        this.points.setXYZ(v+6,ex,this.ground.height(ex,ez)+lift,ez)
        this.colours.setXYZW(v,tint.r*boost,tint.g*boost,tint.b*boost,opacity)
        this.colours.setXYZW(v+6,.003,.009,.012,opacity*(.72+.27*wet))
      }
      n++
    }
    this.mesh.geometry.setDrawRange(0,n*48)
    this.points.needsUpdate=this.colours.needsUpdate=true
    this.mesh.visible=n>0
  }
}
export class Course {
  private guides:RacingLine
  private shortcut?:RacingLine
  private raceDay:RaceDay
  group=new T.Group()
  constructor(scene:T.Scene,private island:Island){
    this.guides=new RacingLine(island)
    this.raceDay=new RaceDay(island)
    this.group.add(this.raceDay.group,this.guides.mesh)
    scene.add(this.group)
  }
  update(drive:Drive,_time:number,visible:boolean,review?:Review,finishPhoto=false){
    this.group.visible=visible
    if(!visible)return
    this.raceDay.update(drive,review,finishPhoto)
    this.guides.mesh.visible=false
    if(this.shortcut)this.shortcut.mesh.visible=false
    if(review||!drive.career.options.racingLine)return
    const race=drive.session,guide=drive.guide,car=drive.car
    if(race){
      if(race.missed||race.wrongWay>.35)return
      // Follow both physical lanes through the fork. The gravel lane
      // has its own grip-dependent braking distance before its turn.
      const fork=race.split,{s,way}=race.player
      if(fork&&s>fork.fork-360&&s<fork.fork+24){
        if(!this.shortcut){
          this.shortcut=new RacingLine(this.island)
          this.group.add(this.shortcut.mesh)
        }
        if(way!=='gravel')this.guides.update(fork.tarmac.line,s,car.speed,car.spec,false,fork,'tarmac')
        if(way!=='tarmac')this.shortcut.update(fork.gravel.line,s,car.speed,car.spec,false,fork,'gravel')
      }else this.guides.update(race.guidance,s,car.speed,car.spec)
    }else if(guide&&guide.line.length>1)this.guides.update(guide.line,guide.s,car.speed,car.spec,true)
  }
}
