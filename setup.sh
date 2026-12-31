#!/usr/bin/env bash
# Download the Swift compiler and the WebAssembly SDK into .tools. Safe to run
# again: finished steps are skipped. Set POCKET_SWIFT=official to use the
# complete Swift.org package, or SWIFTC to use your own Swift 6.3.
set -euo pipefail
cd "$(dirname "$0")"
source scripts/tools.sh
mkdir -p .tools
cd .tools
bundle=swift-wasm-6.3-RELEASE-wasm32-unknown-wasip1.artifactbundle
if [[ ! -d $bundle ]]; then
  echo 'Downloading the Swift WebAssembly SDK (75 MB)'
  fetch sdk.zip "https://github.com/swiftwasm/swift/releases/download/swift-wasm-6.3-RELEASE/$bundle.zip" 6704d137e532f1ac31eafedd80658f9ee61239f2b6291216a02da32361ea9dcb
  unzip -q sdk.zip
  rm sdk.zip
fi
slim="$PWD/swift-6.3-macos-arm64/usr/bin/swiftc"
official="$PWD/swift/swift-6.3-RELEASE-osx-package.pkg/Payload/usr/bin/swiftc"
if [[ -n ${SWIFTC:-} ]]; then
  compiler=$SWIFTC
elif [[ $(uname) != Darwin ]]; then
  compiler=$(command -v swiftc) || {
    echo 'Install Swift 6.3 from https://www.swift.org/install first, or set SWIFTC.' >&2
    exit 1
  }
elif [[ ${POCKET_SWIFT:-} == official || $(uname -m) != arm64 || ( -x $official && ! -x $slim ) ]]; then
  compiler=$official
  if [[ ! -x $compiler ]]; then
    echo 'Downloading the complete Swift.org toolchain (1.5 GB)'
    fetch swift.pkg https://download.swift.org/swift-6.3-release/xcode/swift-6.3-RELEASE/swift-6.3-RELEASE-osx.pkg fde42bff2e187da88f72033987be9613df1065e0ba5a629bc2c3c19688d09cbd
    pkgutil --check-signature swift.pkg
    pkgutil --expand-full swift.pkg swift
    rm swift.pkg
  fi
else
  compiler=$slim
  if [[ ! -x $compiler ]]; then
    echo 'Downloading the Swift compiler (130 MB)'
    fetch swift.tar.xz "$tools_url/swift-6.3-macos-arm64.tar.xz" "$swift_sha" || {
      echo 'Could not get the Swift compiler. Try again, or run: POCKET_SWIFT=official npm start' >&2
      exit 1
    }
    unpack swift.tar.xz swift-6.3-macos-arm64
  fi
fi
if [[ $(cat compiler 2>/dev/null) != "$compiler" ]]; then
  version=$("$compiler" --version 2>&1)
  echo "$version"
  if [[ ! $version =~ Swift\ version\ 6\.3(\.0)?[^.0-9] ]]; then
    echo 'PocketSwift needs exactly Swift 6.3. Its WebAssembly SDK does not load in 6.3.1 or later. Set SWIFTC to a Swift 6.3 compiler.' >&2
    exit 1
  fi
  echo "$compiler" > compiler
fi
fetch sqlite-amalgamation-3550000.zip https://sqlite.org/2026/sqlite-amalgamation-3550000.zip c3408626159420e3096ff78825648787eb92e3e1250ecbae1ea096cfeb1fd782
