CREATE TABLE customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE issue_counters (
    year INTEGER PRIMARY KEY,
    last_n INTEGER NOT NULL CHECK (last_n >= 0)
);

ALTER TABLE sales ADD COLUMN customer_id INTEGER REFERENCES customers (id);
ALTER TABLE sales ADD COLUMN issue_number TEXT;

UPDATE sales
SET issue_number = (
    SELECT CAST(x.rn AS TEXT) || '/' || x.y
    FROM (
        SELECT
            id,
            strftime('%Y', sale_date) AS y,
            ROW_NUMBER() OVER (
                PARTITION BY strftime('%Y', sale_date)
                ORDER BY sale_date, id
            ) AS rn
        FROM sales
    ) AS x
    WHERE x.id = sales.id
)
WHERE issue_number IS NULL;

INSERT INTO issue_counters (year, last_n)
SELECT CAST(strftime('%Y', sale_date) AS INTEGER), COUNT(*)
FROM sales
GROUP BY 1;

CREATE UNIQUE INDEX idx_sales_issue_number ON sales (issue_number)
    WHERE issue_number IS NOT NULL;
CREATE INDEX idx_sales_customer ON sales (customer_id);
