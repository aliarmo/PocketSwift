#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
compiler="${SWIFTC:-$(cat .tools/compiler)}"
if [[ $(uname -s) == Darwin ]]; then
  # Keep the host parser and macOS SDK from the same toolchain. The WASI
  # application itself always uses PocketSwift's pinned Swift compiler.
  compiler=$(xcrun --sdk macosx --find swiftc)
  SDKROOT=$(xcrun --sdk macosx --show-sdk-path)
  export SDKROOT
fi
driver=$(command -v "$compiler")
if [[ "$(uname -s)" == Linux ]]; then
  driver=$(readlink -f "$driver")
fi
host=$(cd "$(dirname "$driver")/../lib/swift/host" && pwd)
key=$({ "$compiler" --version; printf '%s\n' "$host"; cat scripts/prepare-models.sh scripts/prepare-models.swift; } | shasum -a 256 | cut -d' ' -f1)
program=".tools/models-$key"
if [[ ! -x $program ]]; then
  stage=$(mktemp -d .tools/models.XXXXXXXX)
  trap 'rm -rf "$stage"' EXIT
  "$compiler" -I "$host" -L "$host" -Xlinker -rpath -Xlinker "$host" \
    scripts/prepare-models.swift -o "$stage/models"
  mv "$stage/models" "$program"
fi
if [[ $# -gt 0 ]]; then "$program" "$@"; fi
