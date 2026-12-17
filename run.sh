#!/bin/sh
# Launch Phonon Test Bench (macOS / Linux):  ./run.sh [--port 8788] [--no-browser]
cd "$(dirname "$0")" || exit 1
exec python3 server.py "$@"
