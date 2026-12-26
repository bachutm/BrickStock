ALTER TABLE inventory_items
ADD COLUMN received_free INTEGER NOT NULL DEFAULT 0 CHECK (received_free IN (0, 1));
