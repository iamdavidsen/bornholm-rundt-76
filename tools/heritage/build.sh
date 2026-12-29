#!/usr/bin/env bash
# Run with zero arguments to rebuild all four places.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .work
export ARCHITECTURE_WORK="$PWD/.work"
"${PYTHON:-../../../.venv-bornholm/bin/python}" - <<'PY'
import json,sys
sys.path.insert(0,'../architecture')
from atlas import ISLANDS
open('.work/regions.json','w').write(json.dumps(ISLANDS))
PY
"${BLENDER:-blender}" -b --factory-startup --threads 2 -setaudio None --python-exit-code 1 --python build.py -- "$@"
node ../architecture/pack.mjs "$@"
