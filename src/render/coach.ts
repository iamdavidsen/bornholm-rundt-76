import dune from './coach/dune.json'
import pickup from './coach/pickup.json'
import sprint from './coach/sprint.json'
import muscle from './coach/muscle.json'
import arrow from './coach/arrow.json'
import estate from './coach/estate.json'

/** These are small rig measurements, not meshes. Team order is part of
 * the persistent driver number mapping, beginning after film entrants 0–19. */
export const coachworks={dune,pickup,sprint,muscle,arrow,estate}
export const coachOrder=['dune','pickup','sprint','muscle','arrow','estate'] as const

