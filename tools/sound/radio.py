"""Rebuild Bornholm Radio with .venv-bornholm/bin/python -B game/tools/sound/radio.py.

The local sources are original instrumental scores. Only the four stereo
Opus edits in public/radio are runtime assets. Requires NumPy, SoundFile,
SciPy and FFmpeg with libopus and the ebur128 filter.

Decoded 48 kHz stereo, Opus constrained VBR at 132 kb/s. The four edits
total 6,478,454 bytes. Durations exclude the encoder's 312-sample pre-skip.

Track          Seconds     LUFS    Range (LU)    dBTP
Sprint ’76      85.818    -16.0       2.8        -4.2
Signal Fire    101.458    -16.0       3.0        -2.8
Vortex         121.374    -16.0       2.7        -2.8
Still Air       79.621    -16.0       3.2        -3.6
"""
import io
from pathlib import Path
import re
import subprocess

import numpy as np
from scipy import signal
import soundfile as sf


GAME = Path(__file__).resolve().parents[2]
ROOT = GAME.parent
SPRINT = ROOT / "production/sound/assets/pursuit.wav"
REPRISE = SPRINT.with_name("reprise.wav")
LIGHT = ROOT / "watchtower/sound/afterburner/work/score_final.wav"
INVERSION = ROOT / "crosswind/delivery/Inversion • Original Score.flac"
HZ = 48_000
TARGET = -16.0
PCM = ["-f", "f32le", "-ar", str(HZ), "-ac", "2", "-i", "pipe:0"]


def samples(seconds):
    return round(seconds * HZ)


def phrase(source, start, end, moves=()):
    """Time marks and stereo gain moves (seconds, dB) use the source clock."""
    i, j = samples(start), samples(end)
    with sf.SoundFile(source) as stem:
        assert stem.samplerate == HZ and stem.channels == (6 if source == LIGHT else 2)
        stem.seek(i)
        # Afterburner's fronts carry the full stereo orchestra and band.
        # Omit the centre, low-frequency send and side reflections.
        x = stem.read(j - i, dtype="float32")[:, :2].copy()
    assert len(x) == j - i
    if moves:
        seconds, db = zip(*moves)
        gain = np.interp(np.arange(i, j) / HZ, seconds, db)
        x *= 10 ** (gain[:, None] / 20)
    return x


def overlap(a, b, seconds):
    n = samples(seconds)
    theta = np.linspace(0, np.pi / 2, n, dtype="float32")[:, None]
    middle = a[-n:] * np.cos(theta) + b[:n] * np.sin(theta)
    return np.concatenate((a[:-n], middle, b[n:]))


def finish(x, attack, release, cutoff=0):
    if cutoff:
        hp = signal.butter(2, cutoff, btype="highpass", fs=HZ, output="sos")
        x = signal.sosfilt(hp, x, axis=0).astype("float32")
    for y, seconds in [(x, attack), (x[::-1], release)]:
        n = samples(seconds)
        y[:n] *= np.sin(np.linspace(0, np.pi / 2, n)[:, None]) ** 2
    return x


def sprint():
    # Sprint ’76. The two breaks land on D. Let the stops ring for the
    # remaining beats, then bring the guitar back on the next 144 bpm bar.
    a = phrase(SPRINT, .065, 26.65, [(0, 1.65), (7, 1.23), (17, .2), (25, 0)])
    b = phrase(REPRISE, .056, 13.47)
    c = phrase(REPRISE, 14.89, 31.638)
    d = phrase(SPRINT, 26.634, 56.11, [(26, .95), (32, .62), (34, 0)])
    # Dotted-eighth echoes of the two closing hits pass across the stereo
    # field and decay before the next downbeat. Keep the low string dry.
    bp = signal.butter(2, [220, 5200], "bandpass", fs=HZ, output="sos")
    for x, at in [(a, 25.01), (b, 11.97)]:
        i = samples(at)
        tap = signal.sosfilt(bp, x[i:i + samples(.48)], axis=0)
        tap = finish(tap, .019, .13)
        for beat, pan in [(1, [.16, .066]), (2, [.05, .105]), (3, [.052, .044])]:
            j = i + samples(beat * 3 / 4 * 60 / 144)
            x[j:j + len(tap)] += tap[:, ::-1] * pan
    x = overlap(a, b, .017)
    x = overlap(x, c, .237)
    x = overlap(x, d, .151)
    return finish(x, .013, .54, 30)


