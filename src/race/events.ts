import type {Leg,Network} from '../world/network'
import {subline} from '../world/network'
import {sample,type RoutePoint, type RouteSample} from './line'
import {angle,distance} from '../math'
import {tide} from './tide'
import {harvest} from './harvest'

export const categories={
  sprint:{name:'Road sprint',color:'#ffad3f',short:'Road'},
  circuit:{name:'Circuit',color:'#6ce3eb',short:'Circuit'},
  rally:{name:'Gravel rally',color:'#d9ed70',short:'Rally'},
  duel:{name:'Head to head',color:'#ff8879',short:'Duel'},
  cross:{name:'Cross-country',color:'#ff83ae',short:'Off road'},
  tour:{name:'Island tour',color:'#fff1d2',short:'Tour'}
}
export type Category=keyof typeof categories
const crossCountry={tide,harvest}
export type Card={
  name:string
  place:string
  description:string
  field:number
  prize:number
  laps?:number
  rival?:number
} & (
  | {kind:'cross',id:keyof typeof crossCountry,terrain:'sand'|'grass',spacing:number}
  | {kind:Exclude<Category,'cross'>,id:string,legs:Leg[],start:number,end?:number}
)
export const program:Card[]=[
  {id:'fyr',name:'First Light',kind:'sprint',place:'Svaneke',field:6,prize:5200,
    description:'Launch past the lighthouse. Follow the north coast all the way to Gudhjem harbour.',
    legs:[[0,'braende','nordhavn']],start:183,end:44},
  {id:'harbour',name:'The Harbour Mile',kind:'circuit',place:'Gudhjem',field:6,prize:4700,
    description:'Take on two tight corners above the harbour and the climb through the old town.',
    legs:[[43,'nordhavn','ravine'],[1,'ravine','gud',true],[0,'gud','nordhavn']],laps:3,start:110},
  {id:'kirke',name:'Round Church Run',kind:'circuit',place:'Østerlars',field:9,prize:7900,
    description:'A fast inland loop through the fields. Watch for the sharp turn back to the coast.',
    legs:[[6,'ostervej','mark'],[37,'mark','saltuna'],[0,'saltuna','gud'],[1,'gud','ostervej']],laps:1,start:212},
  {id:'hammer',name:'Hammer Down',kind:'sprint',place:'Tejn',field:8,prize:5600,
    description:'Turn inland at Sandvig, crest the northern headland and plunge past Hammershus.',
    legs:[[0,'tejn','sandvig'],[13,'sandvig','hammer'],[0,'hammer','klippe']],start:118,end:72},
  {id:'vang',name:'Granite Cut',kind:'rally',place:'Vang',field:7,prize:7400,
    description:'Break loose in the quarry and race the ridgeline to Rø Plantage. Leave room to land.',
    legs:[[12,'vstop','vangby'],[11,'vangby','myr'],[10,'myr','vest']],start:74,end:72},
  {id:'coastal',name:'Port to Port',kind:'sprint',place:'Hasle',field:8,prize:4300,
    description:'A flat-out stretch down the west coast. Brake for the sweep into Rønne.',
    legs:[[0,'hasle','sydhavn']],start:128,end:25},
  {id:'town',name:'Rønne Grand Prix',kind:'circuit',place:'Rønne',field:7,prize:5400,
    description:'Thread the quays, market streets and harbourfront for three laps of the capital.',
    legs:[[2,'sydhavn','torv'],[14,'torv','norre',true],[0,'norre','sydhavn']],laps:3,start:122},
  {id:'express',name:'The Crosswind',kind:'sprint',place:'Knudsker',field:10,prize:7300,
    description:'Run west to east on the fastest road across the island. Pick up a tow on the long straights.',
    legs:[[3,'torv','havn']],start:430,end:68},
  {id:'forest',name:'Forest Stage',kind:'rally',place:'Klemensker',field:8,prize:9300,
    description:'Fight for grip on the gravel through Almindingen and the Paradise Hills.',
    legs:[[18,'klem','echodal'],[39,'echodal','lyng'],[20,'lyng','balka']],start:194,end:64},
  {id:'valley',name:'Echo Valley',kind:'rally',place:'Almindingen',field:6,prize:6200,
    description:'Leap across the forest tracks to the eastern farmland. The quickest line stays low.',
    legs:[[19,'skoven','mark']],start:172,end:54},
  {id:'strand',name:'Sand Flea',kind:'rally',place:'Pedersker',field:7,prize:6500,
    description:'Find a rhythm on the rolling southern tracks. The dunes lead to Dueodde Fyr.',
    legs:[[33,'sommer','raghammer'],[34,'raghammer','stranden']],start:156,end:66},
  {id:'duel',name:'The Long Way Home',kind:'duel',place:'Dueodde',field:2,prize:9400,
    description:'A straight fight between two cars. Chase the coast north through Nexø and Årsdale.',
    legs:[[0,'due','fyr']],start:132,end:45,rival:1},
  {id:'mill',name:'Mill Hill',kind:'circuit',place:'Årsdale',field:8,prize:8200,
    description:'Climb into the hills, cut down through Svaneke and find the windmill again.',
    legs:[[24,'aarsdale','ibsr',true],[23,'ibsr','sydvest'],[25,'sydvest','braende',true],[0,'braende','aarsdale',true]],laps:2,start:174},
  {id:'tide',name:'White Sands',kind:'cross',place:'Pedersker',field:6,prize:3200,
    description:'Cut right off Kystvejen onto the beach. Race along the Baltic and sweep left around Dueodde Fyr.',
    terrain:'sand',spacing:140},
  {id:'harvest',name:'Harvest Run',kind:'cross',place:'Vestermarie',field:6,prize:3600,
    description:'Leave Rønnevej through the gap in the trees. Swing across the wheat fields and rejoin the gravel at Snellemark.',
    terrain:'grass',spacing:110},
  {id:'lakes',name:'Quarry Lakes',kind:'circuit',place:'Sandvig',field:6,prize:5200,
    description:'Climb Fyrvej past the old lighthouse. Brake before the gravel and dive down to Hammerhavn.',
    legs:[[57,'fyrkryds','hammerfyr'],[13,'hammerfyr','hamhavn'],[58,'hamhavn','hammer'],
      [0,'hammer','fyrkryds',true]],laps:3,start:49},
  {id:'rutsker',name:'Rutsker Hill Sprint',kind:'sprint',place:'Rutsker',field:8,prize:6500,
    description:'Climb from the west coast through Rutsker. Carry speed over the crests and through the bends to Rø.',
    legs:[[48,'vysteby','ros'],[49,'ros','torpe'],[50,'torpe','krashave'],
      [51,'krashave','roskole']],start:46,end:53},
  {id:'summit',name:'King’s Summit',kind:'rally',place:'Almindingen',field:6,prize:4900,
    description:'Take the gravel climb to Kongemindet. Descend through the forest and follow the cliffs of Ekkodalen.',
    legs:[[53,'bolster','klippevej'],[2,'klippevej','taarn',true],[54,'taarn','alm'],
      [1,'alm','eko'],[19,'eko','krattet',true]],start:65,end:111},
  {id:'rundt',name:'Bornholm Rundt ’76',kind:'tour',place:'Svaneke',field:20,prize:27000,
    description:'Twenty cars. One lap. Run the film’s island route, including the quarry pass and the forest crossing.',
    legs:[[0,'svaneke','gud'],[1,'gud','oster'],[5,'oster','ro',true],[4,'ro','hellig'],
      [0,'hellig','vstop'],[12,'vstop','vangby'],[0,'vangby','sydhavn'],[2,'sydhavn','dal'],
      [1,'dal','boderne'],[0,'boderne','svaneke']],laps:1,start:224}
]
export type Gate=RoutePoint&{radius:number,finish:boolean,lap:number}
export type Event=Card & {
  special?:{kind:'cup',id:string,round:number,difficulty:number}|{kind:'solo'}|{kind:'pin',gravel:number,nextStart?:string,benchmark?:import('./invitation').SharedRun}|{kind:'mako'}|{kind:'eclipse'}|{kind:'crossring'}|{kind:'split',plan:import('./split').SplitPlan}
  line:RouteSample[]
  length:number
  lapLength:number
  marker:RoutePoint
  gates:Gate[]
}

