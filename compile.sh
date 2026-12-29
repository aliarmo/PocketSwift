#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=(.tools/*.artifactbundle/6.3-RELEASE-*/wasm32-unknown-wasip1)
compiler="${SWIFTC:-$(cat .tools/compiler)}"
"$compiler" -target wasm32-unknown-wasip1 -sdk "$sdk/WASI.sdk" \
  -resource-dir "$sdk/swift.xctoolchain/usr/lib/swift_static" -static-stdlib \
  -parse-as-library -whole-module-optimization -swift-version 5 \
  -Xclang-linker "-resource-dir=$sdk/swift.xctoolchain/usr/lib/clang" -Xclang-linker -mexec-model=reactor -Xlinker --export=tap -Xlinker --export=boot \
  -Xlinker --strip-all runtime/Preview.swift "$1/App.swift" -o "$1/app.wasm"
