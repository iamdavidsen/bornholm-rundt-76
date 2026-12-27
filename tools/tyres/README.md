# Driving effects

The game uses two reusable tyre-effect draws for the entire field. One holds distance-sampled wheel paths on the terrain, the other streams a depth-sorted set of airborne particles, exhaust flashes and sparks. The existing meadow shader also reads a small moving texture of flattened stalks.

## Surfaces and inputs

- Dry asphalt darkens only under slipping tyres or on the short run after leaving loose ground. The smoke uses tyre scrub speed and force, so the driven axle can make a cloud even while the car turns slowly. The heat estimate only affects the visuals.
- Gravel leaves broken paths, warm dust and bouncing fragments. Sand receives staggered tread blocks and a lighter ridge along each side. Sliding smears the blocks. Short sprays of grains track the wheel direction. The sand marks are shaded impressions on the existing terrain.
- Wheat and meadow contacts throw torn stems. The middle of a flattened strip springs back before the tyre paths. Changing cars resets the field.
- Exhaust transients use the gear-cut and throttle-lift timings in `src/audio/motor.ts`. Off-centre sparks use the actual last peak contact in `src/drive/collision.ts`. A hard landing on pavement can briefly scrape the skid plate.

## Water

A wet wheel clears a short pressure path in the road film. Two curved-looking sheets start at the contact patch. The detached drops follow ballistic arcs, with streaks projected relative to the moving camera. Suspended mist picks up the lighting rig, including a warm cone in front of the player at night. The rear sheet catches the stop lamps. A wheel in the air generates neither. Wet gravel throws heavier flecks, wet grass can still tear and wet sand retains the impression of the tyre.

Rain and asphalt splashes share one more draw. The camera moves through a repeating volume of falling droplets. Ground crowns and rings are sampled on the local terrain. This is a visual approximation of rainfall, with no accumulation simulation or per-drop collision against buildings. In the cockpit the game also draws a thin curved layer of droplets which drain and clear along the paths of the original blades. Their intermittent cycle accelerates in a downpour. The movement belongs to the player car and the garage preview. Rival wipers stay parked.

## Regeneration

The Python generator uses NumPy, SciPy and Pillow. From the project root, run the following command to regenerate the linear masks. The Node command reads the four published vehicle GLBs and recalibrates the glass and wiper bounds. Re-run it whenever their vertex ordering changes.

```sh
.venv-bornholm/bin/python game/tools/tyres/bake.py
.venv-bornholm/bin/python game/tools/tyres/storm.py
node game/tools/vehicle/wipers.mjs
```

The 4 × 8 grid in `wake.webp` contains volume projections, ground spray, fire, sparks, grit, chaff, fine sand and tyre smoke. The red, green and blue channels in `tread.webp` hold independent rubber, gravel and sand masks. Inverse alpha describes displaced sand. The wet atlas `water.webp` shares addresses for the exhaust, sparks and vegetation with `wake.webp`. The two rain maps are `squall.webp` for atmospheric streaks and splash shapes, and `windshield.webp` for the capillary layer. Only active rain requests the rain maps.

## Verification

Append `--check` to any of the three generation commands above to compare the packed assets without overwriting them. Compression settings can differ between versions of libwebp.

Run the following from the game directory. Browser commands use the development server on port 5173. The camera harness follows real physics for the donut, sand, shoreline, meadow and chaff cases. The other views hold a prescribed event or pose for repeatable comparisons.

```sh
node --import tsx --test tests/tyres.test.ts tests/impact-telemetry.test.ts tests/rain.test.ts
WIDTH=1920 HEIGHT=1080 node tests/tyres.mjs --bench --framecost
WEBGL=1 node tests/tyres.mjs
node tests/rain-switch.mjs
WET=1 LIGHT=1 node tests/tyres.mjs
HOUR=14 WEATHER=squall VIEWS='{"cabin":{"s":32,"time":0.29,"cockpit":true},"grid":{"s":632,"pack":8}}' node tests/tyres.mjs
HOUR=0 WEATHER=squall VIEW=3 EVENTS=rundt TIER=3 RESOLUTION=1 SECONDS=8 node tests/grid.mjs
```

The switching harness accelerates from rest on runway 11, changes the sky in the running game, and checks for active drops, wiper movement, clear glass in chase and correct release. The CPU timing measures only the effects update. The queue timing includes the loaded scene and compares drawing with and without the two effects batches. These differ from the live game's display rate.
