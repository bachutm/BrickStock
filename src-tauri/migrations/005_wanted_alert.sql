-- Alert Wanted: flaga + cena docelowa zakupu. Stare wpisy z notatek.

ALTER TABLE products ADD COLUMN wanted INTEGER NOT NULL DEFAULT 0
    CHECK (wanted IN (0, 1));

ALTER TABLE products ADD COLUMN wanted_price_grosze INTEGER
    CHECK (wanted_price_grosze IS NULL OR wanted_price_grosze >= 0);

UPDATE products
SET wanted = 1
WHERE lower(coalesce(notes, '')) LIKE '%wanted%'
   OR lower(coalesce(notes, '')) LIKE '%wishlist%';
