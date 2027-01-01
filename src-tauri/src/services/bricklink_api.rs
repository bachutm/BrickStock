use crate::db::{settings, Database};
use crate::services::external_api::{
    bricklink_authorization_header, bricklink_item_type, condition_is_used, decode_basic_html,
    http_client, note_request, parse_bl_price, product_type_from_bricklink, ExternalApiError,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const BASE: &str = "https://api.bricklink.com/api/store/v1";
const IMPORTED_KEY: &str = "bricklink.imported_orders";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkOrder {
    pub order_id: String,
    pub date_ordered: String,
    pub buyer_name: String,
    pub seller_name: String,
    pub store_name: String,
    pub status: String,
    pub total_count: i64,
    pub unique_count: i64,
    pub currency: String,
    pub subtotal_grosze: Option<i64>,
    pub shipping_grosze: Option<i64>,
    pub grandtotal_grosze: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkOrderItem {
    pub sku: String,
    pub name: String,
    pub product_type: String,
    pub quantity: i64,
    pub new_or_used: String,
    pub completeness: String,
    pub unit_price_grosze: Option<i64>,
    pub image_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkOrderMessage {
    pub subject: String,
    pub body: String,
    pub from: String,
    pub to: String,
    pub date_sent: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkStoreItem {
    pub inventory_id: i64,
    pub sku: String,
    pub name: String,
    pub product_type: String,
    pub quantity: i64,
    pub new_or_used: String,
    pub completeness: String,
    pub unit_price_grosze: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkStockPrice {
    pub min_grosze: Option<i64>,
    pub avg_grosze: Option<i64>,
    pub max_grosze: Option<i64>,
    pub new_or_used: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkSuperset {
    pub sku: String,
    pub name: String,
    pub product_type: String,
    pub quantity: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkFeedback {
    pub feedback_id: i64,
    pub order_id: String,
    pub from: String,
    pub to: String,
    pub date_rated: String,
    pub rating: i64,
    pub rating_of_bs: String,
    pub comment: String,
    pub reply: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkSaved<T> {
    pub rows: T,
    pub fetched_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkMemberRatings {
    pub username: String,
    pub praise: i64,
    pub neutral: i64,
    pub complaint: i64,
    pub feedback_rating: i64,
    pub received_count: i64,
    pub store_praise_pct: Option<f64>,
    pub award_brick: String,
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BricklinkStoreWrite {
    pub sku: String,
    pub product_type: String,
    pub quantity: i64,
    pub unit_price_grosze: i64,
    pub condition_label: Option<String>,
}

fn account(db: &Database) -> Result<settings::BrickLinkAccount, ExternalApiError> {
    db.with_conn(settings::get_bricklink_account)?
        .ok_or_else(|| ExternalApiError::Business("BrickLink nie jest połączony".into()))
}

fn json_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        Value::Number(number) => number.to_string(),
        Value::Bool(flag) => flag.to_string(),
        _ => String::new(),
    }
}

fn json_i64(value: &Value) -> i64 {
    match value {
        Value::Number(number) => number.as_i64().unwrap_or(0),
        Value::String(text) => text.trim().parse().unwrap_or(0),
        _ => 0,
    }
}

fn money(value: &Value) -> Option<i64> {
    let text = json_text(value);
    if text.is_empty() {
        None
    } else {
        parse_bl_price(&text)
    }
}

fn field<'a>(value: &'a Value, key: &str) -> &'a Value {
    value.get(key).unwrap_or(&Value::Null)
}

fn nested<'a>(value: &'a Value, parent: &str, key: &str) -> &'a Value {
    field(field(value, parent), key)
}

fn bl_request(
    db: &Database,
    method: &str,
    path: &str,
    query: &[(&str, &str)],
    body: Option<&str>,
) -> Result<Value, ExternalApiError> {
    let account = account(db)?;
    note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
    let url = format!("{BASE}{path}");
    let auth = bricklink_authorization_header(
        method,
        &url,
        query,
        &account.consumer_key,
        &account.consumer_secret,
        &account.token,
        &account.token_secret,
    )?;
    let client = http_client(25)?;
    let mut request = match method {
        "POST" => client.post(&url),
        "PUT" => client.put(&url),
        "DELETE" => client.delete(&url),
        _ => client.get(&url),
    };
    request = request
        .query(query)
        .header("Authorization", auth)
        .header("Accept", "application/json");
    if let Some(payload) = body {
        request = request
            .header("Content-Type", "application/json")
            .body(payload.to_string());
    }
    let response = request.send()?;
    let status = response.status();
    let text = response.text().unwrap_or_default();
    let parsed: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let code = parsed
        .get("meta")
        .and_then(|meta| meta.get("code"))
        .and_then(Value::as_i64)
        .unwrap_or(0);
    if !status.is_success() || (code != 0 && code != 200 && code != 201 && code != 204) {
        let desc = parsed
            .get("meta")
            .and_then(|meta| meta.get("description").or_else(|| meta.get("message")))
            .and_then(Value::as_str)
            .unwrap_or(text.trim());
        return Err(ExternalApiError::Business(format!(
            "BrickLink HTTP {status}: {desc}"
        )));
    }
    Ok(parsed.get("data").cloned().unwrap_or(Value::Null))
}

fn parse_order(value: &Value) -> BricklinkOrder {
    let cost = field(value, "cost");
    BricklinkOrder {
        order_id: json_text(field(value, "order_id")),
        date_ordered: json_text(field(value, "date_ordered")),
        buyer_name: json_text(field(value, "buyer_name")),
        seller_name: json_text(field(value, "seller_name")),
        store_name: json_text(field(value, "store_name")),
        status: json_text(field(value, "status")),
        total_count: json_i64(field(value, "total_count")),
        unique_count: json_i64(field(value, "unique_count")),
        currency: {
            let code = json_text(field(cost, "currency_code"));
            if code.is_empty() {
                json_text(nested(value, "payment", "currency_code"))
            } else {
                code
            }
        },
        subtotal_grosze: money(field(cost, "subtotal")),
        shipping_grosze: money(field(cost, "shipping")),
        grandtotal_grosze: money(field(cost, "grandtotal"))
            .or_else(|| money(field(cost, "grand_total"))),
    }
}

pub fn parse_orders(data: &Value) -> Vec<BricklinkOrder> {
    data.as_array()
        .into_iter()
        .flatten()
        .map(parse_order)
        .filter(|order| !order.order_id.is_empty())
        .collect()
}

fn item_image_url(sku: &str, product_type: &str, color_id: i64) -> String {
    let prefix = match product_type {
        "FIGURE" => "MN",
        "PART" => "PN",
        "BOOK" => "BN",
        "CATALOG" => "CN",
        "BOX" => "ON",
        "GEAR" => "GN",
        "INSTRUCTION" => "IN",
        _ => "SN",
    };
    let color = if product_type == "PART" { color_id.max(0) } else { 0 };
    format!("https://img.bricklink.com/ItemImage/{prefix}/{color}/{sku}.png")
}

fn order_item_name(name: &str, sku: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("(not specified)")
        || trimmed.chars().all(|ch| ch == '-')
    {
        sku.to_string()
    } else {
        trimmed.to_string()
    }
}

fn parse_order_item(value: &Value) -> Option<BricklinkOrderItem> {
    let sku = json_text(nested(value, "item", "no"));
    if sku.is_empty() {
        return None;
    }
    let product_type = product_type_from_bricklink(nested(value, "item", "type").as_str()).to_string();
    let color_id = json_i64(field(value, "color_id"));
    Some(BricklinkOrderItem {
        image_url: item_image_url(&sku, &product_type, color_id),
        name: order_item_name(
            &decode_basic_html(&json_text(nested(value, "item", "name"))),
            &sku,
        ),
        sku,
        product_type,
        quantity: json_i64(field(value, "quantity")).max(1),
        new_or_used: json_text(field(value, "new_or_used")),
        completeness: json_text(field(value, "completeness")),
        unit_price_grosze: money(field(value, "unit_price_final"))
            .or_else(|| money(field(value, "unit_price"))),
    })
}

fn first_text(value: &Value, keys: &[&str]) -> String {
    for key in keys {
        let text = json_text(field(value, key));
        if !text.is_empty() {
            return text;
        }
    }
    String::new()
}

fn parse_order_message(value: &Value) -> Option<BricklinkOrderMessage> {
    let message = BricklinkOrderMessage {
        subject: decode_basic_html(&json_text(field(value, "subject"))),
        body: decode_basic_html(&first_text(value, &["body", "message_text"])),
        from: decode_basic_html(&first_text(value, &["from", "from_name"])),
        to: decode_basic_html(&first_text(value, &["to", "to_name"])),
        date_sent: first_text(value, &["date_sent", "dateSent"]),
    };
    if message.subject.is_empty()
        && message.body.is_empty()
        && message.from.is_empty()
        && message.to.is_empty()
        && message.date_sent.is_empty()
    {
        None
    } else {
        Some(message)
    }
}

pub fn parse_order_messages(data: &Value) -> Vec<BricklinkOrderMessage> {
    data.as_array()
        .into_iter()
        .flatten()
        .filter_map(parse_order_message)
        .collect()
}

pub fn parse_order_items(data: &Value) -> Vec<BricklinkOrderItem> {
    let mut items = Vec::new();
    let Some(batches) = data.as_array() else {
        return items;
    };
    for batch in batches {
        if let Some(rows) = batch.as_array() {
            for row in rows {
                if let Some(item) = parse_order_item(row) {
                    items.push(item);
                }
            }
        } else if let Some(item) = parse_order_item(batch) {
            items.push(item);
        }
    }
    items
}

fn parse_store_item(value: &Value) -> Option<BricklinkStoreItem> {
    let sku = json_text(nested(value, "item", "no"));
    let inventory_id = json_i64(field(value, "inventory_id"));
    if sku.is_empty() || inventory_id <= 0 {
        return None;
    }
    Some(BricklinkStoreItem {
        inventory_id,
        sku,
        name: decode_basic_html(&json_text(nested(value, "item", "name"))),
        product_type: product_type_from_bricklink(nested(value, "item", "type").as_str())
            .to_string(),
        quantity: json_i64(field(value, "quantity")),
        new_or_used: json_text(field(value, "new_or_used")),
        completeness: json_text(field(value, "completeness")),
        unit_price_grosze: money(field(value, "unit_price")),
    })
}

pub fn parse_store(data: &Value) -> Vec<BricklinkStoreItem> {
    data.as_array()
        .into_iter()
        .flatten()
        .filter_map(parse_store_item)
        .collect()
}

pub fn parse_stock_price(data: &Value, new_or_used: &str) -> BricklinkStockPrice {
    let avg = money(field(data, "qty_avg_price")).or_else(|| money(field(data, "avg_price")));
    BricklinkStockPrice {
        min_grosze: money(field(data, "min_price")),
        avg_grosze: avg,
        max_grosze: money(field(data, "max_price")),
        new_or_used: new_or_used.to_string(),
    }
}

pub fn parse_supersets(data: &Value) -> Vec<BricklinkSuperset> {
    let mut out = Vec::new();
    let Some(groups) = data.as_array() else {
        return out;
    };
    for group in groups {
        let Some(entries) = field(group, "entries").as_array() else {
            continue;
        };
        for entry in entries {
            let sku = json_text(nested(entry, "item", "no"));
            if sku.is_empty() {
                continue;
            }
            out.push(BricklinkSuperset {
                sku,
                name: decode_basic_html(&json_text(nested(entry, "item", "name"))),
                product_type: product_type_from_bricklink(
                    nested(entry, "item", "type").as_str(),
                )
                .to_string(),
                quantity: json_i64(field(entry, "quantity")).max(1),
            });
        }
    }
    out
}

fn parse_feedback_row(value: &Value) -> Option<BricklinkFeedback> {
    let feedback_id = json_i64(field(value, "feedback_id"));
    if feedback_id <= 0 {
        return None;
    }
    Some(BricklinkFeedback {
        feedback_id,
        order_id: json_text(field(value, "order_id")),
        from: decode_basic_html(&json_text(field(value, "from"))),
        to: decode_basic_html(&json_text(field(value, "to"))),
        date_rated: json_text(field(value, "date_rated")),
        rating: json_i64(field(value, "rating")),
        rating_of_bs: json_text(field(value, "rating_of_bs")),
        comment: decode_basic_html(&json_text(field(value, "comment"))),
        reply: decode_basic_html(&json_text(field(value, "reply"))),
    })
}

pub fn parse_feedback(data: &Value) -> Vec<BricklinkFeedback> {
    data.as_array()
        .into_iter()
        .flatten()
        .filter_map(parse_feedback_row)
        .collect()
}

fn direction_ok(direction: &str) -> Result<&str, ExternalApiError> {
    match direction.trim() {
        "in" | "out" => Ok(direction.trim()),
        _ => Err(ExternalApiError::Business(
            "Kierunek BrickLink musi być in albo out".into(),
        )),
    }
}

fn fetched_key(kind: &str) -> String {
    format!("bricklink.fetched.{kind}")
}

fn utc_now(db: &Database) -> Result<String, ExternalApiError> {
    Ok(db.with_conn(|conn| {
        conn.query_row("SELECT datetime('now')", [], |row| row.get::<_, String>(0))
            .map_err(Into::into)
    })?)
}

fn save_json<T: Serialize>(db: &Database, key: &str, value: &T) -> Result<(), ExternalApiError> {
    let payload =
        serde_json::to_string(value).map_err(|err| ExternalApiError::Business(err.to_string()))?;
    db.with_conn(|conn| settings::set_setting(conn, key, &payload))?;
    Ok(())
}

fn load_json<T: for<'de> Deserialize<'de>>(
    db: &Database,
    key: &str,
) -> Result<Option<T>, ExternalApiError> {
    let raw = db.with_conn(|conn| settings::get_setting(conn, key))?;
    Ok(raw.and_then(|text| serde_json::from_str(&text).ok()))
}

fn fetched_at(db: &Database, kind: &str) -> Result<Option<String>, ExternalApiError> {
    Ok(db.with_conn(|conn| settings::get_setting(conn, &fetched_key(kind)))?)
}

fn mark_fetched(db: &Database, kind: &str) -> Result<String, ExternalApiError> {
    let at = utc_now(db)?;
    db.with_conn(|conn| settings::set_setting(conn, &fetched_key(kind), &at))?;
    Ok(at)
}

fn saved_bundle<T>(db: &Database, key: &str, kind: &str) -> Result<BricklinkSaved<T>, ExternalApiError>
where
    T: for<'de> Deserialize<'de> + Default,
{
    Ok(BricklinkSaved {
        rows: load_json(db, key)?.unwrap_or_default(),
        fetched_at: fetched_at(db, kind)?,
    })
}

fn clear_order_detail_cache(db: &Database) -> Result<(), ExternalApiError> {
    db.with_conn(|conn| {
        conn.execute(
            "DELETE FROM app_settings WHERE key LIKE 'bricklink.order_items.%' OR key LIKE 'bricklink.order_messages.%'",
            [],
        )?;
        Ok(())
    })?;
    Ok(())
}

pub fn list_orders(db: &Database, direction: &str) -> Result<Vec<BricklinkOrder>, ExternalApiError> {
    let direction = direction_ok(direction)?;
    let data = bl_request(db, "GET", "/orders", &[("direction", direction)], None)?;
    let rows = parse_orders(&data);
    save_json(db, &format!("bricklink.orders.{direction}"), &rows)?;
    mark_fetched(db, &format!("orders.{direction}"))?;
    clear_order_detail_cache(db)?;
    Ok(rows)
}

pub fn list_saved_orders(
    db: &Database,
    direction: &str,
) -> Result<BricklinkSaved<Vec<BricklinkOrder>>, ExternalApiError> {
    let direction = direction_ok(direction)?;
    saved_bundle(
        db,
        &format!("bricklink.orders.{direction}"),
        &format!("orders.{direction}"),
    )
}

pub fn get_order(db: &Database, order_id: &str) -> Result<BricklinkOrder, ExternalApiError> {
    let order_id = order_id.trim();
    if order_id.is_empty() {
        return Err(ExternalApiError::Business("Brak numeru zamówienia".into()));
    }
    let data = bl_request(db, "GET", &format!("/orders/{order_id}"), &[], None)?;
    let order = parse_order(&data);
    if order.order_id.is_empty() {
        return Err(ExternalApiError::Business(
            "BrickLink nie zwrócił zamówienia".into(),
        ));
    }
    Ok(order)
}

pub fn get_order_items(
    db: &Database,
    order_id: &str,
) -> Result<Vec<BricklinkOrderItem>, ExternalApiError> {
    let order_id = order_id.trim();
    if order_id.is_empty() {
        return Err(ExternalApiError::Business("Brak numeru zamówienia".into()));
    }
    let cache_key = format!("bricklink.order_items.{order_id}");
    if let Some(rows) = load_json::<Vec<BricklinkOrderItem>>(db, &cache_key)? {
        return Ok(rows);
    }
    let data = bl_request(
        db,
        "GET",
        &format!("/orders/{order_id}/items"),
        &[],
        None,
    )?;
    let rows = parse_order_items(&data);
    save_json(db, &cache_key, &rows)?;
    Ok(rows)
}

pub fn get_order_messages(
    db: &Database,
    order_id: &str,
) -> Result<Vec<BricklinkOrderMessage>, ExternalApiError> {
    let order_id = order_id.trim();
    if order_id.is_empty() {
        return Err(ExternalApiError::Business("Brak numeru zamówienia".into()));
    }
    let cache_key = format!("bricklink.order_messages.{order_id}");
    if let Some(rows) = load_json::<Vec<BricklinkOrderMessage>>(db, &cache_key)? {
        return Ok(rows);
    }
    let data = bl_request(
        db,
        "GET",
        &format!("/orders/{order_id}/messages"),
        &[],
        None,
    )?;
    let rows = parse_order_messages(&data);
    save_json(db, &cache_key, &rows)?;
    Ok(rows)
}

pub fn list_imported(db: &Database) -> Result<Vec<String>, ExternalApiError> {
    let raw = db.with_conn(|conn| settings::get_setting(conn, IMPORTED_KEY))?;
    Ok(raw
        .and_then(|text| serde_json::from_str::<Vec<String>>(&text).ok())
        .unwrap_or_default())
}

pub fn mark_imported(
    db: &Database,
    direction: &str,
    order_id: &str,
) -> Result<Vec<String>, ExternalApiError> {
    let direction = direction_ok(direction)?;
    let order_id = order_id.trim();
    if order_id.is_empty() {
        return Err(ExternalApiError::Business("Brak numeru zamówienia".into()));
    }
    let key = format!("{direction}:{order_id}");
    let mut ids = list_imported(db)?;
    if !ids.iter().any(|item| item == &key) {
        ids.push(key);
        let payload = serde_json::to_string(&ids)
            .map_err(|err| ExternalApiError::Business(err.to_string()))?;
        db.with_conn(|conn| settings::set_setting(conn, IMPORTED_KEY, &payload))?;
    }
    Ok(ids)
}

pub fn list_store(db: &Database) -> Result<Vec<BricklinkStoreItem>, ExternalApiError> {
    let data = bl_request(db, "GET", "/inventories", &[], None)?;
    let rows = parse_store(&data);
    save_json(db, "bricklink.store", &rows)?;
    mark_fetched(db, "store")?;
    Ok(rows)
}

pub fn list_saved_store(
    db: &Database,
) -> Result<BricklinkSaved<Vec<BricklinkStoreItem>>, ExternalApiError> {
    saved_bundle(db, "bricklink.store", "store")
}

fn grosze_text(grosze: i64) -> String {
    format!("{:.2}", grosze as f64 / 100.0)
}

fn store_create_body(no: &str, item_type: &str, input: &BricklinkStoreWrite) -> Value {
    let mut body = serde_json::json!({
        "item": { "no": no, "type": item_type },
        "color_id": 0,
        "quantity": input.quantity,
        "unit_price": grosze_text(input.unit_price_grosze),
        "new_or_used": new_or_used(input.condition_label.as_deref()),
        "description": "",
        "remarks": "",
        "bulk": 1,
        "is_retain": false,
        "is_stock_room": false,
    });
    if item_type == "SET" {
        body["completeness"] = Value::String(completeness(input.condition_label.as_deref()).into());
    }
    body
}

fn new_or_used(label: Option<&str>) -> &'static str {
    if condition_is_used(label) {
        "U"
    } else {
        "N"
    }
}

fn completeness(label: Option<&str>) -> &'static str {
    let text = label.unwrap_or("").to_ascii_lowercase();
    if text.contains("seal") || text.contains("foli") {
        "S"
    } else if text.contains("incomplet") || text.contains("niekomplet") {
        "B"
    } else {
        "C"
    }
}

pub fn create_store_item(
    db: &Database,
    input: &BricklinkStoreWrite,
) -> Result<BricklinkStoreItem, ExternalApiError> {
    let sku = input.sku.trim();
    if sku.is_empty() || input.quantity <= 0 || input.unit_price_grosze <= 0 {
        return Err(ExternalApiError::Business(
            "SKU, ilość i cena oferty są wymagane".into(),
        ));
    }
    let item_type = bricklink_item_type(&input.product_type);
    let no = if item_type == "SET" && !sku.contains('-') {
        format!("{sku}-1")
    } else {
        sku.to_string()
    };
    let body = store_create_body(&no, item_type, input);
    let data = bl_request(db, "POST", "/inventories", &[], Some(&body.to_string()))?;
    parse_store_item(&data).ok_or_else(|| {
        ExternalApiError::Business("BrickLink nie zwrócił wystawionej oferty".into())
    })
}

pub fn update_store_item(
    db: &Database,
    inventory_id: i64,
    quantity_delta: Option<i64>,
    unit_price_grosze: Option<i64>,
) -> Result<BricklinkStoreItem, ExternalApiError> {
    if inventory_id <= 0 {
        return Err(ExternalApiError::Business("Brak numeru oferty".into()));
    }
    let mut body = serde_json::Map::new();
    if let Some(delta) = quantity_delta.filter(|value| *value != 0) {
        let signed = if delta > 0 {
            format!("+{delta}")
        } else {
            delta.to_string()
        };
        body.insert("quantity".into(), Value::String(signed));
    }
    if let Some(price) = unit_price_grosze.filter(|value| *value > 0) {
        body.insert("unit_price".into(), Value::String(grosze_text(price)));
    }
    if body.is_empty() {
        return Err(ExternalApiError::Business(
            "Brak zmiany ilości albo ceny".into(),
        ));
    }
    let payload = Value::Object(body).to_string();
    let data = bl_request(
        db,
        "PUT",
        &format!("/inventories/{inventory_id}"),
        &[],
        Some(&payload),
    )?;
    parse_store_item(&data).ok_or_else(|| {
        ExternalApiError::Business("BrickLink nie zwrócił zmienionej oferty".into())
    })
}

pub fn delete_store_item(db: &Database, inventory_id: i64) -> Result<(), ExternalApiError> {
    if inventory_id <= 0 {
        return Err(ExternalApiError::Business("Brak numeru oferty".into()));
    }
    bl_request(
        db,
        "DELETE",
        &format!("/inventories/{inventory_id}"),
        &[],
        None,
    )?;
    Ok(())
}

pub fn lookup_stock_price(
    db: &Database,
    sku: &str,
    product_type: Option<&str>,
    condition_label: Option<&str>,
) -> Result<BricklinkStockPrice, ExternalApiError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(ExternalApiError::Business("SKU jest wymagane".into()));
    }
    let kind = product_type.unwrap_or("SET");
    let item_type = bricklink_item_type(kind);
    let nou = new_or_used(condition_label);
    let currency = db.with_conn(settings::get_currency)?;
    let no = if item_type == "SET" && !sku.contains('-') {
        format!("{sku}-1")
    } else {
        sku.to_string()
    };
    let data = bl_request(
        db,
        "GET",
        &format!("/items/{item_type}/{no}/price"),
        &[
            ("guide_type", "stock"),
            ("new_or_used", nou),
            ("currency_code", currency.as_str()),
        ],
        None,
    )?;
    Ok(parse_stock_price(&data, nou))
}

