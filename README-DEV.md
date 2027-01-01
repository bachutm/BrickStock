# BrickStock — for developers

User-facing page: **[README.md](README.md)**.

The notes below are the same guide as the collapsed **For developers** block there, kept here so this link still opens the technical pages on their own.

<details>
<summary>What it is built from</summary>

A Tauri 2 window (WebKitGTK) loads a React 19 + TypeScript + Vite 6 + Tailwind 4 UI. The only database is SQLite on the machine (`rusqlite`, bundled). There is no backend process to deploy.

Money and copy numbers live in the `lego-domain` crate, with no I/O, so the UI and the database cannot invent a second set of rules. The UI calls Tauri commands. Commands call services. Services talk to SQLite. Amounts on screen are formatted minor units. SQLite stores money as `INTEGER` only.

```
crates/domain/           minor units, SKU.NNN, the PL activity-limit math
src/features/            screens
src/lib/                 invoke wrappers, i18n, FX
src-tauri/migrations/    one SQL file = one schema version (now 001–030)
src-tauri/src/db/        SQLite
src-tauri/src/services/  rules
src-tauri/src/commands/  IPC
```

Do not skip a layer. A new column is a new migration file, not an ALTER written into Rust. Do not commit a live `warehouse.sqlite`.

</details>

<details>
<summary>How a copy, a price and a document stay honest</summary>

A **product** is a SKU (set, minifigure, part, or a type you add). An **inventory item** is one physical copy, numbered `SKU.001` … `SKU.999` by `lego-domain::next_instance_number`, with status `IN_STOCK | RESERVED | SOLD`. Stock is created by a receipt, not by typing a quantity into a cell.

A missing market price is stored as “no price”. Zero is not used as a stand-in. When a price is fetched, the average and the cheapest offer are kept separately (`bl_min_price_grosze`, `bo_min_price_grosze`). BrickOwl’s cheapest offer is written only when the JSON actually has a min or lowest field. An automatic fetch writes one price-correction document. The manual valuation and wish-list buttons do not.

A sale writes an issue slip (`issue_counters`, per year) and `realized_result`: price minus cost, commission, shipping, packaging and the rest. Undoing a sale leaves that slip and adds a return (`reverse_counters`). A gift from a `PROMO` location is allowed at zero and does not abort the save.

The finance list is a snapshot (`accounting_purchases`). `backfill()` would reinsert any warehouse purchase missing from that snapshot, so a deleted finance row is tombstoned in `accounting_purchase_dismissed` (migration 019). The snapshot insert and the backfill both skip those ids. Stock is not deleted. “Delete all” uses the same date and search filter as the list, with no row limit. The UI asks first.

Customers and shop credentials are AES-256-GCM (`lw1.` + nonce). The key is `account.key` under the config directory, not beside the database. The reset password is an Argon2 hash, with a one-shot recovery code. The emergency phrase wipes the warehouse the same way as deleting the file.

Unrealized profit is market minus purchase for copies still `IN_STOCK` or `RESERVED`. Realized profit is the sum of `result_grosze` on sales that were not reversed.

</details>

<details>
<summary>Where the files are, and how updates are published</summary>

| What | Default |
| --- | --- |
| Database | `~/.local/share/pl.local.legowarehouse/warehouse.sqlite` |
| Backups | `…/backups/` (a copy also runs on startup, then old automatic copies are trimmed to the limit; manual backups stay) |
| Path layout | `~/.config/pl.local.legowarehouse/paths.json` |
| AES key | `~/.config/pl.local.legowarehouse/secrets/account.key` |

Layout can be moved at first launch or in Settings. Identifier: `pl.local.legowarehouse`.

Display currency, when it differs from the book currency, comes from Frankfurter (`api.frankfurter.app`) every 15, 60, 360 or 1440 minutes. It never overwrites stored amounts.

