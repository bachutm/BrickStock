DROP TABLE IF EXISTS inventory_items_024;

CREATE TABLE inventory_items_024 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
    instance_number TEXT COLLATE NOCASE,
    purchase_price_grosze INTEGER NOT NULL CHECK (purchase_price_grosze >= 0),
    purchase_date TEXT,
    purchase_source TEXT,
    condition_label TEXT,
    market_value_grosze INTEGER NOT NULL DEFAULT 0 CHECK (market_value_grosze >= 0),
    location_id INTEGER REFERENCES locations (id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'IN_STOCK'
        CHECK (status IN ('IN_STOCK', 'RESERVED', 'SOLD', 'MISSING')),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    allocated_extra_grosze INTEGER NOT NULL DEFAULT 0 CHECK (allocated_extra_grosze >= 0),
    CONSTRAINT inventory_items_instance_unique UNIQUE (instance_number)
);

INSERT INTO inventory_items_024 (
    id, product_id, instance_number, purchase_price_grosze, purchase_date,
    purchase_source, condition_label, market_value_grosze, location_id, status,
    notes, created_at, updated_at, allocated_extra_grosze
)
SELECT
    id, product_id, instance_number, purchase_price_grosze, purchase_date,
    purchase_source, condition_label, market_value_grosze, location_id, status,
    notes, created_at, updated_at, allocated_extra_grosze
FROM inventory_items;

DROP TABLE inventory_items;
ALTER TABLE inventory_items_024 RENAME TO inventory_items;

CREATE INDEX idx_inventory_product ON inventory_items (product_id);
CREATE INDEX idx_inventory_status ON inventory_items (status);
CREATE INDEX idx_inventory_location ON inventory_items (location_id);
CREATE INDEX idx_inventory_purchase_date ON inventory_items (purchase_date);

ALTER TABLE stocktake_lines ADD COLUMN previous_instance_number TEXT;

UPDATE stocktake_lines
SET previous_instance_number = (
    SELECT instance_number FROM inventory_items WHERE inventory_items.id = stocktake_lines.inventory_item_id
)
WHERE inventory_item_id IS NOT NULL
  AND found_state IN ('missing', 'surplus')
  AND previous_instance_number IS NULL;

UPDATE inventory_items
SET instance_number = NULL
WHERE status = 'MISSING';
