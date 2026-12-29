# Bornholm air show

The game ships a 1.68 MB PCM bank containing 21 mono effects. Only Flypast and Invasion request it. Loading is asynchronous and independent of the driving mix. The source recordings were made with OpenAI Sound for the original Bornholm films *Third Light* and *Inversion*. The game edits use isolated effects, synthesized pressure transients and oscillator layers. No dialogue, score or final film mix is included.

## Playback

Call `GameAudio.flight(air, listener, cameraHeading, cockpit)` once immediately after `GameAudio.update`, including when the show is off. The listener is a snapshot of the car's axle midpoint and world velocity. Heading is clockwise from north in radians. A change to mode 0 releases all aircraft, rocket and report sounds. Mute, pause and zero volume also release them and discard unheard reports.

The game renders stereo Web Audio. Each airframe has a circular motion history. The mixer uses the position and velocity at the time sound left the airframe, accounting for the driver's movement and a sound speed of 343 m/s. A listener driving toward a launch hears it sooner. Intake and burner levels follow the angle to the jet. Needles, Talons and Anvils have distinct engine beds. Terrain screens distant guns. The cockpit attenuates and low-pass filters exterior sounds. Reports and moving sources share the game's world bus and master limiter.

At most five moving sources are followed at once, with a retention margin and short release fades. An incoming guided missile can take one of those places. A separate cap of 16 simultaneous reports keeps burst fire under control.

For offline gameplay capture, use the same Stage as the driving mix.

```ts
const mix = new FlightMix(stage, await loadFlight(ctx))
mix.frame(audioTime, air, car, cameraHeading, cockpit)
```

## Verification

Run the following from the game directory. The offline proof starts its own loopback server and a muted Playwright browser. Appending `--keep` writes local WAV proofs to the ignored `.work` directory.

```sh
node --import tsx tests/flight-audio.test.ts
node tests/flight-audio.mjs
```

The timing check fires a single report 171.5 m away. The flyover check measures a left-to-right pass, including the switch to quiet skies, at 32, 44.1 and 48 kHz. Further checks cover parked patrols, takeoff, the full-throttle mix, cockpit attenuation, mute and pause.

## Production

The shipped bank and cue table are sufficient for both local builds and GitHub Pages. To recreate them in the original film workspace, install NumPy, scipy and soundfile and run `python3 tools/sound/flight/bake.py` from the game directory. The film sources stay outside the game repository. The baker uses a 24 kHz mono bank with 50 ms guard samples on each side of every slice, including circular guards for loops.
