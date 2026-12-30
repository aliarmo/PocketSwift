#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .tools
cd .tools
download() {
  if [[ ! -f $1 ]]; then
    curl -fL --retry 3 "$2" -o "$1.part"
    mv "$1.part" "$1"
  fi
  echo "$3  $1" | shasum -a 256 -c -
}
bundle=swift-wasm-6.3-RELEASE-wasm32-unknown-wasip1.artifactbundle
if [[ ! -d "$bundle" ]]; then
  download sdk.zip "https://github.com/swiftwasm/swift/releases/download/swift-wasm-6.3-RELEASE/$bundle.zip" 6704d137e532f1ac31eafedd80658f9ee61239f2b6291216a02da32361ea9dcb
  unzip -q sdk.zip
fi
if [[ -n ${SWIFTC:-} ]]; then
  compiler=$SWIFTC
elif [[ $(uname) == Darwin ]]; then
  compiler="$PWD/swift/swift-6.3-RELEASE-osx-package.pkg/Payload/usr/bin/swiftc"
  if [[ ! -x $compiler ]]; then
    download swift.pkg https://download.swift.org/swift-6.3-release/xcode/swift-6.3-RELEASE/swift-6.3-RELEASE-osx.pkg fde42bff2e187da88f72033987be9613df1065e0ba5a629bc2c3c19688d09cbd
    pkgutil --check-signature swift.pkg
    pkgutil --expand-full swift.pkg swift
  fi
else
  compiler=$(command -v swiftc)
fi
"$compiler" --version
echo "$compiler" > compiler
download sqlite-amalgamation-3550000.zip https://sqlite.org/2026/sqlite-amalgamation-3550000.zip c3408626159420e3096ff78825648787eb92e3e1250ecbae1ea096cfeb1fd782
