# LEGO Warehouse — technical docs

User README: **[README.md](README.md)**.

Local desktop app: inventory of LEGO instances (set / minifigure / part), receipts, sales, valuation, import. **No backend.** The only process is Tauri + SQLite on the user’s machine.

**v0.1.0** · Linux AppImage only · identifier `pl.local.legowarehouse`

---

## Stack

| Layer | Tech |
| --- | --- |
| UI | React 19, TypeScript, Vite 6, Tailwind 4 |
| Desktop | Tauri 2 (WebKitGTK), `devUrl` `http://localhost:1420` |
| Domain | crate `lego-domain` — money and numbering, no I/O |
| Storage | SQLite (`rusqlite`, bundled), migrations `001`–`014` |
| Crypto | AES-256-GCM (`lw1.` + nonce) on account and customer JSON; Argon2 for the reset password |
| HTTP (optional) | BrickLink, BrickOwl, Rebrickable, Frankfurter (ECB), GitHub updater |

```
crates/domain/           minor units (i64 grosze), SKU.NNN, PL unregistered-business limits
src/features/            React screens
src/lib/                 Tauri invoke, i18n, FX, DATA_CHANGED event
src-tauri/migrations/    SQL, one version = one file
src-tauri/src/db/        SQLite
src-tauri/src/services/  business rules
src-tauri/src/commands/  IPC
src-tauri/src/validation/
scripts/                 dev.sh, build-appimage.sh, update.sh, test-all.sh
```

Do not skip layers: UI → `commands` → `services` → `db`. UI amounts are formatted minor units; SQLite stores finance as `INTEGER` only — never `REAL`.

---

## Data model (short)

- **Product** — unique `sku`, type `SET | FIGURE | PART`.
- **Inventory item** — instance, number `SKU.001`…`SKU.999` (`lego-domain::next_instance_number`), status `IN_STOCK | RESERVED | SOLD`.
- **Location** — warehouse; `kind` `STOCK | PROMO` (migration 012). Promo = gifts / non-LEGO, 0 on the issue slip (WZ).
- **Purchase / receipt** — document `PRZ-{date}-n`; lines bind product ↔ instance.
- **Sale** — WZ (`issue_counters` per year), lines with `realized_result` (price − cost − commission − shipping − packaging − other). Correction / reverse via `reverse_counters`.
- **Customer** — encrypted payload (key separate from the `.sqlite` file).
- **Wanted** — wish list on the product (`wanted_qty`, price alert).
- **Photos** — blob / path on the instance; SKU art folder is chosen at first run.
- **Accounting** — opt-in (PL origin in the wizard); unregistered-business quarterly limit from min. wage × multiplier, due revenue, income. Helper report only.

Schema version: `015_dn_limit_seed.sql`. New field = **new migration**, not a hand-written ALTER in code. Do not commit the user’s `warehouse.sqlite`.

Default paths (Tauri `app_data_dir` / `app_config_dir`):

| What | Where |
| --- | --- |
| DB | `~/.local/share/pl.local.legowarehouse/warehouse.sqlite` |
| backups | `…/backups/` (also a copy on startup) |
| `paths.json` | `~/.config/pl.local.legowarehouse/paths.json` |
| AES key | `~/.config/pl.local.legowarehouse/secrets/account.key` |

Layout is relocatable (Settings / first-run). The key is **not** next to SQLite on purpose: a DB copy without `account.key` cannot decrypt customers or credentials.

---

## Money and FX

- Book currency = what is in the database (minor units).
- Display currency ≠ book currency → Frankfurter `api.frankfurter.app`, interval 15 / 60 / 360 / 1440 min or off.
- FX **does not overwrite** amounts.
- Auto-fetch BL/BO: off by default; never automatically from the stock list — Valuation / wish list / interval only.

Unrealized profit: market − purchase (`IN_STOCK` + `RESERVED`). Realized: sum of `result_grosze` on non-reversed sales.

---

## IPC and events

Handler: `src-tauri/src/lib.rs` (`generate_handler!`). Frontend: `src/lib/*Api.ts`.

After a mutation the UI calls `notifyDataChanged()` (`src/lib/dataEvents.ts`). Screens (except Settings) listen and reload. The header has a manual refresh.

CSP (`tauri.conf.json`): `connect-src` is ipc plus Frankfurter, BrickLink, Rebrickable, BrickOwl, `api.github.com`. `open_external_url` — `http(s)` only.

