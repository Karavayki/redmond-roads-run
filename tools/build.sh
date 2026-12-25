#!/usr/bin/env bash
# Bundle the game: src/ -> web/game.js
set -euo pipefail
cd "$(dirname "$0")/.."
node build.mjs
