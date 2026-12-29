"""Pack the original rally calls into a mono intercom bank.

Run with Python, NumPy, SoundFile and SciPy. Pass a directory containing
three dry 48 kHz mono WAV takes per direction, e.g. single-tight-left.wav,
lead-tight-left.wav and linked-tight-left.wav. Each contains a complete
spoken phrase, including the connective in the last take. Allow 25 and
35 ms handles before and after the read. Only the edited bank ships.
"""
import argparse
from pathlib import Path

import numpy as np
from scipy import ndimage, signal
import soundfile as sf

GAME = Path(__file__).resolve().parents[2]
RATE, BANK = 48_000, 24_000
KEYS = tuple(prefix + side for prefix in ("", "tight ", "hairpin ", "turn ") for side in ("left", "right"))
TAKES = ("single", "lead", "linked")
K_WEIGHT = np.array([
    [1.53512485958697, -2.69169618940638, 1.19839281085285, 1., -1.69065929318241, .73248077421585],
    [1., -2., 1., 1., -1.99004745483398, .99007225036621],
])


def gain(db):
    return 10 ** (db / 20)


def db(amplitude):
    return 20 * np.log10(np.maximum(1e-10, amplitude))


def level(x):
    """Mono K-weighted programme level inside the editorial handles."""
    z = signal.sosfilt(K_WEIGHT, x)[1200:-1680]
    return db(np.sqrt(np.mean(z * z))) - .691


def bell(frequency, q, amount):
    a = gain(amount / 2)
    w = 2 * np.pi * frequency / RATE
    alpha = np.sin(w) / (2 * q)
    m = -2 * np.cos(w)
    return np.array([1 + alpha*a, m, 1 - alpha*a, 1 + alpha/a, m, 1 - alpha/a]) / (1 + alpha/a)


def edit(x):
    # A close, direct intercom. Preserve the final consonants on both
    # directions and leave the existing cabin/rain bed to supply the air.
    filters = np.vstack([
        signal.butter(2, 145, btype="high", fs=RATE, output="sos"),
        bell(940, 1.2, -.8),
        bell(2550, .91, 1.5),
        bell(4600, .85, 2.3),
        signal.butter(2, 7080, btype="low", fs=RATE, output="sos"),
    ])
    x = signal.sosfilt(filters, x)
    # Light compression follows the syllable envelope. A voiced 'then'
    # should never force its own direction into the engine sound.
    avg = ndimage.uniform_filter1d(x * x, round(.026 * RATE))
    energy = db(np.sqrt(np.maximum(0, avg))) - level(x)
    reduction = np.logaddexp(0., (energy - 2) / 2) * .92
    # Bring up quiet consonants ('tight', 'left') around loud vowels
    # without bringing up the room tone or the pauses between words.
    lift = np.clip((-energy - 6)*.5, 0, 5) * np.clip((energy + 39)/10, 0, 1)
    x *= gain(ndimage.uniform_filter1d(lift - reduction, round(.019 * RATE)))
    x *= gain(-17.5 - level(x))
    # Shave only the odd loud transient. Look ahead 2 ms and release
    # across a few pitch periods to leave the shape of the peaks intact.
    envelope = ndimage.maximum_filter1d(abs(x), round(.009 * RATE), origin=110)
    limit = np.minimum(1., gain(-2.4) / np.maximum(envelope, 1e-9))
    x *= ndimage.uniform_filter1d(limit, round(.003 * RATE))
    # Master each region independently. Adjacent words cannot bleed into
    # one another during either this conversion or device resampling.
    for y in (x, x[::-1]):
        y[:480] *= np.sin(np.linspace(0, np.pi/2, 480))**2
    z = signal.resample_poly(x, 1, 2, window=("kaiser", 10.))
    z *= min(1., gain(-2.1) / np.max(abs(signal.resample_poly(z, 4, 1))))
    return z


def pack(source, root):
    rng = np.random.default_rng(1976)
    body = []
    pos = 0
    table = []
    for key in KEYS:
        markers = []
        for take in TAKES:
            path = source / f"{take}-{key.replace(' ', '-')}.wav"
            x, hz = sf.read(path)
            if hz != RATE or x.ndim != 1 or not RATE*.1 < len(x) <= RATE*1.28:
                raise ValueError(f"{path.name} requires 48 kHz mono and 0.1–1.28 s duration")
            if not np.all(np.isfinite(x)) or np.max(abs(x)) < .01:
                raise ValueError(f"No usable signal in {path.name}")
            edited = edit(x)
            # Deterministic triangular dither, preserving digital silence.
            noise = rng.random(len(edited)) - rng.random(len(edited))
            pcm = np.rint(32768 * edited + noise * (abs(edited) > 1e-7)).astype("<i2")
            z = pcm.astype(float) / 32768
            peak = db(np.max(abs(signal.resample_poly(z, 4, 1))))
            loudness = level(signal.resample_poly(z, 2, 1))
            print(f"{path.stem:22} {len(z)/BANK:6.3f} s  {loudness:5.2f} LKFS  {peak:5.2f} dBTP")
            if not -18.3 < loudness < -17.1 or peak > -2:
                raise ValueError(f"Check mastering on {path.name}")
            markers.append(f"[{pos/BANK:g},{len(z)/BANK:g}]")
            body.append(pcm)
            pos += len(z)
        table.append(f"  '{key}': [{','.join(markers)}],")
    body.append(np.zeros(BANK//50, dtype="<i2"))
    audio = root / "public/sound/navigator.wav"
    regions = root / "src/audio/paceBank.ts"
    audio.parent.mkdir(exist_ok=True, parents=True)
    regions.parent.mkdir(exist_ok=True, parents=True)
    pcm = np.concatenate(body)
    for path in (audio, audio.with_suffix(".flac")):
        sf.write(path, pcm, BANK, subtype="PCM_16")
        restored, hz = sf.read(path, dtype="int16")
        if hz != BANK or not np.array_equal(restored, pcm):
            raise ValueError(f"{path.name} did not round-trip")
    regions.write_text(
        "// Built by tools/sound/navigator.py. [start, length] in seconds.\n"
        "// Each row contains an isolated direction, a lead and a linked read.\n"
        "export const paceBank = {\n" + "\n".join(table) + "\n} as const\n"
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("source", type=Path)
    cli.add_argument("--out", type=Path, default=GAME)
    args = cli.parse_args()
    pack(args.source, args.out)