External API throttle lives in `services/external_api.rs` (avoid IP blocks). Connection tests and price fetches are explicit commands, not background scraping.

---

## First-run and reset

`FirstWarehouseGate`: nick (localStorage `lego-warehouse-display-name`) → seller (WZ) → paths → empty main warehouse → promo yes/no → theme / SKU link / reset password (min. 8, hashed) → PL origin → accounting → optional accounts.

`wipe_business_data`: sales, products, locations, customers, purchases, document counters, `sqlite_sequence`, `seller_profile`. Nick is cleared too (localStorage). Reset password: hash; one-shot recovery code; emergency phrase wipes the warehouse like deleting the file.

---

## Import / export

Settings → target warehouse → preview (skipped rows) → confirm.

| Source | Format | Notes |
| --- | --- | --- |
| KlockoRadar | CSV | columns include `set_number,name,theme,type,purchase_price,…`; `owned`/`wishlist` |
| BrickLink | XML | |
| Rebrickable | CSV | |

Sample: `src-tauri/fixtures/klockoradar-sample.csv`. Undo: History, whole import, blocked if any instance is `SOLD`.

KR export: active instances (`IN_STOCK` / `RESERVED`) as owned.

---

## Updater (AppImage)

`createUpdaterArtifacts: true` → `.AppImage` + `.AppImage.sig`. The CLI **does not** write `latest.json`.

Only publish path: `./scripts/update.sh`

1. Same version in `package.json`, `src-tauri/tauri.conf.json`, `src/lib/appMeta.ts`.
2. GitHub Release body = `changelog.txt` (PL, this version only). Also `changelog.en.txt` / `changelog.de.txt`. In-app full history is `public/app-changelog.{pl,en,de}.txt` by UI language.
3. Calls `./scripts/build-appimage.sh` (`tauri build --bundles appimage`, key `~/.tauri/lego-warehouse.key` or `TAURI_SIGNING_PRIVATE_KEY`).
4. Writes `latest.json` (`linux-x86_64` + `linux-x86_64-appimage`, URL with `%20`).
5. `gh release create v{version}` on `bachutm/Lego-Warehouse`.

Endpoint baked into the binary:

`https://github.com/bachutm/Lego-Warehouse/releases/latest/download/latest.json`

`GithubUpdateDock` on the dashboard: `check()` from `@tauri-apps/plugin-updater`. Port `1420` = badge, no `downloadAndInstall`. Otherwise: download + `relaunch`.

`SKIP_BUILD=1` skips compile and uses the existing bundle. No local HEAD → `--target main`.

No CI workflow on tags (it would overwrite the changelog).

---

## Dev

Needs: Node 20+, Rust stable, WebKitGTK 4.1.

Fedora / Nobara:

```bash
sudo dnf install webkit2gtk4.1-devel gtk3-devel openssl-devel \
  librsvg2-devel patchelf libayatana-appindicator-gtk3-devel dbus-devel
npm install
./scripts/dev.sh
```

Debian / Ubuntu:

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libssl-dev \
  librsvg2-dev patchelf libayatana-appindicator3-dev libdbus-1-dev
```

Tests:

```bash
./scripts/test-all.sh
```

Vitest + `cargo test -p lego-domain` + `cargo test -p lego-warehouse --lib` + `tsc` + `cargo check`.

Build AppImage (local, no upload):

```bash
./scripts/build-appimage.sh
# dist-app/LEGO Warehouse_0.1.0_amd64.AppImage
```

`dev.sh` wipes broken incremental artifacts (`rustc` ICE in the sandbox).

---

## UI notes that live in code, not marketing

- Browser-style tabs; `×` on Dashboard closes every tab except the dashboard.
- Warehouse dialog: portal to `document.body` (not clipped by the sidebar).
- Stock thumb → lightbox.
- i18n: `src/i18n/messages/{pl,en,de}.ts`.
- Instance QR: `LW:{number}:{SKU}`; Code 39 from the instance number.
- Donate: `DONATE_URL` in `appMeta.ts` → Buy Me a Coffee.

---

## Intentional v0.1.0 limits

- Linux AppImage only.
- No collection sync with BL/RB/BO — credentials + prices + file import.
- Accounting = PL unregistered business, not a full tax ledger.
- 999 instances per SKU (hard numbering cap).
- No Windows / macOS bundle.

---

## Disclaimer

LEGO® — LEGO Group, no sponsorship. Marketplaces — their owners’ marks. User credentials stay local.
