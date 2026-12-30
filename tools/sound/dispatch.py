"""Master Island War's separate squad dispatches from original dry Sound takes.

Run dispatch.py SOURCE [--out GAME] with NumPy, SoundFile, SciPy and FFmpeg
with the rubberband filter. SOURCE contains guard.wav, alien.wav and repair.wav
at 48 kHz. Only the lossless bank and its time-coded subtitles ship. The
private session audio is excluded from the game and its source distribution.
"""
import argparse
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy import ndimage, signal
import soundfile as sf

from navigator import BANK, GAME, RATE, bell, db, gain, level


# Each entry has a cue, take, in/out in ms, subtitle and an optional silent
# interval to remove. A second, isolated read supplies three Choir phrases.
GUARD = (
    ("deploy", "guard", 440, 2960, "Skylark, you're on. Keep the island ours.", 1600, 1790),
    ("deploy", "guard", 3760, 5625, "Guard, check in. Let's move."),
    ("move", "guard", 6405, 8105, "Copy. Moving on your mark.", 6890, 7160),
    ("move", "guard", 8825, 10155, "Skylark pushing up."),
    ("move", "guard", 10960, 11935, "We'll take it."),
    ("hold", "guard", 12700, 14435, "Understood. We'll hold it.", 13410, 13720),
    ("hold", "guard", 15270, 16545, "We'll cover that sector."),
    ("regroup", "guard", 17420, 18420, "Coming to you."),
    ("regroup", "guard", 19260, 20495, "We'll form up on you."),
    ("secured", "guard", 21210, 22395, "Sector secure."),
    ("secured", "guard", 23210, 24335, "We've got the point."),
    ("secured", "guard", 25120, 26495, "That's ours. Hold it."),
    ("lost", "guard", 27365, 28765, "We've lost the sector."),
    ("lost", "guard", 29620, 31245, "Point lost. Pull together."),
    ("defend", "guard", 32035, 33520, "Our sector's under attack!"),
    ("defend", "guard", 34320, 36295, "They're on the point. Get back there!", 35260, 35420),
    ("incoming", "guard", 37165, 38395, "Dropship inbound!"),
    ("incoming", "guard", 39625, 40880, "Transport coming in."),
    ("low", "guard", 41860, 42600, "Low ammo."),
    ("low", "guard", 43460, 44580, "Ammo's running low."),
    ("danger", "guard", 45440, 46505, "Break! Break!"),
    ("danger", "guard", 47320, 48200, "Evade now!"),
    ("lead", "guard", 49355, 50435, "We've taken the lead."),
    ("push", "guard", 51240, 52850, "One last push, Skylark."),
    ("win", "guard", 53630, 55855, "Well done, Guard. The island's ours.", 54670, 54760),
    ("defeat", "guard", 56645, 59110, "Island lost. All units, fall back."),
)
CHOIR = (
    ("deploy", "repair", 420, 3065, "Vesper. The Choir hears you.", 1240, 1470),
    ("deploy", "alien", 3650, 6085, "Come, Vesper. Claim the island."),
    ("move", "alien", 6820, 8020, "We advance."),
    ("move", "alien", 8705, 10275, "Your mark draws us."),
    ("move", "alien", 10975, 12445, "We move as one."),
    ("hold", "alien", 13120, 14500, "We shall hold it."),
    ("hold", "alien", 15210, 16780, "We guard that ground."),
    ("regroup", "alien", 17510, 19305, "We gather at your side."),
    ("regroup", "alien", 20035, 21470, "We come to you."),
    ("secured", "alien", 22100, 23875, "The sector is ours."),
    ("secured", "alien", 24580, 26310, "This ground sings with us."),
    ("secured", "alien", 27080, 28545, "We hold the point."),
    ("lost", "alien", 29265, 31095, "A sector falls silent."),
    ("lost", "alien", 31820, 33515, "We have lost the point."),
    ("defend", "alien", 34250, 36255, "The Guard breach our lines."),
    ("defend", "alien", 36990, 39045, "Our sector is under attack."),
    ("incoming", "alien", 39800, 41950, "A human dropship approaches."),
    ("incoming", "alien", 42710, 44510, "Guard transport inbound."),
    ("low", "alien", 45190, 46860, "Your reserves run low."),
    ("low", "alien", 47485, 49155, "Ammunition low."),
    ("danger", "alien", 49930, 50854, "Evade!"),
    ("danger", "alien", 51600, 52797, "Break away!"),
    ("lead", "repair", 3750, 5725, "The Choir takes the lead."),
    ("push", "repair", 6510, 8980, "One last push. All voices.", 7700, 7920),
    ("win", "alien", 59070, 61760, "The island sings in our voice."),
    ("defeat", "alien", 62475, 65310, "The island rejects us. Withdraw.", 64200, 64345),
)


