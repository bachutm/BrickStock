-- Cena z BrickLink (price guide, oferty) przy alercie Wanted.

ALTER TABLE products ADD COLUMN bl_price_grosze INTEGER
    CHECK (bl_price_grosze IS NULL OR bl_price_grosze >= 0);

ALTER TABLE products ADD COLUMN bl_price_fetched_at TEXT;