pub fn lookup_supersets(
    db: &Database,
    sku: &str,
    product_type: Option<&str>,
) -> Result<Vec<BricklinkSuperset>, ExternalApiError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(ExternalApiError::Business("SKU jest wymagane".into()));
    }
    let item_type = bricklink_item_type(product_type.unwrap_or("PART"));
    let data = bl_request(
        db,
        "GET",
        &format!("/items/{item_type}/{sku}/supersets"),
        &[],
        None,
    )?;
    Ok(parse_supersets(&data))
}

fn feedback_key(direction: &str) -> String {
    format!("bricklink.feedback.{direction}")
}

fn save_feedback(
    db: &Database,
    direction: &str,
    rows: &[BricklinkFeedback],
) -> Result<(), ExternalApiError> {
    let payload =
        serde_json::to_string(rows).map_err(|err| ExternalApiError::Business(err.to_string()))?;
    db.with_conn(|conn| settings::set_setting(conn, &feedback_key(direction), &payload))?;
    mark_fetched(db, &format!("feedback.{direction}"))?;
    Ok(())
}

pub fn list_saved_feedback(
    db: &Database,
    direction: &str,
) -> Result<BricklinkSaved<Vec<BricklinkFeedback>>, ExternalApiError> {
    let direction = direction_ok(direction)?;
    let raw = db.with_conn(|conn| settings::get_setting(conn, &feedback_key(direction)))?;
    let rows = raw
        .and_then(|text| serde_json::from_str::<Vec<BricklinkFeedback>>(&text).ok())
        .unwrap_or_default()
        .into_iter()
        .map(|mut row| {
            row.from = decode_basic_html(&row.from);
            row.to = decode_basic_html(&row.to);
            row.comment = decode_basic_html(&row.comment);
            row.reply = decode_basic_html(&row.reply);
            row
        })
        .collect();
    Ok(BricklinkSaved {
        rows,
        fetched_at: fetched_at(db, &format!("feedback.{direction}"))?,
    })
}

