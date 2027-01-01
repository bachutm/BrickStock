# BrickStock

Know which copy you own, what it cost, and what a sale actually left you.

A warehouse for LEGO sets, minifigures and parts, on your computer. It runs **offline**. No account with us, no cloud, no server. The file stays on this machine.

<p align="center">
  <img src="public/app-icon.png" width="128" height="128" alt="BrickStock">
</p>

<p align="center">
  <a href="https://github.com/bachutm/BrickStock/releases/latest"><strong>Download for Linux</strong></a>
  · Polish, English, German
</p>

BrickStock — an offline inventory manager for LEGO sets, minifigures, and parts.

BrickLink, Rebrickable, BrickOwl, KlockoRadar, and LEGO are separate names and trademarks owned by their respective holders. Any license granted for BrickStock applies exclusively to this software and does not grant any rights to these names, trademarks, logos, or other intellectual property. BrickStock is not affiliated with or endorsed by the LEGO Group, BrickLink, Rebrickable, BrickOwl, or KlockoRadar.

---

## Screenshots

Demo warehouse. Amounts in PLN. Click a thumbnail, or use next / back.

<p align="center">
  <a href="docs/screenshots/01-dashboard.md">
    <img src="docs/screenshots/01-dashboard.png" alt="Dashboard" width="920">
  </a>
</p>

<p align="center">
  <a href="docs/screenshots/01-dashboard.md"><img src="docs/screenshots/01-dashboard.png" alt="Dashboard" width="140"></a>
  <a href="docs/screenshots/02-stock.md"><img src="docs/screenshots/02-stock.png" alt="Stock" width="140"></a>
  <a href="docs/screenshots/03-sales.md"><img src="docs/screenshots/03-sales.png" alt="Sales" width="140"></a>
  <a href="docs/screenshots/04-wishlist.md"><img src="docs/screenshots/04-wishlist.png" alt="Wish list" width="140"></a>
  <a href="docs/screenshots/05-accounting.md"><img src="docs/screenshots/05-accounting.png" alt="Accounting" width="140"></a>
  <a href="docs/screenshots/06-valuation.md"><img src="docs/screenshots/06-valuation.png" alt="Valuation" width="140"></a>
  <a href="docs/screenshots/07-receive.md"><img src="docs/screenshots/07-receive.png" alt="Receive" width="140"></a>
  <a href="docs/screenshots/08-piece.md"><img src="docs/screenshots/08-piece.png" alt="Piece card" width="140"></a>
  <a href="docs/screenshots/09-profitability.md"><img src="docs/screenshots/09-profitability.png" alt="Profitability" width="140"></a>
  <a href="docs/screenshots/10-platforms.md"><img src="docs/screenshots/10-platforms.png" alt="Platforms" width="140"></a>
  <a href="docs/screenshots/11-settings.md"><img src="docs/screenshots/11-settings.png" alt="Settings" width="140"></a>
  <a href="docs/screenshots/12-login.md"><img src="docs/screenshots/12-login.png" alt="Login" width="140"></a>
</p>

<p align="center">
  <a href="docs/screenshots/12-login.md">← Back</a>
  ·
  <a href="docs/screenshots/01-dashboard.md">Open gallery</a>
  ·
  <a href="docs/screenshots/02-stock.md">Next →</a>
</p>

---

## Made for people who buy and sell

You collect, flip, or run a small shop. You want one place that answers:

- what is actually on the shelf, copy by copy
- what you paid, and what it is worth now
- what a sale made after commission, shipping and packaging
- when a wish-list price shows up

No programming. Download the file, run it, answer a few questions the first time.

---

## What you get

Each set, minifigure or part is its **own copy**, with a number, a cost, a condition and a photo. Not a pile of “3 in a cell”.

| | |
| --- | --- |
| **Shelf** | Copies, filters, photos, a code you can print. On the piece card you pick the picture |
| **Purchases** | A receipt brings stock in. Photos, invoice and receipt stay visible, with a preview |
| **Sales** | An issue slip, the customer, and the result of that sale |
| **Wish list** | Tell it the price you want. It can watch BrickLink and BrickOwl |
| **BrickLink** | Beta window: orders, store offers, and feedback. Saved on disk. A fetch asks BrickLink |
| **Shelves** | Home, plus a gift shelf that leaves the slip at zero |
| **Customers** | Who bought, a rating, a ban. Those records are encrypted on disk |
| **Money** | Profit on what you hold and on what you sold. Missing price stays blank, it is not written as zero |
| **Platforms** | Fee tables and profitability by channel. Uncheck a platform to leave it out of the ranking |
| **Books** | Optional, for Poland: a helper for the unregistered-business limit. Not a substitute for an accountant |

The amounts in the file are in the currency you choose at the start (PLN is the usual one). You can **look** at another currency. The stored amounts do not change.

---

## Start

