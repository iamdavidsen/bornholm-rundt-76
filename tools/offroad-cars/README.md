# Two Bornholm dirt racers

The Sømark Racing Klint Sandpil 1600 has a rear-engine spaceframe, a low fibreglass tub and a clamshell over each exposed tyre. The Nexø Værk Brok 4800 V8 has a separate cab and a fluted steel bed, tool chest, fuel cans and a strapped spare. The frames, wheels and bodywork are modelled in metres in coach.py. The project’s film driver, hands, buckets and dashboard retain the original hierarchy and dial artwork. Both windscreens use the game's curved surface and have real wiper linkage geometry.

## Building the assets

Run the following from the project root after the original vehicle extraction and maps steps described in game/tools/vehicle/README.md. They read the rally cockpit and swatches in the local vehicle work cache. Authoring uses NumPy and Pillow. Blender bakes cavity lighting with CPU ray casts. The game loads the published files without those tools.

```sh
.venv-bornholm/bin/python game/tools/offroad-cars/coach.py
.venv-bornholm/bin/python game/tools/offroad-cars/livery.py
node game/tools/offroad-cars/reduce.mjs
blender -b -noaudio -Y --factory-startup --threads 2 --python-exit-code 1 -P game/tools/offroad-cars/bake.py
node game/tools/offroad-cars/compile.mjs
```

Each step accepts a model name of dune or pickup, after a double dash in the Blender command. The compiler publishes the four LOD meshes, emissive slots, four packed finish masks, UVs and mirror frames. The first team's paint is embedded in each GLB. The teammate shares the geometry and has a dedicated WebP sheet. The JSON files in game/src/render/coach include the suspension rest positions, marker and cockpit locations, and the final post-reordering wiper spans.

## Inspecting a build

```sh
node game/tools/offroad-cars/check.mjs glb check lineup
node game/tools/offroad-cars/check.mjs 20-front 20-rear 20-cabin2 21-side 22-front 22-rear 22-cabin2 23-side
```

The first command checks glTF indices, the live vehicle registry, all four detail levels, wheel mounts on a steep slope and the wiper sweep and park positions. It also renders the four liveries together. The second command produces individual views. Both use the local vehicle studio on loopback port 5498 and save images in the ignored `.work` directory. The harness requests a software Vulkan WebGPU adapter to inspect the shader result. Read the logged renderer name to check for a fallback. These captures do not benchmark the hardware GPU.

