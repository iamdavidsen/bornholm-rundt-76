# Bornholm Rundt ’76 · interactive sound

The Web Audio mix has stereo output. With sound enabled, the three driving banks in `public/sound` normally download 10.64 MB. The lossless FLAC banks hold game edits of original OpenAI Sound performances from the film. A stereo Opus bank contains the rain and breakaway impacts made for the game. A further 279 KB of mono Opus clips in `venues.ogg` covers harbours, church towers and race gates. These edits also come from the film session. The optional aircraft mix has a separate bank in `public/audio/flight`. `public/radio` contains four stereo Opus tracks. They are never decoded into the driving banks.

| Bank | Channels and source rate | PCM frames | FLAC bytes | WAV fallback bytes |
|---|---|---:|---:|---:|
| `paddock` | Mono, 32 kHz | 6,196,272 | 7,986,973 | 12,392,588 |
| `island` | Stereo, 24 kHz | 676,656 | 1,961,482 | 2,706,668 |

Both formats contain the same 16-bit samples, including the guard samples around each loop. The clip table works with either format. Web Audio tries FLAC first. If a file is missing, fails to decode, has the wrong channel count or ends before the last clip, the game requests the WAV for that bank alone. A normal start saves 5,150,801 bytes. Both copies ship in the offline package.

## Wiring

Create one `GameAudio` per game. Apply the saved volume and mute settings before `preload()`. A muted or zero-volume launch skips the driving banks until sound is enabled. Call `resume()` synchronously from a user gesture such as a button press, before awaiting any other work. Repeating that call is safe if a device suspends playback. Audio can fail or remain locked without blocking the driving loop.

```ts
import { GameAudio } from './audio'

const sound = new GameAudio()
sound.setVolume(.84)
sound.setMuted(false)
void sound.preload()
sound.setRoadside(stage.roadside.survey)

function onUserGesture() {
  void sound.resume()
}

function updateSound() {
  sound.setPaused(paused)
  for (const event of session.signals.splice(0)) sound.cue(event)
  sound.update(session.player.car, session.cars, {
    race: session,
    heading: cameraHeading,
    view: 'Chase',
    wet: 0, rain: 0, wind: .22, night: 0,
    coast: .6,
    town: .1
  })
}
```

Update once per rendered frame. Pass the other audible drivers, including roaming traffic. The heading is clockwise from north in radians. Supported view names are Chase, Low chase, Bonnet and Cockpit. They are case-insensitive. Wetness, coastal exposure and town density each accept booleans or numbers between 0 and 1. Omitting heading uses the car’s own bearing. The roadside survey is optional.

The race cues are `count`, `go`, `gate`, `return` and `finish`. The menu cues are `click`, `back`, `confirm`, `photo`, `rewind` and `error`. Call `cue('rewind')` once when the retake panel opens. The reel and transport clicks play through the interface bus even during pause. Muting or turning the master volume to zero releases the active driving voices and silences the interface. Call `dispose()` on permanent teardown.

For instant replay, call `replay(player, rivals, mic, rate, cut)` in place of `update`. The microphone carries world position, heading and velocity in metres per race second. Set `tripodHeading` to the fixed viewing direction across the road for a panning tripod shot. Set `cockpit` for the driver's perspective. Use `true` as the sixth argument when the camera is aboard a flight, so the flight volume stays independent of the distance from the racing car. Mark a discontinuity with `cut`, and call `setPaused(true)` when the clock stops. Follow either driving or replay with `flight(air, listener, heading, cockpit)`. Pass a null airspace to clear the previous shot's aircraft.

## Signal path

