/** Take the same handling mode values as the in-game controls. */
import {fresh,handlingModes} from '../src/profile.ts'
export const modes=handlingModes.map(({name,cornerHelp,stability})=>({name,cornerHelp,stability}))
const override=process.argv.find(x=>x.startsWith('--mode='))?.slice(7).toLowerCase()
export const chosen=override ? modes.find(x=>x.name.toLowerCase()===override) : modes[fresh().options.handling]
if(!chosen)throw Error('Use --mode=Sport, --mode=Assisted or --mode=Raw')
export const aids=({cornerHelp,stability})=>({cornerHelp,stability})
