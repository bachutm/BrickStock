#!/usr/bin/env bash
# Jedyna ścieżka wydania: build AppImage + GitHub Release + latest.json (auto-update).
# Treść release = changelog.txt + changelog.en.txt + changelog.de.txt, każdy w <details>.
# Odpalaj: ./scripts/update.sh  (nie: sh update.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== BrickStock update.sh =="

REPO="${GITHUB_REPO:-bachutm/BrickStock}"

if ! command -v gh >/dev/null; then
  echo "STOP: brak GitHub CLI (gh)."
  echo "Zainstaluj:  sudo dnf install gh"
  echo "Potem:       gh auth login"
  exit 1
fi
for f in changelog.txt changelog.en.txt changelog.de.txt; do
  if [[ ! -s "$f" ]]; then
    echo "STOP: brak albo pusty $f — wpisz opis zmian tej wersji."
    exit 1
  fi
done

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

# Tag tej wersji już jest na GitHubie — to nie jest nowe wydanie. Podbij patch i idź dalej.
if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
  echo "Release $TAG już jest. Podbijam patch."
  DATE="$(date +%F)"
  VERSION="$(VERSION="$VERSION" DATE="$DATE" node <<'NODE'
const fs = require("fs");
const from = process.env.VERSION;
const match = from.match(/^(\d+)\.(\d+)\.(\d+)$/);
if (!match) {
  console.error("STOP: wersja nie jest X.Y.Z: " + from);
  process.exit(1);
}
const next = `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
const date = process.env.DATE;

function replaceAll(path, needle, replacement) {
  const raw = fs.readFileSync(path, "utf8");
  if (!raw.includes(needle)) {
    console.error("STOP: brak " + JSON.stringify(needle) + " w " + path);
    process.exit(1);
  }
  fs.writeFileSync(path, raw.split(needle).join(replacement));
}

const jsonNeedle = `"version": "${from}"`;
const jsonNext = `"version": "${next}"`;
replaceAll("src-tauri/tauri.conf.json", jsonNeedle, jsonNext);
replaceAll("package.json", jsonNeedle, jsonNext);
replaceAll("package-lock.json", jsonNeedle, jsonNext);
replaceAll("src/lib/appMeta.ts", `APP_VERSION = "${from}"`, `APP_VERSION = "${next}"`);
const metaPath = "src/lib/appMeta.ts";
const meta = fs.readFileSync(metaPath, "utf8");
const dated = meta.replace(/APP_RELEASE_DATE = "[^"]+"/, `APP_RELEASE_DATE = "${date}"`);
if (dated === meta) {
  console.error("STOP: brak APP_RELEASE_DATE w " + metaPath);
  process.exit(1);
}
fs.writeFileSync(metaPath, dated);
replaceAll("src-tauri/Cargo.toml", `version = "${from}"`, `version = "${next}"`);
replaceAll(
  "Cargo.lock",
  `name = "lego-warehouse"\nversion = "${from}"`,
  `name = "lego-warehouse"\nversion = "${next}"`,
);
console.log(next);
NODE
)"
  TAG="v${VERSION}"
  if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
    echo "STOP: $TAG też już jest. Podbij wersję ręcznie."
    exit 1
  fi
  echo "Nowa wersja $TAG ($(date +%F))"
fi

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
NOTES="$(mktemp)"
trap 'rm -f "$NOTES"' EXIT
VERSION="$VERSION" TAG="$TAG" REPO="$REPO" NOTES="$NOTES" \
  APPIMAGE_NAME="$(basename "$APPIMAGE")" SIG_PATH="$SIG" OUT="$LATEST" \
  node <<'NODE'
const fs = require("fs");
// GitHub w nazwie assetu zamienia spację na kropkę.
const name = process.env.APPIMAGE_NAME.replace(/ /g, ".");
const pl = fs.readFileSync("changelog.txt", "utf8").trim();
const sections = [
  ["Polski", pl],
  ["English", fs.readFileSync("changelog.en.txt", "utf8").trim()],
  ["Deutsch", fs.readFileSync("changelog.de.txt", "utf8").trim()],
];
fs.writeFileSync(
  process.env.NOTES,
  sections
    .map(([title, body]) => `<details>\n<summary>${title}</summary>\n\n${body}\n\n</details>`)
    .join("\n\n") + "\n",
);
const notes = pl;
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
echo "Changelog (GitHub Release):"
cat "$NOTES"
echo
echo "Pliki:"
printf '  %s\n' "${ASSETS[@]}"

GH_CREATE=(release create "$TAG" --repo "$REPO" --title "BrickStock $TAG" --notes-file "$NOTES")
if git rev-parse --verify HEAD >/dev/null 2>&1; then
  :
else
  echo "Uwaga: lokalnie zero commitów. Tag wskaże branch main na GitHubie."
  GH_CREATE+=(--target main)
fi

gh "${GH_CREATE[@]}" "${ASSETS[@]}"

echo "OK $TAG — https://github.com/${REPO}/releases/tag/${TAG}"
echo "Windows: GitHub Actions → windows.yml na tym samym tagu. Dopisze windows-x86_64 do latest.json."
