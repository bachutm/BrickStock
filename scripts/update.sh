#!/usr/bin/env bash
# Jedyna ścieżka wydania: build AppImage + GitHub Release + latest.json (auto-update).
# Treść release (user-facing) = changelog.txt, 1:1, bez dopisków.
# Odpalaj: ./scripts/update.sh  (nie: sh update.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== LEGO Warehouse update.sh =="

CHANGELOG="${CHANGELOG:-changelog.txt}"
REPO="${GITHUB_REPO:-bachutm/Lego-Warehouse}"

if ! command -v gh >/dev/null; then
  echo "STOP: brak GitHub CLI (gh)."
  echo "Zainstaluj:  sudo dnf install gh"
  echo "Potem:       gh auth login"
  exit 1
fi
if [[ ! -f "$CHANGELOG" ]]; then
  echo "STOP: brak $CHANGELOG — wpisz opis zmian tej wersji."
  exit 1
fi
if [[ ! -s "$CHANGELOG" ]]; then
  echo "STOP: $CHANGELOG jest pusty."
  exit 1
fi

VERSION="$(node -p "JSON.parse(require('fs').readFileSync('src-tauri/tauri.conf.json','utf8')).version")"
PKG="$(node -p "require('./package.json').version")"
META="$(node -p "require('fs').readFileSync('src/lib/appMeta.ts','utf8').match(/APP_VERSION = \"([^\"]+)\"/)[1]")"
if [[ "$VERSION" != "$PKG" || "$VERSION" != "$META" ]]; then
  echo "STOP: wersje się rozjechały:"
  echo "  src-tauri/tauri.conf.json  $VERSION"
  echo "  package.json               $PKG"
  echo "  src/lib/appMeta.ts         $META"
  exit 1
fi

TAG="v${VERSION}"

if [[ "${SKIP_BUILD:-}" != "1" ]]; then
  ./scripts/build-appimage.sh
fi

# Zawsze katalog z tego repo (build-appimage.sh też go wymusza).
BUNDLE="$PWD/src-tauri/target/release/bundle/appimage"
shopt -s nullglob
APPIMAGE=""
for file in "$BUNDLE"/*.AppImage; do
  APPIMAGE="$file"
done
if [[ -z "$APPIMAGE" || ! -f "$APPIMAGE" ]]; then
  echo "STOP: brak AppImage w $BUNDLE"
  echo "Odpal bez SKIP_BUILD albo zbuduj ./scripts/build-appimage.sh"
  exit 1
fi
SIG="${APPIMAGE}.sig"
if [[ ! -f "$SIG" ]]; then
  echo "STOP: brak podpisu $SIG"
  echo "Potrzebny ~/.tauri/lego-warehouse.key (albo TAURI_SIGNING_PRIVATE_KEY) przy buildzie."
  exit 1
fi

LATEST="$BUNDLE/latest.json"
VERSION="$VERSION" TAG="$TAG" REPO="$REPO" CHANGELOG="$CHANGELOG" \
  APPIMAGE_NAME="$(basename "$APPIMAGE")" SIG_PATH="$SIG" OUT="$LATEST" \
  node <<'NODE'
const fs = require("fs");
const name = process.env.APPIMAGE_NAME;
const notes = fs.readFileSync(process.env.CHANGELOG, "utf8").trim();
const signature = fs.readFileSync(process.env.SIG_PATH, "utf8").trim();
const url = `https://github.com/${process.env.REPO}/releases/download/${process.env.TAG}/${encodeURIComponent(name)}`;
const platform = { url, signature };
fs.writeFileSync(
  process.env.OUT,
  JSON.stringify(
    {
      version: process.env.VERSION,
      notes,
      pub_date: new Date().toISOString(),
      platforms: {
        "linux-x86_64": platform,
        "linux-x86_64-appimage": platform,
      },
    },
    null,
    2,
  ) + "\n",
);
NODE
echo "Zapisano $LATEST"

ASSETS=()
for file in \
  "$APPIMAGE" \
  "$SIG" \
  "$LATEST" \
  "$BUNDLE"/*.AppImage.tar.gz
do
  [[ -f "$file" ]] || continue
  ASSETS+=("$file")
done

echo "Wersja $TAG"
echo "Changelog (GitHub Release, 1:1):"
cat "$CHANGELOG"
echo
echo "Pliki:"
printf '  %s\n' "${ASSETS[@]}"

if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
  echo "STOP: release $TAG już jest. Podbij wersję albo usuń tag."
  exit 1
fi

GH_CREATE=(release create "$TAG" --repo "$REPO" --title "LEGO Warehouse $TAG" --notes-file "$CHANGELOG")
if git rev-parse --verify HEAD >/dev/null 2>&1; then
  :
else
  echo "Uwaga: lokalnie zero commitów. Tag wskaże branch main na GitHubie."
  GH_CREATE+=(--target main)
fi

gh "${GH_CREATE[@]}" "${ASSETS[@]}"

echo "OK $TAG — https://github.com/${REPO}/releases/tag/${TAG}"
