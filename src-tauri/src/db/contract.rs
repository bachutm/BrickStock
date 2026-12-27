use super::inventory::{allocate_instance_number, insert_item};
use super::products::insert_product;
use super::reports::dashboard_stats;
use super::sales::{create_sale, undo_sale};
use super::Database;
use crate::validation::{
    validate_inventory_create, validate_product_input, validate_sale_input, CustomerDraft,
    InventoryCreateInput, ProductInput, SaleInput,
};
use lego_domain::{next_instance_number, realized_result, MoneyError};
use rusqlite::Connection;
use serde::Deserialize;
use std::fs;
use std::path::PathBuf;

fn contract_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../testdata/contract")
        .join(name)
}

fn read_json<T: for<'de> Deserialize<'de>>(name: &str) -> T {
    let raw = fs::read_to_string(contract_path(name)).unwrap_or_else(|err| {
        panic!("brak {name}: {err}");
    });
    serde_json::from_str(&raw).unwrap_or_else(|err| panic!("{name}: {err}"))
}

#[derive(Deserialize)]
struct MoneyFile {
    realized_result: Vec<MoneyCase>,
    overflow: MoneyOverflow,
}

#[derive(Deserialize)]
struct MoneyCase {
    sale_price: i64,
    purchase_cost: i64,
    commission: i64,
    shipping: i64,
    packaging: i64,
    other_costs: i64,
    result: i64,
}

#[derive(Deserialize)]
struct MoneyOverflow {
    sale_price: i64,
    purchase_cost: i64,
    commission: i64,
    shipping: i64,
    packaging: i64,
    other_costs: i64,
}

#[derive(Deserialize)]
struct AllocateFile {
    bases: Vec<i64>,
    extra: i64,
    shares: Vec<i64>,
}

#[derive(Deserialize)]
struct InstanceFile {
    sku: String,
    existing: Vec<String>,
    next: String,
    padded_existing: Vec<String>,
    padded_next: String,
}

#[derive(Deserialize)]
struct SaleOneFile {
    sku: String,
    name: String,
    purchase_price_grosze: i64,
    sale_price_grosze: i64,
    commission_grosze: i64,
    shipping_cost_grosze: i64,
    packaging_cost_grosze: i64,
    other_costs_grosze: i64,
    sale_date: String,
    expect: SaleOneExpect,
}

#[derive(Deserialize)]
struct SaleOneExpect {
    instance_number: String,
    status: String,
    result_grosze: i64,
    movement_type: String,
    from_status: String,
    to_status: String,
}

#[derive(Deserialize)]
struct SaleGiftFile {
    sku: String,
    name: String,
    paid_purchase_price_grosze: i64,
    gift_purchase_price_grosze: i64,
    sale_price_grosze: i64,
    sale_date: String,
    expect: SaleGiftExpect,
}

#[derive(Deserialize)]
struct SaleGiftExpect {
    paid_status: String,
    gift_status: String,
    gift_sale_price_grosze: i64,
    gift_result_grosze: i64,
    paid_result_grosze: i64,
    item_count: i64,
}

#[derive(Deserialize)]
struct SaleUndoFile {
    sku: String,
    name: String,
    purchase_price_grosze: i64,
    sale_price_grosze: i64,
    sale_date: String,
    first_status: String,
    second_status: String,
    second_sale_price_grosze: i64,
    expect: SaleUndoExpect,
}

#[derive(Deserialize)]
struct SaleUndoExpect {
    first_status_after_undo: String,
    second_status_after_undo: String,
    reversed: bool,
    realized_profit_grosze: i64,
    undo_movement_type: String,
    undo_reference_type: String,
}

fn seed_product(conn: &Connection, sku: &str, name: &str) -> i64 {
    insert_product(
        conn,
        &validate_product_input(&ProductInput {
            sku: sku.into(),
            name: name.into(),
            product_type: "SET".into(),
            series: None,
            release_year: None,
            piece_count: None,
            image_path: None,
            description: None,
            notes: None,
            wanted: false,
            wanted_price_grosze: None,
            wanted_qty: None,
        })
        .unwrap(),
    )
    .unwrap()
}

