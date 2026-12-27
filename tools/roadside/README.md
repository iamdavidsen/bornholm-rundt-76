# Roadside furniture

The game uses the checked-in sheets in `public/roadside`. The lettering, chevrons, timber, zinc and enamel were drawn procedurally for this project. They follow the film's `production/director/signs.py` and `props.py` art direction. Positions and directions follow the playable network. The plates evoke the period and do not claim to reconstruct individual historic signs.

To regenerate the sheets after changing the town list, run `.venv-bornholm/bin/python game/tools/roadside/atlas.py` from the project root. The script uses NumPy, Pillow, SciPy and Montserrat Bold. Set `BORN_ROADS_FONT` if the font lives elsewhere.

Create one roadside set per fresh world after the towns, geological cuttings and tree trunks have reserved their sites. The initial survey writes contact shading and permanent barrier colliders. Streamed mesh disposal leaves the world's physics intact. Small signs, guideposts and farm details are passable. The audio system can use `stage.roadside.survey` directly.

## Verification

Run the following from the game directory.

- `node --import tsx tools/roadside/site.ts` builds the real world, verifies the surveyed shoulders and tests glancing impacts, on-road clearances and navigation directions. Add `--report` for the individual locations.
- With the local Vite server running on port 5173, `node tests/roadside.mjs` captures the primary views and measures CPU streaming time across a 15 km sample. Use `--detail` for close passes, backs of signs and overhead coverage or `--webgl` for the fallback renderer. The stills are written to `/tmp/roadside-*.png`.
- The browser log reports visible roadside meshes and triangles separately from total scene draws. The timing loop measures the CPU work of changing cells. It excludes GPU rendering and is not a frame rate estimate.

