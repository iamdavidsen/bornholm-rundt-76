#!/usr/bin/env bash
# Run from the sport-cars directory, e.g. bash shape.sh arrow estate
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .work
if (( $# == 0 )); then set -- arrow estate; fi
blender -b -noaudio -Y --factory-startup --threads 4 --python-exit-code 1 -P sculpt.py -- "$@"
node reduce.mjs "$@"
blender -b -noaudio -Y --factory-startup --threads 4 --python-exit-code 1 -P sculpt.py -- ao "$@"

