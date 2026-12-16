#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -f "$HOME/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

echo "== JS =="
npm test
echo "== Rust =="
npm run test:rust
echo "== Frontend build =="
npm run build
echo "== Cargo check =="
cargo check -p lego-warehouse
echo "Wszystkie testy etapu 10 OK."
