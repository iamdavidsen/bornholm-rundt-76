# Bornholm Rundt ’76 · interactive sound

The game uses Web Audio with a stereo output. The three local banks in `public/sound` use about 15.8 MB. The two PCM banks hold the motors and mechanical, environmental and impact sounds. These are game edits of original performances made with OpenAI Sound for the film, alongside synthesized resonance, drivetrain whine and timing cues. A separate stereo Opus bank contains the rain recordings and breakaway impacts made for the game. Each of the ten engines has its own pitch bands and load response.

## Wiring

Create one `GameAudio` per game. Calling `preload()` fetches all three local files during loading. Call `resume()` synchronously from a user gesture such as a button press, before awaiting any other work. Repeating that call is safe if a device suspends playback. Audio can fail or remain locked without blocking the driving loop.

```ts
import { GameAudio } from './audio'

const sound = new GameAudio()
void sound.preload()
sound.setVolume(.84)
sound.setMuted(false)
sound.setRoadside(stage.roadside.survey)

function onUserGesture() {
  void sound.resume()
}

function updateSound() {
  sound.setPaused(paused)
  for (const event of session.signals.splice(0)) sound.cue(event)
  sound.update(session.player.car, session.cars, {
    heading: cameraHeading,
    view: 'Chase',
    wet: 0, rain: 0, wind: .22, night: 0,
    coast: .6,
    town: .1
  })
}
```

Update once per rendered frame. Pass the other audible drivers, including roaming traffic. The heading is clockwise from north in radians. Supported view names are Chase, Low chase, Bonnet and Cockpit. They are case-insensitive. Wetness, coastal exposure and town density each accept booleans or numbers between 0 and 1. Omitting heading uses the car’s own bearing. The roadside survey is optional.

The race cues are `count`, `go`, `gate`, `return` and `finish`. The menu cues are `click`, `back`, `confirm`, `photo` and `error`. Pause stops the driving voices and keeps the UI available. Muting or turning the master volume to zero also releases the active driving voices. Call `dispose()` on permanent teardown.

## Signal path

- Six idle-to-redline recordings per car crossfade by frequency ratio. The player has two more overrun recordings. Each bed spans an integer number of two-revolution cycles. The script aligns seams at 32, 44.1 and 48 kHz. Actual RPM controls pitch and throttle changes induction colour. Shifts use the physics clutch window with a short intake blip on the downshift.
- The closest five opponents carry their own moving motor, tyre and pressure sounds. Their bearings follow the camera, with propagation pitch from relative radial velocity. A small retention margin keeps cars near the cutoff from swapping back and forth every frame.
- Each wheel contributes to contact, gravel, rubber noise and stereo position. The tyre beds drop away during a jump. Impacts, rebound and landing use the peaks reported by the vehicle. Air rushes use the surveyed signs and posts at the expected instant of closest approach.
- Three asynchronous rain beds give the outside wash, hollow roof and close windscreen impacts different distances. Entering the cockpit filters the outdoor wash and brings out the roof. Forward motion and other cars’ wakes increase the amount of water intercepted by the front glass. Drop pitch stays fixed. Rolling tyres continue to displace water after the rain stops. Browsers without Opus use a subdued PCM spray bed.
- The master has input headroom, linked compression and a soft ceiling. Driving foregrounds the motors and grip cues. There is no music stem running during play.

## Checks

From `game/`, with the existing Vite server running on port 5173 for browser tests, run the following.

```sh
npm run check
node --import tsx tests/sound.test.ts
node tests/sound.mjs
node tests/sound.mjs gt-rain gt-shower gt-rain-44100-120 gt-rain-32000-30
node tests/sound.mjs gt-drive-44100-30 gt-grip gt-harbour rally-vang wedge-rundt
node tests/sound.mjs dune-timber pickup-boulder sprint-drive muscle-drive arrow-drive estate-drive
```

The browser checks use headless, muted Chromium. They exercise user activation, pause, volume, mute and disposal, then mix stereo samples in an offline context. The three route tests drive the current Session on actual terrain with an in-memory career. They exercise all camera views, the survey of roadside positions, the race grid, the start and gate signals. Add `--keep` to save listening renders under `tools/sound/monitor`.

The authoring process needs the private film session. The finished game already includes the runtime banks. To recut them from the project root, run `.venv-bornholm/bin/python -B game/tools/sound/build.py`. This updates the two WAV files and their matching clip table in `game/src/audio/bank.ts`. The rain editor `game/tools/sound/showers.py` uses the private rain takes, SciPy, SoundFile and FFmpeg with libopus to export `rain.ogg` and `game/src/audio/showers.ts`. Rebuilding audio is optional.
