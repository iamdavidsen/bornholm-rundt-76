#!/usr/bin/env python3
"""Build a playable local ZIP and a source ZIP from an existing Vite build."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import os
import re
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED

BASE = Path(__file__).resolve().parents[1]
OUT = BASE / "release"
NAME = "Bornholm-Rundt-76"
START = ("Play.command", "Play.py", "Play.bat", "Read me.txt")
RUNTIME = ("index.html", "credits.html", "licenses/Three.txt", "licenses/Meshoptimizer.txt",
           "architecture/blocks.bin.gz", "sound/paddock.flac", "sound/island.flac",
           "sound/navigator.flac", "sound/navigator.wav", "sound/front.flac", "sound/front.wav", "sound/dispatch.flac", "sound/dispatch.wav",
           "world/routes.json", "world/relief.bin.gz", "world/copse.bin.gz", "world/stone.bin.gz",
           "sound/paddock.wav", "sound/island.wav", "sound/rain.ogg", "sound/venues.ogg", "audio/flight/intercept.wav",
           "radio/sprint.ogg", "radio/signal.ogg", "radio/vortex.ogg", "radio/still.ogg",
           "front/gear.webp", "front/ash.webp", "front/infantry.bin.gz", "front/overlook.webp",
           "flight/squadron.bin.gz", "flight/liveries.webp", "flight/plumes.webp",
           "defence/patrol.bin.gz", "defence/felt.webp", "flotilla/watch.bin.gz", "flotilla/hulls.bin.gz", "flotilla/deck.webp", "flotilla/grit.webp",
           "cars/rolling.webp", "cars/soiling.webp", "world/hedgerow.webp", "world/swell.webp",
           "season/island-war.webp", "season/svaneke.webp", "season/runway.webp", "season/eclipse.webp", "season/crossring.webp", "season/split.webp",
           "season/coast.webp", "season/stone.webp", "season/wild.webp", "season/gp.webp")
COMPRESSED = {".flac", ".webp", ".png", ".jpg", ".jpeg", ".gz", ".woff", ".webm", ".ogg", ".pdf", ".glb"}
CODE = {".md", ".py", ".ts", ".c", ".mjs", ".css", ".sh", ".html", ".json", ".bat", ".command", ".txt", ".bin"}


def tree(directory, code=False):
    for path in sorted(directory.rglob("*")):
        rel = path.relative_to(directory)
        if not path.is_file() or path.is_symlink() or BASE not in path.resolve().parents:
            continue
        if any(s.startswith(".") or s in ("__pycache__", "monitor", "node_modules") for s in rel.parts):
            continue
        if code and path.suffix not in CODE:
            continue
        yield path, rel.as_posix()


def game_files():
    for name in START:
        yield BASE / "packaging" / name, name
    for path, rel in tree(BASE / "dist"):
        yield path, "www/" + rel


def sources():
    for name in ("package.json", "package-lock.json", "index.html", "tsconfig.json", "vite.config.ts",
                 "README.md", "Driving-model.md", "Handling-review.md", ".gitignore"):
        yield BASE / name, name
    yield BASE / ".github/workflows/pages.yml", ".github/workflows/pages.yml"
    for ignore in sorted((BASE / "tools").glob("*/.gitignore")):
        if ignore.is_file() and not ignore.is_symlink() and BASE in ignore.resolve().parents:
            yield ignore, ignore.relative_to(BASE).as_posix()
    for folder in ("src", "tests", "research", "tools", "packaging", "public"):
        for path, rel in tree(BASE / folder, code=folder != "public"):
            yield path, folder + "/" + rel
    # The historic handling assessment links only to these captures.
    report = (BASE / "Handling-review.md").read_text(encoding="utf-8")
    for rel in sorted(set(re.findall(r"\((artifacts/judge-[\w.-]+)\)", report))):
        path = BASE / rel
        if path.exists() and not path.is_symlink():
            yield path, rel


def pack(name, pairs):
    path = OUT / (name + ".zip")
    tmp = path.with_suffix(".zip.tmp")
    files = 0
    with ZipFile(tmp, "w", allowZip64=True) as archive:
        for item, rel in pairs:
            payload = item.read_bytes()
            info = ZipInfo(name + "/" + rel, date_time=(2026, 12, 30, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (0o100755 if item.name in ("Play.py", "Play.command") or item.suffix == ".sh" else 0o100644) << 16
            method = ZIP_STORED if item.suffix in COMPRESSED else ZIP_DEFLATED
            archive.writestr(info, payload, compress_type=method, compresslevel=6)
            files += 1
    with ZipFile(tmp) as archive:
        bad = archive.testzip()
        if bad:
            raise ValueError(f"Damaged ZIP member {bad}")
    os.replace(tmp, path)
    digest = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    path.with_suffix(".zip.sha256").write_text(digest.hexdigest() + "  " + path.name + "\n", encoding="ascii")
    print(f"{files} files, {path.stat().st_size/1e6:.1f} MB    {path}")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--only", choices=["game", "source"])
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    if args.only != "source":
        dist = BASE / "dist"
        for name in RUNTIME:
            if not (dist / name).is_file():
                parser.error("Build with npm run build first. Missing " + name)
        cars = list((dist / "cars").glob("*.glb.gz"))
        if len(cars) != 10:
            parser.error("The current build must include all ten cars.")
        pack(NAME, game_files())
    if args.only != "game":
        pack(NAME + "-Source", sources())


if __name__ == "__main__":
    main()
