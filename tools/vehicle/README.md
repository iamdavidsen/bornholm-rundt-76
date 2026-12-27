# Bornholm Rundt vehicle assets

The four GLBs in `game/public/cars` carry the original Sund, Skarv, Varde and Islev geometry. Each contains the first entrant's paint, PBR tables, four glTF scenes, pivot data and three mirror frames. The other sixteen cars reuse that data with their individual WebP liveries. Every runtime dependency lives under `public/cars` or is part of the Three.js bundle. The GLBs use EXT_meshopt_compression, KHR_mesh_quantization, KHR_materials_clearcoat and EXT_texture_webp.

## In the game

Import `VEHICLES` and `loadVehicle` from `src/render/vehicles.ts`. ID is the original film builder index. The teammate is ten entries away. The model faces −Z and the root is midway between the axles at ground height. All dimensions use metres.

```ts
const car = await loadVehicle(0, 'hero')
scene.add(car.root)
car.root.rotation.y = -heading
car.update({ wheels, speed, rpm, brake, lights, pitch, roll, heave, cameraDistance })
```

Speed is metres per second. Angles use radians. Corners are front left, front right, rear left and rear right. A positive wheel steer turns right and spin is the actual signed X rotation. Each steering pivot lives under the sprung body. Supply `offset` as travel along that body’s local Y axis. The driving renderer first converts the dynamics model’s grades into a rigid tangent frame and projects the four contact points in `render/suspension.ts`. Wheel spin then acts about the steered local axle. Supplying `distance` and `steer` also works for a simpler simulation.

Only the hero has moving arms, steering, gauges and helmet at close range. Rivals start one detail level lower. Provide `cameraDistance` each update so the loader can choose the far single-draw meshes. Close rivals take six beauty-pass draws. The player takes up to thirteen, plus one with a live rear feed. Shadow passes are separate.

`car.setEnvironment(texture, strength)` puts the local PMREM on the hero. The caller owns the texture and can update the same render target in place. Passing null restores the scene environment. The hero uses 3072-pixel livery art, four packed per-vertex finish masks and seven shared material maps derived from the film. Rivals use 896-pixel versions and the simpler standard materials.

Use `car.setCockpit(true)` for the driver's view. Position the eye under `car.body` at `spec.eyes` plus [0, −0.045, 0.09], with 64° vertical field of view, looking down 9° and near clip around 0.025 m. The dashboard reads up to 10,000 rpm and 300 km/h. The game supplies a live rear camera on High and Ultra when using WebGPU. On WebGL 2 and lower tiers the original static reflection remains visible.

`car.setMirror(renderTarget.texture)` accepts one rear camera facing local [0, −0.055, 1] from [0, 0.86 × height, 0.46 × length]. Use 15:4 aspect, 21° vertical field of view, and 360 × 96 or 480 × 128 pixels. The loader mirrors and crops the image for all three frames. Hide the player root while drawing the rear camera. Passing null restores the static reflection. Call `car.dispose()` when removing a car. The caller retains ownership of its rear render target.

In the game, `src/render/mirror.ts` renders the rear panorama in isolation. It reads the active terrain buffers, batches the same house shapes and tree atlas in the rear frustum, and draws each following car's Road mesh with its own moving transform, lamps and paint. The central and side mirrors sample this one image. Ultra aims for 30 updates per second at 480 × 128 and High aims for 20 at 360 × 96. The live feed never runs the film pipeline. One small initial draw prepares the rear shaders during startup on these tiers. Add `nomirror` to the URL query for a performance comparison.

Run `node --import tsx tests/mirror.test.ts` from the game directory for cadence and resource checks. With the development server running on port 5173, `node tests/mirror.mjs` checks the cockpit against a real starting grid. It reads back the rear camera with and without the opponents and checks that the original image is recovered. `WEBGL=1 node tests/mirror.mjs` exercises the fallback. `LIGHT=2 node tests/mirror.mjs` checks a Blue hour race. `node tests/mirror-switch.mjs` measures the first camera changes while driving.

## Offline rebuild

Run from the project root using Blender 5.2, Node 22, the game's installed dependencies and a Python environment with Pillow and NumPy. The converter reads the original film files under `production/vehicles` and writes intermediate files only in the ignored `.work` directory. Only the final compile step publishes runtime files.

```sh
blender -b -noaudio -Y --factory-startup --threads 3 --python-exit-code 1 -P game/tools/vehicle/extract.py
.venv-bornholm/bin/python game/tools/vehicle/maps.py
node game/tools/vehicle/reduce.mjs
blender -b -noaudio -Y --factory-startup --threads 3 --python-exit-code 1 -P game/tools/vehicle/occlusion.py
node game/tools/vehicle/compile.mjs
```

`survey.py` records rest dimensions and lamp and exhaust positions. To refresh the measurement reference, run it with the Blender command above in place of `extract.py`.

## Runtime inspection

The local Vite inspection harness runs on loopback port 5496. It uses Three.js WebGPU and Playwright's Chromium. Add `--gl` to test the WebGL fallback. The studio background is only for checking reflection response. A live mirror test uses red on the driver side, green on the passenger side, blue along the top and yellow on the bottom.

```sh
node game/tools/vehicle/check.mjs glb check lineup
node game/tools/vehicle/check.mjs 0-front 0-rear 0-cabin2 0-mirror 0-mirrorR 1-front 2-front 3-rear
node game/tools/vehicle/check.mjs --gl 0-mirror check
```

The `glb` check opens each asset independently with the standard Three.js GLTFLoader. The `check` run validates bounds, loading, level changes, independent wheel transforms and disposal for all twenty entrants. Images go into `.work`. The test page and inspection output are outside Vite's production asset path.

With the game running on loopback port 5173, run `node game/tools/vehicle/quality.mjs 0-driver 0-front 0-close 1-rear 2-front 3-driver` to see the same cars under the island's live lighting. Set `WEBGL=1` for fallback checks and `FILM=noprobe` for the static sky. The resulting images go into `.work/qa`.

## Wet screens

After recompiling the four vehicle GLBs run `node game/tools/vehicle/wipers.mjs` from the project root. This small, deterministic calibration step identifies the original wiper component ranges and measures the contour of the lower windscreen from each packed mesh. It writes `game/src/render/wiperRig.json` and leaves the GLBs unchanged. Recheck the component order if the geometry changes. The portable loader needs no new vertex attribute.

In rain, only the driver's high-detail trim receives a private copy of the position and normal buffers. The articulation follows the curved glass and the shader clears the corresponding arc on each pass. The original shared mesh is restored on release. Run `node --import tsx tests/rain.test.ts` in the game directory to validate the four packed bodies and screen motion.
