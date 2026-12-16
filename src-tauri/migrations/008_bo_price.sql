ALTER TABLE products ADD COLUMN bo_price_grosze INTEGER
    CHECK (bo_price_grosze IS NULL OR bo_price_grosze >= 0);

ALTER TABLE products ADD COLUMN bo_price_fetched_at TEXT;