1. Download the AppImage from [the latest release](https://github.com/bachutm/BrickStock/releases/latest).
2. In a terminal, next to that file:

```bash
chmod +x BrickStock_*.AppImage
./BrickStock_*.AppImage
```

3. The first launch asks for a nick, seller details, where the files go, a warehouse number and name, and an optional profile password.

Linux AppImage is the main build. A Windows installer is added to the same release when the Windows workflow finishes. No macOS build.

---

## It keeps itself current

On start, an installed app looks for a newer version. If there is one, it downloads, installs, and restarts. Your warehouse file is not replaced.

The round mark at the bottom of the dashboard:

- green check — this is the current release
- arrow — a newer one is downloading
- triangle — GitHub could not be checked

---

## Bring a list you already keep

In Settings, pick the shelf, look at the preview, then confirm.

| From | File |
| --- | --- |
| KlockoRadar | CSV |
| BrickLink | XML |
| Rebrickable | CSV |

Owned rows become stock. Wishlist rows become the wish list. Rows that do not fit are shown before you confirm. You can pull minifigures for imported sets once BrickLink or BrickOwl is connected.

A whole import can be undone from History, until one of its copies has been sold.

---

## The file is yours

On Linux the warehouse file starts at:

`~/.local/share/pl.local.legowarehouse/warehouse.sqlite`

Backups sit next to it. You can point the app at other folders on first launch or in Settings. Copy the file only while the app is closed.

Resetting the app wipes the warehouse. It asks for the reset password. If that password and the recovery code are both gone, an emergency phrase wipes the data the same way as deleting the file.

---

## Shop accounts, if you want them

Optional. Keys stay on this computer. Nothing is sent to a server of ours.

BrickLink and BrickOwl can supply prices and photos. Rebrickable can feed the catalog. KlockoRadar is a profile link, without an API.

The BrickLink window can show orders, store offers and feedback. It saves them on disk. A fetch, a listing change, or a reply asks BrickLink and uses the daily request limit.

Connecting an account does not sync the collection in the background. Prices are fetched when you ask, or on an interval you set. The stock list never goes and fetches prices by itself.

---

## If it helps

[buymeacoffee.com/lego.warehouse](https://buymeacoffee.com/lego.warehouse)

Bugs and the code: [github.com/bachutm/BrickStock](https://github.com/bachutm/BrickStock)

---

## Disclaimer

BrickStock — an offline inventory manager for LEGO sets, minifigures, and parts.

BrickLink, Rebrickable, BrickOwl, KlockoRadar, and LEGO are separate names and trademarks owned by their respective holders. Any license granted for BrickStock applies exclusively to this software and does not grant any rights to these names, trademarks, logos, or other intellectual property. BrickStock is not affiliated with or endorsed by the LEGO Group, BrickLink, Rebrickable, BrickOwl, or KlockoRadar.

The books module is a helper. You, or your accountant, still check the limits and the tax.

---

## For developers

The same pages, as their own file: **[README-DEV.md](README-DEV.md)**.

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

</details>

<details>
<summary>How a copy, a price and a document stay honest</summary>

A **product** is a SKU (set, minifigure, part, or a type you add). An **inventory item** is one physical copy, numbered `SKU.001` … `SKU.999`, with status in stock, reserved, or sold. Stock is created by a receipt, not by typing a quantity into a cell.

A missing market price is stored as “no price”. Zero is not used as a stand-in, so a blank quote cannot become a free item or a fake loss. When a price is fetched, the average and the cheapest offer are kept separately. An automatic fetch writes one price-correction document. Pressing the manual valuation buttons does not.

A sale writes an issue slip and a realized result: price minus cost, commission, shipping, packaging and the rest. Undoing a sale leaves that slip in place and adds a return, so the history still shows what left the building. A gift from the promo shelf is allowed at zero and does not abort the save.

Deleting a purchase from the finance list does **not** delete the copy from the warehouse. The finance row is a snapshot. A later backfill would otherwise insert it again, so the purchase id is tombstoned in `accounting_purchase_dismissed` and both the snapshot insert and the backfill skip it. “Delete all” follows the current date and search filter, not only the rows on screen. The app asks first.

Customer records and shop credentials are AES-256-GCM. The key file is kept under the config directory, not beside `warehouse.sqlite`, so a copied database alone cannot decrypt them. The reset password is an Argon2 hash.

</details>

<details>
<summary>Where the files are, and how updates are published</summary>

| What | Default |
| --- | --- |
| Database | `~/.local/share/pl.local.legowarehouse/warehouse.sqlite` |
| Backups | `…/backups/` (a copy also runs on startup, then old automatic copies are trimmed) |
| Path layout | `~/.config/pl.local.legowarehouse/paths.json` |
| AES key | `~/.config/pl.local.legowarehouse/secrets/account.key` |

Display currency, when it is not the book currency, comes from Frankfurter. It never overwrites stored amounts. Shop calls are explicit commands with a throttle, not a background crawl of the stock list.

The AppImage checks `https://github.com/bachutm/BrickStock/releases/latest/download/latest.json` (Tauri updater). GitHub turns a space in an asset name into a dot, so the URL in `latest.json` must use that dotted name or the download 404s and the badge shows a failed check. `./scripts/update.sh` is the only publish path: it builds the AppImage, writes `latest.json`, and opens a GitHub Release whose notes are `changelog.txt`, `changelog.en.txt` and `changelog.de.txt`, each collapsed. The in-app “what’s new” reads `public/app-changelog.{pl,en,de}.txt` for the language of the UI.

While the UI is served from port `1420` (`tauri dev`), a found update is shown and not installed.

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
./scripts/update.sh            # build + GitHub Release; needs ~/.tauri/lego-warehouse.key
```

Intentional limits: Linux AppImage only, no background sync of a BrickLink or BrickOwl store, the books module is the Polish unregistered-business helper, and one SKU stops at 999 copies. BrickLink store offers change only after you confirm.

</details>
