# Prebuilt tools for Apple silicon Macs, attached to a GitHub release.
# scripts/pack-tools.sh creates the archives and updates the values below.
tools_url="${POCKET_TOOLS_URL:-https://github.com/aliarmo/PocketSwift/releases/download/tools-1}"
swift_sha=d85bcf90f83a915bd33148b8df7e5a9439983466b79b05cd9c90a507e2f9ebfd
rust_key=bcfd7b3c4f5e7f7c
rust_sha=c738a7705be3cd3bf3f7362394862b6be0a908d9d50d008bb8ed615ad9f01b87

# Identifies the Rust sources and build flags. Any edit changes it.
rust_sources() {
  { cat rust.sh; find scene -name target -prune -o -type f \( -name '*.rs' -o -name 'Cargo.*' \) -print | LC_ALL=C sort | while read -r file; do printf '%s\n' "$file"; cat "$file"; done; } | shasum -a 256 | cut -c1-16
}

# fetch <file> <url> <sha256>
fetch() {
  if [[ ! -f $1 ]]; then
    curl -fL --retry 3 --progress-bar "$2" -o "$1.part" || return 1
    [[ -s $1.part ]] || return 1
    mv "$1.part" "$1"
  fi
  if ! echo "$3  $1" | shasum -a 256 -c - >/dev/null; then
    rm -f "$1"
    echo "The checksum of $2 does not match. The file was deleted." >&2
    return 2
  fi
}

# unpack <archive> <folder>. The folder only appears once it is complete.
unpack() {
  rm -rf "$2.part"
  mkdir -p "$2.part"
  tar -xf "$1" -C "$2.part"
  mv "$2.part" "$2"
  rm "$1"
}
