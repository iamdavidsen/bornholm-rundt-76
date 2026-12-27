# Keyboard handling review

Ten chassis • Sport and Raw • automatic gearbox • 120 Hz physics

Run `node --import tsx tests/expert-drive.ts --verify` from `game` to repeat these tests. Append a body name such as `dune` to isolate one car or add `--json` for telemetry. This is a deterministic assessment of the player physics and shipped terrain. It uses binary key commands, no analog inputs or mid-run resets. It cannot assess camera lag, force feedback or a player's subjective response.

## Choosing a car

- **Sund Vind 6** is the approachable rear-drive starter. A 300 ms handbrake pull gives it a clear slide and holding W+D from rest sustains a donut.
- **Skarv RS** turns sharply when you lift. It pulls itself straight more readily than the starter under power.
- **Varde Kile R4** needs very few corrections on a rough climb and responds well to the handbrake.
- **Islev Vild 8** is quick on smooth tarmac and gives a stronger slide than the starter. Its firm suspension and tail need more care on grass.
- **Klint Sandpil 1600** combines the rally car’s grass turn with the strongest body roll and an eager throttle slide. In Raw, release the steering key early and catch the tail. On asphalt its soft front end makes the turn wider.
- **Brok 4800 V8** stays planted during a sudden reversal and climbs almost as quickly as the rally car. Its mass shows up in stopping distance and the size of its powered turns.
- **Lærke S12** takes the tightest powered town corner. It rewards a short handbrake tap, especially in Raw where a long hold can over-rotate it.
- **Braddock 430 R** gives the biggest sustained power slide. Wheelspin costs time off the line and it needs short bursts of throttle on a rough incline.
- **Nattergal P12** leads in high-speed lateral acceleration and braking. It has the narrowest Raw steering window at First Light. Countersteer before adding power.
- **Bastion 5X** launches exceptionally well on loose surfaces. The rear-biased AWD gives it more sustained slip in a tight powered circle than the other AWD cars.

## Sport on the road

From rest, hold W for 38 seconds on flat asphalt. All ten cars reached fifth in sequence. The town turn starts at 40 km/h with W+D for 0.85 s. The next pair of tests starts at 80 km/h with D held for 1.15 s, first coasting, then with full power. Angles measure change in the **direction of travel** so a spinning car cannot score well just by yawing. The 165 km/h run measures average lateral acceleration after the first 0.4 s of the coasting turn. Stop distances begin at 100 km/h with S held until speed falls below 0.5 m/s.

| Car | 0–100 s | Upshifts, km/h | 38 s, km/h | Town ° | 80 lift / W ° | 165 g | Stop dry / wet, m | Bend / 88 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sund Vind 6 | 5.00 | 62 / 107 / 152 / 192 | 229 | 24.8 | 25.8 / 18.5 | 1.00 | 37.5 / 42.5 | 11 |
| Skarv RS | 5.67 | 57 / 94 / 138 / 176 | 215 | 28.8 | 27.3 / 21.1 | 1.03 | 36.4 / 41.3 | 8 |
| Varde Kile R4 | 5.15 | 54 / 87 / 124 / 159 | 194 | 23.6 | 25.1 / 20.6 | 0.96 | 39.0 / 44.2 | 12 |
| Islev Vild 8 | 4.57 | 69 / 120 / 165 / 210 | 249 | 23.3 | 27.0 / 18.9 | 1.06 | 36.7 / 41.6 | 8 |
| Klint Sandpil 1600 | 5.22 | 46 / 77 / 110 / 142 | 178 | 19.0 | 22.4 / 16.8 | 0.87 | 42.4 / 48.1 | 13 |
| Brok 4800 V8 | 5.33 | 54 / 88 / 126 / 163 | 204 | 18.4 | 20.8 / 16.5 | 0.79 | 43.3 / 49.2 | 12 |
| Lærke S12 | 6.80 | 44 / 79 / 112 / 153 | 183 | 30.3 | 26.3 / 22.0 | 0.98 | 38.9 / 44.2 | 11 |
| Braddock 430 R | 6.23 | 59 / 98 / 148 / 200 | 254 | 23.2 | 23.8 / 15.4 | 0.88 | 39.6 / 45.0 | 21 |
| Nattergal P12 | 4.06 | 76 / 130 / 186 / 239 | 291 | 25.6 | 32.9 / 20.7 | 1.39 | 32.8 / 36.8 | 10 |
| Bastion 5X | 4.66 | 57 / 96 / 139 / 181 | 229 | 23.4 | 25.4 / 20.2 | 0.95 | 37.7 / 42.8 | 9 |

**First Light** tests the actual left bend from metre 144 to 230, entering 1.1 m outside the centreline at 76 km/h. Each run coasts, holds A once, then reapplies W after another 250 ms. Start A at 125–1,000 ms and hold it for 750–2,000 ms in 125 ms increments. A pass requires the projected physics body to stay between the road edges, reach the exit and stay under 45° sideslip. Counts measure tolerance to these particular timings. They are not human pass rates. No traffic or collision obstacles are loaded.

