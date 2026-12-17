ALTER TABLE locations ADD COLUMN code TEXT;
UPDATE locations SET code = CAST(id AS TEXT) WHERE code IS NULL OR TRIM(code) = '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_locations_code ON locations (code);
