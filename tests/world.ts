import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Network} from '../src/world/network'
import {Island} from '../src/world/terrain'
import {makeEvents} from '../src/race/events'
const path=(name:string)=>new URL('../public/world/'+name,import.meta.url)
export function world(){
  const network=new Network(JSON.parse(readFileSync(path('routes.json'),'utf8')))
  const island=new Island(Uint8Array.from(gunzipSync(readFileSync(path('terrain.bin.gz')))).buffer)
  return {network,island,events:makeEvents(network)}
}
