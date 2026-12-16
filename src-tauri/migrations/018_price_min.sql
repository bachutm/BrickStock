ALTER TABLE products ADD COLUMN bl_min_price_grosze INTEGER
    CHECK (bl_min_price_grosze IS NULL OR bl_min_price_grosze >= 0);

ALTER TABLE products ADD COLUMN bo_min_price_grosze INTEGER
    CHECK (bo_min_price_grosze IS NULL OR bo_min_price_grosze >= 0);

CREATE TABLE IF NOT EXISTS price_corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_number TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    lines_json TEXT NOT NULL
);