def signal_fire():
    # Signal Fire. D–B♭–A, a launch at 144 bpm, then the 160 bpm guitar
    # chase in Split Sky. Paired answers the opening call in major.
    # Ease the film's lead boosts and lift the quieter cello entrances.
    launch = phrase(LIGHT, 27.469, 63.121, [
        (27.55, .4), (28, -3.2), (30.6, -2.7), (32.27, .1),
        (32.79, 2.45), (37.46, 1.9), (38.2, -2), (39.82, -2.2),
        (40.36, 1.2), (43, .2), (44.62, .2), (45.29, -2.9),
        (49, -2.7), (50.2, .4), (56.7, .3), (58, -1), (60, .4),
    ])
    chase = phrase(LIGHT, 100.15, 151.94, [
        (100, 4.1), (103, 2.6), (105.5, 0), (106.2, -2.65),
        (108, -1), (109.3, -1.6), (110.28, -4.7), (111.6, -4.2),
        (113.42, 0), (120, 0), (121.25, 1.2), (122.7, 0), (136.8, .45),
        (139, -1.45), (140.8, 0), (142.6, 0), (144, -1.95), (146, -1.8),
        (147.6, .1), (151.8, .4),
    ])
    home = phrase(LIGHT, 282.055, 297.18, [
        (282, 3.3), (285, 2.8), (287, 1.7), (289.3, -1.7), (296, -1),
    ])
    return finish(overlap(overlap(launch, chase, .864), home, .245), .061, .31, 25)


def vortex():
    # Counterweight's seven-beat launch runs straight into Vortex. Trim
    # one 7/8 bar from the rest between the two guitars. The three-note
    # pickup out of Apogee takes the pulse to 180 bpm in Ouroboros.
    opening = phrase(INVERSION, 18.683, 60.972, [(18, 1.4), (22, .6), (27, 0)])
    duel = phrase(INVERSION, 62.092, 90.82)
    attack = phrase(INVERSION, 128.964, 158.829, [(129, 1.6), (132.7, 0)])
    # Seven half-second chords. A one-second stop on the seventh leaves
    # space for the two pilots to come back together in octaves.
    restart = phrase(INVERSION, 168.888, 190.29)
    x = overlap(opening, duel, .130)
    x = overlap(x, attack, .504)
    x = overlap(x, restart, .276)
    return finish(x, .047, .54)


