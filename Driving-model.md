# Behind the wheel

The starting number 7 **Sund Vind 6** is rear-wheel drive. Six different GT liveries use the same chassis. There are ten distinct chassis in the [garage](research/Vehicle-judge.md). Braking and steering load the outside front tyre. The rear gets lighter. Opening the throttle in that state makes it easier for the rear tyres to break loose.

## Try it at Rønne

**O → Steering** changes how quickly you wind on lock, return to centre and swap direction. Start with **Direct**. A short tap makes a small adjustment. Use **Quick** for faster steering, or **Smooth** for the original response. This choice works independently of Raw, Sport and Assisted handling.

With **Sport** selected under **O → Handling**, press **K** then **Enter** for the test pad. Use **T** to watch the contact loads, slip, pedals and g meter.

- **Donut.** Hold **W+A** or **W+D** from rest on the pad. The rear tyres should spin up and draw two dark arcs. The skidpad counts turns while you hold a power slide in the same direction. It also shows peak sideslip. Let go of the steering key, keep some power on and give the tyres a moment to find grip.
- **Handbrake turn.** Approach at 70–90 km/h. Start steering, pull **Space** for about a third of a second, then release it and continue on the throttle. Ease off the steering as the car rotates. A longer pull tightens the rotation and risks a spin.
- **Acceleration.** Choose **K → Runway**. The first throttle input starts a 400 metre timer. The clock interpolates the 100 km/h split and the car’s crossing of the painted finish line between 120 Hz physics steps. Use **R** to reset. Launch times differ slightly from the garage figures because the strip has a shallow grade and your tyres react to weather.
- **Weight transfer.** At the runway start, accelerate to 100 km/h, lift and brake. Watch the front suspension compress. Release the brake and steer left, then right. The body crosses level after the yaw response has reversed.
- **Grass and sand.** There is more room to slide than on the road. Crops bend where you drive. Loose sand resists a rolling wheel more than a dry field. A glancing impact with a trunk costs less speed than hitting it square on. The big Brok can push through obstacles that stop the lighter Klint. Cliffs, walls and buildings stay solid.
- **Jump.** Press **K** and choose **Dirt jumps**. Hold **W** in the Klint, tap **A** for about a fifth of a second just over two seconds into the run, then aim down the left split. Use **R** for another run.

The rear-drive cars can spin both rear wheels under power. A front-drive Skarv generally pulls its nose out of a handbrake turn. An all-wheel-drive Varde sends 45% of its drive to the front axle and will find grip earlier on loose climbs.

| Model | Driven wheels | Mass | Rated power at the wheels | Front static load |
|---|---|---:|---:|---:|
| Sund Vind 6 | Rear | 1,160 kg | 205 kW | 48% |
| Varde Kile R4 | All | 1,020 kg | 148 kW | 53% |
| Skarv RS | Front | 950 kg | 166 kW | 62.5% |
| Islev Vild 8 | Rear | 1,220 kg | 254 kW | 42.5% |
| Klint Sandpil 1600 | Rear | 785 kg | 123 kW | 38% |
| Brok 4800 V8 | All | 1,690 kg | 235 kW | 55% |
| Lærke S12 | Front | 740 kg | 96 kW | 62.8% |
| Braddock 430 R | Rear | 1,490 kg | 292 kW | 55.8% |
| Bastion 5X | All | 1,365 kg | 239 kW | 55.9% |
| Nattergal P12 | Rear | 889 kg | 321 kW | 42.1% |

The Bastion sends 66.5% of its drive to the rear axle, with boost building and decaying under load. The P12 trades tyre travel for downforce. The Klint puts 62% of its static load on the rear springs and has a particularly short first gear. The Brok weighs a little over twice as much as the Klint.

## Loose objects and jumps

[Breakaway obstacles](src/world/breakaway.ts) derive the normal closing speed at the contact from the chassis velocity, the point of impact and the yaw rate. Mass and size govern the threshold. An off-centre strike kicks the tail and takes speed out of the car once. The trunk rotates into the slope and the loose boulder tumbles and bounces. At a crawl, a sustained push can move a sapling or a small stone. When the driver lifts off, sustained force drops away.

All cars share cleared paths. The debris is visual after the initial impact. Starting a race restores the scenery and returning from a test drive undoes changes made during that test. The next reload restores the island.

The dirt ramps are part of the [terrain](src/world/playground.ts). When the suspension loses support, the solver records the departure point. It measures horizontal displacement and airtime at first touchdown. The [landing judge](src/race/jumps.ts) waits for at least two wheels to regain contact after 0.16 seconds. A hard collision, water landing or recovery can cancel a score. A valid jump covers at least four metres and lasts at least 0.20 seconds.

## How the car turns

