CREATE TABLE activity_limits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    year INTEGER NOT NULL UNIQUE,
    min_wage_grosze INTEGER NOT NULL CHECK (min_wage_grosze >= 0),
    multiplier_pct INTEGER NOT NULL CHECK (multiplier_pct >= 0),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO activity_limits (year, min_wage_grosze, multiplier_pct, notes)
VALUES (2026, 480600, 225, '225% minimalnego wynagrodzenia 4806 PLN');

CREATE TABLE accounting_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER UNIQUE REFERENCES sales (id) ON DELETE SET NULL,
    sale_date TEXT NOT NULL,
    sku TEXT NOT NULL,
    set_name TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
    unit_price_grosze INTEGER NOT NULL DEFAULT 0 CHECK (unit_price_grosze >= 0),
    line_total_grosze INTEGER NOT NULL DEFAULT 0 CHECK (line_total_grosze >= 0),
    payment_date TEXT,
    platform TEXT NOT NULL DEFAULT 'BrickLink',
    order_number TEXT,
    buyer TEXT,
    shipping_charged_grosze INTEGER NOT NULL DEFAULT 0 CHECK (shipping_charged_grosze >= 0),
    payment_status TEXT NOT NULL DEFAULT 'unpaid'
        CHECK (payment_status IN ('unpaid', 'paid', 'partial', 'refunded')),
    order_status TEXT NOT NULL DEFAULT 'open'
        CHECK (order_status IN ('open', 'fulfilled', 'cancelled', 'returned')),
    fulfilled_date TEXT,
    cash_received_grosze INTEGER NOT NULL DEFAULT 0 CHECK (cash_received_grosze >= 0),
    discount_grosze INTEGER NOT NULL DEFAULT 0 CHECK (discount_grosze >= 0),
    cancelled INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0, 1)),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_accounting_sales_date ON accounting_sales (sale_date);
CREATE INDEX idx_accounting_sales_platform ON accounting_sales (platform);

CREATE TABLE accounting_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id INTEGER UNIQUE REFERENCES purchases (id) ON DELETE SET NULL,
    purchase_date TEXT NOT NULL,
    vendor TEXT,
    sku TEXT,
    set_name TEXT,
    ean TEXT,
    qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
    unit_cost_grosze INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_grosze >= 0),
    line_total_grosze INTEGER NOT NULL DEFAULT 0 CHECK (line_total_grosze >= 0),
    document_number TEXT,
    document_type TEXT NOT NULL DEFAULT 'receipt'
        CHECK (document_type IN ('receipt', 'invoice', 'other')),
    payment_date TEXT,
    tax_deductible INTEGER NOT NULL DEFAULT 0 CHECK (tax_deductible IN (0, 1)),
    stock_status TEXT,
    notes TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_accounting_purchases_date ON accounting_purchases (purchase_date);

CREATE TABLE accounting_costs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    incurred_date TEXT NOT NULL,
    category TEXT NOT NULL,
    amount_grosze INTEGER NOT NULL CHECK (amount_grosze >= 0),
    currency TEXT NOT NULL DEFAULT 'PLN',
    fx_rate_bps INTEGER,
    vendor TEXT,
    document_number TEXT,
    description TEXT,
    sale_id INTEGER REFERENCES sales (id) ON DELETE SET NULL,
    settlement_status TEXT NOT NULL DEFAULT 'open'
        CHECK (settlement_status IN ('open', 'settled')),
    tax_deductible INTEGER NOT NULL DEFAULT 1 CHECK (tax_deductible IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_accounting_costs_date ON accounting_costs (incurred_date);
CREATE INDEX idx_accounting_costs_cat ON accounting_costs (category);

CREATE TABLE accounting_docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_date TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    amount_grosze INTEGER,
    file_path TEXT NOT NULL,
    original_name TEXT,
    sale_id INTEGER REFERENCES sales (id) ON DELETE SET NULL,
    purchase_id INTEGER REFERENCES purchases (id) ON DELETE SET NULL,
    cost_id INTEGER REFERENCES accounting_costs (id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE accounting_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    payload TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_accounting_audit_entity ON accounting_audit (entity_type, entity_id);
