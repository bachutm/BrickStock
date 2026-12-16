-- LEGO Warehouse schema v1. Money = INTEGER grosze. No FLOAT/REAL for finance.

CREATE TABLE products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL COLLATE NOCASE,
    name TEXT NOT NULL,
    product_type TEXT NOT NULL CHECK (product_type IN ('SET', 'FIGURE')),
    series TEXT,
    release_year INTEGER,
    piece_count INTEGER,
    image_path TEXT,
    description TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    CONSTRAINT products_sku_unique UNIQUE (sku)
);

CREATE INDEX idx_products_type ON products (product_type);
CREATE INDEX idx_products_series ON products (series);
CREATE INDEX idx_products_name ON products (name);

CREATE TABLE locations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE,
    parent_id INTEGER REFERENCES locations (id) ON DELETE RESTRICT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CONSTRAINT locations_name_unique UNIQUE (name)
);

CREATE INDEX idx_locations_parent ON locations (parent_id);

CREATE TABLE inventory_items (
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
        CHECK (status IN ('IN_STOCK', 'RESERVED', 'SOLD')),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    CONSTRAINT inventory_items_instance_unique UNIQUE (instance_number)
);

CREATE INDEX idx_inventory_product ON inventory_items (product_id);
CREATE INDEX idx_inventory_status ON inventory_items (status);
CREATE INDEX idx_inventory_location ON inventory_items (location_id);
CREATE INDEX idx_inventory_purchase_date ON inventory_items (purchase_date);

CREATE TABLE purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vendor TEXT,
    purchase_date TEXT NOT NULL,
    order_number TEXT,
    extra_costs_grosze INTEGER NOT NULL DEFAULT 0 CHECK (extra_costs_grosze >= 0),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_purchases_date ON purchases (purchase_date);
CREATE INDEX idx_purchases_vendor ON purchases (vendor);

CREATE TABLE purchase_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id INTEGER NOT NULL REFERENCES purchases (id) ON DELETE RESTRICT,
    product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
    inventory_item_id INTEGER NOT NULL REFERENCES inventory_items (id) ON DELETE RESTRICT,
    unit_cost_grosze INTEGER NOT NULL CHECK (unit_cost_grosze >= 0),
    CONSTRAINT purchase_items_inventory_unique UNIQUE (inventory_item_id)
);

CREATE INDEX idx_purchase_items_purchase ON purchase_items (purchase_id);
CREATE INDEX idx_purchase_items_product ON purchase_items (product_id);

CREATE TABLE sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_date TEXT NOT NULL,
    channel TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_sales_date ON sales (sale_date);
CREATE INDEX idx_sales_channel ON sales (channel);

CREATE TABLE sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL REFERENCES sales (id) ON DELETE RESTRICT,
    inventory_item_id INTEGER NOT NULL REFERENCES inventory_items (id) ON DELETE RESTRICT,
    sale_price_grosze INTEGER NOT NULL CHECK (sale_price_grosze >= 0),
    commission_grosze INTEGER NOT NULL DEFAULT 0 CHECK (commission_grosze >= 0),
    shipping_cost_grosze INTEGER NOT NULL DEFAULT 0 CHECK (shipping_cost_grosze >= 0),
    packaging_cost_grosze INTEGER NOT NULL DEFAULT 0 CHECK (packaging_cost_grosze >= 0),
    other_costs_grosze INTEGER NOT NULL DEFAULT 0 CHECK (other_costs_grosze >= 0),
    result_grosze INTEGER NOT NULL,
    CONSTRAINT sale_items_inventory_unique UNIQUE (inventory_item_id)
);

CREATE INDEX idx_sale_items_sale ON sale_items (sale_id);

CREATE TABLE stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inventory_item_id INTEGER NOT NULL REFERENCES inventory_items (id) ON DELETE RESTRICT,
    movement_type TEXT NOT NULL
        CHECK (movement_type IN (
            'PURCHASE',
            'SALE',
            'LOCATION_CHANGE',
            'STATUS_CHANGE',
            'ADJUSTMENT'
        )),
    from_location_id INTEGER REFERENCES locations (id) ON DELETE SET NULL,
    to_location_id INTEGER REFERENCES locations (id) ON DELETE SET NULL,
    from_status TEXT,
    to_status TEXT,
    reference_type TEXT,
    reference_id INTEGER,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_stock_movements_item ON stock_movements (inventory_item_id);
CREATE INDEX idx_stock_movements_type ON stock_movements (movement_type);
CREATE INDEX idx_stock_movements_created ON stock_movements (created_at);

CREATE TABLE price_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inventory_item_id INTEGER NOT NULL REFERENCES inventory_items (id) ON DELETE RESTRICT,
    market_value_grosze INTEGER NOT NULL CHECK (market_value_grosze >= 0),
    recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
    note TEXT
);

CREATE INDEX idx_price_history_item ON price_history (inventory_item_id);
CREATE INDEX idx_price_history_recorded ON price_history (recorded_at);

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

INSERT INTO settings (key, value) VALUES ('currency', 'PLN');
INSERT INTO settings (key, value) VALUES ('schema_note', 'v1');
