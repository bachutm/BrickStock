use rusqlite::Connection;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum MigrationError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("migracja {0} już jest w niespójnym stanie")]
    Inconsistent(i64),
}

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "001_init",
        sql: include_str!("../../migrations/001_init.sql"),
    },
    Migration {
        version: 2,
        name: "002_app_settings",
        sql: include_str!("../../migrations/002_app_settings.sql"),
    },
    Migration {
        version: 3,
        name: "003_inventory_photos",
        sql: include_str!("../../migrations/003_inventory_photos.sql"),
    },
    Migration {
        version: 4,
        name: "004_allocated_extra",
        sql: include_str!("../../migrations/004_allocated_extra.sql"),
    },
    Migration {
        version: 5,
        name: "005_wanted_alert",
        sql: include_str!("../../migrations/005_wanted_alert.sql"),
    },
    Migration {
        version: 6,
        name: "006_bl_price",
        sql: include_str!("../../migrations/006_bl_price.sql"),
    },
    Migration {
        version: 7,
        name: "007_accounting",
        sql: include_str!("../../migrations/007_accounting.sql"),
    },
    Migration {
        version: 8,
        name: "008_bo_price",
        sql: include_str!("../../migrations/008_bo_price.sql"),
    },
    Migration {
        version: 9,
        name: "009_product_type_part",
        sql: include_str!("../../migrations/009_product_type_part.sql"),
    },
    Migration {
        version: 10,
        name: "010_wanted_qty",
        sql: include_str!("../../migrations/010_wanted_qty.sql"),
    },
    Migration {
        version: 11,
        name: "011_customers_issue",
        sql: include_str!("../../migrations/011_customers_issue.sql"),
    },
    Migration {
        version: 12,
        name: "012_location_kind",
        sql: include_str!("../../migrations/012_location_kind.sql"),
    },
    Migration {
        version: 13,
        name: "013_sale_docs",
        sql: include_str!("../../migrations/013_sale_docs.sql"),
    },
    Migration {
        version: 14,
        name: "014_customer_rating",
        sql: include_str!("../../migrations/014_customer_rating.sql"),
    },
    Migration {
        version: 15,
        name: "015_dn_limit_seed",
        sql: include_str!("../../migrations/015_dn_limit_seed.sql"),
    },
    Migration {
        version: 16,
        name: "016_doc_counters",
        sql: include_str!("../../migrations/016_doc_counters.sql"),
    },
    Migration {
        version: 17,
        name: "017_product_types",
        sql: include_str!("../../migrations/017_product_types.sql"),
    },
    Migration {
        version: 18,
        name: "018_price_min",
        sql: include_str!("../../migrations/018_price_min.sql"),
    },
    Migration {
        version: 19,
        name: "019_accounting_purchase_dismiss",
        sql: include_str!("../../migrations/019_accounting_purchase_dismiss.sql"),
    },
    Migration {
        version: 20,
        name: "020_location_code",
        sql: include_str!("../../migrations/020_location_code.sql"),
    },
    Migration {
        version: 21,
        name: "021_stocktake",
        sql: include_str!("../../migrations/021_stocktake.sql"),
    },
    Migration {
        version: 22,
        name: "022_stocktake_counts",
        sql: include_str!("../../migrations/022_stocktake_counts.sql"),
    },
    Migration {
        version: 23,
        name: "023_stocktake_values",
        sql: include_str!("../../migrations/023_stocktake_values.sql"),
    },
    Migration {
        version: 24,
        name: "024_missing_instance_number",
        sql: include_str!("../../migrations/024_missing_instance_number.sql"),
    },
    Migration {
        version: 25,
        name: "025_receipt_snapshot_instance",
        sql: include_str!("../../migrations/025_receipt_snapshot_instance.sql"),
    },
    Migration {
        version: 26,
        name: "026_accounting_snapshot_qty",
        sql: include_str!("../../migrations/026_accounting_snapshot_qty.sql"),
    },
    Migration {
        version: 27,
        name: "027_received_free",
        sql: include_str!("../../migrations/027_received_free.sql"),
    },
    Migration {
        version: 28,
        name: "028_tax",
        sql: include_str!("../../migrations/028_tax.sql"),
    },
    Migration {
        version: 29,
        name: "029_item_docs",
        sql: include_str!("../../migrations/029_item_docs.sql"),
    },
    Migration {
        version: 30,
        name: "030_price_max",
        sql: include_str!("../../migrations/030_price_max.sql"),
    },
];

