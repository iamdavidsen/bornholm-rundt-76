# Driving effects and rear visibility

## What the wheels do

The tyre effects read observations from each contact patch. Tarmac smoke builds from scrub speed and tyre force, including powered donuts at low road speed. Gravel throws grit that bounces on the actual terrain. Sand carries a wheel-sized repeating tread, raised-looking edges, a sliding smear and fine spray. The sand relief is visual. Torn blades and grain tumble through the air, and the compressed centre of a grass path springs back sooner than the tyre tracks. Loose material briefly transfers to clean pavement.

Gear changes and throttle lifts at high revs can pulse the exhaust outlets at the same offsets as the engine audio. Each bank has a short blue core and an amber plume that lights the road below. Sparks follow the strongest recent contact recorded by the collision solver or a hard landing on pavement. The contact coordinates are passive telemetry. The effects feed no forces into the car. A shared pair of draw buffers limits cost when a pack kicks up dust. [Texture generation and particle checks](../tools/tyres/README.md) describe regeneration.

## Rain and road spray

Each wheel samples the local dampness, contact load, steering and tread speed. Rear-wheel spray follows a pair of sheet-like jets into separate streaks and a fine mist. The road darkens temporarily where the tyres squeeze out the film. Faint backlight, stop-lamp scatter and headlight scatter on nearby spray use the driving scene’s light and car state. The centre of the mist thins in cockpit view. A passing shower gradually suppresses dry dust. Changing directly between dry and soaked presets clears stale particles and tracks immediately.

During rain, one additional draw contains the falling streaks, short impact crowns and expanding asphalt rings. They are visual approximations with no weather collision simulation. In the cockpit a separate curved surface on the car carries beads which drain and clear as the actual model's blades move. The four body styles use their original rubber and steel geometry. The player's wipers speed up in a downpour and stop at the sill. Rival wipers remain parked.

## Cockpit

High and Ultra on WebGPU use one live rear camera for all three physical mirrors. Its independent visibility lists use the actual road elevations and markings, distant house models, tree atlas, nearby rivals' paint and lamps. High targets 20 updates per second at 360 × 96. Ultra targets 30 at 480 × 128. The rear scene has no shadow maps or temporal film processing. The road picks up wet sky colour and the nearest two sets of headlamps. Small scenery, grass, airborne particles and full reflections are omitted to keep the view legible. Low, Medium and WebGL 2 keep the original static glass. Opening the game on these WebGPU tiers prepares a single small scene during loading. Changing out of the cockpit detaches the lenses and releases the opponent materials.

## Reproducing the checks

Use the game directory with project dependencies installed. Start the development server with `npm run dev` on port 5173 for the browser checks. The browser harness uses an isolated Chromium profile. Its GPU options do not change a player's browser settings.

```sh
node --import tsx --test tests/tyres.test.ts tests/rain.test.ts tests/impact-telemetry.test.ts tests/mirror.test.ts
WIDTH=1920 HEIGHT=1080 node tests/tyres.mjs --bench --framecost
node tests/mirror.mjs
HOUR=0 WEATHER=squall OUT=mirror-rain node tests/mirror.mjs
WEBGL=1 node tests/mirror.mjs
node tests/mirror-switch.mjs
node tests/rain-switch.mjs
HOUR=0 WEATHER=squall VIEW=3 EVENTS=rundt TIER=3 RESOLUTION=1 SECONDS=8 OUT=night-rain node tests/grid.mjs
FILM=nomirror node tests/mirror-switch.mjs
VIEW=3 EVENTS=rundt TIER=4 RESOLUTION=1 SECONDS=6 OUT=live node tests/grid.mjs
VIEW=3 EVENTS=rundt TIER=4 RESOLUTION=1 SECONDS=6 FILM=nomirror OUT=static node tests/grid.mjs
```

Repeat the grid pair with `TIER=3` for High. The mirror check removes the opponents for one controlled texture readback, restores them and compares the image with the original. It also checks camera and graphics changes.

On the test machine's RX 9070 XT, the native 1920 × 1080 WebGPU 20-car opening grid measured 60 FPS for both High and Ultra with or without the feed. The live p95 frame interval was 16.7–16.8 ms. In a separate first-use check the initial manual switch into the cockpit took 1.5 ms of mirror CPU time with a 16.7 ms interval to the next frame. The grid run starts measuring after the lights and excludes initial shader loading. Before the countdown, the first loaded field still produced a 133 ms interval with both the prepared feed and the static option. It does not cover every island area or guarantee a locked frame rate. A separate eight-car forest test measured the two driving effects batches at 0.19 ms average CPU time and 0.30 ms p95. That scene's synchronized queue median was 16.8 ms with effects, 16.9 ms without. A difference this small falls inside run-to-run variation.

Three eight-second WebGPU runs of the 20-car downpour grid on the same RX 9070 XT measured 60 FPS at native 1920 × 1080. The midnight cockpit on High had a 16.8 ms p95 frame interval. The 06:00 cockpit and 14:00 chase view on Ultra each measured 16.7 ms p95. These runs precede the final adjustment to rear road shading, headlight scatter and streak strength. In a separate midnight readback after those adjustments, the live rear camera showed nine opponents. Removing them changed 91,092 bytes of the half-float image. Restoring them reproduced the original image exactly. The eight-car forest effects update, including rain and moving wipers, took 0.51 ms on average and 0.60 ms p95 in a separate CPU check.

The rain switching check uses High at native 1920 × 1080 by default. On the same machine it measured nine changes of weather or camera while accelerating to 69 km/h on runway 11. The first rain update used 9.5 ms of effects CPU time, followed by a 16.6 ms frame interval. Each changed condition averaged 60 FPS over the next 125 intervals, none above 16.8 ms. The initial dry cockpit start had two intervals above 20 ms, peaking at 133.3 ms.
