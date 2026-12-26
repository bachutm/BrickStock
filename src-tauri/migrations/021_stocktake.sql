-- Status MISSING i sesje inwentaryzacji. SQLite nie zmienia CHECK przez ALTER.

CREATE TABLE inventory_items_021 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
    instance_number TEXT NOT NULL COLLATE NOCASE,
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

INSERT INTO inventory_items_021 (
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
ALTER TABLE inventory_items_021 RENAME TO inventory_items;

CREATE INDEX idx_inventory_product ON inventory_items (product_id);
CREATE INDEX idx_inventory_status ON inventory_items (status);
CREATE INDEX idx_inventory_location ON inventory_items (location_id);
CREATE INDEX idx_inventory_purchase_date ON inventory_items (purchase_date);

CREATE TABLE stocktakes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'approved', 'cancelled')),
    location_id INTEGER REFERENCES locations (id) ON DELETE SET NULL,
    product_type TEXT,
    sku TEXT,
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    closed_at TEXT,
    approved_at TEXT
);

CREATE TABLE stocktake_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stocktake_id INTEGER NOT NULL REFERENCES stocktakes (id) ON DELETE CASCADE,
    inventory_item_id INTEGER REFERENCES inventory_items (id) ON DELETE RESTRICT,
    found_state TEXT NOT NULL CHECK (found_state IN ('unchecked', 'found', 'missing', 'surplus')),
    previous_status TEXT,
    note TEXT,
    surplus_sku TEXT,
    surplus_name TEXT,
    surplus_type TEXT,
    surplus_price_grosze INTEGER
);

CREATE INDEX idx_stocktake_lines_session ON stocktake_lines (stocktake_id);
CREATE INDEX idx_stocktake_lines_item ON stocktake_lines (inventory_item_id);
