#!/usr/bin/env bash
# Build the official amalgamation for this Swift toolchain's WASI target.
# No host libraries, project-supplied C flags or network access at compile time.
set -euo pipefail
cd "$(dirname "$0")/.."
compiler=$1
sdk=$2
archive=.tools/sqlite-amalgamation-3550000.zip
digest=c3408626159420e3096ff78825648787eb92e3e1250ecbae1ea096cfeb1fd782
clang="$(dirname "$compiler")/clang"
if [[ ! -x $clang ]]; then clang=$(command -v clang); fi
hash=$({ printf '%s\n' "$sdk" "$clang"; "$clang" --version; cat scripts/sqlite.sh web/system-sqlite.js; } | shasum -a 256 | cut -d' ' -f1)
out=.tools/sqlite-$hash
if [[ ! -s "$out/sqlite3.o" ]]; then
  if [[ ! -f $archive ]]; then
    echo 'SQLite3 needs the pinned WASI sources. Run npm run setup once.' >&2
    exit 1
  fi
  printf '%s  %s\n' "$digest" "$archive" | shasum -a 256 -c - >&2
  work=$(mktemp -d .tools/sqlite.XXXXXXXX)
  trap 'rm -r "$work"' EXIT
  unzip -q -j "$archive" '*/sqlite3.h' '*/sqlite3.c' -d "$work"
  printf 'module SQLite3 [system] { header "sqlite3.h" export * }\n' > "$work/module.modulemap"
  node --input-type=module -e 'import {sqliteHeader} from "./web/system-sqlite.js"; process.stdout.write(sqliteHeader)' > "$work/CSQLite.h"
  printf 'module CSQLite [system] { header "CSQLite.h" export * }\n' >> "$work/module.modulemap"
  # A single app worker owns each session. Its preopened virtual volumes
  # cannot share memory-mapped pages, WAL files or dynamic libraries.
  "$clang" --target=wasm32-unknown-wasip1 --sysroot="$sdk/WASI.sdk" -Oz \
    -fvisibility=hidden -ffunction-sections -fdata-sections -DNDEBUG \
    -DSQLITE_THREADSAFE=0 -DSQLITE_TEMP_STORE=3 -DSQLITE_OMIT_LOAD_EXTENSION \
    -DSQLITE_OMIT_SHARED_CACHE -DSQLITE_OMIT_WAL -DSQLITE_DEFAULT_SYNCHRONOUS=0 \
    -DSQLITE_DEFAULT_MEMSTATUS=0 -DSQLITE_DEFAULT_CACHE_SIZE=-1024 -DSQLITE_MAX_MMAP_SIZE=0 \
    -DSQLITE_USE_URI=1 -DSQLITE_ENABLE_FTS5 -DSQLITE_ENABLE_RTREE -DSQLITE_ENABLE_MATH_FUNCTIONS \
    -c "$work/sqlite3.c" -o "$work/sqlite3.o"
  mkdir -p "$out"
  mv "$work/sqlite3.h" "$work/CSQLite.h" "$work/module.modulemap" "$out/"
  mv "$work/sqlite3.o" "$out/"
fi
printf '%s\n' "$out"
