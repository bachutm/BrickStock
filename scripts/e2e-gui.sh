#!/usr/bin/env bash
# GUI E2E na KOPII bazy. Nie rusza ~/.local/share/pl.local.legowarehouse/warehouse.sqlite.
set -euo pipefail
cd "$(dirname "$0")/.."

E2E="${E2E_DIR:-/tmp/lego-warehouse-e2e-gui}"
USER_DB="${HOME}/.local/share/pl.local.legowarehouse/warehouse.sqlite"
USER_SECRETS="${HOME}/.config/pl.local.legowarehouse/secrets"

if [[ -f "$HOME/.cargo/env" ]]; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

rm -rf "$E2E"
mkdir -p \
  "$E2E/data/pl.local.legowarehouse/backups" \
  "$E2E/data/pl.local.legowarehouse/catalog-images" \
  "$E2E/config/pl.local.legowarehouse/secrets" \
  "$E2E/state" \
  "$E2E/cache"

COPY_DB="$E2E/data/pl.local.legowarehouse/warehouse.sqlite"
if [[ ! -f "$USER_DB" ]]; then
  echo "STOP: brak bazy użytkownika do skopiowania: $USER_DB" >&2
  exit 1
fi
sqlite3 "$USER_DB" ".backup '$COPY_DB'"
if [[ -d "$USER_SECRETS" ]]; then
  cp -a "$USER_SECRETS/." "$E2E/config/pl.local.legowarehouse/secrets/"
fi

python3 - <<PY
import json
from pathlib import Path
root = Path("$E2E")
paths = {
  "dbPath": str(root / "data/pl.local.legowarehouse/warehouse.sqlite"),
  "secretsDir": str(root / "config/pl.local.legowarehouse/secrets"),
  "backupsDir": str(root / "data/pl.local.legowarehouse/backups"),
}
(root / "config/pl.local.legowarehouse/paths.json").write_text(json.dumps(paths, indent=2) + "\n")
print("paths.json", paths["dbPath"])
PY

export XDG_DATA_HOME="$E2E/data"
export XDG_CONFIG_HOME="$E2E/config"
export XDG_STATE_HOME="$E2E/state"
export XDG_CACHE_HOME="$E2E/cache"
export VITE_E2E=warehouse

echo "Kopia: $COPY_DB"
echo "Start GUI E2E (VITE_E2E=warehouse)…"

./scripts/dev.sh >"$E2E/tauri.log" 2>&1 &
PID=$!
trap 'kill "$PID" 2>/dev/null || true' EXIT

ok=0
for _ in $(seq 1 180); do
  sleep 2
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "STOP: tauri padł. Log: $E2E/tauri.log" >&2
    tail -40 "$E2E/tauri.log" >&2
    exit 1
  fi
  user_hit="$(sqlite3 "$USER_DB" "SELECT COUNT(*) FROM products WHERE sku='E2E75301';" 2>/dev/null || echo 0)"
  if [[ "$user_hit" != "0" ]]; then
    echo "STOP: E2E75301 w bazie użytkownika — zabijam GUI." >&2
    kill "$PID" 2>/dev/null || true
    exit 1
  fi
  sold="$(sqlite3 "$COPY_DB" "SELECT COUNT(*) FROM inventory_items i JOIN products p ON p.id=i.product_id WHERE p.sku='E2E75301' AND i.status='SOLD';" 2>/dev/null || echo 0)"
  stock="$(sqlite3 "$COPY_DB" "SELECT COUNT(*) FROM inventory_items i JOIN products p ON p.id=i.product_id WHERE p.sku='E2E75301' AND i.status='IN_STOCK';" 2>/dev/null || echo 0)"
  echo "poll sold=$sold stock=$stock"
  if [[ "$sold" == "1" && "$stock" == "2" ]]; then
    ok=1
    break
  fi
done

if [[ "$ok" != "1" ]]; then
  echo "STOP: GUI nie domknął 1 SOLD + 2 IN_STOCK w 3 min." >&2
  tail -50 "$E2E/tauri.log" >&2
  sqlite3 "$COPY_DB" "SELECT i.instance_number, i.status, i.purchase_price_grosze, l.name FROM inventory_items i JOIN products p ON p.id=i.product_id LEFT JOIN locations l ON l.id=i.location_id WHERE p.sku='E2E75301';" >&2 || true
  exit 1
fi

echo "Kroki 1–9 w kopii OK. Restart (krok 10)…"
kill "$PID" 2>/dev/null || true
wait "$PID" 2>/dev/null || true
trap - EXIT
sleep 1

sold="$(sqlite3 "$COPY_DB" "SELECT COUNT(*) FROM inventory_items i JOIN products p ON p.id=i.product_id WHERE p.sku='E2E75301' AND i.status='SOLD';")"
stock="$(sqlite3 "$COPY_DB" "SELECT COUNT(*) FROM inventory_items i JOIN products p ON p.id=i.product_id WHERE p.sku='E2E75301' AND i.status='IN_STOCK';")"
profit="$(sqlite3 "$COPY_DB" "SELECT COALESCE(SUM(si.result_grosze),0) FROM sale_items si JOIN inventory_items i ON i.id=si.inventory_item_id JOIN products p ON p.id=i.product_id WHERE p.sku='E2E75301';")"
echo "po restarcie pliku: sold=$sold stock=$stock profit_grosze=$profit"
if [[ "$sold" != "1" || "$stock" != "2" || "$profit" != "13500" ]]; then
  echo "STOP: krok 10 fail" >&2
  exit 1
fi

echo "OK GUI E2E na kopii. Baza użytkownika nietknięta."
echo "Kopia: $COPY_DB"