export function checkpoints(line:RouteSample[],length:number,card:Card) {
  const laps=card.laps??1
  const count=Math.ceil(length/laps/(card.kind==='cross'?card.spacing:228))
  const gates:Gate[]=[]
  for(let lap=1;lap<=laps;lap++)for(let n=1;n<=count;n++){
    const final=n===count
    let s=length*(lap-1+n/count)/laps
    if(!final&&card.kind!=='cross'){
      // A turning gate sits on the exit, clear of the actual junction.
      for(let d=-25;d<=23;d+=3){
        const dif=angle(sample(line,s+d+2).heading-sample(line,s+d-2).heading)
        if(Math.abs(dif)>.3){s+=d+28;break}
      }
    }
    const p=sample(line,s)
    gates.push({...p,radius:final?p.width*.5+3:p.width*.5+5,finish:n===count&&lap===laps,lap})
  }
  return gates
}
/** The exhibition takes the Vang–Olsker cut across the ridge instead
 * of sending a tight three-car pack over Sandvig's blind crest. */
export const thirdLight:Card={
  id:'eclipse',name:'Third Light',place:'Hasle',kind:'sprint',start:188,end:26,
  legs:[[0,'hasle','klippe',true],[9,'klippe','olsker'],[0,'olsker','hellig',true]],
  field:3,prize:7000,
  description:'Chase two rivals over the ridge to Helligdommen. Brake early for the right turns above Vang and south of Allinge.'
}

export function makeEvents(net:Network,cards:readonly Card[]=program):Event[]{
  return cards.map(card=>{
    const route=card.kind==='cross'?crossCountry[card.id](net):net.course(card.legs)
    if(route.length<3)throw new Error('Empty course '+card.id)
    const total=route.at(-1)!.s
    let line:RouteSample[]
    if(card.kind==='cross')line=route.map(p=>p.surface==='gravel'?{...p,offRoad:card.id==='tide'?'sand':'grass'}:p)
    else if(card.laps){
      if(distance(route[0],route.at(-1)!)>.1)throw new Error('Open circuit '+card.id)
      const part=subline(route,card.start,total)
      const tail=subline(route,0,card.start)
      const loop=part.concat(tail.slice(1).map(p=>({...p,s:p.s+part.at(-1)!.s})))
      line=loop.slice()
      for(let i=1;i<card.laps;i++)for(let j=1;j<loop.length;j++)line.push({...loop[j],s:i*total+loop[j].s})
    }else line=subline(route,card.start,total-(card.end??0))
    const length=line.at(-1)!.s
    return {...card,line,length,marker:sample(line,0),lapLength:length/(card.laps??1),
      gates:checkpoints(line,length,card)}
  })
}
