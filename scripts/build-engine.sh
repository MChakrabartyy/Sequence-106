#!/usr/bin/env bash
# Rebuilds shared/engine.wasm from engine/. Needs Emscripten on the PATH.
set -euo pipefail
cd "$(dirname "$0")/.."
emcmake cmake -S engine -B build/wasm -DCMAKE_BUILD_TYPE=Release
cmake --build build/wasm -j4
cp build/wasm/engine.wasm shared/engine.wasm
