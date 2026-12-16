CREATE TABLE IF NOT EXISTS doc_counters (
    kind TEXT NOT NULL,
    year INTEGER NOT NULL,
    last_n INTEGER NOT NULL,
    PRIMARY KEY (kind, year)
);
