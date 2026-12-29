"""Periodic 2.2 m by 1.65 m road deposits. X follows the car nose to tail.
R is fine sediment, G is splatter, B is raised or washed-down edges.
The suspension, surface and rainfall determine coverage at runtime.
"""
import math
from pathlib import Path
import cv2
import numpy as np
from PIL import Image


def deposits():
    rng = np.random.default_rng(76373)
    h, w = 768, 1024
    y, x = np.indices((h, w), 'f')

    def noise(a, b):
        tile = rng.standard_normal((b, a), dtype='f')
        return cv2.remap(tile, x * (a / w), y * (b / h), cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)

    # Fine mist streaked along the wake. Keep the low frequencies on the
    # longer axis broad enough to remain present under mip filtering.
    sediment = .42 + noise(9, 8)*.081 + noise(15, 49)*.067 + noise(46, 85)*.055
    sediment += noise(188, 367)*.071 + rng.standard_normal((h, w), dtype='f')*.052
    impact = np.zeros((h, w), 'f')

    def mark(cx, cy, dx, dy, radius, value):
        # Tapered runnel ending in an irregular round cap. Rasterise a
        # short capsule in an unwrapped box and fold over the tile seams.
        n = math.ceil(radius * 1.45) + 1
        rows = np.arange(math.floor(cy + min(0, dy)) - n, math.ceil(cy + max(0, dy)) + n)
        cols = np.arange(math.floor(cx + min(0, dx)) - n, math.ceil(cx + max(0, dx)) + n)
        u, v = cols[None, :] - cx, rows[:, None] - cy
        t = np.clip((u * dx + v * dy) / max(.001, dx * dx + dy * dy), 0, 1)
        d = np.hypot(u - t * dx, v - t * dy)
        fill = np.clip(.47 + radius * (1 - .76 * t) - d, 0, 1)
        ix = np.ix_(rows % h, cols % w)
        impact[ix] = np.maximum(impact[ix], fill * value * (1 - t * .37))

    for k in range(1140):
        cx, cy = rng.uniform(0, w), rng.uniform(0, h)
        radius = .61 + rng.random() ** 3 * 4.2
        slope = rng.uniform(-.16, .63)
        if k < 113:
            dx, dy = rng.uniform(-1, 1), rng.uniform(4, 17)
        else:
            dx = rng.uniform(-5.3, .48) * radius
            dy = dx * slope
        mark(cx, cy, dx, dy, radius, rng.uniform(.72, 1))
        for i in range(math.floor(5.5 * radius)):
            u = rng.normal(0, 6.8 * radius)
            v = u * slope + rng.normal(0, 2.15 * radius)
            r = rng.uniform(.23, .42 * radius + .37)
            mark(cx + u, cy + v, dx * .14, dy * .14, r, rng.uniform(.52, 1))
    impact = np.clip(impact * (.76 + .61 * sediment), 0, 1)
    crest = np.abs(impact - cv2.GaussianBlur(impact, (9, 9), 1.31))
    # Quantisation preserves edge shape while keeping the shared tile small.
    out = np.stack((sediment, impact, crest * 1.86), axis=2)
    return np.clip(np.round(out * 31) * 8, 0, 255).astype('u1')


if __name__ == '__main__':
    target = Path(__file__).resolve().parents[2] / 'public' / 'cars' / 'soiling.webp'
    Image.fromarray(deposits()).save(target, lossless=True, method=6)
    print(target.name, target.stat().st_size)
