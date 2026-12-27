//! Pomiary listy magazynu i historii cen. Osobny plik SQLite, nie baza użytkownika.

use super::inventory::{count_by_status, list_items, list_price_history_for_product, InventoryListQuery};
use super::Database;
use rusqlite::{params, Connection};
use std::time::Instant;

fn stock_query() -> InventoryListQuery {
    InventoryListQuery {
        query: None,
        status: Some("IN_STOCK".into()),
        product_id: None,
        location_id: None,
        product_type: None,
        series: None,
        condition_label: None,
        has_photos: None,
        sort_by: "instance_number".into(),
        sort_dir: "asc".into(),
    }
}

fn seed_range(conn: &Connection, from: i64, to: i64) -> Result<(), super::DbError> {
    let tx = conn.unchecked_transaction()?;
    for i in from..to {
        tx.execute(
            "INSERT INTO products (sku, name, product_type) VALUES (?1, ?2, 'SET')",
            params![format!("S{i}"), format!("Set {i}")],
        )?;
        let product_id = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze, market_value_grosze)
             VALUES (?1, ?2, 1000, 1200)",
            params![product_id, format!("{i}.001")],
        )?;
    }
    tx.commit()?;
    Ok(())
}

#[test]
fn load_measurements_on_isolated_file() {
    let dir = tempfile::tempdir().unwrap();
    let db = Database::open(dir.path().join("perf.sqlite")).unwrap();
    db.with_conn(|conn| {
        let mut have = 0i64;
        for target in [1_000_i64, 5_000, 20_000, 50_000] {
            let started = Instant::now();
            seed_range(conn, have, target)?;
            let insert_ms = started.elapsed().as_millis();
            have = target;

            let started = Instant::now();
            let rows = list_items(conn, &stock_query())?;
            let list_ms = started.elapsed().as_millis();
            assert_eq!(rows.len() as i64, target);

            let started = Instant::now();
            let counts = count_by_status(conn)?;
            let count_ms = started.elapsed().as_millis();
            assert_eq!(counts.in_stock, target);

            eprintln!(
                "PERF items={target} insert_ms={insert_ms} list_ms={list_ms} count_ms={count_ms}"
            );
        }

        let started = Instant::now();
        let tx = conn.unchecked_transaction()?;
        for i in 0..100_000i64 {
            tx.execute(
                "INSERT INTO price_history (inventory_item_id, market_value_grosze, note)
                 VALUES (1, ?1, 'load')",
                [1_000 + (i % 50)],
            )?;
        }
        tx.commit()?;
        let insert_ms = started.elapsed().as_millis();

        let started = Instant::now();
        let history = list_price_history_for_product(conn, 1)?;
        let list_ms = started.elapsed().as_millis();
        assert_eq!(history.len(), 500);

        eprintln!(
            "PERF price_history=100000 insert_ms={insert_ms} list_ms={list_ms} returned={}",
            history.len()
        );
        Ok(())
    })
    .unwrap();
}
