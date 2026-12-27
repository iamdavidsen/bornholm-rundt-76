#!/usr/bin/env bash
# Rebuild the two street entries from the project's original film materials.
set -euo pipefail
tools="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$tools/../../.." && pwd)"
python_bin="${PYTHON:-$root/.venv-bornholm/bin/python}"
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1
for task in extract occlusion; do
  blender -b -noaudio -Y --factory-startup --threads 3 --python-exit-code 1 -P "$tools/$task.py" --
  if [[ "$task" == extract ]]; then
    node "$tools/reduce.mjs"
  fi
done
"$python_bin" "$tools/maps.py"
node "$tools/compile.mjs"
node "$tools/wipers.mjs"
node "$tools/wipers.mjs" --check
node "$tools/check.mjs"
