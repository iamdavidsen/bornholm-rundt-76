import {carrier,deckHeight,shipMark} from './flotilla'

type Duty='launch'|'spot'|'signal'|'listen'|'check'|'radio'|'marshal'|'stand'
const dye={emerald:0x42a666,forest:0x388a55,amber:0xe9a526,gold:0xffbe38,red:0xd54d38,blue:0x3479b3}
function station(x:number,along:number,bearing:number,duty:Duty,jacket:keyof typeof dye,scale:number){
  const at=shipMark(carrier,x,along,deckHeight)
  const low=duty==='launch'||duty==='spot'||duty==='signal'||duty==='listen'
  return {x,along,bearing,duty,colour:dye[jacket],scale,low,at}
}

/** Same eleven posts as the distant model, in ship metres, facing
 * clockwise from the bow. Their aircraft lanes and exit stand stay open. */
export const deckTeam=[
  station(.25,59.6,.942,'launch','gold',1.004),
  station(-2.16,55.31,1.92,'spot','emerald',.977),
  station(-3.78,54.1,1.87,'listen','forest',1.041),
  station(18,55.16,-1.43,'listen','emerald',.956),
  station(18.93,52.74,-1.84,'signal','forest',1.023),
  station(-18.98,57.4,1.51,'signal','amber',.988),
  station(16.21,17.7,-.42,'check','red',.968),
  station(-6.22,21.2,.91,'radio','blue',1.035),
  station(13.1,-16.86,-.24,'marshal','gold',1.014),
  station(-38,12,-.11,'stand','red',1.026),
  station(-34.8,-12.1,-.37,'check','amber',.983)
] as const