fn rating_count(value: &Value, keys: &[&str]) -> i64 {
    for key in keys {
        let field = field(value, key);
        if !field.is_null() {
            return json_i64(field);
        }
    }
    0
}

fn rating_counts(value: &Value) -> (i64, i64, i64) {
    (
        rating_count(value, &["PRAISE", "praise", "praise_count"]),
        rating_count(value, &["NEUTRAL", "neutral", "neutral_count"]),
        rating_count(value, &["COMPLAINT", "complaint", "complaint_count"]),
    )
}

pub fn award_brick(received: i64) -> &'static str {
    match received {
        50000.. => "violet",
        25000..=49999 => "tan",
        10000..=24999 => "darkPink",
        5000..=9999 => "orange",
        2500..=4999 => "darkTurquoise",
        1000..=2499 => "purple",
        500..=999 => "red",
        100..=499 => "green",
        50..=99 => "blue",
        10..=49 => "yellow",
        _ => "",
    }
}

fn store_praise_pct(db: &Database, rows: &[BricklinkFeedback]) -> Option<f64> {
    let cutoff = db
        .with_conn(|conn| {
            conn.query_row("SELECT date('now', '-6 months')", [], |row| {
                row.get::<_, String>(0)
            })
            .map_err(Into::into)
        })
        .ok()?;
    let recent: Vec<_> = rows
        .iter()
        .filter(|row| row.date_rated.get(..10).unwrap_or("") >= cutoff.as_str())
        .collect();
    let seller: Vec<_> = recent
        .iter()
        .copied()
        .filter(|row| row.rating_of_bs.eq_ignore_ascii_case("S"))
        .collect();
    // shortcut: some BrickLink accounts tag every received row as B; if no S rows exist, use recent received feedback
    let chosen = if seller.is_empty() { recent } else { seller };
    if chosen.is_empty() {
        return None;
    }
    let praise = chosen.iter().filter(|row| row.rating == 0).count() as f64;
    Some((praise * 1000.0 / chosen.len() as f64).round() / 10.0)
}

