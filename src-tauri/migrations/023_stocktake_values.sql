ALTER TABLE stocktake_counts ADD COLUMN expected_value_grosze INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stocktake_counts ADD COLUMN counted_value_grosze INTEGER;

UPDATE stocktake_counts
SET expected_value_grosze = (
    SELECT COALESCE(SUM(i.purchase_price_grosze), 0)
    FROM inventory_items i
    JOIN stocktakes s ON s.id = stocktake_counts.stocktake_id
    WHERE i.product_id = stocktake_counts.product_id
      AND i.location_id = s.location_id
      AND i.status IN ('IN_STOCK', 'RESERVED')
);
