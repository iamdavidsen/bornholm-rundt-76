"""Prepare the local effects from the original Bornholm film session.

Run .venv-bornholm/bin/python -B game/tools/sound/venues.py from the project
root. Only public/sound/venues.ogg and src/audio/venueBank.ts ship at runtime.
"""
from pathlib import Path
import subprocess
import numpy as np
from scipy import signal
import soundfile as sf

GAME = Path(__file__).resolve().parents[2]
TAKES = GAME.parent / "production" / "sound" / "assets"
HZ = 48000


def take(name, start, end, cutoff=78, stereo=0.0):
    pair, hz = sf.read(TAKES / f"{name}.wav", start=round(HZ * start), stop=round(HZ * end))
    assert hz == HZ and pair.shape[1] == 2
    wave = pair.mean(axis=1) + stereo * (pair[:, 0] - pair[:, 1])
    return signal.sosfilt(signal.butter(2, cutoff, "highpass", fs=HZ, output="sos"), wave)


def ferry():
    # Keep both the brass attack and the full release. Shorten the
    # sustained chord where both horns line up across an 80 ms splice.
    a = take("ferry", .744, 1.664, 45)
    b = take("ferry", 2.67, 4.77, 45)
    n = round(.08 * HZ)
    k = np.argmax(signal.correlate(b[:n + round(.116 * HZ)], a[-n:], mode="valid"))
    ramp = .5 - .5 * np.cos(np.linspace(0, np.pi, n))
    y = np.r_[a[:-n], a[-n:] * (1 - ramp) + b[k:k+n] * ramp, b[k+n:]]
    # The ferry in the film uses the same lower pair of horns.
    return signal.resample_poly(y, 1000, 551)


def main():
    clips, names = [], []
    pad = round(HZ * .11)

    def add(name, y, level, attack, release):
        y = y / np.sqrt(np.mean(y * y))
        y = np.tanh(.235 * y)
        y *= min(.89 / np.max(np.abs(y)), level / np.sqrt(np.mean(y * y)))
        for ms, view in [(attack, y), (release, y[::-1])]:
            n = round(HZ * ms / 1000)
            view[:n] *= .5 - .5 * np.cos(np.linspace(0, np.pi, n))
        assert np.isfinite(y).all()
        names.append((name, sum(map(len, clips)) + pad, len(y)))
        clips.append(np.pad(y, pad))

    add("ferry", ferry(), .161, 17, 347)
    add("bell", take("bell", .84, 6.98, 116), .111, 6, 679)
    add("mast", take("rigging", 7.72, 13.83, 172, .36), .163, 321, 415)
    add("berth", take("rigging", 2.12, 7.78, 162, -.31), .154, 244, 512)
    add("pennant", take("bunting", .75, 2.67, 142, -.32), .173, 137, 321)
    add("banner", take("bunting", 3.32, 5.26, 132, .42), .173, 127, 259)
    add("stripe", take("bunting", 5.65, 7.48, 169, -.14), .168, 94, 317)
    add("reflex", take("shutter", 2.23, 2.85, 263), .135, 8, 77)
    add("winder", take("machinery", 13.29, 14.72, 94), .134, 87, 206)

    output = GAME / "public" / "sound" / "venues.ogg"
    audio = np.concatenate(clips).astype("<f4")
    subprocess.run(["ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(HZ),
                    "-ac", "1", "-i", "pipe:0", "-map_metadata", "-1", "-c:a", "libopus",
                    "-b:a", "68k", "-frame_duration", "20", "-compression_level", "10",
                    "-y", str(output)], input=audio.tobytes(), check=True)
    size = output.stat().st_size
    assert 40000 < size < 390000
    table = ["// tools/sound/venues.py — mono Opus clips in 48 kHz frames.",
             "export const venueBank = {"]
    table += [f"  {name}:[{i},{n}]," for name, i, n in names]
    table += ["} as const", ""]
    (GAME / "src" / "audio" / "venueBank.ts").write_text("\n".join(table), encoding="utf-8")
    print(f"{len(names)} cues, {len(audio)/HZ:.2f} seconds, {size} bytes")


if __name__ == "__main__":
    main()
