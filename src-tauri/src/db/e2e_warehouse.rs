//! Scenariusz 10 kroków na osobnym pliku SQLite (nie baza użytkownika).
//! Ścieżka UI: commands → services → db. Krok 10 = drop + reopen tego pliku.

use super::Database;
use crate::services::{inventory, locations, receipts, reports, sales};
use crate::validation::{CustomerDraft, LocationInput, SaleInput};
use crate::db::receipts::ReceiptInput;

#[test]
fn ten_steps_on_separate_file_db() {
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("e2e-warehouse.sqlite");
    let home = std::env::var("HOME").unwrap_or_default();
    assert!(
        !path.starts_with(format!("{home}/.local/share/pl.local.legowarehouse")),
        "E2E nie może tykać bazy użytkownika: {}",
        path.display()
    );

    let expected_profit = 35_000 - 20_000 - 1_000 - 500;

    {
        let db = Database::open(&path).expect("open e2e db");

        let home_wh = locations::create_location(
            &db,
            LocationInput {
                code: "1".into(),
                name: "E2E Dom".into(),
                parent_id: None,
                notes: None,
                kind: None,
            },
        )
        .expect("1: magazyn Dom");
        let shelf_wh = locations::create_location(
            &db,
            LocationInput {
                code: "2".into(),
                name: "E2E Półka".into(),
                parent_id: None,
                notes: None,
                kind: None,
            },
        )
        .expect("magazyn Półka");

        let receipt = receipts::create_receipt(
            &db,
            ReceiptInput {
                product_id: None,
                sku: Some("75301".into()),
                name: Some("E2E X-Wing".into()),
                product_type: Some("SET".into()),
                series: Some("Star Wars".into()),
                release_year: Some(2021),
                piece_count: None,
                quantity: 3,
                unit_cost_grosze: 0,
                unit_costs_grosze: vec![10_000, 20_000, 30_000],
                location_id: home_wh.id,
                purchase_date: "2026-12-11".into(),
                vendor: Some("E2E shop".into()),
                notes: Some("audyt 10 kroków".into()),
                condition_label: Some("Used".into()),
                extra_costs_grosze: 0,
                description: None,
                image_path: None,
                lines: vec![],
                received_free: false,
                market_value_grosze: None,
            },
        )
        .expect("1–2: przyjęcie 3 sztuk");

        assert_eq!(receipt.items.len(), 3, "2: trzy egzemplarze");
        let numbers: Vec<&str> = receipt
            .items
            .iter()
            .map(|row| row.instance_number.as_str())
            .collect();
        assert_eq!(
            numbers,
            vec!["75301.1", "75301.2", "75301.3"],
            "3: unikalne numery"
        );

        let costs: Vec<i64> = receipt.items.iter().map(|row| row.unit_cost_grosze).collect();
        assert_eq!(costs, vec![10_000, 20_000, 30_000], "4: trzy ceny zakupu");

        let first_id = receipt.items[0].inventory_item_id;
        let second_id = receipt.items[1].inventory_item_id;

        locations::move_item_location(&db, first_id, Some(shelf_wh.id)).expect("5: MM");
        let moved = inventory::get_inventory_item(&db, first_id)
            .expect("get moved");
        assert_eq!(moved.location_id, Some(shelf_wh.id));
        assert_eq!(moved.location_name.as_deref(), Some("2 · E2E Półka"));

        let sale = sales::create_sale(
            &db,
            SaleInput {
                inventory_item_id: second_id,
                sale_date: "2026-12-11".into(),
                channel: Some("E2E".into()),
                sale_price_grosze: 35_000,
                commission_grosze: 1_000,
                shipping_cost_grosze: 500,
                packaging_cost_grosze: 0,
                other_costs_grosze: 0,
                notes: None,
                customer_id: None,
                customer: Some(CustomerDraft {
                    name: "E2E Kupujący".into(),
                    ..Default::default()
                }),
                gift_inventory_item_ids: vec![],
                extra_items: vec![],
                payment_method: None,
                shipping_method: None,
                sale_kind: None,
                shipping_charged_grosze: 0,
            },
        )
        .expect("6: sprzedaż .002");

        assert_eq!(sale.sale.instance_number, "75301.2");
        assert_eq!(sale.sale.result_grosze, expected_profit, "9: zysk");
        assert!(
            sale.sale
                .issue_number
                .as_deref()
                .is_some_and(|n| n.starts_with("WZ 1/") && n.ends_with("/2026"))
        );

        let in_stock = inventory::list_inventory(
            &db,
            None,
            Some("IN_STOCK".into()),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        )
        .expect("7: lista IN_STOCK");
        assert_eq!(in_stock.len(), 2, "7: dwa dostępne");
        let leftover: Vec<&str> = in_stock.iter().map(|i| i.instance_number.as_str()).collect();
        assert!(leftover.contains(&"75301.1"));
        assert!(leftover.contains(&"75301.3"));
        assert!(!leftover.contains(&"75301.2"));

        let history = sales::list_sales(&db, Some(10)).expect("8: historia");
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].id, sale.sale.id);
        assert_eq!(history[0].customer_name.as_deref(), Some("E2E Kupujący"));
        assert_eq!(history[0].result_grosze, expected_profit);

        let stats = reports::dashboard_stats(&db, None).expect("dashboard");
        assert_eq!(stats.in_warehouse_count, 2);
        assert_eq!(stats.sold_count, 1);
        assert_eq!(stats.realized_profit_grosze, expected_profit);
        assert_eq!(stats.recent_sales.len(), 1);

        let sold = inventory::get_inventory_item(&db, second_id).expect("sold item");
        assert_eq!(sold.status, "SOLD");
    }

    let db = Database::open(&path).expect("10: reopen");
    let in_stock = inventory::list_inventory(
        &db,
        None,
        Some("IN_STOCK".into()),
        None,
        None,
        None,
        None,
        None,
        None,
        None,
        None,
    )
    .expect("reopen stock");
    assert_eq!(in_stock.len(), 2, "10: po restarcie nadal 2 w magazynie");
    let stats = reports::dashboard_stats(&db, None).expect("reopen stats");
    assert_eq!(stats.sold_count, 1);
    assert_eq!(stats.realized_profit_grosze, expected_profit);
    let history = sales::list_sales(&db, Some(10)).expect("reopen sales");
    assert_eq!(history.len(), 1);
    assert_eq!(history[0].instance_number, "75301.2");
}
