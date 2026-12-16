# LEGO Warehouse

A local warehouse for LEGO sets, minifigures and parts on your computer.

Runs **offline**. No account, no cloud, no server. Your data stays on this machine.

<p align="center">
  <img src="public/app-icon.png" width="128" height="128" alt="LEGO Warehouse">
</p>

**v0.1.0** · Linux (AppImage) · Polish / English / Deutsch

Not affiliated with the LEGO Group, BrickLink, Rebrickable, BrickOwl, or KlockoRadar.

Building or releasing the app: **[README-DEV.md](README-DEV.md)**.

---

## Who it is for

Anyone who **buys, holds and sells** LEGO (collection, flipping, small trade) and wants to know:

- what is at home / in stock,
- what it cost and what it is worth,
- when to sell, to whom, and at what result,
- whether a wish-list deal showed up.

No programming required. Download the file, run it, answer a few questions on first launch.

---

## What the app does

Each set, minifigure or part is tracked as **instances** (individual copies), not just “I have 3 in a table”. Every copy has a number (e.g. `75192.001`), purchase price, condition, photos and a warehouse.

| Screen | What it is for |
| --- | --- |
| **Dashboard** | Greeting, piece counts, purchase vs market value, recent receipts and sales, wish-list deals |
| **Receive** | Log a purchase (`PRZ-…`): SKU, qty, price, photos, minifigs. That is how stock is created |
| **Stock** | Instance list, filters, columns, photo zoom, QR / barcode |
| **Wish list** | “Tell me when the price drops to X”. Then receive into stock |
| **Sales** | Sell from stock, issue slip (WZ), customer, commission, shipping, promo-warehouse gifts, corrections in the same panel |
| **Valuation** | BrickLink / BrickOwl prices (when an account is connected) and history |
| **Customers** | Who bought, rating, ban. Sensitive fields are encrypted on disk |
| **Warehouses** | Several locations (e.g. Home + Promo), MM transfers |
| **Reports / History** | Totals and movement log. A CSV import can be undone if none of its copies are sold |
| **Accounting** | Optional, Poland: simplified unregistered-business ledger (helper only — not a substitute for an accountant) |
| **Settings / Profile** | Marketplace accounts, backups, import, reset password, file paths |

The currency stored in the database is the one you pick at first launch (PLN is a common choice: `1 234,56 zł`). You can **display** another currency at the ECB rate — stock amounts do not change.

---

## Start in 3 steps

1. Download the AppImage from [GitHub Releases](https://github.com/bachutm/Lego-Warehouse/releases).
2. In a terminal:

```bash
chmod +x "LEGO Warehouse_0.1.0_amd64.AppImage"
./"LEGO Warehouse_0.1.0_amd64.AppImage"
```

3. First-run wizard: nick, seller details (for WZ), main warehouse (empty at start), optional promo warehouse, catalog image folder, look and feel, reset password (min. 8 characters).

No Windows or macOS build yet.

---

## Updates

An installed AppImage **checks** for a newer version on start. If there is one: download, install, restart.

Round badge, bottom-right on the dashboard:

- green check — you are current,
- down arrow — update available / downloading,
- triangle — GitHub check failed (offline or no release).

Click opens the repository. In `tauri dev` the app **does not install** the update; it only shows status.

---

## Import from other tools

**Settings** → pick the target warehouse → preview → confirm.

| Source | File |
| --- | --- |
| KlockoRadar | CSV |
| BrickLink | XML |
| Rebrickable | CSV |

`owned` → stock. `wishlist` → wish list. Skipped rows show in the preview. After import you can fetch minifigs (BrickLink or BrickOwl must be connected).

Undo: **History → CSV imports → delete the whole import** (blocked if any copy is already sold).

---

## Where your data lives

Defaults on Linux:

- database: `~/.local/share/pl.local.legowarehouse/warehouse.sqlite`
- backups: `~/.local/share/pl.local.legowarehouse/backups/`
- encryption key for accounts and customers: `~/.config/pl.local.legowarehouse/secrets/`

Change paths at first launch or in Settings. In-app backup: **Settings → Backups**.

Manual copy (app **closed**):

```bash
mkdir -p ~/lego-warehouse-backups
cp ~/.local/share/pl.local.legowarehouse/warehouse.sqlite \
  ~/lego-warehouse-backups/warehouse-$(date +%F).sqlite
```

**Reset app** in Settings wipes the warehouse (products, stock, receipts, sales, customers, seller profile). A password protects it. If you forget the password and the recovery code, an emergency phrase wipes data the same way as deleting the database file.

---

## Marketplace accounts

Optional. Credentials stay **on this computer**. There is no our-side server.

- BrickLink, BrickOwl — prices, connection test, SKU photos
- Rebrickable — catalog / import
- KlockoRadar — profile (no API)

Connecting does not sync the collection in the background. Import and valuation are a deliberate click (or an interval you set; stock **never** fetches prices by itself).

---

## Support

If the app helps: [buymeacoffee.com/lego.warehouse](https://buymeacoffee.com/lego.warehouse)

Code and issues: [github.com/bachutm/Lego-Warehouse](https://github.com/bachutm/Lego-Warehouse)

---

## Disclaimer

LEGO® is a trademark of the LEGO Group, which does not sponsor, authorize, or endorse this project. BrickLink, Rebrickable, BrickOwl, and KlockoRadar are trademarks of their owners. The accounting module is a helper — you (or your accountant) still verify limits and tax.
