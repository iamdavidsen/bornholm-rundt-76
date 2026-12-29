import type {Network} from '../world/network'
import {STRIDE,type Island} from '../world/terrain'
import {fieldClearings} from '../world/clearings'
import {ease,sat} from '../math'

/** One patch field at all scales, from terrain colour through cover to the
 * individual plants by a wheel. Coordinates are in metres. The long axes
 * on the sand are parallel to Dueodde's dune ridges in world/beach. */
export function coverGrowth(net?:Network) {
  const reserved=net&&fieldClearings(net)
  return (x:number,y:number,z:number,kind:number,edge:number)=>{
    if(edge<.68||y<.93)return 0
    const verge=ease((edge-.68)/2.13)
    if(kind===4){
      if(y<1.88||!reserved||reserved(x,z)||(x-6689)**2+(z-8778)**2<13**2||
        (x-775)**2+(z-3541)**2<50**2)return 0
      const u=.85*x+.51*z,v=.85*z-.51*x
      const broad=.26*Math.sin(.124*v+1.81*Math.sin(.072*u)+.62*Math.sin(.29*u+.06*v))
      const tongue=.19*Math.sin(.357*v+.111*u)*Math.cos(.142*u-.093*v)
      const ripple=.081*Math.sin(.637*v+.215*u)+.058*Math.cos(.771*u-.551*v)
      const cover=ease((y-1.88)/4.89)
      return ease((broad+tongue+ripple+cover*.66-.059)/.773)*verge
    }
    if(kind===5){
      const crack=.163*Math.sin(.49*x-.13*z)+.115*Math.sin(.281*z+.262*x)+.07*Math.sin(.87*z+.71*x)
      const shelf=.156*Math.sin(.089*x+.167*z)*Math.cos(.038*x-.15*z)
      return ease((.174+crack+shelf)/.581)*ease((y-1.76)/8)*verge
    }
    return 0
  }
}
export type Growth=ReturnType<typeof coverGrowth>

/** A dry hilltop can carry both green swales and straw-coloured patches.
 * Sunlit grasses pick up a little more straw in the open, while the
 * woodland floor and the cuts directly beside a road stay green. */
export function dryness(x:number,z:number,kind:number,shade:number){
  const patch=.26*Math.sin(.053*x+.018*z+1.7*Math.sin(.049*z))+
    .226*Math.cos(.071*z-.064*x)+.127*Math.sin(.497*z+.166*x)*Math.cos(.354*x+.486*z)
  return sat((kind===3?.18:kind===7?.49:kind===5?.77:.42)+patch-.38*shade)
}

/** A few low double swaths in ripe barley, on the same broad contour as
 * its swaying ears. The ground, paper-thin sprays and stalks all agree. */
export function cornHeight(x:number,z:number,kind:number) {
  const line=kind===2?.883*x-.47*z:.37*x+.929*z
  const side=kind===2?.47*x+.883*z:.929*x-.37*z
  const width=kind===2?18.7:23.4
  const q=(line+1.4*Math.sin(side*.029)+.77*Math.sin(side*.044))/width
  const d=Math.abs(Math.abs(q-Math.round(q))*width-.879)
  const trail=1-ease((d-.117)/.453)
  const eddy=.104*Math.sin(.119*x+.224*z)+.071*Math.sin(.556*z-.385*x)
  return (.938+eddy)*(1-.59*trail)
}
const margin=[-1,1,-STRIDE,STRIDE,-STRIDE-1,-STRIDE+1,STRIDE-1,STRIDE+1]
/** Keep tiny isolated tongues of the 2 m agricultural survey from
 * sprouting a field of mature barley under a mature beech. */
export function grainGrowth(island:Island,x:number,z:number,k:number){
  let open=0
  for(const d of margin){
    const type=island.cover[k+d]
    if(type===2||type===9||type===undefined)open++
  }
  const shelter=(island.shade?.[k]||0)/255
  return cornHeight(x,z,island.cover[k])*(.269+.731*ease((open-1)/7))*(1-.702*shelter)
}

/** Bake a tint into the immutable tile rather than evaluating a mask per
 * screen fragment. The values are linear multipliers, applied before light. */
export function standColours(island:Island,rows:Float32Array,crop=false,flowers=false){
  const rgb=new Float32Array(rows.length/16*3)
  for(let i=12,j=0;i<rows.length;i+=16,j+=3){
    const x=rows[i],z=rows[i+2],k=island.cell(x,z),kind=island.cover[k]
    const ao=(island.shade?.[k]||0)/255
    const dry=dryness(x,z,kind,ao)
    const light=(1-.43*ao)*(.98+.111*Math.sin(.716*x+.82*z))
    if(crop){
      const ripe=kind===9?.83:.44
      rgb[j]=light*(.673+.291*ripe+.25*dry)
      rgb[j+1]=light*(.979-.238*ripe+.048*dry)
      rgb[j+2]=light*(.911-.151*ripe-.169*dry)
    }else if(kind===4||kind===5||flowers){
      rgb[j]=light*(.86+.25*dry)
      rgb[j+1]=light*(1.016-.16*dry)
      rgb[j+2]=light*(1.26-.29*dry)
    }else{
      rgb[j]=light*(.5+.72*dry)
      rgb[j+1]=light*(1.084-.22*dry)
      rgb[j+2]=light*(1.43-.39*dry)
    }
  }
  return rgb
}
