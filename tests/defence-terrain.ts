import {world} from './world'
import {makeTowns} from '../src/world/towns'
import {makeGeology} from '../src/world/geology'
import {makeFlora} from '../src/world/flora'
import {makeHarbours} from '../src/world/harbours'
import {makeUplands} from '../src/world/uplands'
import {makeNorth} from '../src/world/north'
import {makeFarmsteads} from '../src/world/farmsteads'
import {shapeBeaches} from '../src/world/beach'
import {shapeShore} from '../src/world/shore'
import {prepareAirfield} from '../src/world/airfield'
import {preparePlayground} from '../src/world/playground'
import {makeMarkets} from '../src/world/markets'
import {makeHeritage} from '../src/world/heritage'
import {Obstacles} from '../src/world/obstacles'
import {surveyRoadside} from '../src/render/roadside'
const {network:net,island,events}=world()
const obstacles=new Obstacles()
const towns=makeTowns(island,net,obstacles)
const geology=makeGeology(island,net,obstacles)
const flora=makeFlora(island,net,obstacles)
makeHarbours(island,net,towns,obstacles,flora,geology)
makeUplands(island,net,obstacles,flora,geology)
makeNorth(island,net,towns,obstacles,flora,geology)
makeFarmsteads(island,net,towns,obstacles,flora,geology)
shapeBeaches(island,net)
shapeShore(island,net,obstacles,flora,geology)
prepareAirfield(island,obstacles,flora)
preparePlayground(island,net,obstacles,flora)
const courtyards=makeHeritage(island,net,towns,obstacles,flora,geology)
makeMarkets(island,towns,obstacles)
surveyRoadside(island,net,obstacles)
obstacles.linkWild(island,flora,geology)
export {net,island,events,obstacles,towns,courtyards}
