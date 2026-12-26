ALTER TABLE stocktakes ADD COLUMN doc_number TEXT;

CREATE TABLE stocktake_counts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    stocktake_id INTEGER NOT NULL REFERENCES stocktakes (id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
    expected_qty INTEGER NOT NULL CHECK (expected_qty >= 0),
    counted_qty INTEGER CHECK (counted_qty IS NULL OR counted_qty >= 0),
    UNIQUE (stocktake_id, product_id)
);

CREATE INDEX idx_stocktake_counts_session ON stocktake_counts (stocktake_id);