pub fn parse_member_ratings(data: &Value, fallback_user: &str) -> BricklinkMemberRatings {
    let username = {
        let name = json_text(field(data, "user_name"));
        if name.is_empty() {
            fallback_user.to_string()
        } else {
            name
        }
    };
    let rating = field(data, "rating");
    let (praise, neutral, complaint) = if rating.is_object() {
        rating_counts(rating)
    } else {
        rating_counts(data)
    };
    let seller = field(data, "seller_rating");
    let seller_counts = if seller.is_object() {
        Some(rating_counts(seller))
    } else {
        None
    };
    let store_praise_pct = seller_counts.and_then(|(p, n, c)| {
        let total = p + n + c;
        if total <= 0 {
            None
        } else {
            Some((p as f64 * 1000.0 / total as f64).round() / 10.0)
        }
    });
    let received_count = praise + neutral + complaint;
    BricklinkMemberRatings {
        username,
        praise,
        neutral,
        complaint,
        feedback_rating: praise - complaint,
        received_count,
        store_praise_pct,
        award_brick: award_brick(received_count).to_string(),
    }
}

fn path_username(name: &str) -> String {
    name.chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
                ch.to_string()
            } else {
                format!("%{:02X}", ch as u32)
            }
        })
        .collect()
}

pub fn list_saved_ratings(
    db: &Database,
) -> Result<BricklinkSaved<Option<BricklinkMemberRatings>>, ExternalApiError> {
    Ok(BricklinkSaved {
        rows: load_json(db, "bricklink.ratings")?,
        fetched_at: fetched_at(db, "ratings")?,
    })
}