Shop calls go through `services/external_api.rs` so a burst cannot get the IP blocked. Price auto-fetch and the account probe are separate intervals. The stock list never fetches prices by itself. CSP in `tauri.conf.json` allows ipc plus Frankfurter, BrickLink, Rebrickable, BrickOwl and `api.github.com`. `open_external_url` is `http(s)` only.

After a mutation the UI calls `notifyDataChanged()` (`src/lib/dataEvents.ts`). Screens other than Settings listen and reload.

Import (Settings → warehouse → preview → confirm): KlockoRadar CSV, BrickLink XML, Rebrickable CSV. `owned` becomes stock, `wishlist` becomes the wish list. Undo is the whole import from History, refused when any of its copies is `SOLD`. Sample: `src-tauri/fixtures/klockoradar-sample.csv`.

The AppImage checks:

`https://github.com/bachutm/BrickStock/releases/latest/download/latest.json`

GitHub turns a space in an asset name into a dot. `scripts/update.sh` writes the dotted name into `latest.json`. A space there 404s, and the dock reports that GitHub could not be checked, because download failure uses the same catch as a failed check.

`./scripts/update.sh` is the only publish path.

1. The version matches in `package.json`, `src-tauri/tauri.conf.json` and `src/lib/appMeta.ts`.
2. Release notes are `changelog.txt`, `changelog.en.txt` and `changelog.de.txt`, each in a collapsed `<details>` block. In-app history is `public/app-changelog.{pl,en,de}.txt`.
3. `./scripts/build-appimage.sh` (`tauri build --bundles appimage`). Signing key: `~/.tauri/lego-warehouse.key` or `TAURI_SIGNING_PRIVATE_KEY`.
4. `latest.json` lists `linux-x86_64` and `linux-x86_64-appimage`.
5. `gh release create` on `bachutm/BrickStock`. The menu can replace the same tag, bump the patch, delete the newest release, or commit and push to `main`.

`GithubUpdateDock` calls `check()` from `@tauri-apps/plugin-updater`. On port `1420` it shows the badge and does not download. Otherwise it downloads and relaunches. `SKIP_BUILD=1` reuses the existing bundle. There is no tag workflow in CI, because it would overwrite the changelog.

</details>

<details>
<summary>Run it from source</summary>

Node 20+, Rust stable, WebKitGTK 4.1.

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

```bash
./scripts/test-all.sh          # Vitest, domain tests, app tests, tsc, cargo check
./scripts/build-appimage.sh    # local AppImage, no upload
./scripts/update.sh            # menu: same tag, newer tag, delete, or commit and push
```

`dev.sh` drops a broken incremental artifact when `rustc` hits an ICE.

i18n strings are `src/i18n/messages/{pl,en,de}.ts`. A new key has to exist in all three. Instance QR payload is `LW:{number}:{SKU}`. Code 39 is printed from the instance number. `DONATE_URL` in `src/lib/appMeta.ts` is the Buy Me a Coffee link.

Intentional limits: Linux AppImage is the publish path in `update.sh`; Windows is a separate workflow on the same tag. No background sync of a BrickLink or BrickOwl store, the books module is the Polish unregistered-business helper, and one SKU stops at 999 copies. BrickLink store offers change only after you confirm.

</details>

<details>
<summary>Disclaimer</summary>

BrickStock — an offline inventory manager for LEGO sets, minifigures, and parts.

BrickLink, Rebrickable, BrickOwl, KlockoRadar, and LEGO are separate names and trademarks owned by their respective holders. Any license granted for BrickStock applies exclusively to this software and does not grant any rights to these names, trademarks, logos, or other intellectual property. BrickStock is not affiliated with or endorsed by the LEGO Group, BrickLink, Rebrickable, BrickOwl, or KlockoRadar.

The product name is BrickStock. The GitHub repo is `bachutm/BrickStock`. The data directory stays `pl.local.legowarehouse`. Renaming the data directory would orphan the warehouse file.

Shop credentials stay on the machine that stored them.

</details>
