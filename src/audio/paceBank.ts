// Built by tools/sound/navigator.py. [start, length] in seconds.
// Each row contains an isolated direction, a lead and a linked read.
export const paceBank = {
  'left': [[0,0.384],[0.384,0.428],[0.812,0.724]],
  'right': [[1.536,0.42],[1.956,0.432],[2.388,0.628]],
  'tight left': [[3.016,0.8],[3.816,0.748],[4.564,0.84]],
  'tight right': [[5.404,0.68],[6.084,0.708],[6.792,0.916]],
  'hairpin left': [[7.708,0.92],[8.628,0.82],[9.448,1.184]],
  'hairpin right': [[10.632,0.85],[11.482,0.886],[12.368,1.076]],
  'turn left': [[13.444,0.708],[14.152,0.784],[14.936,0.88]],
  'turn right': [[15.816,0.712],[16.528,0.708],[17.236,0.832]],
} as const