def samples(ms):
    return ms * (RATE // 1000)


def read_take(source, name):
    audio, rate = sf.read(source / (name + ".wav"), always_2d=True)
    if rate != RATE or audio.shape[1] not in (1, 2) or not np.isfinite(audio).all():
        raise ValueError(f"{name} requires finite mono or stereo 48 kHz audio")
    return audio.mean(axis=1)


def cut(x, start, end, gap):
    if not 0 <= start < end <= len(x) * 1000 // RATE:
        raise ValueError("Cut falls outside the recording")
    if gap:
        a, b = gap
        if not start < a < b < end or np.max(abs(x[samples(a):samples(b)])) > gain(-50):
            raise ValueError(f"Check the pause at {a}–{b} ms")
        x = np.concatenate((x[samples(start):samples(a)], x[samples(b):samples(end)]))
    else:
        x = x[samples(start):samples(end)].copy()
    if np.max(abs(x)) < .01:
        raise ValueError(f"Missing speech at {start} ms")
    for y in (x, x[::-1]):
        y[:samples(9)] *= np.sin(np.linspace(0, np.pi / 2, samples(9))) ** 2
    return x


def high(hz, order=2):
    return signal.butter(order, hz, "high", fs=RATE, output="sos")


def low(hz, order=2):
    return signal.butter(order, hz, "low", fs=RATE, output="sos")


def shape(x, *filters):
    return signal.sosfilt(np.vstack(filters), x)


def rms(x, ms):
    power = ndimage.uniform_filter1d(x*x, samples(ms))
    return np.sqrt(np.maximum(power, 0))


def intelligibility(x):
    # Follow the vowel level and soften the brightest sibilants. Keep
    # consonants in front of engines without lifting the silent pauses.
    x *= gain(-20 - level(x))
    body = db(rms(x, 28))
    hiss = db(rms(shape(x, high(5200)), 15))
    sibilance = np.clip((hiss - body + 8) * .55, 0, 3.8)
    lift = np.clip((-body - 28) * .52, 0, 6) * np.clip((body + 62) / 10, 0, 1)
    compression = 1.17 * np.logaddexp(0., (body + 20) / 2)
    x *= gain(ndimage.uniform_filter1d(lift - compression - sibilance, samples(17)))
    return x * gain(-18 - level(x))


def headset(x):
    # A presence lift and a little drive through the middle of the band.
    # Preserve the sibilants above the band of a narrow telephone filter.
    x = intelligibility(shape(x, high(235, 3), bell(480, 1.1, 1.0),
                              bell(860, 1.2, -2.5), bell(2380, .86, 4.2)))
    x = .33 * x + .67 * np.tanh(x * 5.6) / 5.6
    return shape(x, high(180), low(4610, 5))


def pitch(x, ratio):
    # Isolate each line with padding so the pitch shifter cannot leak the
    # last syllable of one update into the next. Keep speech at real speed.
    pad = samples(220)
    data = np.pad(x, pad).astype("<f4")
    filt = f"rubberband=pitch={ratio}:transients=smooth:detector=soft:window=long:pitchq=quality"
    result = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-f", "f32le", "-ar", str(RATE), "-ac", "1",
         "-i", "pipe:0", "-af", filt, "-f", "f32le", "pipe:1"],
        input=data.tobytes(), stdout=subprocess.PIPE, check=True,
    )
    y = np.frombuffer(result.stdout, dtype="<f4")[pad:pad+len(x)].astype(float)
    if len(y) != len(x) or not np.isfinite(y).all() or np.max(abs(y)) < .001:
        raise ValueError("Invalid pitch-shifted layer")
    return y


def delay(x, ms):
    return np.pad(x, (samples(ms), 0))[:len(x)]


def collective(x, alert):
    # Echo the open fifth in the Choir score with two quiet doubles.
    # The shouted evasive calls jump an octave. Anchor them with a lower
    # fifth and a slightly slower read to retain the same vocal character.
    if alert:
        x = signal.resample_poly(x, 25, 21, window=("kaiser", 10.))
    dry = intelligibility(shape(x, high(92), bell(320, .85, -1.4),
                                bell(2620, .8, 2.2), low(7750, 3)))
    dry = np.pad(dry, (0, samples(94)))
    chest = shape(pitch(dry, .5 if alert else .75), high(70), low(1560))
    air = shape(pitch(dry, .75 if alert else 1.5), high(630), low(4820))
    chest *= min(2, gain(level(dry) - level(chest) - (7 if alert else 9)))
    air *= min(1.6 if alert else .8, gain(level(dry) - level(air) - (12 if alert else 15)))
    return dry + delay(chest, 13 if alert else 9) + delay(air, 32) + delay(chest, 73) * .18


