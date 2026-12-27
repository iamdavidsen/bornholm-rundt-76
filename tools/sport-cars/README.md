# Nattergal P12 and Bastion 5X

Two original 1976 bodies for Bornholm Rundt. Gløder Sport #44 and #45 share the P12's mid-engine chassis. Rudegård Rally #91 and #92 share the Bastion's long-wheelbase estate. Each pair has different car numbers, driver markings, helmets, plates and recognition stripes.

## Build from this directory

Use the project's Blender 5.2 executable, Bornholm Python environment and installed game dependencies. The source rig and material painters live in `production/vehicles` and `game/tools/vehicle`. Those directories are read only during this build. The film atlases and the four original `game/tools/vehicle/.work/{gt,rs,rally,wedge}/source.json` material lists need to be present first.

```bash
bash shape.sh
../../../.venv-bornholm/bin/python decoration.py
node compile.mjs
node wipers.mjs
node verify.mjs
```

The first four commands accept `arrow`, `estate`, or both. Run them in order after changing the build. After a texture-only edit, start at `decoration.py`. Always regenerate the wiper spans after repacking geometry. Build files are local to `.work`. Only the two GLBs, two teammate WebPs and two coach JSON files are required in game.

`roster.py` holds dimensions in metres. In Blender, the front points along positive Y with Z up. The game uses negative Z forward and positive Y up. `coach.py` builds the panel lofts and places the moving rig. Each chassis has its own station curves, wings, fenders, cockpit instruments, lamps and mechanical detail. `sculpt.py` converts those assemblies into the game's coordinate system and bakes occlusion into the source vertex indices. The hero, rival, road and distance levels share a 28-byte vertex layout. Only the two nearest levels draw moving wheels separately.

## Check the assets

`node verify.mjs` reads only published assets. It unpacks all geometry, verifies indices, normals, paint slots, tyre centres, moving wiper ranges and both WebP files for each chassis.

```bash
node check.mjs
node check.mjs --gl 28-nose 28-tail 30-rain 30-notes check
```

The optional preview uses a temporary Chromium process and Vite on loopback port 5499. The reported renderer identifies WebGPU or its WebGL fallback. The `check` argument exercises both crews, wheel articulation, suspension mounts, LOD changes, bounds and wet wiper geometry. Images stay under `.work`. Supply `WIDTH` in pixels and a `TAKE` name to change the output size and prefix.

