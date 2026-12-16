ALTER TABLE sales ADD COLUMN payment_method TEXT;
ALTER TABLE sales ADD COLUMN shipping_method TEXT;
ALTER TABLE sales ADD COLUMN reversed_at TEXT;
ALTER TABLE sales ADD COLUMN reverse_number TEXT;

CREATE TABLE IF NOT EXISTS reverse_counters (
    year INTEGER PRIMARY KEY,
    last_n INTEGER NOT NULL
);

CREATE TABLE sale_items_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales (id) ON DELETE RESTRICT,
    inventory_item_id INTEGER NOT NULL REFERENCES inventory_items (id) ON DELETE RESTRICT,
    sale_price_grosze INTEGER NOT NULL CHECK (sale_price_grosze >= 0),
    commission_grosze INTEGER NOT NULL DEFAULT 0 CHECK (commission_grosze >= 0),
    shipping_cost_grosze INTEGER NOT NULL DEFAULT 0 CHECK (shipping_cost_grosze >= 0),
    packaging_cost_grosze INTEGER NOT NULL DEFAULT 0 CHECK (packaging_cost_grosze >= 0),
    other_costs_grosze INTEGER NOT NULL DEFAULT 0 CHECK (other_costs_grosze >= 0),
    result_grosze INTEGER NOT NULL
);
INSERT INTO sale_items_new SELECT * FROM sale_items;
DROP TABLE sale_items;
ALTER TABLE sale_items_new RENAME TO sale_items;
CREATE INDEX idx_sale_items_sale ON sale_items (sale_id);
