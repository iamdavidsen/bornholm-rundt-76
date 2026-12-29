# Keyboard handling review

Ten chassis • Sport and Raw • automatic gearbox • 120 Hz physics

**Direct responds sooner to a steering key.** With W held at 100 km/h, pressing D in the starter Sund Vind 6 now changes its path by 1° after 200 ms, down from 242 ms. That saves 1.2 m of road at turn-in. At 200 km/h the same response takes 292 ms, down from 342 ms. The car still travels 16.3 m before changing course by 1°, almost three times the 5.6 m it needs at 100 km/h.

**Driving cue.** At 100 km/h try a brief D tap for small adjustments. A 100 ms tap turns the starter 1.46°, up from 0.91°. If it runs wide, release W as you turn in. One second of D changes course by 16.8° coasting versus 14.1° under power. At 200 km/h choose your line earlier.

Run `node --import tsx tests/response-judge.ts --verify` and `node --import tsx tests/expert-drive.ts --verify` from `game`. Append a body name such as `dune` to isolate one car or add `--json` for telemetry. The first file includes commands to replay the original revision. The results describe digital inputs in the player physics and shipped terrain. They exclude traffic, collision obstacles, screen latency, audio, camera effects and subjective speed perception.

## Sport response under power

In the tables, arrows compare **`e0077c7` → Direct** under matching inputs. Accelerate from rest with W until the speed marker and keep W down. Hold D for one second to measure lateral force, change of course and sideways travel. For the tap, hold D for 100 ms and measure the final course change at 1.5 s. For opposite force, press D for 400 ms then A for a second. Measure from the switch to the start of 150 ms of continuous leftward acceleration above 0.1 g. For final error, use a separate run with equal 400 ms key presses and measure departure from the original course after three seconds.

| km/h | Cars | 0.30 g, ms | 1° of travel, ms | Sideways in 0.5 s, m | 100 ms tap ° | Opposite force, ms | Worst final error ° |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 60 | 10 | 125 → 108 | 163 → 150 | 0.44 → 0.48 | 2.23 → 2.30 | 405 → 330 | 30.5 → 5.7 |
| 100 | 10 | 163 → 117 | 238 → 200 | 0.39 → 0.49 | 0.88 → 1.34 | 425 → 317 | 13.9 → 1.5 |
| 150 | 10 | 188 → 129 | 304 → 254 | 0.35 → 0.47 | 0.48 → 0.85 | 454 → 329 | 4.5 → 1.8 |
| 200 | 7 | 192 → 133 | 342 → 292 | 0.35 → 0.47 | 0.44 → 0.75 | 483 → 350 | 3.0 → 1.0 |

All columns after the car count show medians except the last, which shows the largest absolute departure. The Kile, Sandpil and Lærke did not reach 200 km/h on the level road.

### Individual cars at 100 km/h

Peak slip is the angle between the body and its actual direction of travel during the equal-duration steering reversal. The wet comparison starts from rest on saturated asphalt.

| Car | 0.30 g, ms | Sideways in 0.5 s, m | 100 ms tap ° | Opposite force, ms | Peak dry slip ° | Peak wet slip ° |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sund Vind 6 | 167 → 117 | 0.39 → 0.49 | 0.91 → 1.46 | 433 → 317 | 4.2 → 4.3 | 4.9 → 4.8 |
| Skarv RS | 150 → 100 | 0.40 → 0.51 | 0.59 → 1.00 | 325 → 233 | 3.2 → 3.7 | 2.9 → 3.5 |
| Varde Kile R4 | 158 → 108 | 0.40 → 0.50 | 0.72 → 1.18 | 367 → 275 | 3.7 → 4.0 | 3.7 → 4.0 |
| Islev Vild 8 | 175 → 142 | 0.40 → 0.47 | 0.98 → 1.27 | 475 → 317 | 4.9 → 4.5 | 6.2 → 5.3 |
| Klint Sandpil 1600 | 208 → 175 | 0.33 → 0.41 | 1.06 → 1.63 | 425 → 325 | 4.1 → 4.0 | 4.1 → 4.2 |
| Brok 4800 V8 | 200 → 133 | 0.29 → 0.38 | 0.50 → 0.82 | 425 → 317 | 2.7 → 3.1 | 2.7 → 2.9 |
| Lærke S12 | 125 → 83 | 0.46 → 0.56 | 0.85 → 1.42 | 308 → 242 | 3.9 → 4.4 | 3.6 → 4.3 |
| Braddock 430 R | 167 → 125 | 0.34 → 0.41 | 1.52 → 2.09 | 667 → 408 | 6.7 → 5.6 | 9.6 → 8.7 |
| Nattergal P12 | 150 → 117 | 0.50 → 0.57 | 1.60 → 1.57 | 542 → 333 | 6.5 → 5.7 | 10.2 → 9.9 |
| Bastion 5X | 158 → 108 | 0.39 → 0.49 | 0.77 → 1.25 | 408 → 308 | 4.0 → 4.3 | 4.2 → 4.4 |

