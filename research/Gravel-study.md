# A gravel hairpin from overhead

The blue car rotates well before its path catches up. **The body leads the direction of travel by about 35° near 35.2 seconds.** That lead exceeds about 30° for just under a second, then falls below 10° around 36.9 seconds. The car is still turning left as the driver recovers the slide.

## What to compare in the game

- **Entry, 31.6–33.6 s.** The car initially points slightly outside the turn. Its nose swings left through the direction of travel around 32.1 s. By 33.6 s the body has reached 32° while the path has turned only 12°.
- **Rotation, 33.6–35.2 s.** Leftward yaw averages about 49° per video second from 34.4 to 35.0 s. The largest slide follows this burst. The body crosses 90° around 35.1 s, the travel direction around 35.9 s. That delay of about 0.8 s describes this corner only.
- **Recovery, 35.2–37.2 s.** The lead shrinks to roughly 22° at 36.0 s. Between about 36.6 and 37.2 s the body rotates back roughly 7° while the travel direction continues left another 7°. This change in yaw direction is visible even without knowing the steering input.
- **Partial exit, 37.2–38.2 s.** The body rotates left again, now within a few degrees of the path. The overhead shot cuts before the road straightens. Full exit time and final alignment remain unknown.

For comparison, align repeat runs by the point where the travel direction has turned 90° from the approach. Look for an early build, a short maximum, and a recovery that can include an opposite yaw pulse while the car still follows the corner. Use this as a test of a hard slide on loose ground. One edited shot cannot establish a universal slip limit, steering response or tyre coefficients.

## Projected angles

Screen left is 0° and screen down is +90°. Positive yaw turns left. Lead is body heading minus travel direction, a proxy for sideslip at the visible car center. For this forward left turn, compare lead with `Car.slip × 180/π` and yaw with `−Car.yawRate × 180/π` in the game's right-positive coordinate system. The painted center and simulated center of mass need not coincide.

| Video time (s) | Body (°) | Travel (°) | Lead (°) | Yaw (°/video s) |
|---:|---:|---:|---:|---:|
| 31.6 | −11 | 1 | −12 | 5 |
| 32.0 | −3 | −2 | −2 | 20 |
| 32.4 | 4 | −1 | 5 | 15 |
| 32.8 | 9 | 0 | 10 | 20 |
| 33.2 | 20 | 4 | 16 | 30 |
| 33.6 | 32 | 12 | 20 | 25 |
| 34.0 | 44 | 22 | 22 | 30 |
| 34.4 | 59 | 34 | 25 | 45 |
| 34.8 | 79 | 47 | 32 | 50 |
| 35.2 | 96 | 61 | 35 | 35 |
| 35.6 | 108 | 77 | 30 | 20 |
| 36.0 | 115 | 93 | 22 | 20 |
| 36.4 | 123 | 101 | 22 | 10 |
| 36.8 | 121 | 109 | 11 | −10 |
| 37.2 | 117 | 112 | 4 | 0 |
| 37.6 | 122 | 119 | 3 | 25 |
| 38.0 | 134 | 130 | 5 | 15 |
| 38.2 | 135 | 133 | 2 | 10 |

Angles are rounded independently. Yaw is rounded to the nearest 5°/s. A few degrees of difference have little diagnostic value.

## Source and reproducibility

Flykit production, [Aerial drone chase of rally cars](https://commons.wikimedia.org/wiki/File:Aerial_drone_chase_of_rally_cars.webm), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The measurements above come from the original 854 × 480, 50 fps WebM. No video or extracted frames are included here. File SHA-256 is `5416315300d4e31390e669200f538dac1d174c3020f581c67ed4f2ebe52e5060`.

Run from the project root with Python, OpenCV, NumPy and SciPy. Omit `--csv` for one sample every 0.2 s. The full CSV retains extra digits for plotting and resampling.

```sh
.venv-bornholm/bin/python game/tools/study/gravel.py /tmp/bh-study-rally.webm --csv > /tmp/gravel-curve.csv
```

1. The shot spans zero-based frames 1563–1923 inclusive (31.26–38.46 s). Frame differences confirm both cuts. Centered 25-frame quadratic fits leave usable samples from 31.50 to 38.22 s. No derivative crosses a cut.
2. Lucas–Kanade tracking follows fixed field, verge and ground features directly from the first overhead frame. The mask excludes the car path and main dust plume. Each frame has a separately fitted RANSAC translation, rotation and uniform scale with 329–500 inliers. The median registration residual is 0.24 pixels. A full affine fit changes estimated course by at most 0.6° over the common interior window.
3. Position comes from the center of blue paint weighted by color contrast. The local derivative of stabilized position gives travel direction. Switching to an unweighted mask changes that direction by at most 0.9°. The nose points left at the start. The median of three oriented outline fits and a separate gradient-direction fit gives the body axis. The major axis of paint resolves direction ambiguity.
4. With 17, 25 and 37 frame windows and alternate outline and edge fits, peak lead spans **34–38°** at **34.9–35.3 s**, and the peak yaw estimate spans **49–60°/video s**. The wider 34.4–35.0 s average is more useful than the single largest sample. Using only the paint's principal axis gives a higher peak lead of 41°. Different visible portions of roof, hood and side glass affect orientation. These checks indicate sensitivity, not a statistical confidence interval.

The car is only about 31 pixels long. Perspective, slope, body roll, dust and compression remain in the measurement. The footage supplies neither surveyed ground distances nor a verified recording-to-playback time ratio. No road speed, acceleration, friction, wheel slip, or driver control inputs are inferred.