## Off the road

Grass, sand and gravel show speed in km/h after nine seconds of W on a flat surface. The turn and roll are measured at 80 km/h on grass while coasting with D for 1.15 s. Meadow times use all four wheel contacts over 300 m of game terrain, rising from 41.245 to 62.925 m between (1300, 3450) and (1300, 3150). The Sport run corrects heading and lifts during large slips every 125 ms. Raw runs also lift above 4 m/s excess tread speed. Try key intervals of 75, 100, 125 and 150 ms. The table gives the best Raw time and the number of intervals that complete the climb within 30 seconds. Different control strategies test whether each car can be steered up the hill in each mode.

| Car | Grass | Sand | Gravel | 80 lift ° | Roll ° | Meadow s | Raw best s | Raw passes / 4 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sund Vind 6 | 100 | 76 | 114 | 14.6 | 2.8 | 17.49 | 19.61 | 4 |
| Skarv RS | 99 | 79 | 112 | 15.7 | 2.4 | 16.60 | 17.72 | 4 |
| Varde Kile R4 | 121 | 113 | 126 | 16.0 | 4.3 | 13.29 | 13.32 | 4 |
| Islev Vild 8 | 104 | 76 | 116 | 14.2 | 1.7 | 17.02 | 18.73 | 4 |
| Klint Sandpil 1600 | 123 | 113 | 127 | 16.0 | 5.2 | 13.71 | 13.88 | 4 |
| Brok 4800 V8 | 123 | 115 | 126 | 14.2 | 5.1 | 13.28 | 13.39 | 4 |
| Lærke S12 | 97 | 81 | 106 | 16.0 | 2.8 | 16.86 | 17.45 | 4 |
| Braddock 430 R | 86 | 61 | 96 | 14.0 | 3.4 | 21.29 | 23.33 | 1 |
| Nattergal P12 | 104 | 75 | 114 | 15.6 | 1.1 | 17.16 | 18.24 | 4 |
| Bastion 5X | 131 | 115 | 136 | 15.4 | 3.4 | 13.33 | 14.11 | 4 |

## Slide and recovery

At 105 km/h coast with D for 450 ms, switch to A for 440 ms, release, then resume W at 1.4 s. The Raw catch allows corrective taps and delays W when the car is unsettled. Both dodge figures report peak absolute sideslip. The Sport handbrake test starts at 70 km/h, presses D for 650 ms, taps A for 160 ms, then reapplies W at 930 ms. Compare peak sideslip during the first 850 ms with and without Space from 250 to 550 ms. W+D is mean absolute slip from seconds two through eight of a separate standing-start circle in Sport.

| Car | Sport dodge ° | Raw dodge / catch ° | No Space / 300 ms ° | W+D slip ° | Raw catch exit, km/h | Raw residual ° | Raw bend / 88 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sund Vind 6 | 5.2 | 6.6 / 6.6 | 7.4 / 27.3 | 38.3 | 70 | 0.0 | 8 |
| Skarv RS | 5.0 | 6.5 / 6.5 | 6.1 / 28.4 | 2.2 | 76 | 0.0 | 8 |
| Varde Kile R4 | 5.2 | 6.9 / 6.6 | 6.4 / 28.9 | 3.9 | 76 | 0.0 | 10 |
| Islev Vild 8 | 5.1 | 6.3 / 6.3 | 6.6 / 31.7 | 40.2 | 78 | 0.1 | 7 |
| Klint Sandpil 1600 | 5.8 | 49.8 / 7.2 | 8.2 / 31.4 | 42.5 | 66 | 0.1 | 9 |
| Brok 4800 V8 | 4.0 | 4.6 / 4.6 | 4.7 / 14.3 | 4.9 | 80 | 0.0 | 6 |
| Lærke S12 | 6.1 | 21.7 / 8.4 | 8.5 / 32.6 | 2.2 | 67 | 0.0 | 13 |
| Braddock 430 R | 5.0 | 6.3 / 6.3 | 7.0 / 19.3 | 47.1 | 69 | 2.6 | 13 |
| Nattergal P12 | 4.7 | 76.8 / 6.5 | 5.7 / 36.3 | 44.2 | 81 | 3.8 | 3 |
| Bastion 5X | 5.0 | 6.4 / 6.4 | 6.4 / 22.0 | 10.8 | 81 | 0.0 | 9 |

For the Raw handbrake recovery, begin correcting at Space release in 100 ms increments and withhold W until sideslip and yaw rate settle. Exit speed is measured at 3.4 s and residual slip is the maximum over the last half-second. Raw bend counts use the same First Light entry grid plus 125 ms exit corrections. The small number of good timings on the P12 makes it a demanding keyboard choice even with corrections.

**Balance watch.** The Bastion leads on flat grass but the Brok and Kile match it on the rough climb. The Sandpil and Brok have distinct strengths despite similar climb times. Their direction changes and response to the handbrake are much further apart. The Braddock’s Raw climb is particularly sensitive to throttle timing. Sport offers a more forgiving introduction on uneven ground.
