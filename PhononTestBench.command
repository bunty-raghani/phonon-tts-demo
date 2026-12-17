#!/bin/zsh
# Double-click this file (macOS) to launch Phonon Test Bench.
cd "$(dirname "$0")" || exit 1
exec python3 server.py
