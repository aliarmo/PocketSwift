#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
target=wasm32-unknown-unknown
source scripts/tools.sh
# Use the prebuilt modules while the Rust sources are unchanged, so previews
# need neither Rust nor Apple's Command Line Tools. POCKET_RUST=source skips this.
if [[ ${1:-} != test && ${POCKET_RUST:-} != source && $(uname -sm) == 'Darwin arm64' && $(rust_sources) == "$rust_key" ]]; then
  prebuilt=".tools/rust-$rust_key"
  if [[ ! -d $prebuilt ]]; then
    mkdir -p .tools
    if fetch .tools/rust.tar.xz "$tools_url/rust-$rust_key.tar.xz" "$rust_sha"; then
      unpack .tools/rust.tar.xz "$prebuilt"
    else
      echo 'Prebuilt Rust modules are not available. Building them here.' >&2
    fi
  fi
  if [[ -d $prebuilt ]]; then
    mkdir -p dist .tools/scene-target/release
    # Replace files instead of writing into a program that may be running.
    for file in "$prebuilt"/bin/* "$prebuilt"/wasm/*; do
      case $file in */bin/*) to=.tools/scene-target/release ;; *) to=dist ;; esac
      to+="/${file##*/}"
      cmp -s "$file" "$to" || { cp "$file" "$to.part" && mv "$to.part" "$to"; }
    done
    exit 0
  fi
fi
# Prefer a compatible existing installation. Never add components to the user's default toolchain.
has_target() {
  command -v cargo >/dev/null && command -v rustc >/dev/null &&
    [[ -d $(rustc --target "$target" --print target-libdir) ]]
}
if [[ -x .tools/cargo/bin/cargo ]] || ! has_target; then
  export RUSTUP_HOME="$PWD/.tools/rustup" CARGO_HOME="$PWD/.tools/cargo"
  export PATH="$CARGO_HOME/bin:$PATH"
  if [[ ! -x $CARGO_HOME/bin/cargo ]]; then
    mkdir -p .tools
    curl -fsSL --retry 3 --proto '=https' --tlsv1.2 https://sh.rustup.rs -o .tools/install-rust
    sh .tools/install-rust -y --no-modify-path --profile minimal --default-toolchain 1.88.0 --target "$target"
  fi
  if ! has_target; then rustup target add "$target"; fi
fi
export CARGO_TARGET_DIR="$PWD/.tools/scene-target"
mkdir -p "$CARGO_TARGET_DIR"
if [[ ${1:-} == test ]]; then
  rustc --edition 2021 --test scene/src/pdf.rs -o "$CARGO_TARGET_DIR/pdf-test"
  "$CARGO_TARGET_DIR/pdf-test"
  rustc --edition 2021 --test scene/src/archive.rs -o "$CARGO_TARGET_DIR/archive-test"
  "$CARGO_TARGET_DIR/archive-test"
  cargo test --manifest-path scene/host/Cargo.toml --locked --offline
  cargo test --manifest-path scene/Cargo.toml --locked --offline
else
  cargo build --lib --manifest-path scene/Cargo.toml --target "$target" --release --locked --offline
  cargo build --manifest-path scene/Cargo.toml --bin calendar-data --bin swift-build --release --locked --offline
  if [[ $(uname -s) == Darwin && $(uname -m) == arm64 ]]; then
    cargo build --manifest-path scene/Cargo.toml --bin preview-build --release --locked --offline
  fi
  cargo build --lib --manifest-path scene/host/Cargo.toml --target "$target" --release --locked --offline
  mkdir -p dist
  if [[ ! -f dist/archive.wasm || scene/src/archive.rs -nt dist/archive.wasm || scene/src/pdf_flate.rs -nt dist/archive.wasm || rust.sh -nt dist/archive.wasm ]]; then
    rustc --edition 2021 --target "$target" --crate-type cdylib \
      -C opt-level=3 -C lto -C panic=abort -C strip=symbols scene/src/archive.rs -o "$CARGO_TARGET_DIR/archive.wasm"
    cp "$CARGO_TARGET_DIR/archive.wasm" dist/archive.wasm
  fi
  for component in pdf artwork; do
    output="dist/$component.wasm"
    if [[ ! -f "$output" || scene/src/pdf.rs -nt "$output" || scene/src/pdf_flate.rs -nt "$output" || scene/src/pdf_layout.rs -nt "$output" || scene/src/pdf_read.rs -nt "$output" || scene/src/pdf_art.rs -nt "$output" || rust.sh -nt "$output" ]]; then
      rustc --edition 2021 --target "$target" --crate-type cdylib --cfg "pocket_$component" \
        -C opt-level=z -C lto -C panic=abort -C strip=symbols scene/src/pdf.rs -o "$CARGO_TARGET_DIR/$component.wasm"
      cp "$CARGO_TARGET_DIR/$component.wasm" "$output"
    fi
  done
  cp "$CARGO_TARGET_DIR/$target/release/pocket_host.wasm" dist/host.wasm
  cp "$CARGO_TARGET_DIR/$target/release/pocket_scene.wasm" dist/scene.wasm
fi
