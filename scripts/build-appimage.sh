#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -f "$HOME/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

# Stabilny katalog wyjścia w repo (nadpisuje CARGO_TARGET_DIR z IDE/sandbox).
export CARGO_TARGET_DIR="$PWD/src-tauri/target"

KEY="${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.tauri/lego-warehouse.key}"
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" && -f "$KEY" ]]; then
  export TAURI_SIGNING_PRIVATE_KEY="$KEY"
fi
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
if [[ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
  echo "Brak TAURI_SIGNING_PRIVATE_KEY (albo $HOME/.tauri/lego-warehouse.key)." >&2
  echo "createUpdaterArtifacts wymaga podpisu — updater nie zbuduje się." >&2
  exit 1
fi

npm run build:appimage

BUNDLE_DIR="$CARGO_TARGET_DIR/release/bundle/appimage"
mkdir -p dist-app
shopt -s nullglob
copied=0
for file in "$BUNDLE_DIR"/*.AppImage; do
  cp -f "$file" dist-app/
  echo "AppImage: $PWD/dist-app/$(basename "$file")"
  copied=1
done
if [[ "$copied" -eq 0 ]]; then
  echo "Nie znaleziono AppImage w: $BUNDLE_DIR" >&2
  exit 1
fi