pub fn fetch_member_ratings(db: &Database) -> Result<BricklinkMemberRatings, ExternalApiError> {
    let account = account(db)?;
    let username = account.username.trim();
    if username.is_empty() {
        return Err(ExternalApiError::Business(
            "Brak nazwy użytkownika BrickLink".into(),
        ));
    }
    let data = bl_request(
        db,
        "GET",
        &format!("/members/{}/ratings", path_username(username)),
        &[],
        None,
    )?;
    let mut ratings = parse_member_ratings(&data, username);
    if ratings.store_praise_pct.is_none() {
        ratings.store_praise_pct = store_praise_pct(db, &list_saved_feedback(db, "in")?.rows);
    }
    save_json(db, "bricklink.ratings", &ratings)?;
    mark_fetched(db, "ratings")?;
    Ok(ratings)
}

pub fn list_feedback(
    db: &Database,
    direction: &str,
) -> Result<Vec<BricklinkFeedback>, ExternalApiError> {
    let direction = direction_ok(direction)?;
    let data = bl_request(db, "GET", "/feedback", &[("direction", direction)], None)?;
    let rows = parse_feedback(&data);
    save_feedback(db, direction, &rows)?;
    Ok(rows)
}

pub fn post_feedback(
    db: &Database,
    order_id: &str,
    rating: i64,
    comment: &str,
) -> Result<BricklinkFeedback, ExternalApiError> {
    let order_id = order_id.trim();
    let comment = comment.trim();
    if order_id.is_empty() || comment.is_empty() || !(0..=2).contains(&rating) {
        return Err(ExternalApiError::Business(
            "Opinia wymaga zamówienia, oceny 0–2 i komentarza".into(),
        ));
    }
    let order_value = order_id
        .parse::<i64>()
        .map(Value::from)
        .unwrap_or_else(|_| Value::String(order_id.to_string()));
    let body = serde_json::json!({
        "order_id": order_value,
        "rating": rating,
        "comment": comment,
    });
    let data = bl_request(db, "POST", "/feedback", &[], Some(&body.to_string()))?;
    parse_feedback_row(&data)
        .ok_or_else(|| ExternalApiError::Business("BrickLink nie zwrócił opinii".into()))
}

