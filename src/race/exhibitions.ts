import type {Drive} from './drive'
import type {Event as RaceEvent} from './events'

/** Only the four standalone starts on the title screen can be opened
 * by name. Calendar flags still require a trip to the starting point. */
const venues={
  '#event=runway-29':'exhibition',
  '#event=third-light':'eclipse',
  '#event=dirt-circuit':'crossring',
  '#event=split-second':'split'
} as const

export function readExhibition(hash:string){
  return Object.hasOwn(venues,hash)?venues[hash as keyof typeof venues]:undefined
}
export function exhibitionURL(d:Drive,event:RaceEvent){
  return (Object.keys(venues) as (keyof typeof venues)[]).find(k=>event===d[venues[k]])
}