- Six idle-to-redline recordings per car crossfade by frequency ratio. The player has two more overrun recordings. Each bed spans an integer number of two-revolution cycles. The script aligns seams at 32, 44.1 and 48 kHz. Silent bands continue to follow crank phase without a playback node. RPM, throttle, heat and quick pedal movements shape intake resonance and exhaust crackle.
- Gear whine follows the driven hubs. A downshift opens the intake in proportion to the revs required by the new ratio. The selected gear, chassis mass and clutch window shape the lever clack and the short metal rasp at engagement.
- The closest five opponents carry their own moving motor, tyre and pressure sounds. Their bearings follow the camera. A small retention margin keeps cars near the cutoff from swapping every frame. Crowded grids ease down together while an approaching car keeps its full pass. Replay uses the position each car occupied when the arriving sound left it.
- The front and rear tyre pairs respond independently. Soft scrub follows tread shear before breakaway. A spinning driven wheel and a locked handbrake bend the squeal in opposite directions. A gravel shoulder, wet strip or unloaded tyre affects only the wheels in contact. Impacts, rebound and landing use the peaks reported by the vehicle.
- Roadside pressure pulses follow the positions of actual signs and posts. Shelter in another car's slipstream softens the moving air. Pulling out produces brief buffeting while tyre and engine levels stay steady.
- The optional venue bank loads near a town or at a race with rivals. The ferry, rigging and church bells have fixed world positions and travel time. Bells fall quiet at night. Start flags, camera winding and lap-line shutters are keyed to the session, so pausing or rewinding cannot re-trigger the same start.
- Three asynchronous rain beds give the outside wash, hollow roof and close windscreen impacts different distances. Entering the cockpit filters the outdoor wash and brings out the roof. Forward motion and other cars’ wakes increase the amount of water intercepted by the front glass. Drop pitch stays fixed. Rolling tyres continue to displace water after the rain stops. Browsers without Opus use a subdued PCM spray bed.
- Recovery flashing affects visual poses only. A rival stays in the audible list until the sound selector fades the car out. Impact and scrape locations follow the contact point relative to the camera, including rear view.
- The master has input headroom, linked compression and a soft ceiling. Driving foregrounds the motors and grip cues.

## Radio

The radio is off by default. It streams up to two tracks at once through the same master. Use `sound.radio.configure(id, volume, running, driving)` when the selected track, volume, focus or game mode changes. Track zero turns it off. A manual change uses a short crossfade. At the end of a song the next stream opens about seven seconds before the end and overlaps for up to two seconds at equal power. Braking, shifting and tyre slip briefly lower the music.

Sprint ’76 draws on the Bornholm instrumental score. Signal Fire uses the front pair of the Third Light score. Vortex uses the Inversion score. Still Air combines music from Third Light and Inversion. These game edits total 6 minutes 28 seconds before overlaps, at −16 LUFS integrated per track. The four files occupy 6.48 MB in total. They can be regenerated with `.venv-bornholm/bin/python -B game/tools/sound/radio.py` from the project root using the original private music session. See the script for the edits, duration, codec and measured peaks.

## Checks

Run these checks from `game/`. Each browser script in this group starts its own temporary loopback server and uses muted, headless Chromium. The paddock test also checks the requests on a normal launch and exercises both a missing FLAC and an unreadable FLAC.

```sh
npm run check
node --import tsx --test tests/{sound,showers,paddock-audio,replay-audio,flight-audio}.test.ts
node tests/paddock-audio.mjs --course --handling
node tests/replay-audio.mjs
node tests/flight-audio.mjs
node tests/speed-audio.mjs
```

Add `--listen` to the paddock bench to save uncompressed stereo files to a printed temporary directory. The optional course and handling passes use the race simulation and actual wheel forces. They require no graphics device.

Additional mix checks use an existing Vite server on port 5173.

```sh
node tests/radio.mjs
node tests/sound.mjs
node tests/sound.mjs gt-rain gt-shower gt-rain-44100-120 gt-rain-32000-30
node tests/sound.mjs gt-drive-44100-30 gt-grip gt-harbour rally-vang wedge-rundt
node tests/sound.mjs dune-timber pickup-boulder sprint-drive muscle-drive arrow-drive estate-drive
```

The browser checks use headless, muted Chromium. They exercise user activation, pause, volume, mute and disposal, then mix stereo samples in an offline context. The three route tests drive the current Session on actual terrain with an in-memory career. They exercise all camera views, the survey of roadside positions, the race grid, the start and gate signals. Add `--keep` to save listening renders under `tools/sound/monitor`.

## Rebuilding the banks

The finished game includes the runtime banks. From `game/`, run `python3 tools/sound/lossless.py --check` with FFmpeg on the path to decode both FLACs and compare every sample with the public WAVs. Omit `--check` to regenerate the FLACs from those WAVs. This step uses only Python's standard library and FFmpeg. It preserves the exact dither and quantization already in the game.

Recutting the game edits requires the private film session. From the project root, `.venv-bornholm/bin/python -B game/tools/sound/build.py` updates the WAVs, their FLAC copies and the matching clip table in `game/src/audio/bank.ts`. The rain editor `game/tools/sound/showers.py` uses the private rain takes, SciPy, SoundFile and FFmpeg with libopus to export `rain.ogg` and `game/src/audio/showers.ts`. Run `.venv-bornholm/bin/python -B game/tools/sound/venues.py` to rebuild `venues.ogg` and `game/src/audio/venueBank.ts` with the same dependencies. Rebuilding audio is optional.
