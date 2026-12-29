import type {XZ} from '../math'
import type {Network,Snap} from '../world/network'
import {apron} from '../world/north'
import {echoValley,lookout} from '../world/uplands'

interface Landmark extends XZ{
  id:string
  name:string
  r:number
  note:string
  /** Optional entry to a courtyard or track, on the public road. */
  via?:[number,number]
  end?:[number,number]
}
export interface Sight extends Landmark {approach:Snap}

/** A drive up the east coast, around Hammeren, then south
 * through the forest. Coordinates describe the game, not public access. */
const collection:Landmark[]=[
  {id:'svaneke',name:'Svaneke Fyr',x:7936,z:4888,r:62,
    note:'Follow the red rooftops down to the square lighthouse. The quay runs almost level with the water.'},
  {id:'roegeri',name:'Svaneke Røgeri',x:7785,z:4680,r:66,
    note:'Look for the white chimneys by the smaller harbour. The road tightens between the smokehouse and the hill.'},
  {id:'vandtaarn',name:'Svaneke Vandtårn',x:7615,z:4676,r:39,via:[7596,4627],end:[7603,4656],
    note:'Climb the gravel drive to the three-legged water tower. Split either side of the spiral stair to get back to Kystvejen.'},
  {id:'melsted',name:'Melsted Gårdbutik',x:5229,z:3061,r:45,via:[5255,3080],
    note:'Turn off Kystvejen by the apple stall. Take the uphill fork to rejoin the road higher on the bank.'},
  {id:'gudhjem_town',name:'Gudhjem Havn',x:5044,z:2661,r:86,
    note:'Descend to the fishing boats, then climb past the church. Watch the change in gradient as the street turns inland.'},
  {id:'gudhjem_moelle',name:'Gudhjem Mølle',x:4939,z:2959,r:55,
    note:'Follow Løkkegade up behind the harbour. The windmill marks the top of the climb.'},
  {id:'osterlars',name:'Østerlars Kirke',x:4890,z:3781,r:96,
    note:'The round church rises above the fields. Follow the bend around the churchyard wall.'},
  {id:'bromme',name:'Bromme Mejeri',x:4322,z:3625,r:53,via:[4337,3592],
    note:'The dairy has a narrow loop behind the loading yard. Turn in by the milk churns and follow the gravel.'},
  {id:'hammerfyr',name:'Hammeren Fyr',...apron,r:38,via:[1709,598],end:[1667,578],
    note:'Take Fyrvej uphill to the copper lantern. Both gravel entrances lead to the lighthouse forecourt.'},
  {id:'opal',name:'Opalsøen',x:1704,z:675,r:56,via:[1686,716],
    note:'Follow the gravel descent between the cliffs. The quarry lake appears below the ridge beside Hammersø.'},
  {id:'hammershus',name:'Hammershus',x:1617,z:1013,r:158,
    note:'Climb the coast road to the castle ruins. Beyond the crest, the road drops towards Vang.'},
  {id:'vang',name:'Vang Granitbrud',x:1271,z:1744,r:97,
    note:'Follow the old quarry road under the exposed granite. Use a short gear to climb out of the cut.'},
  {id:'rutsker_gard',name:'Rutsker Gård',x:1865,z:2628,r:56,via:[1899,2612],
    note:'Look for the tractor on Rosendalevej. A gravel loop threads between the hay stacks and the farmyard.'},
  {id:'hasle',name:'Hasle Røgerier',x:797,z:3534,r:29,via:[831,3518],end:[797,3522],
    note:'Follow the smoke down to the curing sheds. The lane by the sea links all three yards.'},
  {id:'nyker',name:'Ny Kirke',x:1818,z:4653,r:42,via:[1783,4679],end:[1802,4673],
    note:'Take the lay-by in Nyker. The red-tiled porch faces the road, with the old timber bell tower behind the church.'},
  {id:'faerge',name:'Rønne Færgehavn',x:548,z:5707,r:32,via:[608,5706],end:[548,5707],
    note:'Drive through the ferry sign into the loading lanes. The open turning circle has room for a long drift.'},
  {id:'roenne',name:'Rønne Havn',x:665,z:5741,r:81,via:[665,5786],
    note:'Cross the old harbour below the church. Follow the narrow streets inland or head north for the ferry ramp.'},
  {id:'lookout',name:'Kongemindet',...lookout,r:50,via:[3690,5410],end:[3712,5440],
    note:'Follow the forest road up Rytterknægten. A gravel drive loops around the old lookout tower.'},
  {id:'echo',name:'Ekkodalen',...echoValley,r:60,
    note:'Drop down the woodland bends. The road follows a brook and boardwalk below the granite wall.'},
  {id:'aakirke',name:'Aa Kirke & Torvet',x:4226,z:6594,r:43,via:[4258,6564],end:[4252,6592],
    note:'Turn under the twin gables at Aakirkeby. Cross the market square and follow the low wall back to Søndre Landevej.'},
  {id:'oele',name:'Øle Korn',x:6194,z:6811,r:52,via:[6158,6833],
    note:'Follow the wide turn by the silos. The grain lorry route loops behind the barn to a second exit.'},
  {id:'dueodde',name:'Dueodde Fyr',x:6689,z:8778,r:91,
    note:'Turn towards the white lighthouse for the beach. The firm stretch along the water runs beside the dunes.'},
  {id:'aarsdale',name:'Årsdale Mølle',x:7763,z:5675,r:67,
    note:'Follow the coast road past the white windmill. The harbour at Svaneke is just up the road.'}
]

export function destination(p:Sight){
  return {
    x:p.end?.[0]??p.approach.x,z:p.end?.[1]??p.approach.z,via:{x:p.approach.x,z:p.approach.z},
    name:p.name,spot:p.id
  }
}

export function sights(net:Network):Sight[]{
  return collection.map(p=>({...p,approach:net.nearest(p.via?.[0]??p.x,p.via?.[1]??p.z)}))
}
