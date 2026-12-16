-- PART w CHECK product_type. SQLite nie umie ALTER CHECK — przebudowa tabeli.
-- FK wyłączane poza transakcją w migrate.rs (pragma w tx to no-op).
-- Czyści też plaintext hasła resetu (zostaje tylko hash).

CREATE TABLE products_009 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL COLLATE NOCASE,
    name TEXT NOT NULL,
    product_type TEXT NOT NULL CHECK (product_type IN ('SET', 'FIGURE', 'PART')),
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
    CONSTRAINT products_sku_unique UNIQUE (sku)
);

INSERT INTO products_009 (
    id, sku, name, product_type, series, release_year, piece_count,
    image_path, description, notes, created_at, updated_at,
    wanted, wanted_price_grosze, bl_price_grosze, bl_price_fetched_at,
    bo_price_grosze, bo_price_fetched_at
)
SELECT
    id, sku, name, product_type, series, release_year, piece_count,
    image_path, description, notes, created_at, updated_at,
    wanted, wanted_price_grosze, bl_price_grosze, bl_price_fetched_at,
    bo_price_grosze, bo_price_fetched_at
FROM products;

DROP TABLE products;
ALTER TABLE products_009 RENAME TO products;

CREATE INDEX idx_products_type ON products (product_type);
CREATE INDEX idx_products_series ON products (series);
CREATE INDEX idx_products_name ON products (name);

DELETE FROM app_settings WHERE key = 'reset_password_plain';