fn seed_item(
    conn: &Connection,
    product_id: i64,
    purchase_price_grosze: i64,
    location_id: Option<i64>,
    status: &str,
) -> i64 {
    let number = allocate_instance_number(conn, product_id).unwrap();
    insert_item(
        conn,
        &validate_inventory_create(&InventoryCreateInput {
            product_id,
            purchase_price_grosze,
            purchase_date: Some("2026-01-10".into()),
            purchase_source: None,
            condition_label: None,
            market_value_grosze: purchase_price_grosze,
            location_id,
            status: Some(status.into()),
            notes: None,
        })
        .unwrap(),
        &number,
    )
    .unwrap()
}

fn sale_input(item_id: i64, date: &str, price: i64) -> SaleInput {
    SaleInput {
        inventory_item_id: item_id,
        sale_date: date.into(),
        channel: Some("BrickLink".into()),
        sale_price_grosze: price,
        commission_grosze: 0,
        shipping_cost_grosze: 0,
        packaging_cost_grosze: 0,
        other_costs_grosze: 0,
        notes: None,
        customer_id: None,
        customer: Some(CustomerDraft {
            name: "Klient kontrakt".into(),
            ..Default::default()
        }),
        gift_inventory_item_ids: vec![],
        extra_items: vec![],
        payment_method: None,
        shipping_method: None,
        sale_kind: None,
        shipping_charged_grosze: 0,
    }
}

