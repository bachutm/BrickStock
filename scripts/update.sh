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

if [[ ! -t 0 ]]; then
  echo "STOP: odpal w terminalu: ./scripts/update.sh"
  exit 1
fi

bump_patch() {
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
if (!/APP_RELEASE_DATE = "[^"]+"/.test(meta)) {
  console.error("STOP: brak APP_RELEASE_DATE w " + metaPath);
  process.exit(1);
}
const dated = meta.replace(/APP_RELEASE_DATE = "[^"]+"/, `APP_RELEASE_DATE = "${date}"`);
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
}

delete_newest() {
  local tag confirm
  tag="$(gh release list --repo "$REPO" --limit 1 --json tagName --jq '.[0].tagName // empty')"
  if [[ -z "$tag" ]]; then
    echo "Nie ma wydań."
    return
  fi
  echo "Usunę wydanie i tag $tag. Kod na main zostaje."
  read -r -p "Wpisz $tag żeby potwierdzić: " confirm
  if [[ "$confirm" != "$tag" ]]; then
    echo "Anulowane."
    return
  fi
  gh release delete "$tag" --repo "$REPO" --yes --cleanup-tag
  echo "Usunięte: $tag"
}

commit_push() {
  local msg
  if [[ -z "$(git status --porcelain)" ]]; then
    echo "Nie ma zmian do commita."
    return
  fi
  git status -sb
  read -r -p "Opis commita (pusty = anuluj): " msg
  if [[ -z "$msg" ]]; then
    echo "Anulowane."
    return
  fi
  git add -A
  if git diff --cached --name-only | grep -E '(^|/)\.env$|credentials\.json$' >/dev/null; then
    echo "STOP: w commicie jest plik z sekretem. Nic nie wysyłam."
    git reset
    return
  fi
  local name email
  name="$(git log -1 --format='%an')"
  email="$(git log -1 --format='%ae')"
  if [[ -z "$name" || -z "$email" ]]; then
    echo "STOP: brak autora w ostatnim commicie. Nic nie wysyłam."
    git reset
    return
  fi
  GIT_AUTHOR_NAME="$name" GIT_AUTHOR_EMAIL="$email" \
    GIT_COMMITTER_NAME="$name" GIT_COMMITTER_EMAIL="$email" \
    git commit -m "$msg"
  git push origin HEAD:main
  echo "Wysłane na main."
}

MODE=""
while [[ -z "$MODE" ]]; do
  echo
  echo "Wersja w plikach: $TAG"
  if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
    echo "GitHub: $TAG jest."
  else
    echo "GitHub: $TAG nie ma."
  fi
  echo "1  wrzuć $TAG bez podbijania numeru"
  echo "2  podbij patch i wrzuć nowszą"
  echo "3  usuń najnowsze wydanie"
  echo "4  commit i push na main"
  echo "5  koniec"
  read -r -p "Wybór [1-5]: " CHOICE
  case "$CHOICE" in
    1) MODE=same ;;
    2) MODE=bump ;;
    3) delete_newest ;;
    4) commit_push ;;
    5) exit 0 ;;
    *) echo "Wpisz 1, 2, 3, 4 albo 5." ;;
  esac
done

REPLACE_TAG=0
if [[ "$MODE" == "bump" ]]; then
  if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
    echo "Release $TAG już jest. Podbijam patch."
    bump_patch
    if gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
      echo "STOP: $TAG też już jest. Podbij wersję ręcznie."
      exit 1
    fi
    echo "Nowa wersja $TAG ($(date +%F))"
  else
    echo "Na GitHubie nie ma $TAG. Wrzucam tę wersję, bez podbijania."
  fi
elif gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1; then
  echo "Zastąpię $TAG. Numer zostaje. Windows z tego wydania spadnie, dopóki nie odpalisz workflow."
  read -r -p "Wpisz $TAG żeby potwierdzić: " confirm
  if [[ "$confirm" != "$TAG" ]]; then
    echo "Anulowane."
    exit 0
  fi
  REPLACE_TAG=1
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

if [[ "$REPLACE_TAG" == "1" ]]; then
  gh release delete "$TAG" --repo "$REPO" --yes --cleanup-tag
fi

gh "${GH_CREATE[@]}" "${ASSETS[@]}"

echo "OK $TAG — https://github.com/${REPO}/releases/tag/${TAG}"
echo "Windows: GitHub Actions → windows.yml na tym samym tagu. Dopisze windows-x86_64 do latest.json."
