ALTER TABLE products ADD COLUMN wanted_qty INTEGER NOT NULL DEFAULT 1
    CHECK (wanted_qty >= 1 AND wanted_qty <= 999);
