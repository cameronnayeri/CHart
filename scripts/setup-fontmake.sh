#!/bin/sh
# Creates .venv with fontmake, Skia PathOps and the OTS sanitizer for release builds.
# Needs Python 3.10 or newer. On macOS: `xcode-select --install` gives python3,
# or install it from python.org or Homebrew.
set -e
cd "$(dirname "$0")/.."
PY="${PYTHON:-python3}"
"$PY" -c 'import sys; assert sys.version_info >= (3, 10), "Python 3.10 or newer is needed"'
"$PY" -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt
.venv/bin/fontmake --version
echo "fontmake is ready in .venv"
