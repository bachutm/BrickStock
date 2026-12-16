use super::DbError;
use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;

pub const BUILTIN_PRODUCT_TYPES: &[&str] = &[
    "SET",
    "FIGURE",
    "BOOK",
    "CATALOG",
    "PART",
    "BOX",
    "GEAR",
    "INSTRUCTION",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomProductType {
    pub id: i64,
    pub name: String,
    pub code: String,
    pub created_at: String,
    pub used: i64,
}

pub fn is_builtin_product_type(value: &str) -> bool {
    BUILTIN_PRODUCT_TYPES
        .iter()
        .any(|item| item.eq_ignore_ascii_case(value.trim()))
}

pub fn custom_code(name: &str) -> String {
    format!("CUSTOM:{}", name.trim())
}

pub fn custom_name_from_code(code: &str) -> Option<&str> {
    code.strip_prefix("CUSTOM:")
        .or_else(|| code.strip_prefix("custom:"))
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

pub fn list_custom(conn: &Connection) -> Result<Vec<CustomProductType>, DbError> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, c.created_at,
                (SELECT COUNT(*) FROM products p
                  WHERE p.product_type = ('CUSTOM:' || c.name) COLLATE NOCASE)
         FROM custom_product_types c
         ORDER BY c.name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        let name: String = row.get(1)?;
        Ok(CustomProductType {
            id: row.get(0)?,
            code: custom_code(&name),
            name,
            created_at: row.get(2)?,
            used: row.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

pub fn create_custom(conn: &Connection, name: &str) -> Result<CustomProductType, DbError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(DbError::Business("Nazwa typu jest wymagana".into()));
    }
    if name.chars().count() > 64 {
        return Err(DbError::Business("Nazwa typu max 64 znaki".into()));
    }
    if is_builtin_product_type(name) {
        return Err(DbError::Business("Ta nazwa jest już typem wbudowanym".into()));
    }
    if name.contains(':') {
        return Err(DbError::Business("Nazwa typu nie może zawierać ':'".into()));
    }
    conn.execute(
        "INSERT INTO custom_product_types (name) VALUES (?1)",
        [name],
    )?;
    let id = conn.last_insert_rowid();
    get_custom(conn, id)?.ok_or_else(|| DbError::Business("Nie utworzono typu".into()))
}

pub fn delete_custom(conn: &Connection, id: i64) -> Result<(), DbError> {
    let Some(row) = get_custom(conn, id)? else {
        return Err(DbError::Business("Nie znaleziono typu".into()));
    };
    let used: i64 = conn.query_row(
        "SELECT COUNT(*) FROM products WHERE product_type = ?1",
        [row.code],
        |r| r.get(0),
    )?;
    if used > 0 {
        return Err(DbError::Business(format!(
            "Typ jest na {used} pozycjach. Usuwanie zablokowane."
        )));
    }
    conn.execute("DELETE FROM custom_product_types WHERE id = ?1", [id])?;
    Ok(())
}

pub fn get_custom(conn: &Connection, id: i64) -> Result<Option<CustomProductType>, DbError> {
    conn.query_row(
        "SELECT id, name, created_at FROM custom_product_types WHERE id = ?1",
        [id],
        |row| {
            let name: String = row.get(1)?;
            Ok(CustomProductType {
                id: row.get(0)?,
                code: custom_code(&name),
                name,
                created_at: row.get(2)?,
                used: 0,
            })
        },
    )
    .optional()
    .map_err(DbError::from)
}

pub fn product_type_allowed(conn: &Connection, product_type: &str) -> Result<bool, DbError> {
    let raw = product_type.trim();
    if raw.is_empty() {
        return Ok(false);
    }
    if is_builtin_product_type(raw) {
        return Ok(true);
    }
    let Some(name) = custom_name_from_code(raw) else {
        return Ok(false);
    };
    let found: Option<i64> = conn
        .query_row(
            "SELECT id FROM custom_product_types WHERE name = ?1 COLLATE NOCASE",
            [name],
            |row| row.get(0),
        )
        .optional()?;
    Ok(found.is_some())
}

pub fn normalize_product_type(conn: &Connection, product_type: &str) -> Result<String, DbError> {
    let raw = product_type.trim();
    if raw.is_empty() {
        return Err(DbError::Business("Typ produktu jest wymagany".into()));
    }
    if is_builtin_product_type(raw) {
        return Ok(raw.to_ascii_uppercase());
    }
    let code = if custom_name_from_code(raw).is_some() {
        raw.to_string()
    } else {
        custom_code(raw)
    };
    if !product_type_allowed(conn, &code)? {
        return Err(DbError::Business(format!(
            "Nieznany typ produktu: {raw}. Dodaj typ w Magazynach (reklamowy)."
        )));
    }
    let name = custom_name_from_code(&code).unwrap_or(raw).trim();
    let stored: String = conn.query_row(
        "SELECT name FROM custom_product_types WHERE name = ?1 COLLATE NOCASE",
        [name],
        |row| row.get(0),
    )?;
    Ok(custom_code(&stored))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn custom_types_roundtrip() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            let created = create_custom(conn, " Naklejka ")?;
            assert_eq!(created.name, "Naklejka");
            assert_eq!(created.code, "CUSTOM:Naklejka");
            assert!(product_type_allowed(conn, "CUSTOM:Naklejka")?);
            assert_eq!(
                normalize_product_type(conn, "custom:naklejka")?,
                "CUSTOM:Naklejka"
            );
            assert!(is_builtin_product_type("BOOK"));
            assert!(!is_builtin_product_type("Naklejka"));
            Ok(())
        })
        .unwrap();
    }
}