The original rack built steering angle slowly near centre. On reversal, the wheels then had to steer through the angle at which the contact patches were already sliding. Direct gets the tyres working earlier. At 100 km/h the worst dry slip fell from 6.7° to 5.7°. On wet asphalt it fell from 10.2° to 9.9°.

### Low-speed changes of direction

In rear-drive cars, Sport helps the steering settle after a tap under power when the rear tyres are spinning. This extra help fades as the key press lengthens from 150 to 200 ms. The [steering tests](../tests/neutral-steering.test.ts) compare 75, 100 and 150 ms corrections with a 900 ms power slide on dry asphalt, wet asphalt, gravel and grass.

At 60 km/h hold W and switch from D to A after 400 ms or 500 ms, giving each key the same duration. Sport briefly eases power on rear-drive cars as you reverse steering. With 500 ms on each key, the starter finishes 5.9° right of its original course, down from 7.7°. All ten cars finish within 6° in both dry tests.

The Braddock can still slide under power even if its direction of travel looks right. At 60 km/h on wet asphalt, after 400 ms each way, it has up to 9.3° of slip in the last half-second. Release W for 750 ms as you release A and the residual falls to 0.9°. The same lift in the P12 takes it from 5.5° to below 0.1°.

### Timing a real corner

Start one metre from the centreline toward the outside of the bend at the listed speed, hold W for 400 ms and delay steering by 0 to 1,000 ms in 100 ms increments. Hold the turn key past the apex, either keeping W down or lifting at turn-in. The test sections cover metres 530–571, 1,544–1,608 and 4,771–4,860 respectively. A pass requires keeping the projected body between the edges, reaching the end with no more than 15° of course error and keeping peak slip at or below 30°. Each cell counts runs out of 110. A wide run crosses the outside edge first.

| Course | km/h | With W | Lift | W wide | Lift wide |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rutsker Hill Sprint | 60 | 28 → 29 | 18 → 16 | 80 → 79 | 58 → 57 |
| King’s Summit | 100 | 28 → 35 | 34 → 37 | 82 → 75 | 69 → 64 |
| Round Church Run | 150 | 46 → 51 | 52 → 54 | 64 → 58 | 56 → 53 |

Under power all three sample bends have more usable timings. On the slow Rutsker right, lifting and using the old early press can now turn too far. On King’s Summit, the Braddock’s narrow full-throttle window improves from 1 to 2 successful timings out of eleven. In the starter on that bend, the latest successful turn-in under power shifts from 200 to 300 ms after the initial approach.

### Raw steering and handbrake

At 105 km/h coast with D then A for 450 ms each, release the steering keys and resume W after 500 ms. Worst peak sideslip across all ten cars fell from 71.3° to 8.5°. With 500 ms on each key the P12’s peak falls from 86.1° to 6.8°. The largest peak in that longer test is now 9.7° in the S12. Raw reserves the extra steering angle for an established slide.

At 80 km/h coast with D for 250 ms, then keep D down with Space for 300, 600 or 1,000 ms. Body rotation increased progressively on all ten cars. With Space held for a full second the cars turned 62–111° by release, with both rear wheels locked for 842–942 ms. Here a lock means both rear tread speeds fell below 0.75 m/s. This long pull can spin the car completely around. The brief slide and recovery test below is a better starting point for cornering.

## Choosing a car

