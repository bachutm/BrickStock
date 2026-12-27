ALTER TABLE accounting_docs ADD COLUMN inventory_item_id INTEGER REFERENCES inventory_items (id) ON DELETE SET NULL;
