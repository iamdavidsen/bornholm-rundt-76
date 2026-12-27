"""Publish generated, linear-data WebP assets or verify a source package."""
from io import BytesIO
from pathlib import Path
import sys

out = Path(__file__).resolve().parents[2] / "public/fx"


def save(image, name, **options):
    target = out / name
    data = BytesIO()
    image.save(data, format="WEBP", **options)
    raw = data.getvalue()
    if target.exists() and target.read_bytes() == raw:
        print("Verified", name, len(raw))
        return
    if "--check" in sys.argv:
        raise SystemExit("Different or missing image " + str(target))
    out.mkdir(exist_ok=True, parents=True)
    target.write_bytes(raw)
    print("Generated", name, len(raw))