- **Sund Vind 6** is the approachable rear-drive starter. A 300 ms handbrake pull gives it a clear slide and holding W+D from rest sustains a donut.
- **Skarv RS** turns sharply when you lift. It pulls itself straight more readily than the starter under power.
- **Varde Kile R4** needs very few corrections on a rough climb and responds well to the handbrake.
- **Islev Vild 8** is quick on smooth tarmac and gives a stronger slide than the starter. Its firm suspension and tail need more care on grass.
- **Klint Sandpil 1600** combines the rally car’s grass turn with the strongest body roll and an eager throttle slide. In Raw, release the steering key early and catch the tail. On asphalt its soft front end makes the turn wider.
- **Brok 4800 V8** stays planted during a sudden reversal and climbs alongside the rally car. Its mass shows up in stopping distance and the size of its powered turns.
- **Lærke S12** takes the tightest powered town corner. It rewards a short handbrake tap, especially in Raw where a long hold can over-rotate it.
- **Braddock 430 R** gives the biggest sustained power slide. Wheelspin costs time off the line and it needs short bursts of throttle on a rough incline.
- **Nattergal P12** leads in high-speed lateral acceleration and braking. It ties the Brok for the narrowest Raw steering window at First Light. Countersteer before adding power.
- **Bastion 5X** launches exceptionally well on loose surfaces. The rear-biased AWD gives it more sustained slip in a tight powered circle than the other AWD cars.

## Sport on the road

From rest, hold W for 38 seconds on flat asphalt. All ten cars reached fifth in sequence. The town turn starts at 40 km/h with W+D for 0.85 s. The next pair of tests starts at 80 km/h with D held for 1.15 s, first coasting, then with full power. Angles measure change in the **direction of travel** so a spinning car cannot score well just by yawing. The 165 km/h run measures average lateral acceleration after the first 0.4 s of the coasting turn. Stop distances begin at 100 km/h with S held until speed falls below 0.5 m/s.

| Car | 0–100 s | Upshifts, km/h | 38 s, km/h | Town ° | 80 lift / W ° | 165 g | Stop dry / wet, m | Bend / 88 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sund Vind 6 | 5.00 | 62 / 107 / 152 / 192 | 229 | 25.6 | 26.5 / 19.9 | 1.02 | 37.5 / 42.5 | 11 |
| Skarv RS | 5.67 | 57 / 94 / 138 / 176 | 215 | 29.8 | 28.2 / 22.1 | 1.04 | 36.4 / 41.3 | 12 |
| Varde Kile R4 | 5.15 | 54 / 87 / 124 / 159 | 194 | 24.6 | 25.9 / 21.9 | 0.97 | 39.0 / 44.2 | 15 |
| Islev Vild 8 | 4.57 | 69 / 120 / 165 / 210 | 249 | 23.5 | 27.2 / 19.8 | 1.07 | 36.7 / 41.6 | 8 |
| Klint Sandpil 1600 | 5.22 | 46 / 77 / 110 / 142 | 178 | 19.7 | 22.9 / 18.1 | 0.87 | 42.4 / 48.1 | 12 |
| Brok 4800 V8 | 5.33 | 54 / 88 / 126 / 163 | 204 | 19.2 | 21.6 / 17.7 | 0.80 | 43.3 / 49.2 | 11 |
| Lærke S12 | 6.80 | 44 / 79 / 112 / 153 | 183 | 31.1 | 26.9 / 23.2 | 0.99 | 38.9 / 44.2 | 11 |
| Braddock 430 R | 6.23 | 59 / 98 / 148 / 200 | 254 | 23.6 | 24.1 / 15.8 | 0.89 | 39.6 / 45.0 | 21 |
| Nattergal P12 | 4.06 | 76 / 130 / 186 / 239 | 291 | 25.8 | 33.1 / 20.9 | 1.41 | 32.8 / 36.8 | 10 |
| Bastion 5X | 4.66 | 57 / 96 / 139 / 181 | 229 | 24.3 | 26.2 / 21.5 | 0.96 | 37.7 / 42.8 | 9 |

**First Light** tests the actual left bend from metre 144 to 230, entering 1.1 m outside the centreline at 76 km/h. Each run coasts, holds A once, then reapplies W after another 250 ms. Start A at 125–1,000 ms and hold it for 750–2,000 ms in 125 ms increments. A pass requires the projected physics body to stay between the road edges, reach the exit and stay under 45° sideslip. Successful Sport runs across all cars rose from 115 to 120 out of 880. These counts measure tolerance to the tested key timings.

## Off the road

Grass, sand and gravel show speed in km/h after nine seconds of W on a flat surface. The turn and roll are measured at 80 km/h on grass while coasting with D for 1.15 s. Meadow times use all four wheel contacts over 300 m of game terrain, rising from 41.245 to 62.925 m between (1300, 3450) and (1300, 3150). The Sport run corrects heading and lifts during large slips every 125 ms. Raw runs also lift above 4 m/s excess tread speed. Try key intervals of 75, 100, 125 and 150 ms. The table gives the best Raw time and the number of intervals that complete the climb within 30 seconds. Different control strategies test whether each car can be steered up the hill in each mode.