def master(x, rng):
    # Match the navigator. The final guard interval stays digitally silent
    # even after dither and leaves room for Web Audio's sample rate change.
    x *= gain(-17.5 - level(x))
    # The growled onsets have a higher crest factor than the headset.
    # Compensate only for level lost to limiting, using the original peak
    # envelope each time so releases do not stack up.
    peak = ndimage.maximum_filter1d(abs(x), samples(10), origin=samples(2))
    makeup = 1.
    for _ in range(3):
        scale = np.minimum(makeup, gain(-2.45) / np.maximum(peak, 1e-8))
        controlled = x * ndimage.uniform_filter1d(scale, samples(3))
        delta = -17.5 - level(controlled)
        if delta < .08:
            break
        makeup *= gain(delta)
    x = controlled
    for y in (x, x[::-1]):
        y[:samples(9)] *= np.sin(np.linspace(0, np.pi / 2, samples(9))) ** 2
    y = signal.resample_poly(x, 1, 2, window=("kaiser", 10.))
    y *= min(1., gain(-2.15) / np.max(abs(signal.resample_poly(y, 4, 1))))
    noise = rng.random(len(y)) - rng.random(len(y))
    pcm = np.rint(y * 32768 + noise * (abs(y) > 1e-7)).astype("<i2")
    z = pcm.astype(float) / 32768
    loudness = level(signal.resample_poly(z, 2, 1))
    peak = db(np.max(abs(signal.resample_poly(z, 4, 1))))
    if not -18.3 < loudness < -17.1 or peak > -2:
        raise ValueError(f"Check mastering at {loudness:.2f} LKFS, {peak:.2f} dBTP")
    return pcm, loudness, peak


def pack(source, root):
    takes = {name: read_take(source, name) for name in ("guard", "alien", "repair")}
    rng = np.random.default_rng(8155)
    silence = np.zeros(BANK // 100, dtype="<i2")
    audio = [silence]
    cursor = len(silence)
    table = []
    counts = {}
    for side, rows in (("human", GUARD), ("alien", CHOIR)):
        cues = {}
        for key, take, start, end, text, *gap in rows:
            x = cut(takes[take], start, end, gap)
            processed = headset(x) if side == "human" else collective(x, key == "danger")
            pcm, loudness, peak = master(processed, rng)
            length = len(pcm) / BANK
            print(f"{side:5} {key:9} {cursor/BANK:6.3f} {length:5.3f} s  "
                  f"{loudness:5.2f} LKFS {peak:5.2f} dBTP  {text}")
            entry = f"[{cursor/BANK:.3f}, {length:.3f}, {json.dumps(text)}]"
            cues.setdefault(key, []).append(entry)
            audio.extend((pcm, silence))
            cursor += len(pcm) + len(silence)
        counts[side] = {k: len(v) for k, v in cues.items()}
        table.append(f"  {side}: {{")
        for key, variations in cues.items():
            table.append(f"    {key}: [")
            table.extend(f"      {entry}," for entry in variations)
            table.append("    ],")
        table.append("  },")
    if counts["human"] != counts["alien"]:
        raise ValueError("Both factions must have the same coverage")
    duration = (cursor - len(silence)) / BANK
    table = [
        "// Built by tools/sound/dispatch.py. [start seconds, duration seconds, subtitle].",
        "export const dispatchBank = {", *table, "} as const",
        "export type DispatchCue = keyof typeof dispatchBank.human",
        f"export const dispatchEnd = {duration:.3f}",
    ]
    samples_out = np.concatenate(audio)
    for ext in ("wav", "flac"):
        path = root / f"public/sound/dispatch.{ext}"
        path.parent.mkdir(parents=True, exist_ok=True)
        sf.write(path, samples_out, BANK, subtype="PCM_16")
        decoded, hz = sf.read(path, dtype="int16")
        if hz != BANK or not np.array_equal(decoded, samples_out):
            raise ValueError(f"{path.name} did not round-trip")
    metadata = root / "src/audio/dispatchBank.ts"
    metadata.parent.mkdir(parents=True, exist_ok=True)
    metadata.write_text("\n".join(table) + "\n", encoding="utf-8")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("--out", type=Path, default=GAME)
    args = cli.parse_args()
    pack(args.source, args.out)
