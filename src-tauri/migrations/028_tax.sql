ALTER TABLE sales ADD COLUMN sale_kind TEXT NOT NULL DEFAULT 'UNREGISTERED_ACTIVITY'
    CHECK (sale_kind IN ('UNREGISTERED_ACTIVITY', 'PRIVATE_ASSET'));

ALTER TABLE sales ADD COLUMN shipping_charged_grosze INTEGER NOT NULL DEFAULT 0
    CHECK (shipping_charged_grosze >= 0);

ALTER TABLE accounting_sales ADD COLUMN sale_kind TEXT NOT NULL DEFAULT 'UNREGISTERED_ACTIVITY'
    CHECK (sale_kind IN ('UNREGISTERED_ACTIVITY', 'PRIVATE_ASSET'));

ALTER TABLE accounting_sales ADD COLUMN refund_grosze INTEGER NOT NULL DEFAULT 0
    CHECK (refund_grosze >= 0);

ALTER TABLE accounting_sales ADD COLUMN buyer_shipping_grosze INTEGER NOT NULL DEFAULT 0
    CHECK (buyer_shipping_grosze >= 0);

UPDATE accounting_sales SET sale_kind = 'UNREGISTERED_ACTIVITY';

ALTER TABLE accounting_costs ADD COLUMN paid_date TEXT;

CREATE TABLE activity_other_income (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    income_date TEXT NOT NULL,
    amount_grosze INTEGER NOT NULL CHECK (amount_grosze >= 0),
    description TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE tax_year_params (
    year INTEGER PRIMARY KEY,
    pit_threshold_grosze INTEGER NOT NULL CHECK (pit_threshold_grosze >= 0),
    vat_limit_grosze INTEGER NOT NULL CHECK (vat_limit_grosze >= 0),
    notes TEXT
);

INSERT INTO tax_year_params (year, pit_threshold_grosze, vat_limit_grosze, notes)
VALUES (2026, 12000000, 20000000, 'Próg PIT 12/32 120000 PLN; limit VAT 200000 PLN');

INSERT INTO app_settings (key, value)
SELECT 'vat_status', 'exempt'
WHERE NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'vat_status');