| Car | Grass | Sand | Gravel | 80 lift ° | Roll ° | Meadow s | Raw best s | Raw passes / 4 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sund Vind 6 | 100 | 76 | 114 | 14.7 | 2.8 | 17.33 | 19.43 | 4 |
| Skarv RS | 99 | 79 | 112 | 15.9 | 2.4 | 16.64 | 17.57 | 4 |
| Varde Kile R4 | 121 | 113 | 126 | 16.2 | 4.3 | 13.29 | 13.32 | 4 |
| Islev Vild 8 | 104 | 76 | 116 | 14.2 | 1.7 | 16.96 | 18.74 | 4 |
| Klint Sandpil 1600 | 123 | 113 | 127 | 16.2 | 5.2 | 13.71 | 13.88 | 4 |
| Brok 4800 V8 | 123 | 115 | 126 | 14.4 | 5.1 | 13.25 | 13.39 | 4 |
| Lærke S12 | 97 | 81 | 106 | 16.1 | 2.8 | 16.87 | 17.46 | 4 |
| Braddock 430 R | 86 | 61 | 96 | 14.1 | 3.4 | 21.20 | 22.72 | 1 |
| Nattergal P12 | 104 | 75 | 114 | 15.7 | 1.1 | 16.95 | 18.28 | 4 |
| Bastion 5X | 131 | 115 | 136 | 15.6 | 3.4 | 13.33 | 14.11 | 4 |

## Slide and recovery

At 105 km/h coast with D for 450 ms, switch to A for 440 ms, release, then resume W at 1.4 s. The Raw catch allows corrective taps and delays W when the car is unsettled. Both dodge figures report peak absolute sideslip. The Sport handbrake test starts at 70 km/h, presses D for 650 ms, taps A for 160 ms, then reapplies W at 930 ms. Compare peak sideslip during the first 850 ms with and without Space from 250 to 550 ms. W+D is mean absolute slip from seconds two through eight of a separate standing-start circle in Sport.

| Car | Sport dodge ° | Raw dodge / catch ° | No Space / 300 ms ° | W+D slip ° | Raw catch exit, km/h | Raw residual ° | Raw bend / 88 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sund Vind 6 | 5.6 | 6.8 / 6.8 | 8.0 / 28.5 | 38.3 | 76 | 0.0 | 10 |
| Skarv RS | 5.5 | 6.5 / 6.5 | 6.9 / 29.8 | 2.2 | 79 | 0.0 | 8 |
| Varde Kile R4 | 5.6 | 6.7 / 6.7 | 6.9 / 30.2 | 3.8 | 79 | 0.0 | 15 |
| Islev Vild 8 | 5.2 | 6.3 / 6.3 | 6.7 / 31.9 | 40.2 | 80 | 0.0 | 7 |
| Klint Sandpil 1600 | 6.1 | 7.3 / 7.3 | 8.4 / 32.3 | 42.5 | 72 | 0.0 | 10 |
| Brok 4800 V8 | 4.4 | 4.8 / 4.8 | 5.4 / 15.7 | 4.9 | 87 | 0.0 | 3 |
| Lærke S12 | 6.6 | 8.5 / 8.5 | 9.2 / 33.7 | 2.2 | 72 | 0.0 | 12 |
| Braddock 430 R | 5.4 | 6.1 / 6.1 | 7.8 / 19.9 | 47.1 | 72 | 2.8 | 10 |
| Nattergal P12 | 4.9 | 6.0 / 6.0 | 5.9 / 36.5 | 44.2 | 78 | 3.1 | 3 |
| Bastion 5X | 5.5 | 6.4 / 6.4 | 7.3 / 23.4 | 10.6 | 86 | 0.0 | 8 |

For the Raw handbrake recovery, begin correcting at Space release in 100 ms increments and withhold W until sideslip and yaw rate settle. Exit speed is measured at 3.4 s and residual slip is the maximum over the last half-second. Raw bend counts use the same First Light entry grid plus 125 ms exit corrections. Raw stays at 86 passes out of 880 overall. The Kile gains five timings while the Brok and Braddock each lose three. The Brok and P12 have the least margin with three passes apiece.

**Balance watch.** The Bastion leads on flat grass but the Brok and Kile match it on the rough climb. The Sandpil and Brok have distinct strengths despite similar climb times. Their direction changes and response to the handbrake are much further apart. The Braddock’s Raw climb is particularly sensitive to throttle timing. Sport offers a more forgiving introduction on uneven ground.
