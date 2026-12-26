ALTER TABLE purchase_items ADD COLUMN product_sku TEXT;
ALTER TABLE purchase_items ADD COLUMN product_name TEXT;

UPDATE purchase_items
SET product_sku = (SELECT sku FROM products WHERE products.id = purchase_items.product_id),
    product_name = (SELECT name FROM products WHERE products.id = purchase_items.product_id);

UPDATE inventory_items
SET instance_number = substr(instance_number, 1, instr(instance_number, '.'))
    || CAST(CAST(substr(instance_number, instr(instance_number, '.') + 1) AS INTEGER) AS TEXT)
WHERE instance_number IS NOT NULL
  AND instr(instance_number, '.') > 0
  AND substr(instance_number, instr(instance_number, '.') + 1) GLOB '[0-9]*';

UPDATE stocktake_lines
SET previous_instance_number = substr(previous_instance_number, 1, instr(previous_instance_number, '.'))
    || CAST(CAST(substr(previous_instance_number, instr(previous_instance_number, '.') + 1) AS INTEGER) AS TEXT)
WHERE previous_instance_number IS NOT NULL
  AND instr(previous_instance_number, '.') > 0
  AND substr(previous_instance_number, instr(previous_instance_number, '.') + 1) GLOB '[0-9]*';
