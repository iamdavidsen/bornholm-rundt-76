#!/bin/sh
# Regenerate the entire architecture set. Run from any working directory.
set -eu
cd "$(dirname "$0")"
mkdir -p .work
case "${1:-}" in
  --check) export ARCHITECTURE_CHECK=1 ;;
  '') unset ARCHITECTURE_CHECK ;;
  *) echo "Use build.sh or build.sh --check" >&2; exit 2 ;;
esac
export OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1
export PYTHONDONTWRITEBYTECODE=1
py="${PYTHON:-../../../.venv-bornholm/bin/python}"
"${CC:-cc}" -std=c99 -O3 -march=native -ffast-math -shared -fPIC raster.c -lm -o .work/raster.so
"${BLENDER:-blender}" -b --factory-startup -noaudio -t 2 -P capture.py
"$py" atlas.py
"$py" quays.py
"$py" adapt.py
"${BLENDER:-blender}" -b --factory-startup -noaudio -t 2 -P cavity.py
"$py" elevations.py
"$py" dusk.py
node pack.mjs
../heritage/build.sh
node --import tsx verify.mjs
if [ -n "${ARCHITECTURE_CHECK:-}" ]; then
  for f in .work/rebuilt/*.glb .work/rebuilt/*.webp; do
    cmp "$f" "../../public/architecture/${f##*/}"
  done
  echo "All rebuilt assets match the installed architecture."
fi
