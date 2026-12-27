# Lillebælt Sport and Copperhead Racing

The Lærke S12 and Braddock 430 R are original 1976 homologation specials. Each has a numbered teammate who shares the same geometry. The driving version uses the project’s film seats, glove and helmet rigs, complete articulated wipers and dashboard mechanisms. Each model gets its own body stations, arch profiles, glazing, wheels, exhausts, lamps, UV chart, paint, badges and dial scales. The Braddock has a grille scoop, triple tail lamps and a full-width team placard. The short Lærke has screw-mounted flares, a single tail pipe and a hinged hatch.

## Verify the published models

Run these commands from the game directory with its npm dependencies installed.

```sh
node tools/street-cars/check.mjs
node tools/street-cars/wipers.mjs --check
```

The first decodes every compressed mesh, checks its indices, tyre radii, dimensions, material streams, four levels of detail, WebP atlas pair and cockpit sockets. The second verifies 4,070 animated points against each packed shell.

With Vite on port 5173 and the project’s Playwright Chromium installed, capture the moving parts and liveries on the actual island.

```sh
TAKE=road node tools/street-cars/quality.mjs 24-side 24-front 24-chase 25-cockpit-0-1-.29 26-front 26-rear 26-chase 27-cockpit-0-1-.29
WEBGL=1 TAKE=fallback node tools/street-cars/quality.mjs 24-front 25-driver 26-rear 27-driver
```

Stills go into `.work/qa`. They are visual checks, not timed benchmarks.

## Rebuild

Run `bash tools/street-cars/build.sh` from the game directory. This uses the original project's `production/vehicles` Blender scripts and print sources, its Python environment with Pillow and NumPy, system fonts used by the film, Blender, npm dependencies and the shipped GT's unchanged material slot order. Set `PYTHON` to choose another Python installation. The script writes scratch data under `.work`, the two packed cars and the two teammate textures under `public/cars` and the two matching rig files under `src/render/coach`. None of the film sources are overwritten.

For decal-only changes run `maps.py` with that Python environment and then `node tools/street-cars/compile.mjs` after a full build. The coachwork, four geometry reductions, cavity bake and WebP artwork are generated offline. No authoring dependencies are needed in the browser.
