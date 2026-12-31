use super::secret;
use super::DbError;
use crate::validation::CustomerDraft;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomerView {
    pub id: i64,
    pub name: String,
    pub nick: Option<String>,
    pub company: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub street: Option<String>,
    pub postal_code: Option<String>,
    pub city: Option<String>,
    pub country: Option<String>,
    pub shipping_note: Option<String>,
    pub nip: Option<String>,
    pub notes: Option<String>,
    pub banned: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomerPayload {
    name: String,
    #[serde(default)]
    nick: Option<String>,
    #[serde(default)]
    company: Option<String>,
    phone: Option<String>,
    email: Option<String>,
    address: Option<String>,
    #[serde(default)]
    street: Option<String>,
    #[serde(default)]
    postal_code: Option<String>,
    #[serde(default)]
    city: Option<String>,
    #[serde(default)]
    country: Option<String>,
    #[serde(default)]
    shipping_note: Option<String>,
    nip: Option<String>,
    notes: Option<String>,
    #[serde(default)]
    banned: bool,
}

pub fn insert_customer(conn: &Connection, draft: &CustomerDraft) -> Result<i64, DbError> {
    let payload = seal_draft(draft, false)?;
    conn.execute("INSERT INTO customers (payload) VALUES (?1)", [&payload])?;
    Ok(conn.last_insert_rowid())
}

pub fn update_customer(conn: &Connection, id: i64, draft: &CustomerDraft) -> Result<(), DbError> {
    let banned = get_customer(conn, id)?.map(|row| row.banned).unwrap_or(false);
    let payload = seal_draft(draft, banned)?;
    let n = conn.execute(
        "UPDATE customers SET payload = ?1, updated_at = datetime('now') WHERE id = ?2",
        params![payload, id],
    )?;
    if n != 1 {
        return Err(DbError::Business("Nie znaleziono klienta".into()));
    }
    Ok(())
}

pub fn set_customer_banned(conn: &Connection, id: i64, banned: bool) -> Result<(), DbError> {
    let Some(view) = get_customer(conn, id)? else {
        return Err(DbError::Business("Nie znaleziono klienta".into()));
    };
    let payload = seal_view(&view, banned)?;
    conn.execute(
        "UPDATE customers SET payload = ?1, updated_at = datetime('now') WHERE id = ?2",
        params![payload, id],
    )?;
    Ok(())
}

pub fn delete_customer(conn: &Connection, id: i64) -> Result<(), DbError> {
    conn.execute(
        "UPDATE sales SET customer_id = NULL WHERE customer_id = ?1",
        [id],
    )?;
    let n = conn.execute("DELETE FROM customers WHERE id = ?1", [id])?;
    if n != 1 {
        return Err(DbError::Business("Nie znaleziono klienta".into()));
    }
    Ok(())
}

pub fn get_customer(conn: &Connection, id: i64) -> Result<Option<CustomerView>, DbError> {
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT payload, created_at FROM customers WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    match row {
        Some((raw, created_at)) => Ok(Some(view_from_payload(id, &raw, created_at)?)),
        None => Ok(None),
    }
}

pub fn list_customers(conn: &Connection) -> Result<Vec<CustomerView>, DbError> {
    let mut stmt = conn.prepare("SELECT id, payload, created_at FROM customers ORDER BY id DESC")?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
        ))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (id, raw, created_at) = row?;
        if let Ok(view) = view_from_payload(id, &raw, created_at) {
            out.push(view);
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}

pub fn display_name(conn: &Connection, id: i64) -> Result<Option<String>, DbError> {
    Ok(get_customer(conn, id)?.map(|c| c.name))
}

fn view_from_payload(id: i64, raw: &str, created_at: String) -> Result<CustomerView, DbError> {
    let json = secret::open_blob(raw)?;
    let payload: CustomerPayload = serde_json::from_str(&json)
        .map_err(|_| DbError::Business("Uszkodzony rekord klienta".into()))?;
    Ok(CustomerView {
        id,
        name: payload.name,
        nick: payload.nick,
        company: payload.company,
        phone: payload.phone,
        email: payload.email,
        address: payload.address,
        street: payload.street,
        postal_code: payload.postal_code,
        city: payload.city,
        country: payload.country,
        shipping_note: payload.shipping_note,
        nip: payload.nip,
        notes: payload.notes,
        banned: payload.banned,
        created_at,
    })
}

