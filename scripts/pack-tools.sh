#!/usr/bin/env bash
# Create the archives for the tools release from the official Swift.org
# toolchain and this checkout's Rust sources, then update scripts/tools.sh.
#
#   POCKET_SWIFT=official npm run setup
#   bash scripts/pack-tools.sh          # both archives
#   bash scripts/pack-tools.sh rust     # after a Rust change
#
# Upload dist/tools/* to the release named in scripts/tools.sh before pushing.
# Needs an Apple silicon Mac, Rust, the Command Line Tools and xz.
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/tools.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p dist/tools

# Same input, same archive: fixed order, owner and time.
pack() {
  (cd "$1" && find . -exec touch -h -t 202601010000 {} + &&
    find . ! -type d | LC_ALL=C sort | tar --no-xattrs --uid 0 --gid 0 --uname root --gname wheel -cf - -T -) | xz -T4 -6 > "$2"
}
record() {
  sed -i '' "s/^$1=.*/$1=$2/" scripts/tools.sh
}
digest() { shasum -a 256 "$1" | cut -d' ' -f1; }

if [[ ${1:-all} == all ]]; then
  from=.tools/swift/swift-6.3-RELEASE-osx-package.pkg/Payload/usr
  to="$work/swift/usr"
  [[ -x $from/bin/swiftc ]] || { echo 'Run POCKET_SWIFT=official npm run setup first.' >&2; exit 1; }
  mkdir -p "$to/bin" "$to/lib/swift/macosx" "$to/share/swift"
  # The compiler, the C compiler for SQLite and calendar data, and the linker.
  for name in swiftc swift-driver swift-frontend swift-autolink-extract clang clang-21 lld wasm-ld llvm-ar; do
    cp -a "$from/bin/$name" "$to/bin/"
  done
  cp -a "$from/lib/clang" "$to/lib/"
  rm -rf "$to"/lib/clang/*/lib/darwin
  cp -a "$from/lib/swift/host" "$from/lib/swift/shims" "$to/lib/swift/"
  if [[ -d $from/lib/swift/apinotes ]]; then cp -a "$from/lib/swift/apinotes" "$to/lib/swift/"; fi
  cp -a "$from"/lib/swift/macosx/*.dylib "$to/lib/swift/macosx/"
  cp -a "$from"/lib/libSwift*.dylib "$from/lib/libswiftDemangle.dylib" "$to/lib/"
  cp "$from/share/swift/LICENSE.txt" "$to/share/swift/"
  # Keep only the Apple silicon half. Each half carries its own signature.
  find "$to" -type f -size +16k | while read -r file; do
    if lipo -archs "$file" 2>/dev/null | grep -q 'x86_64 arm64'; then
      lipo "$file" -thin arm64 -output "$file.thin"
      chmod "$(stat -f %Lp "$file")" "$file.thin"
      mv "$file.thin" "$file"
    fi
  done
  pack "$work/swift" dist/tools/swift-6.3-macos-arm64.tar.xz
  record swift_sha "$(digest dist/tools/swift-6.3-macos-arm64.tar.xz)"
fi

POCKET_RUST=source bash rust.sh
mkdir -p "$work/rust/bin" "$work/rust/wasm"
cp .tools/scene-target/release/{calendar-data,swift-build,preview-build} "$work/rust/bin/"
cp dist/{scene,host,archive,pdf,artwork}.wasm "$work/rust/wasm/"
cp notices/Rust.txt "$work/rust/LICENSE-Rust.txt"
cp LICENSE "$work/rust/"
if grep -raq "$HOME" "$work/rust"; then
  echo 'The Rust binaries contain a path from this computer.' >&2
  exit 1
fi
key=$(rust_sources)
pack "$work/rust" "dist/tools/rust-$key.tar.xz"
record rust_key "$key"
record rust_sha "$(digest "dist/tools/rust-$key.tar.xz")"
ls -lh dist/tools
