#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sdk=(.tools/*.artifactbundle/6.3-RELEASE-*/wasm32-unknown-wasip1)
compiler="${SWIFTC:-$(cat .tools/compiler)}"
# Each Swift input is built as a complete module and cached by this project.
# Swift's incremental object cache adds a per-build section to WASM that is
# unused by the linker and prevents otherwise identical offline packages.
options=(-target wasm32-unknown-wasip1 -sdk "$sdk/WASI.sdk"
  -Xfrontend -disable-incremental-llvm-codegen
  -resource-dir "$sdk/swift.xctoolchain/usr/lib/swift_static" -static-stdlib
  -D POCKET_PREVIEW -enable-experimental-feature Extern -enable-bare-slash-regex
  -O -parse-as-library -whole-module-optimization -swift-version 5)

# Build the bridge once per toolchain/source revision. Publish only complete modules.
driver=.tools/scene-target/release/swift-build
key=$({ printf '%s\n' "$compiler" "$sdk"; "$compiler" --version; cat runtime/*.swift compile.sh scene/src/bin/{calendar-data,swift-build}.rs scene/wasm.rs; } | shasum -a 256 | cut -d' ' -f1)
module=".tools/bridge-$key"
if [[ ! -s $module/SwiftUI.o || ! -s $module/SwiftUI.swiftmodule ]]; then
  work=$(mktemp -d .tools/build.XXXXXXXX)
  trap 'rm -r "$work"' EXIT
  "$driver" bridge "$module" "$work" "$compiler" "${options[@]}" -module-name SwiftUI -enable-testing \
    -emit-module -emit-module-path "$work/SwiftUI.swiftmodule" -c runtime/*.swift -o "$work/SwiftUI.o"
fi
# Calendar-only builds can skip unrelated dictionaries and collations.
# Build a separate object, never edit the Swift SDK. Publish it atomically.
prepare_calendar_data() (
  local tools temp input
  tools=$(dirname "$(command -v "$compiler")") || return 1
  input="$sdk/swift.xctoolchain/usr/lib/swift_static/wasi/lib_FoundationICU.a"
  temp=$(mktemp -d .tools/calendar.XXXXXXXX) || return 1
  trap 'rm -rf "$temp"' EXIT
  "$tools/llvm-ar" p "$input" icu_packaged_data.cpp.obj > "$temp/icu.o" || return 1
  .tools/scene-target/release/calendar-data "$temp/icu.o" "$temp/calendar.dat" || return 1
  cat > "$temp/calendar.c" <<'END'
__attribute__((aligned(16))) const unsigned char icudt76_dat[] = {
#embed "calendar.dat"
};
END
  "$tools/clang" --target=wasm32-unknown-wasip1 -std=c23 -c "$temp/calendar.c" -o "$temp/calendar.o" || return 1
  mv "$temp/calendar.o" "$module/calendar.o"
)
if [[ $1 == --prepare ]]; then
  if [[ -s .tools/sqlite-amalgamation-3550000.zip ]]; then
    bash scripts/sqlite.sh "$compiler" "$sdk" >/dev/null
  fi
  if [[ ! -f $module/calendar.o ]] && ! prepare_calendar_data; then
    echo 'Using the full SDK internationalization data.' >&2
  fi
  exit 0
fi

if [[ ! -f $1/release-configuration ]]; then options+=(-D DEBUG); fi
if [[ -d $1/Sources ]]; then
  inputs=("$1"/Sources/*.swift)
  if [[ -f $1/calendar-only && -f $module/calendar.o ]]; then inputs+=("$module/calendar.o"); fi
else
  # Support already-running single-file dev servers during upgrades.
  { printf '@testable import SwiftUI\n#sourceLocation(file: "App.swift", line: 1)\n'; cat "$1/App.swift"; } > "$1/PreviewApp.swift"
  inputs=("$1/PreviewApp.swift")
fi
if [[ -f "$1/sqlite" ]]; then
  sqlite=$(bash scripts/sqlite.sh "$compiler" "$sdk")
  options+=(-I "$sqlite")
  inputs+=("$sqlite/sqlite3.o")
fi
if [[ -d "$1/Libraries" ]]; then
  # The host driver schedules independent source modules together. Keep
  # object order stable at link time regardless of which compiler finished first.
  mkdir -p "$1/Modules"
  options+=(-I "$1/Modules")
  previous=''
  plan=''
  for folder in "$1"/Libraries/*; do
    library=${folder##*.}
    [[ $library == _NumericsShims || $library =~ ^[A-Za-z][A-Za-z0-9_]{0,63}$ ]] || exit 1
    inputs+=("$1/Modules/$library.o")
    plan+="$library $previous"$'\n'
    previous=$library
  done
  # An older, already running editor only provides the ordered folders.
  [[ -f "$1/Modules/plan" ]] || printf '%s' "$plan" > "$1/Modules/plan"
  "$driver" libraries "$1" "$key" "$compiler" "${options[@]}" -I "$module"
fi
# Swift takes the last optimization setting. Apply the app mode separately
# from library options so the prebuilt SwiftUI bridge always stays optimized.
if [[ -f "$1/fast-preview" ]]; then options+=(-Onone); fi
# Nested result builders can exhaust the WASI default (128 KiB) before
# Swift allocates the first frame. Put the stack below static data so a
# downward overflow traps instead of corrupting the allocator's metadata.
"$compiler" "${options[@]}" -I "$module" \
  -Xlinker -z -Xlinker stack-size=2097152 -Xlinker --stack-first -Xlinker --global-base=2097152 \
  -Xclang-linker "-resource-dir=$sdk/swift.xctoolchain/usr/lib/clang" -Xclang-linker -mexec-model=reactor \
  -Xlinker --export=scene_ptr -Xlinker --export=scene_len -Xlinker --export=input_ptr -Xlinker --export=restore_default -Xlinker --export=tune -Xlinker --export=preferred_scheme -Xlinker --export=install_strings \
  -Xlinker --export=measure -Xlinker --export=measure_plot -Xlinker --export=animation_ms -Xlinker --export=motion_ptr -Xlinker --export=wakeup_ms -Xlinker --export=configure_display -Xlinker --export=dispatch_event -Xlinker --export=boot \
  -Xlinker --strip-all "$module/SwiftUI.o" "${inputs[@]}" -o "$1/app.wasm"