pub fn migrate(conn: &Connection) -> Result<i64, MigrationError> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        ",
    )?;

    let current: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;

    let mut applied = current;
    for migration in MIGRATIONS {
        if migration.version <= current {
            continue;
        }
        if migration.version != applied + 1 {
            return Err(MigrationError::Inconsistent(migration.version));
        }

        // 009 przebudowuje products; PRAGMA foreign_keys w transakcji to no-op.
        let rebuild_products = migration.version == 9 || migration.version == 17 || migration.version == 21 || migration.version == 24;
        if rebuild_products {
            conn.pragma_update(None, "foreign_keys", false)?;
        }
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch(migration.sql)?;
        tx.execute(
            "INSERT INTO schema_migrations (version, name) VALUES (?1, ?2)",
            (migration.version, migration.name),
        )?;
        tx.commit()?;
        if rebuild_products {
            conn.pragma_update(None, "foreign_keys", true)?;
        }
        applied = migration.version;
    }

    Ok(applied)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn second_migrate_is_noop() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        assert_eq!(migrate(&conn).unwrap(), 30);
        assert_eq!(migrate(&conn).unwrap(), 30);
        let rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(rows, 30);
    }

    #[test]
    fn migration_24_rebuilds_inventory_with_child_foreign_keys() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        )
        .unwrap();
        for migration in MIGRATIONS.iter().filter(|item| item.version <= 23) {
            if migration.version == 9 || migration.version == 17 || migration.version == 21 {
                conn.pragma_update(None, "foreign_keys", false).unwrap();
            }
            conn.execute_batch(migration.sql).unwrap();
            conn.execute(
                "INSERT INTO schema_migrations (version, name) VALUES (?1, ?2)",
                (migration.version, migration.name),
            )
            .unwrap();
            if migration.version == 9 || migration.version == 17 || migration.version == 21 {
                conn.pragma_update(None, "foreign_keys", true).unwrap();
            }
        }
        conn.execute(
            "INSERT INTO products (sku, name, product_type) VALUES ('75301', 'X', 'SET')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO locations (name, code) VALUES ('A', '1')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze, location_id, status)
             VALUES (1, '75301.001', 1000, 1, 'MISSING')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO stock_movements (inventory_item_id, movement_type, to_status)
             VALUES (1, 'ADJUSTMENT', 'MISSING')",
            [],
        )
        .unwrap();
        assert_eq!(migrate(&conn).unwrap(), 30);
        let number: Option<String> = conn
            .query_row("SELECT instance_number FROM inventory_items WHERE id = 1", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(number, None);
        let moves: i64 = conn
            .query_row("SELECT COUNT(*) FROM stock_movements", [], |row| row.get(0))
            .unwrap();
        assert_eq!(moves, 1);
    }

    #[test]
    fn migration_4_adds_column_without_changing_old_prices() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        conn.execute_batch(include_str!("../../migrations/001_init.sql"))
            .unwrap();
        conn.execute_batch(include_str!("../../migrations/002_app_settings.sql"))
            .unwrap();
        conn.execute_batch(include_str!("../../migrations/003_inventory_photos.sql"))
            .unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        )
        .unwrap();
        for (version, name) in [(1, "001_init"), (2, "002_app_settings"), (3, "003_inventory_photos")]
        {
            conn.execute(
                "INSERT INTO schema_migrations (version, name) VALUES (?1, ?2)",
                (version, name),
            )
            .unwrap();
        }
        conn.execute(
            "INSERT INTO products (sku, name, product_type) VALUES ('75301', 'X', 'SET')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
             VALUES (1, '75301.001', 22222)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO price_history (inventory_item_id, market_value_grosze, note)
             VALUES (1, 30000, 'aktualizacja wyceny')",
            [],
        )
        .unwrap();

        assert_eq!(migrate(&conn).unwrap(), 30);

        let (price, extra): (i64, i64) = conn
            .query_row(
                "SELECT purchase_price_grosze, allocated_extra_grosze FROM inventory_items",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(price, 22_222);
        assert_eq!(extra, 0);
        let history: i64 = conn
            .query_row("SELECT COUNT(*) FROM price_history", [], |row| row.get(0))
            .unwrap();
        assert_eq!(history, 1);
        let products: i64 = conn
            .query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))
            .unwrap();
        assert_eq!(products, 1);
    }

    #[test]
    fn migration_9_allows_part_keeps_set_and_drops_password_plain() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        for sql in [
            include_str!("../../migrations/001_init.sql"),
            include_str!("../../migrations/002_app_settings.sql"),
            include_str!("../../migrations/003_inventory_photos.sql"),
            include_str!("../../migrations/004_allocated_extra.sql"),
            include_str!("../../migrations/005_wanted_alert.sql"),
            include_str!("../../migrations/006_bl_price.sql"),
            include_str!("../../migrations/007_accounting.sql"),
            include_str!("../../migrations/008_bo_price.sql"),
        ] {
            conn.execute_batch(sql).unwrap();
        }
        conn.execute_batch(
            "CREATE TABLE schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL DEFAULT (datetime('now'))
            );",
        )
        .unwrap();
        for (version, name) in [
            (1, "001_init"),
            (2, "002_app_settings"),
            (3, "003_inventory_photos"),
            (4, "004_allocated_extra"),
            (5, "005_wanted_alert"),
            (6, "006_bl_price"),
            (7, "007_accounting"),
            (8, "008_bo_price"),
        ] {
            conn.execute(
                "INSERT INTO schema_migrations (version, name) VALUES (?1, ?2)",
                (version, name),
            )
            .unwrap();
        }
        conn.execute(
            "INSERT INTO products (sku, name, product_type) VALUES ('75301', 'X', 'SET')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
             VALUES (1, '75301.001', 22222)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO app_settings (key, value) VALUES ('reset_password_plain', 'secret')",
            [],
        )
        .unwrap();
        let part_before = conn.execute(
            "INSERT INTO products (sku, name, product_type) VALUES ('3001', 'Brick', 'PART')",
            [],
        );
        assert!(part_before.is_err());

        assert_eq!(migrate(&conn).unwrap(), 30);

        conn.execute(
            "INSERT INTO products (sku, name, product_type) VALUES ('3001', 'Brick', 'PART')",
            [],
        )
        .unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 2);
        let price: i64 = conn
            .query_row(
                "SELECT purchase_price_grosze FROM inventory_items WHERE instance_number = '75301.1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(price, 22_222);
        let plain: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM app_settings WHERE key = 'reset_password_plain'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(plain, 0);
    }
}
