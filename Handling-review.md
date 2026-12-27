# Driving review

**The starter GT now swings its tail out under power in Sport.** At Svaneke Fyr it reached 16.8° of body sideslip, stayed on the road and exited at 109 km/h. The driver used W, A, S and D. The wheel brakes and handbrake stayed off throughout the powered exit.

## What the camera shows

I reviewed two fresh-save recordings of the public start. Playwright sent ordinary keyboard events and read road geometry to time corrections. The game ran in Chromium with WebGPU at 1920 × 1080 on a Radeon RX 9070 XT. The silent clips are 720p. These recordings used the first Sport revision. The bench tests below used the subsequent steering tune, labelled D6.

- [Brake, turn and power out](artifacts/judge-power-Heavy1b.webm) · [Selected frames](artifacts/judge-power-Heavy1b-review.jpg). The GT brakes from 120 km/h at 7.1 s. The driver steers left at 65 km/h and reapplies W after 250 ms. By 10.37 s the rear tyres have 17.6° of slip angle and 33% wheelspin, while the fronts have under 1° of slip angle. The camera trails the body heading by 15.7°, showing the swing clearly. Across the bend the rear led the slide for 1.73 s in total. The estimated minimum body clearance to the road edge was 0.67 m.
- [Keep W down](artifacts/judge-rush-Heavy1.webm) · [Selected frames](artifacts/judge-rush-Heavy1-review.jpg). The driver turns in at 119 km/h. The GT reaches 12.2° of sideslip before contact, crosses the outside edge at 139 km/h and strikes a tree. The tightest part of this bend has a radius of roughly 46 m. At 1 g that supports about 76 km/h.

The [input and wheel measurements](artifacts/judge-starter-Heavy1b.json) confirm Sport in both clips. Each approach was recorded once. In an earlier attempt, a shorter steering tap before braking left the GT too far outside to make the corner. On a keyboard, line up before braking and start unwinding the wheel as the rear swings round. Sport still helps catch a slide. At the peak, with the steering keys released, the front wheels were countersteering by 16.2°.

## Can the throttle alone rotate the car?

The [exit and weight-transfer curves](artifacts/judge-exit-D6.svg) compare Sport with [M8](artifacts/judge-exit-M8.json). At 60 and 85 km/h, the driver lifts for 250 ms during a steady right turn, then floors the throttle for 1.4 seconds while progressively opening the wheel. The reference run follows the same steering and lift but returns to maintenance throttle. No test in this set uses Space.

| Sport | Starting load | Peak sideslip | Sustained powered slides | Peak sideslip in keyboard test |
|---|---:|---:|---:|---:|
| GT, asphalt | 0.35–0.84 g | 10.2° | 3 of 8 | 16.0° |
| RS, asphalt | 0.35–0.84 g | 2.5° | 0 of 8 | 4.1° |
| GT, gravel | 0.24–0.62 g | 14.9° | 7 of 8 | 21.8° |
| RS, gravel | 0.24–0.62 g | 3.5° | 0 of 8 | 5.2° |

A counted slide requires 200 ms of rear wheelspin, at least 8° of body sideslip, 2° more slip angle at the rear tyres than the fronts and over 2° more body sideslip than the reference. Spins beyond 50° are excluded. The keyboard test starts straight, presses D alone for 250 ms, adds W for 650 ms with D held and makes one further 200 ms D correction.

M8 peaked at 3.9° in the dry GT exit test. Its rear brakes engaged for an average of 823 ms under power. Sport eliminated those brake interventions. On the 60 km/h, 0.72 g bend, 60%, 80% and 100% throttle produced 1.8°, 4.6° and 8.7° of sideslip respectively. The [full measurements](artifacts/judge-exit-D6.json) include pedal position, wheel speeds, axle loads and steering.

**Recovery depends on handling mode.** After crossing 6° of slip, the driver waited 200 ms, lifted off and tried different lengths of opposite steering. Sport recovered all eight GT and Wedge cases with the keys released. Raw needed active correction. A 150 ms press spun six cars, 300 ms caught six cleanly, and 450 ms caught all eight. These timings apply to this specific manoeuvre.

## Weight and control

In a 72 km/h GT direction change at 0.60 g, the left tyres went from 68% to 31% of normal load. Yaw changed sign at 175 ms, lateral acceleration at 250 ms, body roll at 325 ms and the visible tilt of the rear panel at 350 ms. Body roll reached ±2.6°. The range of camera yaw relative to the body increased from 1.9° to 4.9° since M8. An 85 km/h brake-to-power transition gave 2.64° of dive and 1.62° of squat. The chase camera showed 28 pixels of rear-panel travel, up from 18. These screen measurements use the actual camera projection and two simulated points across the rear panel.

| Car | 0–100 km/h | 100–0 km/h | Skidpad | Steady roll at limit | Yaw to 90% | Lateral force to 90% |
|---|---:|---:|---:|---:|---:|---:|
| GT | 5.00 s | 37.6 m | 1.05 g | 4.55° | 225 ms | 475 ms |
| RS | 5.67 s | 36.4 m | 1.06 g | 3.92° | 200 ms | 442 ms |
| Rally | 5.15 s | 39.0 m | 0.98 g | 6.16° | 192 ms | 442 ms |
| Wedge | 4.57 s | 36.8 m | 1.06 g | 2.88° | 200 ms | 442 ms |

The [response curves](artifacts/judge-chart-D6.svg) use a 45.72 m skidpad and a 100 km/h steering step targeting 4 m/s². Response times start at half steering travel. These game tests draw on [ISO 4138](https://www.iso.org/standard/81710.html), [ISO 7401](https://www.iso.org/standard/54144.html) and [ISO 9816](https://www.iso.org/standard/67975.html) without claiming compliance. For scale, the [1974 Datsun 260Z](https://www.caranddriver.com/reviews/a43670268/1974-datsun-260z-by-the-numbers/) recorded 0.86 g and the [1975 Volkswagen Rabbit](https://www.caranddriver.com/reviews/a60538055/1975-volkswagen-rabbit-archive-test/) recorded 0.78 g. These fictional racing specials have more grip.

In the [three-second W+D test](artifacts/judge-held-D6.svg) from 90, 120 and 150 km/h, all 24 Sport and Assisted runs kept turning right and settled after release. Peak slip was 18.2° in Sport and 10.3° in Assisted. [Six of twelve Raw runs](artifacts/judge-held-D6.json) spun when the driver held both keys without correcting.

## Reproduce the tests

From the game directory, run `npm ci`. The commands below test the checked-out build and create fresh reports in `artifacts/`. The links above point to local captures. To overlay two runs on a chart, give the older label before the newer one.

```sh
node --import tsx tests/judge-feel.mjs current
node --import tsx tests/judge-dynamics.mjs current
node --import tsx tests/judge-held.mjs current --strict
node --import tsx tests/judge-exit.mjs current --sweep
node tests/judge-chart.mjs current
node tests/judge-chart.mjs current --held
node tests/judge-chart.mjs current --exit
```

For the recordings, install Chromium with `npx playwright install chromium`, start `npm run dev` on port 5173 and run the following in a second terminal with a Vulkan-capable GPU.

```sh
node tests/judge.mjs power fyr gt 0 70 150 keys current --video
node tests/judge.mjs rush fyr gt 0 0 0 keys current --video
node --import tsx tests/judge-starter.mjs current
```

The [earlier M8 review](artifacts/judge-review-M8.md) covers the original side-view, handbrake, wheel-contact and Forest performance recordings.
