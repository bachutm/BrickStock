-- Więcej typów BrickLink + własne typy (magazyn reklamowy).
-- SQLite nie umie ALTER CHECK — przebudowa products bez CHECK (walidacja w Rust).

CREATE TABLE IF NOT EXISTS custom_product_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    CONSTRAINT custom_product_types_name_unique UNIQUE (name)
);

CREATE TABLE products_017 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL COLLATE NOCASE,
    name TEXT NOT NULL,
    product_type TEXT NOT NULL,
    series TEXT,
    release_year INTEGER,
    piece_count INTEGER,
    image_path TEXT,
    description TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    wanted INTEGER NOT NULL DEFAULT 0 CHECK (wanted IN (0, 1)),
    wanted_price_grosze INTEGER
        CHECK (wanted_price_grosze IS NULL OR wanted_price_grosze >= 0),
    bl_price_grosze INTEGER
        CHECK (bl_price_grosze IS NULL OR bl_price_grosze >= 0),
    bl_price_fetched_at TEXT,
    bo_price_grosze INTEGER
        CHECK (bo_price_grosze IS NULL OR bo_price_grosze >= 0),
    bo_price_fetched_at TEXT,
    wanted_qty INTEGER NOT NULL DEFAULT 1
        CHECK (wanted_qty >= 1 AND wanted_qty <= 999),
    CONSTRAINT products_sku_unique UNIQUE (sku)
);

INSERT INTO products_017 (
    id, sku, name, product_type, series, release_year, piece_count,
    image_path, description, notes, created_at, updated_at,
    wanted, wanted_price_grosze, bl_price_grosze, bl_price_fetched_at,
    bo_price_grosze, bo_price_fetched_at, wanted_qty
)
SELECT
    id, sku, name, product_type, series, release_year, piece_count,
    image_path, description, notes, created_at, updated_at,
    wanted, wanted_price_grosze, bl_price_grosze, bl_price_fetched_at,
    bo_price_grosze, bo_price_fetched_at, wanted_qty
FROM products;

DROP TABLE products;
ALTER TABLE products_017 RENAME TO products;

CREATE INDEX idx_products_type ON products (product_type);
CREATE INDEX idx_products_series ON products (series);
CREATE INDEX idx_products_name ON products (name);