[The body solver](src/drive/physics.ts) runs four substeps for each 120 Hz tick. The state includes three translations, yaw, pitch and roll, and four separate wheel speeds and suspension movements. This gives fourteen degrees of freedom plus a driveline model. The [double-track vehicle model overview](https://www.mathworks.com/help/vdynblks/ug/passenger-vehicle-dynamics-models.html) illustrates the physical layout. Roll and pitch are limited-angle approximations. The car can lift a wheel and leave the ground. It does not simulate full rollover dynamics or deformable crash structures.

[Each corner](src/drive/wheel.ts) has its own unsprung mass, tyre deflection, spring, damper and normal force. The suspension bars connect left and right. Ground height and material are sampled at each tyre. Brake torque, wheelspin, steering and sideslip compete for the same contact patch. A brush approximation and relaxation of tyre shear let force build and fall over time. Grip fades after saturation. These concepts follow established [tyre model families](https://api.projectchrono.org/wheeled_tire.html). The coefficients are game tuning for ten fictional race cars.

[The transmission](src/drive/powertrain.ts) integrates crank speed, clutch torque, ratios, final drive, wheel reaction and shift interruptions. The handbrake bypasses ABS on the rear wheels. Holding a slide or spinning up a tyre on loose ground should not repeatedly trip an upshift and a downshift. The manual option retains an automatic clutch and rejects shifts that would over-rev the engine.

[Input assistance](src/drive/controls.ts) is separate from the body integrator. Raw leaves slides to the driver. Sport weights steering and power delivery according to wheel slip and the direction in which each front hub is travelling. For straight launches from below 4 m/s in a rear-drive car, Sport adds up to 2.1° of caster correction as the driven tyres spin. Steering, braking or lifting cancels that correction. Assisted can also feather the throttle and brake individual wheels. All three send commands to the steering rack and driveline. The driver aids have no race-route input. The [opponent](src/race/ai.ts) reads the course and sends its own inputs to the same physics model.

Direct and Quick change the steering rate and ratio near centre. The maximum steering lock, suspension, tyre model and body inertia are shared with Smooth. The extra response is smaller on loose ground. Sport allows the front wheels to turn through the previous slip angle during a rapid reversal. In a rear-drive car on asphalt, it can also ease power briefly when the rear is sliding and the new steering input opposes the yaw. The steering and pedal helpers leave handbrake entries and sustained power slides available. Raw only gives extra steering lock during a slide if the driver countersteers. Rivals and traffic retain the original rate.

## What we measured

In a full-throttle keyboard test at **100 km/h**, the starter built 0.30 g of lateral acceleration in **117 ms** with Direct, down from 167 ms. It moved 49 cm sideways in the first half-second, up from 39 cm. The time to change the actual direction of travel by one degree fell from 242 to 200 ms. At **200 km/h**, the same change still takes 292 ms, about 16 m of road. See [the steering review](research/Vehicle-judge.md) for all ten cars, real corners and wet-road corrections. These timings measure the simulation and exclude display latency.

In a fresh keyboard run at the airfield, the GT averaged roughly **49° of body slip in a 3.3 m circle**. Road speed was about 19 km/h while the driven wheels were turning at the equivalent of 48 km/h. A separate 70 km/h handbrake entry reached about 45° with steering applied before the pull. Initiating the steering and handbrake simultaneously gives a smaller angle. These figures describe specific test inputs. Different entries and surfaces give different angles.

A full-throttle launch on the uneven meadow at Vestermarie reached **99 km/h after 10 seconds** and **120 km/h after 14**. The off-road pass reduced the speed-dependent loss on dry grass, rock and beach sand. It left the asphalt and graded gravel coefficients alone. Surface type, gear, load and terrain still matter.

The [handling review](Handling-review.md) records the intermediate Sport tuning and its comparison against earlier iterations. [The overhead rally study](research/Gravel-study.md) explains how the measured angle of the body separates from the path through a real gravel corner. The [drift clip](https://commons.wikimedia.org/wiki/File:Drifting.webm) at 9–11 seconds and the [Oroslavje slalom](https://commons.wikimedia.org/wiki/File:3._ORO_super_slalom_2022_-_Oroslavje_-_Croatia.webm) from 10:15 provided separate checks on countersteering and body response. These clips informed the timing and behaviour. Neither the speed nor the adhesion of a particular real car was fitted to the game.

## Reproduce

Run these commands from the game directory with dependencies installed.

```sh
npm run test:drive
node --import tsx tests/expert-drive.ts --verify
node --import tsx tests/response-judge.ts --verify
node --import tsx --test tests/breakaway.test.ts tests/collection.test.ts tests/playground.test.ts
node --import tsx --test tests/rotation.test.ts tests/fields.test.ts tests/shift-hunt.test.ts tests/sport.test.ts tests/manual.test.ts
node --import tsx tests/judge-handbrake.mjs local src/drive --full --exits
node --import tsx tests/judge-held.mjs local --strict
```

For browser captures, start the dev or preview server as specified in the relevant test. Use an isolated browser profile. `tests/skidpad.mjs` couples real keyboard events to the telemetry shown by the game. `tests/field-browser.mjs` repeats the grass launch on a clean save.
