#!/bin/sh
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then
    exec python3 Play.py "$@"
fi
echo 'This launcher needs Python 3. See Read me.txt for alternatives.'
exit 1
