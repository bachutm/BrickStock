UPDATE accounting_sales
SET
  qty = (SELECT COUNT(*) FROM sale_items WHERE sale_id = accounting_sales.sale_id),
  line_total_grosze = (
    SELECT COALESCE(SUM(sale_price_grosze), 0)
    FROM sale_items
    WHERE sale_id = accounting_sales.sale_id
  ),
  shipping_charged_grosze = (
    SELECT COALESCE(SUM(shipping_cost_grosze), 0)
    FROM sale_items
    WHERE sale_id = accounting_sales.sale_id
  ),
  sku = (
    SELECT p.sku
    FROM sale_items si
    JOIN inventory_items i ON i.id = si.inventory_item_id
    JOIN products p ON p.id = i.product_id
    WHERE si.sale_id = accounting_sales.sale_id
    ORDER BY si.id
    LIMIT 1
  ),
  set_name = (
    SELECT p.name
    FROM sale_items si
    JOIN inventory_items i ON i.id = si.inventory_item_id
    JOIN products p ON p.id = i.product_id
    WHERE si.sale_id = accounting_sales.sale_id
    ORDER BY si.id
    LIMIT 1
  )
WHERE sale_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM sale_items WHERE sale_id = accounting_sales.sale_id);

UPDATE accounting_sales
SET unit_price_grosze = CASE
  WHEN qty > 0 THEN CAST(ROUND(1.0 * line_total_grosze / qty) AS INTEGER)
  ELSE 0
END
WHERE sale_id IS NOT NULL;

UPDATE accounting_purchases
SET
  line_total_grosze = line_total_grosze + COALESCE(
    (SELECT extra_costs_grosze FROM purchases WHERE id = accounting_purchases.purchase_id),
    0
  ),
  sku = (
    SELECT pr.sku
    FROM purchase_items pi
    JOIN products pr ON pr.id = pi.product_id
    WHERE pi.purchase_id = accounting_purchases.purchase_id
    ORDER BY pi.id
    LIMIT 1
  ),
  set_name = (
    SELECT pr.name
    FROM purchase_items pi
    JOIN products pr ON pr.id = pi.product_id
    WHERE pi.purchase_id = accounting_purchases.purchase_id
    ORDER BY pi.id
    LIMIT 1
  )
WHERE purchase_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM purchase_items WHERE purchase_id = accounting_purchases.purchase_id);

UPDATE accounting_purchases
SET unit_cost_grosze = CASE
  WHEN qty > 0 THEN CAST(ROUND(1.0 * line_total_grosze / qty) AS INTEGER)
  ELSE unit_cost_grosze
END
WHERE purchase_id IS NOT NULL;
