ALTER TABLE products ADD COLUMN bl_max_price_grosze INTEGER
    CHECK (bl_max_price_grosze IS NULL OR bl_max_price_grosze >= 0);

ALTER TABLE products ADD COLUMN bo_max_price_grosze INTEGER
    CHECK (bo_max_price_grosze IS NULL OR bo_max_price_grosze >= 0);
