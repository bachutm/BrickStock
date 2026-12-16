#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -f "$HOME/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi
# rustc 1.100 ICE na zepsutym incremental (sandbox/agent vs lokalny cargo).
rm -rf target/debug/incremental rustc-ice-*.txt src-tauri/rustc-ice-*.txt
npm run dev:app