fn seal_draft(draft: &CustomerDraft, banned: bool) -> Result<String, DbError> {
    let payload = normalize(draft, banned)?;
    let json = serde_json::to_string(&payload)
        .map_err(|_| DbError::Business("Nie udało się zapisać klienta".into()))?;
    secret::seal(&json)
}

fn seal_view(view: &CustomerView, banned: bool) -> Result<String, DbError> {
    seal_draft(
        &CustomerDraft {
            name: view.name.clone(),
            nick: view.nick.clone(),
            company: view.company.clone(),
            phone: view.phone.clone(),
            email: view.email.clone(),
            address: view.address.clone(),
            street: view.street.clone(),
            postal_code: view.postal_code.clone(),
            city: view.city.clone(),
            country: view.country.clone(),
            shipping_note: view.shipping_note.clone(),
            nip: view.nip.clone(),
            notes: view.notes.clone(),
        },
        banned,
    )
}

fn normalize(draft: &CustomerDraft, banned: bool) -> Result<CustomerPayload, DbError> {
    let name = cap(draft.name.trim(), 200);
    if name.is_empty() {
        return Err(DbError::Business("Imię i nazwisko klienta jest wymagane".into()));
    }
    let street = opt(draft.street.as_deref(), 200);
    let postal_code = opt(draft.postal_code.as_deref(), 20);
    let city = opt(draft.city.as_deref(), 80);
    let country = opt(draft.country.as_deref(), 8);
    let composed = compose_address(
        street.as_deref(),
        postal_code.as_deref(),
        city.as_deref(),
        country.as_deref(),
        draft.address.as_deref(),
    );
    Ok(CustomerPayload {
        name,
        nick: opt(draft.nick.as_deref(), 80),
        company: opt(draft.company.as_deref(), 200),
        phone: opt(draft.phone.as_deref(), 40),
        email: opt(draft.email.as_deref(), 120),
        address: composed,
        street,
        postal_code,
        city,
        country,
        shipping_note: opt(draft.shipping_note.as_deref(), 500),
        nip: opt(draft.nip.as_deref(), 20),
        notes: opt(draft.notes.as_deref(), 500),
        banned,
    })
}

fn compose_address(
    street: Option<&str>,
    postal_code: Option<&str>,
    city: Option<&str>,
    country: Option<&str>,
    fallback: Option<&str>,
) -> Option<String> {
    let city_line = [postal_code, city]
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let structured = [street, Some(city_line.as_str()).filter(|s| !s.is_empty()), country]
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .map(str::to_string)
        .collect::<Vec<_>>();
    if !structured.is_empty() {
        return Some(structured.join(", "));
    }
    opt(fallback, 300)
}

fn opt(value: Option<&str>, max: usize) -> Option<String> {
    let trimmed = value.map(str::trim).filter(|v| !v.is_empty())?;
    Some(cap(trimmed, max))
}

fn cap(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;
    use crate::validation::CustomerDraft;

    #[test]
    fn payload_is_sealed_not_plaintext() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let id = insert_customer(
                conn,
                &CustomerDraft {
                    name: "Anna Kowalska".into(),
                    phone: Some("500100200".into()),
                    email: Some("anna@example.com".into()),
                    address: Some("ul. Test 1".into()),
                    ..Default::default()
                },
            )?;
            let raw: String =
                conn.query_row("SELECT payload FROM customers WHERE id = ?1", [id], |row| {
                    row.get(0)
                })?;
            assert!(raw.starts_with("lw1."));
            assert!(!raw.contains("Anna"));
            assert!(!raw.contains("500100200"));
            let view = get_customer(conn, id)?.expect("customer");
            assert_eq!(view.name, "Anna Kowalska");
            assert_eq!(view.phone.as_deref(), Some("500100200"));
            Ok(())
        })
        .unwrap();
    }
}