def still_air():
    # Still Air. Strings give way to the solitary duduk. The piano's
    # B♭ enters over the same bass note at the close of Apogee. Keep the
    # pickup into D major and let Porcelain's santur finish on its own.
    strings = phrase(LIGHT, 64.89, 89.33, [
        (65, 5.7), (67.14, 5), (68, 6), (70, 7), (72, 4.5), (74.6, 3.8),
        (76, 8.6), (79, 6.4), (82.5, .5), (88, 0),
    ])
    duduk = phrase(INVERSION, 114.84, 129.35, [
        (115, 7.3), (119, 9.1), (123, 10), (124.8, 7), (126.55, 3.4), (128, 3.3),
    ])
    piano = phrase(LIGHT, 186.68, 208.28, [
        (187, 7.5), (188.2, 8), (189.5, 13.4), (192, 15.9),
        (193, 11.1), (195, 13.4), (196.2, 8.4), (198.2, 8.8),
        (199.6, 12.7), (201.25, 9.3), (202.8, 5), (207.2, 2.1),
    ])
    # Each chime is 1.8 s apart. Echo the high notes midway between
    # strikes, allowing the last A to hang until the low D answers it.
    notes = piano[samples(.68):samples(5.43)].copy()
    notes = finish(notes, .05, .28, 180)
    for offset, pan in [(.90, [.29, .20]), (1.35, [.10, .16])]:
        i = samples(.68 + offset)
        piano[i:i + len(notes)] += notes[:, ::-1] * pan
    answer = phrase(LIGHT, 272.45, 282.13, [
        (273, 8.4), (274.2, 6.1), (275, 5), (277, 8.3), (279, 9), (280.12, 4.6),
    ])
    porcelain = phrase(INVERSION, 191.85, 205.68, [
        (192, 12.4), (194.25, 8.6), (195.8, 9.9), (196.8, 6), (197.8, 6.3),
        (198.6, 10), (200.15, 8.25), (201.5, 11.2), (203.8, 10),
        (204.3, 7.5), (205.68, 7.3),
    ])
    x = overlap(strings, duduk, .754)
    x = overlap(x, piano, 2.358)
    x = overlap(x, answer, .934)
    x = overlap(x, porcelain, .393)
    return finish(x, .115, .29, 25)


def ffmpeg(data, *args):
    return subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *args],
                          input=data, capture_output=True, check=True)


def measure(x):
    result = ffmpeg(x.astype("<f4", copy=False).tobytes(), *PCM, "-af",
                    "ebur128=peak=true:framelog=verbose", "-f", "null", "-")
    summary = result.stderr.decode().split("Summary:")[-1]
    return tuple(float(re.search(rf"{label}:\s*([-0-9.]+)", summary)[1])
                 for label in ("I", "LRA", "Peak"))


def encode(name, x):
    loudness, _, _ = measure(x)
    x *= 10 ** ((TARGET - loudness) / 20)
    # A raw audio pipe drops source tags, chapter data and album art.
    # Bit-exact muxing makes Ogg serials reproducible with the same encoder.
    data = ffmpeg(x.astype("<f4", copy=False).tobytes(), *PCM,
                  "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact",
                  "-c:a", "libopus", "-b:a", "132k", "-vbr", "constrained",
                  "-compression_level", "10", "-f", "ogg", "-").stdout
    with sf.SoundFile(io.BytesIO(data)) as decoded:
        assert (decoded.subtype, decoded.channels, decoded.samplerate) == ("OPUS", 2, HZ)
        y = decoded.read(dtype="float32")
    assert y.shape == x.shape and np.isfinite(y).all()
    # Check the first half-second, each rolling second and the tail in
    # the decoded file. Music should start as soon as the station changes.
    block = HZ // 10
    energy = np.mean(y[:len(y) // block * block].reshape(-1, block * 2) ** 2, axis=1)
    assert energy[:5].mean() > 10 ** (-27 / 10)
    assert np.min(np.convolve(energy, np.ones(10) / 10, "valid")) > 10 ** (-37 / 10)
    assert np.max(np.abs(y[-samples(.005):])) < 10 ** (-70 / 20)
    level, spread, peak = measure(y)
    duration = len(y) / HZ
    print(f"{name:7} {duration:7.3f} s   {len(data):,} bytes   {level:.1f} LUFS"
          f"   {spread:.1f} LU range   {peak:.1f} dBTP", flush=True)
    assert abs(level - TARGET) < .35 and peak <= -1.0
    assert 70 <= duration <= 140 and len(data) < 2_900_000
    return data


def main():
    tracks = {"sprint": sprint, "signal": signal_fire, "vortex": vortex, "still": still_air}
    edits = {name: encode(name, edit()) for name, edit in tracks.items()}
    total = sum(map(len, edits.values()))
    assert total < 7_000_000
    output = GAME / "public/radio"
    output.mkdir(exist_ok=True)
    for name, data in edits.items():
        (output / f"{name}.ogg").write_bytes(data)
    print(f"{total:,} bytes in four tracks")


if __name__ == "__main__":
    main()