pub fn reply_feedback(
    db: &Database,
    feedback_id: i64,
    reply: &str,
) -> Result<(), ExternalApiError> {
    let reply = reply.trim();
    if feedback_id <= 0 || reply.is_empty() {
        return Err(ExternalApiError::Business(
            "Odpowiedź wymaga opinii i tekstu".into(),
        ));
    }
    let body = serde_json::json!({ "reply": reply });
    bl_request(
        db,
        "POST",
        &format!("/feedback/{feedback_id}/reply"),
        &[],
        Some(&body.to_string()),
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_orders_reads_summary() {
        let data = serde_json::json!([{
            "order_id": 3986441,
            "date_ordered": "2013-12-17T07:00:15.087Z",
            "buyer_name": "buyer",
            "seller_name": "seller",
            "store_name": "shop",
            "status": "PENDING",
            "total_count": 2,
            "unique_count": 1,
            "cost": {
                "currency_code": "PLN",
                "subtotal": "10.50",
                "shipping": "1.20",
                "grand_total": "11.70"
            }
        }]);
        let rows = parse_orders(&data);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].order_id, "3986441");
        assert_eq!(rows[0].subtotal_grosze, Some(1050));
        assert_eq!(rows[0].grandtotal_grosze, Some(1170));
    }

    #[test]
    fn parse_order_items_flattens_batches() {
        let data = serde_json::json!([[{
            "item": { "no": "75192-1", "name": "Falcon &amp;#40;6331232&amp;#41;", "type": "SET" },
            "quantity": 2,
            "new_or_used": "N",
            "completeness": "S",
            "unit_price_final": "100.00"
        }]]);
        let rows = parse_order_items(&data);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].sku, "75192-1");
        assert_eq!(rows[0].name, "Falcon (6331232)");
        let placeholder = parse_order_items(&serde_json::json!([[{
            "item": { "no": "x", "name": "&amp;#40;not specified&amp;#41;", "type": "SET" },
            "quantity": 1
        }]]));
        assert_eq!(placeholder[0].name, "x");
        assert_eq!(
            decode_basic_html("-&amp;#45;-&amp;#45;"),
            "----"
        );
        assert_eq!(rows[0].product_type, "SET");
        assert_eq!(rows[0].quantity, 2);
        assert_eq!(rows[0].unit_price_grosze, Some(10000));
        assert_eq!(
            rows[0].image_url,
            "https://img.bricklink.com/ItemImage/SN/0/75192-1.png"
        );
    }

    #[test]
    fn parse_order_messages_reads_aliases() {
        let data = serde_json::json!([
            {
                "subject": "Paczka",
                "body": "Proszę o fakturę",
                "from": "buyer",
                "to": "seller",
                "dateSent": "2026-12-01T10:00:00.000Z"
            },
            {
                "subject": "",
                "message_text": "Komentarz z kasy",
                "from_name": "buyer2",
                "to_name": "seller",
                "date_sent": "2026-12-02T11:00:00.000Z"
            },
            {}
        ]);
        let rows = parse_order_messages(&data);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].body, "Proszę o fakturę");
        assert_eq!(rows[0].date_sent, "2026-12-01T10:00:00.000Z");
        assert_eq!(rows[1].body, "Komentarz z kasy");
        assert_eq!(rows[1].from, "buyer2");
        assert_eq!(rows[1].date_sent, "2026-12-02T11:00:00.000Z");
    }

    #[test]
    fn store_create_body_sends_required_retain_flag() {
        let body = store_create_body(
            "75431-1",
            "SET",
            &BricklinkStoreWrite {
                sku: "75431".into(),
                product_type: "SET".into(),
                quantity: 8,
                unit_price_grosze: 12949,
                condition_label: Some("New".into()),
            },
        );
        assert_eq!(body["is_retain"], false);
        assert_eq!(body["is_stock_room"], false);
        assert_eq!(body["bulk"], 1);
        assert_eq!(body["quantity"], 8);
        assert_eq!(body["unit_price"], "129.49");
        assert_eq!(body["completeness"], "C");
    }

    #[test]
    fn parse_store_and_supersets() {
        let store = serde_json::json!([{
            "inventory_id": 9,
            "item": { "no": "sw0001", "name": "Luke", "type": "MINIFIG" },
            "quantity": 3,
            "new_or_used": "U",
            "unit_price": "12.00"
        }]);
        let rows = parse_store(&store);
        assert_eq!(rows[0].product_type, "FIGURE");
        assert_eq!(rows[0].unit_price_grosze, Some(1200));

        let supers = serde_json::json!([{
            "color_id": 0,
            "entries": [{
                "item": { "no": "75192-1", "name": "Falcon", "type": "SET" },
                "quantity": 1
            }]
        }]);
        let sets = parse_supersets(&supers);
        assert_eq!(sets[0].sku, "75192-1");
    }

    #[test]
    fn parse_feedback_and_stock() {
        let data = serde_json::json!([{
            "feedback_id": 7,
            "order_id": 11,
            "from": "a",
            "to": "b",
            "date_rated": "2026-01-01T00:00:00.000Z",
            "rating": 0,
            "rating_of_bs": "S",
            "comment": "ok"
        }]);
        let rows = parse_feedback(&data);
        assert_eq!(rows[0].feedback_id, 7);
        assert_eq!(rows[0].order_id, "11");

        let db = crate::db::Database::open_in_memory().unwrap();
        save_feedback(&db, "in", &rows).unwrap();
        let saved = list_saved_feedback(&db, "in").unwrap();
        assert_eq!(saved.rows[0].feedback_id, 7);
        assert_eq!(saved.rows[0].comment, "ok");
        assert!(saved.fetched_at.is_some());
        assert!(list_saved_feedback(&db, "out").unwrap().rows.is_empty());

        let orders = parse_orders(&serde_json::json!([{
            "order_id": 1,
            "buyer_name": "a",
            "status": "PAID"
        }]));
        save_json(&db, "bricklink.orders.in", &orders).unwrap();
        mark_fetched(&db, "orders.in").unwrap();
        let saved_orders = list_saved_orders(&db, "in").unwrap();
        assert_eq!(saved_orders.rows[0].order_id, "1");
        assert!(saved_orders.fetched_at.is_some());

        let ratings = parse_member_ratings(
            &serde_json::json!({
                "user_name": "shop",
                "rating": { "PRAISE": 12, "NEUTRAL": 1, "COMPLAINT": 2 }
            }),
            "shop",
        );
        assert_eq!(ratings.feedback_rating, 10);
        assert_eq!(ratings.received_count, 15);
        assert_eq!(ratings.award_brick, "yellow");
        assert_eq!(award_brick(9), "");
        assert_eq!(award_brick(50), "blue");

        let price = parse_stock_price(
            &serde_json::json!({
                "min_price": "8.00",
                "avg_price": "9.50",
                "max_price": "11.00"
            }),
            "N",
        );
        assert_eq!(price.avg_grosze, Some(950));
    }
}
