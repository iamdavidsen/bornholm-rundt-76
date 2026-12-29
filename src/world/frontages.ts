import {random,shuffled} from '../math'
import {architectureSize,type ArchitectureName as Name} from '../render/architecture'
import type {BuildingPlot} from './towns'

// Relative character and proportions from the Rønne Store Torv, Nexø east,
// Gudhjem town and Svaneke Torv studies. The centre lines stay drivable.
const colours={
  city:[0xf8ead0,0xefd394,0xd99074,0xc0c6b8,0xe9b657,0xf6ebdf,0xb65338,0xdad7c0],
  port:[0xe6bf78,0xb64c34,0xe4ddca,0xedad48,0xb96b49,0xead8b8,0xc1bda7,0xf5ebd6],
  coast:[0xf2bc48,0xd88c3e,0xe9a332,0xf4e6d5,0xc85337,0xf2d796,0xa53a2a,0xeebe78],
  inland:[0xeaad42,0xb83f2d,0xf4eadc,0xf4c576,0xc35339,0xeadcc7,0xde8e45,0xf7edd0],
}
type District=keyof typeof colours
export function district(x:number,z:number):District{
  if(x<1310&&z>5300&&z<6200)return 'city'
  if(x>7190&&z>6410&&z<7110)return 'port'
  if(x>7330&&z<5800||x>4690&&z<3100||z<1810||x<1100&&z<3700)return 'coast'
  return 'inland'
}

/** Recess one side of the street along the long axis of each square.
 * The wedge at Præstegade and the narrow galleries up Brøddegade are
 * deliberately smaller than the market terraces along Store Torv. */
export function setback(x:number,z:number,yaw:number){
  if(x>749&&x<847&&z>5693&&z<5711&&Math.cos(yaw)<-.91)return 14
  if(x>7555&&x<7610&&z>6772&&z<6787&&Math.cos(yaw)<-.89)return 9
  if(x>7789&&x<7807&&z>4838&&z<4879&&Math.sin(yaw)>.86)return (4884-z)*.285
  if(x>4940&&x<5012&&z>2678&&z<2731&&Math.sin(yaw)<-.65)return 2.85
  return 0
}

const trades:Record<District,Name[]>={
  city:['apotek','boghandel','radio','inn','bakery','keramik','vaerksted','fisk'],
  port:['radio','vaerksted','fisk','bakery','boghandel','inn','apotek','keramik'],
  coast:['keramik','fisk','bakery','inn','boghandel','vaerksted','radio'],
  inland:['vaerksted','bakery','inn','keramik','radio','boghandel'],
}
export const commerce=new Set(Object.values(trades).flat())
const cottages:Name[]=['house1','house2','house3','house4','house5','house6']

/** A separate random sequence leaves the plot generator and collision
 * footprints independent of the number of trades in the game. */
export function frontages(){
  const cells=new Map<number,BuildingPlot[]>()
  const key=(x:number,z:number)=>(x>>7)+(z>>7)*128
  return (p:BuildingPlot)=>{
    if(!cottages.includes(p.name)&&!commerce.has(p.name))return
    const {x,z,street,name}=p,area=district(x,z)
    const rng=random((x*2178|0)^(z*83617|0))
    const near=(predicate:(item:BuildingPlot)=>boolean,spacing:number)=>{
      for(let j=(z-spacing)>>7;j<=(z+spacing)>>7;j++)for(let i=(x-spacing)>>7;i<=(x+spacing)>>7;i++){
        const neighbours=cells.get(i+j*128)
        if(neighbours)for(const other of neighbours){
          if((other.x-x)**2+(other.z-z)**2<spacing**2&&predicate(other))return true
        }
      }
      return false
    }
    const wide=architectureSize[name][0]
    // Keep windows, doors and lettering in proportion when reusing lots.
    const fits=(front:Name)=>Math.abs(wide/architectureSize[front][0]-1)<.167
    const centre=area==='city'&&x>700&&x<1030&&z>5510&&z<5775||
                 area==='port'&&x>7460&&Math.abs(z-6771)<115
    let style:Name|undefined
    if(street&&(p.setback||commerce.has(name)||rng()<(centre?.39:area==='coast'?.125:.065))){
      const options=trades[area]
      const choices=p.setback?options:[...shuffled(options.slice(0,4),rng),...shuffled(options.slice(4),rng)]
      style=choices.find(a=>fits(a)&&!near(q=>(q.frontage??q.name)===a,a==='apotek'?194:116))
    }
    if(!style){
      const likely=area==='port'?.74:area==='city'?(centre?.82:.48):.38
      const preferred:Name=area==='port'?'altan':area==='city'?'stadsgaard':'vognport'
      const fallback:Name=area==='port'?'stadsgaard':area==='city'?'altan':'house3'
      const options=[...shuffled(cottages,rng),'vognport','stadsgaard','altan'] as Name[]
      if(!commerce.has(name))options.unshift(name)
      if(street&&rng()<likely)options.unshift(preferred,fallback)
      style=options.find(a=>fits(a)&&!near(q=>(q.frontage??q.name)===a,street?27:16))??options.find(fits)!
      const palette=shuffled(colours[area],rng)
      p.wash=palette.find(c=>!near(q=>q.wash===c,street?26:12))??palette[0]
    }
    if(style!==name)p.frontage=style
    const cell=key(x,z)
    let list=cells.get(cell)
    if(!list)cells.set(cell,list=[])
    list.push(p)
  }
}