#[test]
fn contract_vectors_match_desktop() {
    let money: MoneyFile = read_json("money.json");
    for case in money.realized_result {
        let got = realized_result(
            case.sale_price,
            case.purchase_cost,
            case.commission,
            case.shipping,
            case.packaging,
            case.other_costs,
        )
        .unwrap();
        assert_eq!(got, case.result);
    }
    assert_eq!(
        realized_result(
            money.overflow.sale_price,
            money.overflow.purchase_cost,
            money.overflow.commission,
            money.overflow.shipping,
            money.overflow.packaging,
            money.overflow.other_costs,
        ),
        Err(MoneyError::Overflow)
    );

    let allocate: AllocateFile = read_json("allocate_extra.json");
    assert_eq!(
        crate::validation::purchase::allocate_extra_grosze(&allocate.bases, allocate.extra),
        allocate.shares
    );

    let instance: InstanceFile = read_json("instance.json");
    assert_eq!(
        next_instance_number(&instance.sku, &instance.existing).unwrap(),
        instance.next
    );
    assert_eq!(
        next_instance_number(&instance.sku, &instance.padded_existing).unwrap(),
        instance.padded_next
    );

    let one: SaleOneFile = read_json("sale_one_item.json");
    let db = Database::open_in_memory().unwrap();
    db.with_conn(|conn| {
        let product_id = seed_product(conn, &one.sku, &one.name);
        let item_id = seed_item(conn, product_id, one.purchase_price_grosze, None, "IN_STOCK");
        let mut input = sale_input(item_id, &one.sale_date, one.sale_price_grosze);
        input.commission_grosze = one.commission_grosze;
        input.shipping_cost_grosze = one.shipping_cost_grosze;
        input.packaging_cost_grosze = one.packaging_cost_grosze;
        input.other_costs_grosze = one.other_costs_grosze;
        let sale_id = create_sale(conn, &validate_sale_input(&input).unwrap())?;
        let (status, number, result): (String, String, i64) = conn.query_row(
            "SELECT i.status, i.instance_number, si.result_grosze
             FROM sale_items si
             JOIN inventory_items i ON i.id = si.inventory_item_id
             WHERE si.sale_id = ?1",
            [sale_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        assert_eq!(status, one.expect.status);
        assert_eq!(number, one.expect.instance_number);
        assert_eq!(result, one.expect.result_grosze);
        let (movement, from_status, to_status): (String, String, String) = conn.query_row(
            "SELECT movement_type, from_status, to_status
             FROM stock_movements
             WHERE reference_type = 'sale' AND reference_id = ?1 AND inventory_item_id = ?2",
            rusqlite::params![sale_id, item_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        assert_eq!(movement, one.expect.movement_type);
        assert_eq!(from_status, one.expect.from_status);
        assert_eq!(to_status, one.expect.to_status);
        Ok(())
    })
    .unwrap();

    let gift: SaleGiftFile = read_json("sale_gift_promo.json");
    let db = Database::open_in_memory().unwrap();
    db.with_conn(|conn| {
        conn.execute("INSERT INTO locations (name) VALUES ('Dom')", [])?;
        conn.execute(
            "INSERT INTO locations (name, kind) VALUES ('Gratis', 'PROMO')",
            [],
        )?;
        let product_id = seed_product(conn, &gift.sku, &gift.name);
        let paid_id = seed_item(
            conn,
            product_id,
            gift.paid_purchase_price_grosze,
            Some(1),
            "IN_STOCK",
        );
        let gift_id = seed_item(
            conn,
            product_id,
            gift.gift_purchase_price_grosze,
            Some(2),
            "IN_STOCK",
        );
        let mut input = sale_input(paid_id, &gift.sale_date, gift.sale_price_grosze);
        input.gift_inventory_item_ids = vec![gift_id];
        let sale_id = create_sale(conn, &validate_sale_input(&input).unwrap())?;
        let paid_status: String = conn.query_row(
            "SELECT status FROM inventory_items WHERE id = ?1",
            [paid_id],
            |row| row.get(0),
        )?;
        let gift_status: String = conn.query_row(
            "SELECT status FROM inventory_items WHERE id = ?1",
            [gift_id],
            |row| row.get(0),
        )?;
        let (gift_price, gift_result): (i64, i64) = conn.query_row(
            "SELECT sale_price_grosze, result_grosze FROM sale_items WHERE inventory_item_id = ?1",
            [gift_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        let paid_result: i64 = conn.query_row(
            "SELECT result_grosze FROM sale_items WHERE inventory_item_id = ?1",
            [paid_id],
            |row| row.get(0),
        )?;
        let item_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sale_items WHERE sale_id = ?1",
            [sale_id],
            |row| row.get(0),
        )?;
        assert_eq!(paid_status, gift.expect.paid_status);
        assert_eq!(gift_status, gift.expect.gift_status);
        assert_eq!(gift_price, gift.expect.gift_sale_price_grosze);
        assert_eq!(gift_result, gift.expect.gift_result_grosze);
        assert_eq!(paid_result, gift.expect.paid_result_grosze);
        assert_eq!(item_count, gift.expect.item_count);
        Ok(())
    })
    .unwrap();

    let undo: SaleUndoFile = read_json("sale_undo.json");
    let db = Database::open_in_memory().unwrap();
    db.with_conn(|conn| {
        let product_id = seed_product(conn, &undo.sku, &undo.name);
        let first = seed_item(
            conn,
            product_id,
            undo.purchase_price_grosze,
            None,
            &undo.first_status,
        );
        let second = seed_item(
            conn,
            product_id,
            undo.purchase_price_grosze,
            None,
            &undo.second_status,
        );
        let mut input = sale_input(first, &undo.sale_date, undo.sale_price_grosze);
        input.extra_items.push(crate::validation::sale::SaleLineInput {
            inventory_item_id: second,
            sale_price_grosze: undo.second_sale_price_grosze,
        });
        let sale_id = create_sale(conn, &validate_sale_input(&input).unwrap())?;
        undo_sale(conn, sale_id)?;
        let first_status: String = conn.query_row(
            "SELECT status FROM inventory_items WHERE id = ?1",
            [first],
            |row| row.get(0),
        )?;
        let second_status: String = conn.query_row(
            "SELECT status FROM inventory_items WHERE id = ?1",
            [second],
            |row| row.get(0),
        )?;
        let reversed: Option<String> = conn.query_row(
            "SELECT reversed_at FROM sales WHERE id = ?1",
            [sale_id],
            |row| row.get(0),
        )?;
        let dash = dashboard_stats(conn, None)?;
        let undo_moves: i64 = conn.query_row(
            "SELECT COUNT(*) FROM stock_movements
             WHERE movement_type = ?1 AND reference_type = ?2 AND reference_id = ?3",
            rusqlite::params![
                undo.expect.undo_movement_type,
                undo.expect.undo_reference_type,
                sale_id
            ],
            |row| row.get(0),
        )?;
        assert_eq!(first_status, undo.expect.first_status_after_undo);
        assert_eq!(second_status, undo.expect.second_status_after_undo);
        assert_eq!(reversed.is_some(), undo.expect.reversed);
        assert_eq!(dash.realized_profit_grosze, undo.expect.realized_profit_grosze);
        assert_eq!(undo_moves, 2);
        Ok(())
    })
    .unwrap();
}
