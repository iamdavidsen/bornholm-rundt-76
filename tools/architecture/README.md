# Bornholm architecture

These are the static exteriors, moving mills and vessels from the Bornholm film, rebuilt for street-level driving. The application needs only the 41 GLBs, four common WebP surface maps and the Havne.webp sign sheet in `public/architecture/`. The tools work offline from the local Blender source and packed textures.

## Use in the game

Import `loadArchitecture` and `architectureSize` from `src/render/architecture.ts`. Attach the returned group to the scene and call `update(camera, elapsedSeconds, distanceScale)` after moving the camera. The last argument defaults to 1. Call `dispose()` on teardown.

- One unit is a metre. +Y is up. +Z points out of the street facade or towards a workboat's bow. The ferry points towards −Z to keep its original starboard gangway coordinates. Yaw is in radians about +Y.
- The nominal planning dimensions in `architectureSize` are width, depth and height. Plan for projecting stoops, overhanging eaves and turning sails.
- Pivot a building at ground level or a vessel at the waterline. The lighthouses and mills pivot about the tower. Svaneke Fyr (`lighthouse`) has its attached keeper's cottage towards +X. Its local X limits are −2.85 to 13.67 m.
- Place `church` and `churchyard` together with the same transform for Østerlars. Either mesh can be used separately.
- Hammershus follows the condensed upper ward from the film, centred on the Mantel Tower. Its local footprint extends from −53.30 to 65.73 m in X and −45.68 to 46.33 m in Z. Terrain and approach roads come from the game.
- Mill sails turn on the inclined axles of `aarsdale` and `mill`. Fishing cutters and yachts rock gently about the waterline.
- All material groups are opaque. The windows have sky reflections and baked room colours. Collision and terrain grades are assigned by the world builder.

The Rønne, Gudhjem and Svaneke waterfronts are built in `src/world/harbours.ts` from compressed plans of the island, guided by the March 2025 Skråfoto studies in [the film’s location notes](../../../film/Sources/Locations.md). The buildings, vessels and commercial vehicles use their original full-scale Blender geometry as source material. The stone piers and timber decks, market stalls, moorings, loading lanes and enamel signs are built around these placements in `src/render/harbours.ts`. The coast is interpreted for a fictional 1976 race, including a flat, open area at Rønne Færgehavn for drifting.

Each GLB contains the road-level scene and a smaller distant scene. The runtime shares one material across all models and batches visible placements by type and detail level. Each active batch costs one colour draw, plus a separate draw for moving sails. Fine buildings cast shadows. Both detail levels receive them. A spatial lookup limits distance to 480 m for ordinary buildings and 1,200 m for the landmarks before quality scaling and model bounds.

## Offline verification

With game dependencies already installed, run the following in this directory.

```sh
node --import tsx verify.mjs
node --import tsx ../../tests/harbours.test.ts
node proof.mjs --all house1 bakery cutter lighthouse aarsdale
node proof.mjs --gl --all church farm hammershus sailboat_open
node proof.mjs --street
```

The first check decodes the real models using Three and its bundled MeshoptDecoder, exercises level switching and motion, then drives a synthetic neighbourhood of 7,200 homes. It needs no browser. The harbour tests check road surfaces, turning space, hull clearance, actual car access under the loading gantry and matching colliders. The optional proof commands use local Playwright Chromium with software WebGPU or WebGL2 and the game's own sky. They save camera studies in `.work/`. Distant views use a long lens to show the simplified geometry clearly. The street test passes three different groups of houses through the same instance buffers.

## Regeneration

The supplied build script assumes a Linux host with a C99 compiler, Blender, Node and local game dependencies including meshoptimizer. It uses the film's Python environment. Set `PYTHON`, `BLENDER` or `CC` to override the local executable paths. The original build used Blender 5.2.6 LTS, NumPy 2.5.5, OpenCV 5.1.0, Pillow 13.0.0, Three r188 and meshoptimizer 1.1.1.

```sh
./build.sh --check
./build.sh
```

Use the first command for an isolated rebuild and a byte comparison with installed files. Set `BORN_ROADS_FONT` to a local copy of Montserrat Bold (OFL) for the enamel signs if the default system font path in `quays.py` is unavailable. Floating-point rasterization and image compression may change bytes across processors, compilers or library releases. The second command writes the runtime set. Both generate scratch files and reports in `.work/` which may be omitted from game packages.

1. `capture.py` evaluates the read-only, procedural film models in Blender. It records individual structural pieces, separates both mill rotors and builds distant hulls on the film's original station curves.
2. `atlas.py` prepares the common clay, plaster, masonry, room and metal surfaces. `quays.py` draws a separate sheet of original port and market signs. `adapt.py` selects visible pieces from 39 projected directions and preserves thin structural parts.
3. `cavity.py` computes contact shading with local ray casts. `elevations.py` projects the detailed town and farm facades onto the lightweight forms, preserving individual signs, timber frames and glazing.
4. `pack.mjs` simplifies each surface separately, quantizes attributes and compresses the GLB buffers. `verify.mjs` checks the resulting files and the runtime loader.

## Sources

The film's port sources include `roenne_assets.py`, `roenne_yard.py`, `roenne_vehicles.py`, `harbour.py` and `chapel.py`. Geometry and signage come from the original film scripts under `production/locations/` and `production/director/`. The weathering sheets reuse the original packed materials. [The film's material credits](../../../production/locations/README.md#surface-credits) identify the Poly Haven CC0 surface scans and their authors. No oblique photographs, geodata downloads or third-party model files are embedded in these meshes.

