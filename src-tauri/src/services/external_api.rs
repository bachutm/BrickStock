use crate::db::{settings, Database, DbError};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use hmac::{Hmac, Mac};
use rand::{distributions::Alphanumeric, Rng};
use rusqlite::OptionalExtension;
use serde::Deserialize;
use sha1::Sha1;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use thiserror::Error;
use url::Url;

type HmacSha1 = Hmac<Sha1>;

pub(crate) fn pace_external_api() {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    const GAP: Duration = Duration::from_millis(1100);
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(prev) = *last {
        if let Some(wait) = GAP.checked_sub(prev.elapsed()) {
            if !wait.is_zero() {
                thread::sleep(wait);
            }
        }
    }
    *last = Some(Instant::now());
}

pub(crate) fn http_client(timeout_secs: u64) -> Result<reqwest::blocking::Client, ExternalApiError> {
    pace_external_api();
    Ok(reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()?)
}

#[derive(Debug, Error)]
pub enum ExternalApiError {
    #[error("{0}")]
    Db(#[from] DbError),
    #[error("{0}")]
    Business(String),
    #[error("HTTP: {0}")]
    Http(#[from] reqwest::Error),
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub detail: String,
}

pub fn test_bricklink(db: &Database) -> Result<ConnectionTestResult, ExternalApiError> {
    let account = db
        .with_conn(settings::get_bricklink_account)?
        .ok_or_else(|| ExternalApiError::Business("BrickLink nie jest połączony".into()))?;

    let url = "https://api.bricklink.com/api/store/v1/colors";
    let auth = bricklink_authorization_header(
        "GET",
        url,
        &[],
        &account.consumer_key,
        &account.consumer_secret,
        &account.token,
        &account.token_secret,
    )?;

    let client = http_client(20)?;
    let response = client
        .get(url)
        .header("Authorization", auth)
        .header("Accept", "application/json")
        .send()?;
    let status = response.status();
    let body = response.text().unwrap_or_default();
    if !status.is_success() {
        return Ok(ConnectionTestResult {
            ok: false,
            detail: format!("BrickLink HTTP {status}: {}", truncate(&body, 180)),
        });
    }

    #[derive(Deserialize)]
    struct BlMeta {
        code: Option<i64>,
        description: Option<String>,
    }
    #[derive(Deserialize)]
    struct BlEnvelope {
        meta: Option<BlMeta>,
    }
    let parsed: BlEnvelope = serde_json::from_str(&body).unwrap_or(BlEnvelope { meta: None });
    let code = parsed.meta.as_ref().and_then(|m| m.code).unwrap_or(0);
    if code != 0 && code != 200 {
        let desc = parsed
            .meta
            .and_then(|m| m.description)
            .unwrap_or_else(|| "błąd API".into());
        return Ok(ConnectionTestResult {
            ok: false,
            detail: format!("BrickLink meta {code}: {desc}"),
        });
    }

    let label = if account.username.trim().is_empty() {
        "BrickLink".into()
    } else {
        account.username.trim().to_string()
    };
    Ok(ConnectionTestResult {
        ok: true,
        detail: label,
    })
}

pub fn test_rebrickable(db: &Database) -> Result<ConnectionTestResult, ExternalApiError> {
    let account = db
        .with_conn(settings::get_rebrickable_account)?
        .ok_or_else(|| ExternalApiError::Business("Rebrickable nie jest połączony".into()))?;

    let client = http_client(20)?;

    // 1) API key: katalog
    let colors = client
        .get("https://rebrickable.com/api/v3/lego/colors/")
        .header("Authorization", format!("key {}", account.api_key.trim()))
        .query(&[("page_size", "1")])
        .send()?;
    if !colors.status().is_success() {
        let body = colors.text().unwrap_or_default();
        return Ok(ConnectionTestResult {
            ok: false,
            detail: format!("API Key odrzucony: {}", truncate(&body, 160)),
        });
    }

    // 2) user token z username+password
    let token_res = client
        .post("https://rebrickable.com/api/v3/users/_token/")
        .header("Authorization", format!("key {}", account.api_key.trim()))
        .form(&[
            ("username", account.username.trim()),
            ("password", account.password.as_str()),
        ])
        .send()?;
    let token_status = token_res.status();
    let token_body = token_res.text().unwrap_or_default();
    if !token_status.is_success() {
        return Ok(ConnectionTestResult {
            ok: false,
            detail: format!(
                "API Key OK, ale login user_token failed: {}",
                truncate(&token_body, 160)
            ),
        });
    }

    #[derive(Deserialize)]
    struct TokenBody {
        user_token: String,
    }
    let token: TokenBody = serde_json::from_str(&token_body).map_err(|e| {
        ExternalApiError::Business(format!("Zły JSON user_token: {e}"))
    })?;

    let profile = client
        .get(format!(
            "https://rebrickable.com/api/v3/users/{}/profile/",
            token.user_token
        ))
        .header("Authorization", format!("key {}", account.api_key.trim()))
        .send()?;
    if !profile.status().is_success() {
        let body = profile.text().unwrap_or_default();
        return Ok(ConnectionTestResult {
            ok: false,
            detail: format!("user_token OK, profil failed: {}", truncate(&body, 160)),
        });
    }

    #[derive(Deserialize)]
    struct Profile {
        username: Option<String>,
    }
    let profile_body = profile.text().unwrap_or_default();
    let profile: Profile = serde_json::from_str(&profile_body).unwrap_or(Profile { username: None });
    let name = profile
        .username
        .unwrap_or_else(|| account.username.trim().to_string());

    Ok(ConnectionTestResult {
        ok: true,
        detail: if name.is_empty() {
            "Rebrickable".into()
        } else {
            name
        },
    })
}

pub fn test_brickowl(db: &Database) -> Result<ConnectionTestResult, ExternalApiError> {
    let account = db
        .with_conn(settings::get_brickowl_account)?
        .ok_or_else(|| ExternalApiError::Business("BrickOwl nie jest połączony".into()))?;
    let client = brickowl_client()?;
    let response = client
        .get("https://api.brickowl.com/v1/catalog/color_list")
        .header("Authorization", format!("Bearer {}", account.api_key.trim()))
        .send()?;
    let status = response.status();
    let body = response.text().unwrap_or_default();
    if !status.is_success() {
        return Ok(ConnectionTestResult {
            ok: false,
            detail: format!("BrickOwl HTTP {status}: {}", truncate(&body, 160)),
        });
    }
    Ok(ConnectionTestResult {
        ok: true,
        detail: "BrickOwl".into(),
    })
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogLookupResult {
    pub sku: String,
    pub name: String,
    pub product_type: String,
    pub series: Option<String>,
    pub release_year: Option<i32>,
    pub piece_count: Option<i32>,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rebrickable_sku: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_path: Option<String>,
    #[serde(skip)]
    pub image_url: Option<String>,
}

pub fn lookup_catalog_price(
    db: &Database,
    sku: &str,
    product_type: Option<&str>,
    condition_label: Option<&str>,
) -> Result<Option<i64>, ExternalApiError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(ExternalApiError::Business("SKU jest wymagane".into()));
    }
    let kind = product_type.unwrap_or("SET").trim().to_uppercase();
    let used = condition_is_used(condition_label);
    let nou = if used { "U" } else { "N" };
    let currency = db.with_conn(settings::get_currency)?;

    if let Some(account) = db.with_conn(settings::get_bricklink_account)? {
        note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
        if let Ok(Some(quote)) = lookup_bricklink_avg_price(&account, sku, &kind, nou, &currency) {
            if let Some(avg) = quote.avg.filter(|value| *value > 0) {
                return Ok(Some(avg));
            }
        }
    }
    if let Some(account) = db.with_conn(settings::get_brickowl_account)? {
        note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
        let gbp_rate = fetch_fx_quote("GBP", &currency)
            .map(|quote| quote.rate)
            .unwrap_or(0.0);
        if gbp_rate > 0.0 {
            if let Ok(Some(quote)) =
                lookup_brickowl_price(&account.api_key, sku, &kind, used, gbp_rate)
            {
                if let Some(avg) = quote.avg.filter(|value| *value > 0) {
                    return Ok(Some(avg));
                }
            }
        }
    }
    Ok(None)
}

pub fn lookup_catalog_price_guides(
    db: &Database,
    sku: &str,
    product_type: Option<&str>,
    condition_label: Option<&str>,
) -> Result<CatalogPriceGuides, ExternalApiError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(ExternalApiError::Business("SKU jest wymagane".into()));
    }
    let kind = product_type.unwrap_or("SET").trim().to_uppercase();
    let used = condition_is_used(condition_label);
    let nou = if used { "U" } else { "N" };
    let currency = db.with_conn(settings::get_currency)?;
    let mut sources = Vec::new();

    let bricklink = db.with_conn(settings::get_bricklink_account)?;
    if let Some(account) = bricklink {
        note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
        let quote = lookup_bricklink_avg_price(&account, sku, &kind, nou, &currency)
            .ok()
            .flatten();
        sources.push(CatalogPriceSource {
            source: "bricklink".into(),
            connected: true,
            min_grosze: quote.as_ref().and_then(|row| row.min),
            avg_grosze: quote.as_ref().and_then(|row| row.avg),
            max_grosze: quote.as_ref().and_then(|row| row.max),
            period_months: 6,
            new_or_used: nou.into(),
        });
    } else {
        sources.push(CatalogPriceSource {
            source: "bricklink".into(),
            connected: false,
            min_grosze: None,
            avg_grosze: None,
            max_grosze: None,
            period_months: 6,
            new_or_used: nou.into(),
        });
    }

    let brickowl = db.with_conn(settings::get_brickowl_account)?;
    if let Some(account) = brickowl {
        note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
        let gbp_rate = fetch_fx_quote("GBP", &currency)
            .map(|quote| quote.rate)
            .unwrap_or(0.0);
        let quote = if gbp_rate > 0.0 {
            lookup_brickowl_price(&account.api_key, sku, &kind, used, gbp_rate)
                .ok()
                .flatten()
        } else {
            None
        };
        sources.push(CatalogPriceSource {
            source: "brickowl".into(),
            connected: true,
            min_grosze: quote.as_ref().and_then(|row| row.min),
            avg_grosze: quote.as_ref().and_then(|row| row.avg),
            max_grosze: quote.as_ref().and_then(|row| row.max),
            period_months: 6,
            new_or_used: nou.into(),
        });
    } else {
        sources.push(CatalogPriceSource {
            source: "brickowl".into(),
            connected: false,
            min_grosze: None,
            avg_grosze: None,
            max_grosze: None,
            period_months: 6,
            new_or_used: nou.into(),
        });
    }

    Ok(CatalogPriceGuides {
        sku: sku.to_string(),
        condition_label: condition_label.unwrap_or("").to_string(),
        sources,
    })
}

pub fn lookup_catalog_sku(
    db: &Database,
    sku: &str,
    product_type: Option<&str>,
) -> Result<CatalogLookupResult, ExternalApiError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(ExternalApiError::Business("SKU jest wymagane".into()));
    }
    let kind = product_type
        .unwrap_or("SET")
        .trim()
        .to_uppercase();

    // Numer BrickLink: jedno pytanie BL. fig- zostaje przy Rebrickable.
    if kind == "FIGURE" && !sku.to_ascii_lowercase().starts_with("fig-") {
        if let Some(account) = db.with_conn(settings::get_bricklink_account)? {
            note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
            if let Some(found) = lookup_bricklink(&account, sku, &kind)? {
                return Ok(attach_catalog_image(db, fill_missing_release_year(db, found)?));
            }
        }
        if let Some(account) = db.with_conn(settings::get_rebrickable_account)? {
            note_request(db, crate::db::api_quota::ApiProvider::Rebrickable)?;
            if let Some(found) = lookup_rebrickable(&account.api_key, sku, &kind)? {
                return Ok(attach_catalog_image(db, fill_missing_release_year(db, found)?));
            }
        }
        if let Some(account) = db.with_conn(settings::get_brickowl_account)? {
            note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
            match lookup_brickowl_catalog(&account.api_key, sku, &kind)? {
                BrickOwlCatalogLookup::Found(found) => {
                    return Ok(attach_catalog_image(db, fill_missing_release_year(db, found)?));
                }
                BrickOwlCatalogLookup::NeedsCatalogAccess => {
                    return Err(ExternalApiError::Business(
                        "BrickOwl nie oddaje danych przedmiotu. Konto wymaga zgody katalogu BrickOwl."
                            .into(),
                    ));
                }
                BrickOwlCatalogLookup::Missing => {}
            }
        }
        return Err(ExternalApiError::Business(
            "Nie znaleziono SKU w Rebrickable/BrickLink/BrickOwl. Połącz konto w Ustawieniach albo wpisz dane ręcznie."
                .into(),
        ));
    }

    if let Some(account) = db.with_conn(settings::get_rebrickable_account)? {
        note_request(db, crate::db::api_quota::ApiProvider::Rebrickable)?;
        if let Some(found) = lookup_rebrickable(&account.api_key, sku, &kind)? {
            return Ok(attach_catalog_image(db, fill_missing_release_year(db, found)?));
        }
    }
    if let Some(account) = db.with_conn(settings::get_bricklink_account)? {
        note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
        if let Some(found) = lookup_bricklink(&account, sku, &kind)? {
            return Ok(attach_catalog_image(db, fill_missing_release_year(db, found)?));
        }
    }
    if let Some(account) = db.with_conn(settings::get_brickowl_account)? {
        note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
        match lookup_brickowl_catalog(&account.api_key, sku, &kind)? {
            BrickOwlCatalogLookup::Found(found) => {
                return Ok(attach_catalog_image(db, fill_missing_release_year(db, found)?));
            }
            BrickOwlCatalogLookup::NeedsCatalogAccess => {
                return Err(ExternalApiError::Business(
                    "BrickOwl nie oddaje danych przedmiotu. Konto wymaga zgody katalogu BrickOwl."
                        .into(),
                ));
            }
            BrickOwlCatalogLookup::Missing => {}
        }
    }
    Err(ExternalApiError::Business(
        "Nie znaleziono SKU w Rebrickable/BrickLink/BrickOwl. Połącz konto w Ustawieniach albo wpisz dane ręcznie."
            .into(),
    ))
}

fn fill_missing_release_year(
    db: &Database,
    mut found: CatalogLookupResult,
) -> Result<CatalogLookupResult, ExternalApiError> {
    if found.release_year.is_none() && found.source != "bricklink" {
        if let Some(account) = db.with_conn(settings::get_bricklink_account)? {
            note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
            if let Some(item) = lookup_bricklink(&account, &found.sku, &found.product_type)? {
                found.release_year = item.release_year;
            }
        }
    }
    found.piece_count = usable_piece_count(found.piece_count);
    if found.piece_count.is_none() && found.source != "rebrickable" {
        if let Some(account) = db.with_conn(settings::get_rebrickable_account)? {
            note_request(db, crate::db::api_quota::ApiProvider::Rebrickable)?;
            if let Some(item) = lookup_rebrickable(&account.api_key, &found.sku, &found.product_type)? {
                found.piece_count = usable_piece_count(item.piece_count);
            }
        }
    }
    // Rebrickable dla nowych zestawów często oddaje num_parts = 0, dopóki nie ma inwentarza.
    if found.piece_count.is_none() && found.product_type.eq_ignore_ascii_case("SET") {
        found.piece_count = fetch_brickset_pieces(&found.sku);
    }
    Ok(found)
}

fn usable_piece_count(value: Option<i32>) -> Option<i32> {
    value.filter(|count| *count > 0)
}

fn brickset_set_num(sku: &str) -> String {
    let sku = sku.trim();
    if sku.contains('-') {
        sku.to_string()
    } else {
        format!("{sku}-1")
    }
}

fn parse_brickset_pieces(html: &str) -> Option<i32> {
    let rest = html.split("<dt>Pieces</dt>").nth(1)?;
    let dd = rest.split("<dd>").nth(1)?;
    let inner = dd.split("</dd>").next()?;
    let mut digits = String::new();
    let mut in_tag = false;
    for ch in inner.chars() {
        if ch == '<' {
            in_tag = true;
            continue;
        }
        if ch == '>' {
            in_tag = false;
            continue;
        }
        if in_tag {
            continue;
        }
        if ch.is_ascii_digit() {
            digits.push(ch);
        } else if !digits.is_empty() {
            break;
        }
    }
    usable_piece_count(digits.parse().ok())
}

fn fetch_brickset_pieces(sku: &str) -> Option<i32> {
    let set_num = brickset_set_num(sku);
    if set_num.is_empty() {
        return None;
    }
    let client = brickowl_client().ok()?;
    pace_external_api();
    let response = client
        .get(format!("https://brickset.com/sets/{set_num}"))
        .header("Accept", "text/html")
        .send()
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    parse_brickset_pieces(&response.text().ok()?)
}

pub fn fetch_catalog_photos_for_skus<F>(
    db: &Database,
    skus: Vec<String>,
    mut progress: F,
) -> Result<i64, ExternalApiError>
where
    F: FnMut(i64, i64, &str),
{
    let mut unique = Vec::new();
    let mut seen = HashSet::new();
    for raw in skus {
        let sku = raw.trim().to_string();
        if sku.is_empty() || !seen.insert(sku.to_ascii_lowercase()) {
            continue;
        }
        unique.push(sku);
    }
    let mut saved = 0i64;
    let mut pending = Vec::new();
    for sku in unique {
        if let Some(path) = existing_catalog_file(db, &sku) {
            let _ = db.with_conn(|conn| crate::db::products::set_product_image_path(conn, &sku, &path));
            saved += 1;
            continue;
        }
        pending.push(sku);
    }
    let total = pending.len() as i64;
    progress(0, total.max(1), "");
    for (index, sku) in pending.iter().enumerate() {
        if crate::db::api_cancel::is_cancelled() {
            break;
        }
        progress(index as i64 + 1, total, sku);
        // lookup_catalog_sku samo zlicza providerów przy HTTP
        let mut found = match lookup_catalog_sku(db, sku, None) {
            Ok(row) => row,
            Err(_) => CatalogLookupResult {
                sku: sku.clone(),
                name: String::new(),
                product_type: "SET".into(),
                series: None,
                release_year: None,
                piece_count: None,
                source: "cdn".into(),
                rebrickable_sku: None,
                image_path: None,
                image_url: None,
            },
        };
        if found.image_path.is_none() {
            found = attach_catalog_image(db, found);
        }
        let _ = db.with_conn(|conn| {
            crate::db::products::apply_catalog_meta(
                conn,
                &found.sku,
                found.series.as_deref(),
                if found.name.is_empty() {
                    None
                } else {
                    Some(found.name.as_str())
                },
                found.release_year,
                found.piece_count,
            )
        });
        let Some(path) = found.image_path.clone() else {
            continue;
        };
        if db.with_conn(|conn| crate::db::products::set_product_image_path(conn, sku, &path))? {
            saved += 1;
        }
    }
    progress(0, 0, "");
    Ok(saved)
}

pub fn fetch_import_minifig_skus<F>(
    db: &Database,
    purchase_id: Option<i64>,
    mut progress: F,
) -> Result<i64, ExternalApiError>
where
    F: FnMut(i64, i64, &str),
{
    let skus = db.with_conn(|conn| crate::db::import_csv::list_import_figure_skus(conn, purchase_id))?;
    let mut pending = Vec::new();
    let mut updated = 0i64;
    for sku in skus {
        if figure_catalog_ready(db, &sku)? {
            updated += 1;
            continue;
        }
        pending.push(sku);
    }
    let total = pending.len() as i64;
    progress(0, total.max(1), "");
    for (index, sku) in pending.iter().enumerate() {
        if crate::db::api_cancel::is_cancelled() {
            break;
        }
        progress(index as i64 + 1, total, sku);
        if apply_figure_catalog(db, sku)? {
            updated += 1;
        }
    }
    progress(0, 0, "");
    Ok(updated)
}

fn figure_catalog_ready(db: &Database, sku: &str) -> Result<bool, ExternalApiError> {
    db.with_conn(|conn| {
        let row: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT name, image_path FROM products WHERE sku = ?1 COLLATE NOCASE",
                [sku],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((name, image)) = row else {
            return Ok(false);
        };
        let named = !name.trim().is_empty() && !name.eq_ignore_ascii_case(sku);
        let pictured = image
            .as_deref()
            .map(str::trim)
            .is_some_and(|path| !path.is_empty());
        Ok(named && pictured)
    })
    .map_err(ExternalApiError::from)
}

fn apply_figure_catalog(db: &Database, sku: &str) -> Result<bool, ExternalApiError> {
    let found = match lookup_catalog_sku(db, sku, Some("FIGURE")) {
        Ok(row) => row,
        Err(err) if err.to_string().contains("Limit API") => return Err(err),
        Err(_) => return Ok(false),
    };
    let found = attach_catalog_image(db, found);
    db.with_conn(|conn| {
        crate::db::products::apply_figure_catalog(
            conn,
            sku,
            &found.sku,
            found.name.trim(),
            found.series.as_deref(),
            found.release_year,
            found.piece_count,
            found.image_path.as_deref(),
        )
    })?;
    Ok(true)
}

fn existing_catalog_file(db: &Database, sku: &str) -> Option<String> {
    let dir = catalog_images_dir(db);
    db.with_conn(|conn| crate::db::inventory::find_catalog_image_path(conn, &dir, sku))
        .ok()
        .flatten()
}

fn attach_catalog_image(db: &Database, mut found: CatalogLookupResult) -> CatalogLookupResult {
    if let Some(path) = existing_catalog_file(db, &found.sku) {
        found.image_path = Some(path);
        return found;
    }
    if found.image_url.is_none() {
        found.image_url = bricklink_cdn_image(&found.sku, &found.product_type);
    }
    if let Some(url) = found.image_url.clone() {
        found.image_path = download_catalog_image(db, &found.sku, &url);
    }
    found
}

fn catalog_images_dir(db: &Database) -> PathBuf {
    db.resolved_catalog_images_dir()
}

fn download_catalog_image(db: &Database, sku: &str, url: &str) -> Option<String> {
    if let Some(path) = existing_catalog_file(db, sku) {
        return Some(path);
    }
    let dir = catalog_images_dir(db);
    std::fs::create_dir_all(&dir).ok()?;
    let ext = if url.to_ascii_lowercase().contains(".png") {
        "png"
    } else {
        "jpg"
    };
    let file_sku = db
        .with_conn(|conn| {
            Ok(crate::db::inventory::resolve_product_sku(conn, sku)?
                .unwrap_or_else(|| sku.to_string()))
        })
        .ok()?;
    let safe: String = file_sku
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == '-' { ch } else { '_' })
        .collect();
    let dest = dir.join(format!("{safe}.{ext}"));
    if dest.is_file() {
        if dest.metadata().map(|m| m.len() >= 80).unwrap_or(false) {
            return Some(dest.display().to_string());
        }
    }
    let client = http_client(20).ok()?;
    let bytes = client.get(url).send().ok()?.bytes().ok()?;
    if bytes.len() < 80 {
        return None;
    }
    std::fs::write(&dest, &bytes).ok()?;
    Some(dest.display().to_string())
}

fn bricklink_cdn_image(sku: &str, kind: &str) -> Option<String> {
    let prefix = match kind.trim().to_ascii_uppercase().as_str() {
        "FIGURE" => "MN",
        "PART" => "PN",
        "BOOK" => "BN",
        "CATALOG" => "CN",
        "BOX" => "ON",
        "GEAR" => "GN",
        "INSTRUCTION" => "IN",
        _ => "ON",
    };
    Some(format!(
        "https://img.bricklink.com/ItemImage/{prefix}/0/{sku}.png"
    ))
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetMinifig {
    pub sku: String,
    pub name: String,
    pub quantity: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rebrickable_sku: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetContentItem {
    pub sku: String,
    pub name: String,
    pub quantity: i32,
    pub product_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rebrickable_sku: Option<String>,
}

fn set_minifig_cache() -> &'static Mutex<HashMap<String, Vec<SetMinifig>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Vec<SetMinifig>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn set_contents_cache() -> &'static Mutex<HashMap<String, Vec<SetContentItem>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Vec<SetContentItem>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn lookup_set_minifigs(
    db: &Database,
    sku: &str,
) -> Result<Vec<SetMinifig>, ExternalApiError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(ExternalApiError::Business("SKU jest wymagane".into()));
    }
    let cache_key = sku.to_ascii_lowercase();
    if let Ok(cache) = set_minifig_cache().lock() {
        if let Some(hit) = cache.get(&cache_key) {
            return Ok(hit.clone());
        }
    }
    let bricklink = db.with_conn(settings::get_bricklink_account)?;
    let brickowl = db.with_conn(settings::get_brickowl_account)?;
    let rebrickable = db.with_conn(settings::get_rebrickable_account)?;
    if bricklink.is_none() && brickowl.is_none() && rebrickable.is_none() {
        return Err(ExternalApiError::Business(
            "Połącz BrickLink, BrickOwl albo Rebrickable".into(),
        ));
    }
    let mut figs = Vec::new();
    if let Some(account) = bricklink.as_ref() {
        for no in bricklink_item_nos(sku, "SET") {
            note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
            match fetch_bricklink_set_minifigs(account, &no) {
                Ok(Some(found)) if !found.is_empty() => {
                    figs = found;
                    break;
                }
                Ok(_) => continue,
                Err(_) => continue,
            }
        }
    }
    if figs.is_empty() {
        if let Some(account) = brickowl.as_ref() {
            note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
            figs = fetch_brickowl_set_minifigs(&account.api_key, sku).unwrap_or_default();
        }
    }
    if figs.is_empty() {
        if let Some(rb) = rebrickable.as_ref() {
            note_request(db, crate::db::api_quota::ApiProvider::Rebrickable)?;
            figs = fetch_rebrickable_set_minifigs(&rb.api_key, sku).unwrap_or_default();
        }
    }
    if figs.is_empty() {
        if let Ok(mut cache) = set_minifig_cache().lock() {
            cache.insert(cache_key, figs.clone());
        }
        return Ok(figs);
    }
    if let Some(rb) = rebrickable.as_ref() {
        enrich_minifigs_rebrickable_skus(db, &rb.api_key, &mut figs);
    }
    if let Ok(mut cache) = set_minifig_cache().lock() {
        cache.insert(cache_key, figs.clone());
    }
    Ok(figs)
}

pub fn lookup_set_contents(
    db: &Database,
    sku: &str,
) -> Result<Vec<SetContentItem>, ExternalApiError> {
    let sku = sku.trim();
    if sku.is_empty() {
        return Err(ExternalApiError::Business("SKU jest wymagane".into()));
    }
    let cache_key = sku.to_ascii_lowercase();
    if let Ok(cache) = set_contents_cache().lock() {
        if let Some(hit) = cache.get(&cache_key) {
            return Ok(hit.clone());
        }
    }
    let bricklink = db.with_conn(settings::get_bricklink_account)?;
    let brickowl = db.with_conn(settings::get_brickowl_account)?;
    let rebrickable = db.with_conn(settings::get_rebrickable_account)?;
    if bricklink.is_none() && brickowl.is_none() && rebrickable.is_none() {
        return Err(ExternalApiError::Business(
            "Połącz BrickLink, BrickOwl albo Rebrickable".into(),
        ));
    }
    let mut items = Vec::new();
    if let Some(account) = bricklink.as_ref() {
        for no in bricklink_item_nos(sku, "SET") {
            note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
            match fetch_bricklink_set_contents(account, &no) {
                Ok(Some(found)) if !found.is_empty() => {
                    items = found;
                    break;
                }
                Ok(_) => continue,
                Err(_) => continue,
            }
        }
    }
    if items.is_empty() {
        if let Some(account) = brickowl.as_ref() {
            note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
            items = fetch_brickowl_set_contents(&account.api_key, sku).unwrap_or_default();
        }
    }
    if !items.iter().any(|item| item.product_type == "FIGURE") {
        if let Some(rb) = rebrickable.as_ref() {
            note_request(db, crate::db::api_quota::ApiProvider::Rebrickable)?;
            for fig in fetch_rebrickable_set_minifigs(&rb.api_key, sku).unwrap_or_default() {
                items.push(SetContentItem {
                    sku: fig.sku,
                    name: fig.name,
                    quantity: fig.quantity,
                    product_type: "FIGURE".into(),
                    rebrickable_sku: fig.rebrickable_sku,
                });
            }
        }
    }
    if let Some(rb) = rebrickable.as_ref() {
        let mut figs: Vec<SetMinifig> = items
            .iter()
            .filter(|item| item.product_type == "FIGURE")
            .map(|item| SetMinifig {
                sku: item.sku.clone(),
                name: item.name.clone(),
                quantity: item.quantity,
                rebrickable_sku: item.rebrickable_sku.clone(),
            })
            .collect();
        enrich_minifigs_rebrickable_skus(db, &rb.api_key, &mut figs);
        for fig in figs {
            if let Some(item) = items.iter_mut().find(|item| item.sku == fig.sku && item.product_type == "FIGURE") {
                item.rebrickable_sku = fig.rebrickable_sku;
            }
        }
    }
    items.sort_by(|a, b| a.product_type.cmp(&b.product_type).then(a.sku.cmp(&b.sku)));
    uniquify_set_content_skus(sku, &mut items);
    if let Ok(mut cache) = set_contents_cache().lock() {
        cache.insert(cache_key, items.clone());
    }
    Ok(items)
}

fn uniquify_set_content_skus(set_sku: &str, items: &mut [SetContentItem]) {
    let mut used: HashSet<String> = HashSet::new();
    used.insert(set_sku.trim().to_ascii_lowercase());
    for item in items.iter_mut() {
        if item.product_type != "BOX" && item.product_type != "INSTRUCTION" {
            used.insert(item.sku.to_ascii_lowercase());
            continue;
        }
        let base = item.sku.clone();
        let mut sku = base.clone();
        if used.contains(&sku.to_ascii_lowercase()) {
            let suffix = if item.product_type == "BOX" { "box" } else { "instr" };
            sku = format!("{base}-{suffix}");
        }
        used.insert(sku.to_ascii_lowercase());
        item.sku = sku;
    }
}

pub(crate) fn note_request(
    db: &Database,
    provider: crate::db::api_quota::ApiProvider,
) -> Result<crate::db::api_quota::QuotaStatus, ExternalApiError> {
    Ok(db.with_conn(|conn| crate::db::api_quota::consume(conn, provider))?)
}

#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetMinifigJob {
    pub sku: String,
    pub quantity: i32,
    pub wanted: bool,
}

#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MinifigAddResult {
    pub sets_ok: i64,
    pub sets_failed: i64,
    pub minifigs_added: i64,
    pub items_created: i64,
    pub wishlist_rows: i64,
}

fn merge_minifig_jobs(jobs: &[SetMinifigJob]) -> Vec<SetMinifigJob> {
    let mut merged: Vec<SetMinifigJob> = Vec::new();
    let mut seen = HashMap::<String, usize>::new();
    for job in jobs {
        let sku = job.sku.trim();
        if sku.is_empty() || sku.to_ascii_lowercase().starts_with("fig-") {
            continue;
        }
        let key = sku.to_ascii_lowercase();
        if let Some(&index) = seen.get(&key) {
            merged[index].quantity = merged[index].quantity.saturating_add(job.quantity.max(1));
            merged[index].wanted |= job.wanted;
            continue;
        }
        seen.insert(key, merged.len());
        merged.push(SetMinifigJob {
            sku: sku.to_string(),
            quantity: job.quantity.max(1),
            wanted: job.wanted,
        });
    }
    merged
}

pub fn add_minifigs_from_sets(
    db: &Database,
    jobs: &[SetMinifigJob],
    location_id: Option<i64>,
    purchase_id: Option<i64>,
) -> Result<MinifigAddResult, ExternalApiError> {
    let mut result = MinifigAddResult::default();
    let mut extra_product_ids = Vec::new();
    let merged = merge_minifig_jobs(jobs);
    for job in &merged {
        if crate::db::api_cancel::is_cancelled() {
            break;
        }
        let sku = job.sku.trim();
        let figs = match lookup_set_minifigs(db, sku) {
            Ok(figs) => figs,
            Err(_) => {
                result.sets_failed += 1;
                continue;
            }
        };
        if figs.is_empty() {
            result.sets_ok += 1;
            continue;
        }
        let to_insert: Vec<crate::db::import_csv::MinifigToInsert> = figs
            .into_iter()
            .map(|fig| crate::db::import_csv::MinifigToInsert {
                sku: fig.sku,
                name: fig.name,
                quantity: fig.quantity,
                rebrickable_sku: fig.rebrickable_sku,
            })
            .collect();
        match db.with_conn(|conn| {
            crate::db::import_csv::insert_minifigs_for_set(
                conn,
                sku,
                &to_insert,
                i64::from(job.quantity.max(1)),
                job.wanted,
                location_id,
                purchase_id,
            )
        }) {
            Ok((fig_rows, items, new_ids)) => {
                result.sets_ok += 1;
                result.minifigs_added += fig_rows;
                result.items_created += items;
                if job.wanted {
                    result.wishlist_rows += fig_rows;
                }
                extra_product_ids.extend(new_ids);
            }
            Err(_) => result.sets_failed += 1,
        }
    }
    if let Some(purchase_id) = purchase_id {
        db.with_conn(|conn| {
            crate::db::import_csv::merge_import_product_ids(conn, purchase_id, &extra_product_ids)
        })?;
    }
    Ok(result)
}

#[derive(Debug, Deserialize)]
struct RbExternalIds {
    #[serde(rename = "BrickLink")]
    bricklink: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct RbMinifig {
    set_num: Option<String>,
    name: Option<String>,
    num_parts: Option<i32>,
    set_img_url: Option<String>,
    external_ids: Option<RbExternalIds>,
}

fn catalog_from_rb_minifig(body: RbMinifig, fallback_sku: &str) -> Option<CatalogLookupResult> {
    let name = body.name.filter(|v| !v.trim().is_empty())?;
    let fig = body
        .set_num
        .filter(|v| !v.trim().is_empty())
        .map(|v| v.trim().to_string());
    let bl = body
        .external_ids
        .and_then(|ids| ids.bricklink)
        .and_then(|ids| {
            ids.into_iter()
                .map(|v| v.trim().to_string())
                .find(|v| !v.is_empty())
        });
    let sku = bl
        .or_else(|| fig.clone())
        .unwrap_or_else(|| fallback_sku.to_string());
    Some(CatalogLookupResult {
        sku,
        name,
        product_type: "FIGURE".into(),
        series: None,
        release_year: None,
        piece_count: usable_piece_count(body.num_parts),
        source: "rebrickable".into(),
        rebrickable_sku: fig,
        image_path: None,
        image_url: body.set_img_url.filter(|v| !v.trim().is_empty()),
    })
}

fn fetch_bricklink_set_minifigs(
    account: &settings::BrickLinkAccount,
    no: &str,
) -> Result<Option<Vec<SetMinifig>>, ExternalApiError> {
    let url = format!("https://api.bricklink.com/api/store/v1/items/SET/{no}/subsets");
    let auth = bricklink_authorization_header(
        "GET",
        &url,
        &[],
        &account.consumer_key,
        &account.consumer_secret,
        &account.token,
        &account.token_secret,
    )?;
    let client = http_client(20)?;
    let response = client
        .get(&url)
        .header("Authorization", auth)
        .header("Accept", "application/json")
        .send()?;
    let status = response.status();
    if status.as_u16() == 404 {
        return Ok(None);
    }
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err(ExternalApiError::Business(format!(
            "BrickLink subsets HTTP {status}"
        )));
    }
    if !status.is_success() {
        return Ok(None);
    }
    let body = response.text().unwrap_or_default();
    Ok(Some(parse_bricklink_subset_minifigs(&body)))
}

fn fetch_bricklink_set_contents(
    account: &settings::BrickLinkAccount,
    no: &str,
) -> Result<Option<Vec<SetContentItem>>, ExternalApiError> {
    let url = format!("https://api.bricklink.com/api/store/v1/items/SET/{no}/subsets");
    let extra = [
        ("break_minifigs", "false"),
        ("box", "true"),
        ("instruction", "true"),
    ];
    let auth = bricklink_authorization_header(
        "GET",
        &url,
        &extra,
        &account.consumer_key,
        &account.consumer_secret,
        &account.token,
        &account.token_secret,
    )?;
    let client = http_client(20)?;
    let response = client
        .get(&url)
        .query(&extra)
        .header("Authorization", auth)
        .header("Accept", "application/json")
        .send()?;
    let status = response.status();
    if status.as_u16() == 404 {
        return Ok(None);
    }
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err(ExternalApiError::Business(format!(
            "BrickLink subsets HTTP {status}"
        )));
    }
    if !status.is_success() {
        return Ok(None);
    }
    let body = response.text().unwrap_or_default();
    Ok(Some(parse_bricklink_subset_contents(&body)))
}

fn parse_bricklink_subset_minifigs(body: &str) -> Vec<SetMinifig> {
    parse_bricklink_subset_contents(body)
        .into_iter()
        .filter(|item| item.product_type == "FIGURE")
        .map(|item| SetMinifig {
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            rebrickable_sku: item.rebrickable_sku,
        })
        .collect()
}

fn parse_bricklink_subset_contents(body: &str) -> Vec<SetContentItem> {
    #[derive(Deserialize)]
    struct BlItem {
        no: Option<String>,
        name: Option<String>,
        #[serde(rename = "type")]
        item_type: Option<String>,
    }
    #[derive(Deserialize)]
    struct BlEntry {
        item: Option<BlItem>,
        quantity: Option<i32>,
        extra_quantity: Option<i32>,
        is_alternate: Option<bool>,
        is_substitute: Option<bool>,
    }
    #[derive(Deserialize)]
    struct BlMatch {
        entries: Option<Vec<BlEntry>>,
    }
    #[derive(Deserialize)]
    struct BlData {
        data: Option<Vec<BlMatch>>,
    }
    let parsed: BlData = serde_json::from_str(body).unwrap_or(BlData { data: None });
    let mut qty: HashMap<String, (String, String, i32, String)> = HashMap::new();
    for m in parsed.data.unwrap_or_default() {
        for entry in m.entries.unwrap_or_default() {
            if entry.is_alternate.unwrap_or(false) || entry.is_substitute.unwrap_or(false) {
                continue;
            }
            let Some(item) = entry.item else {
                continue;
            };
            let product_type = match item
                .item_type
                .as_deref()
                .unwrap_or("")
                .to_ascii_uppercase()
                .as_str()
            {
                "MINIFIG" => "FIGURE",
                "INSTRUCTION" => "INSTRUCTION",
                "ORIGINAL_BOX" | "BOX" => "BOX",
                _ => continue,
            };
            let Some(no) = item.no.filter(|v| !v.trim().is_empty()) else {
                continue;
            };
            let name = item
                .name
                .map(|v| decode_basic_html(&v))
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| no.clone());
            let n = entry.quantity.unwrap_or(1).max(1) + entry.extra_quantity.unwrap_or(0).max(0);
            qty.entry(format!("{product_type}:{no}"))
                .and_modify(|(_, _, q, _)| *q += n)
                .or_insert((no, name, n, product_type.to_string()));
        }
    }
    let mut out: Vec<SetContentItem> = qty
        .into_iter()
        .map(|(_, (sku, name, quantity, product_type))| SetContentItem {
            sku,
            name,
            quantity,
            product_type,
            rebrickable_sku: None,
        })
        .collect();
    out.sort_by(|a, b| a.sku.cmp(&b.sku));
    out
}

fn fetch_rebrickable_set_minifigs(
    api_key: &str,
    sku: &str,
) -> Result<Vec<SetMinifig>, ExternalApiError> {
    let client = http_client(20)?;
    let auth = format!("key {api_key}");
    let mut tried = HashSet::new();
    for mut set_num in bricklink_item_nos(sku, "SET") {
        if !set_num.contains('-') {
            set_num = format!("{set_num}-1");
        }
        if !tried.insert(set_num.clone()) {
            continue;
        }
        let url = format!("https://rebrickable.com/api/v3/lego/sets/{set_num}/minifigs/");
        let response = client
            .get(&url)
            .header("Authorization", &auth)
            .send()?;
        if response.status().as_u16() == 404 {
            continue;
        }
        if !response.status().is_success() {
            continue;
        }
        let body = response.text().unwrap_or_default();
        let figs = parse_rebrickable_set_minifigs(&body);
        if !figs.is_empty() {
            return Ok(figs);
        }
    }
    Ok(Vec::new())
}

fn parse_rebrickable_set_minifigs(body: &str) -> Vec<SetMinifig> {
    #[derive(Deserialize)]
    struct RbFig {
        set_num: Option<String>,
        name: Option<String>,
        quantity: Option<i32>,
        external_ids: Option<RbExternalIds>,
    }
    #[derive(Deserialize)]
    struct RbPage {
        results: Option<Vec<RbFig>>,
    }
    let parsed: RbPage = serde_json::from_str(body).unwrap_or(RbPage { results: None });
    let mut out = Vec::new();
    for fig in parsed.results.unwrap_or_default() {
        let rb = fig
            .set_num
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_default();
        let bl = fig
            .external_ids
            .and_then(|ids| ids.bricklink)
            .and_then(|list| list.into_iter().find(|v| !v.trim().is_empty()));
        let sku = bl.or_else(|| if rb.is_empty() { None } else { Some(rb.clone()) });
        let Some(sku) = sku else {
            continue;
        };
        let name = fig
            .name
            .filter(|v| !v.trim().is_empty())
            .unwrap_or_else(|| sku.clone());
        out.push(SetMinifig {
            sku,
            name,
            quantity: fig.quantity.unwrap_or(1).max(1),
            rebrickable_sku: if rb.is_empty() { None } else { Some(rb) },
        });
    }
    out.sort_by(|a, b| a.sku.cmp(&b.sku));
    out
}

fn enrich_minifigs_rebrickable_skus(db: &Database, api_key: &str, figs: &mut [SetMinifig]) {
    for fig in figs {
        if fig.rebrickable_sku.is_some() {
            continue;
        }
        let _ = note_request(db, crate::db::api_quota::ApiProvider::Rebrickable);
        let Ok(Some(found)) = lookup_rebrickable(api_key, &fig.sku, "FIGURE") else {
            continue;
        };
        fig.rebrickable_sku = found.rebrickable_sku.filter(|v| !v.trim().is_empty()).or_else(
            || {
                if found.sku.to_ascii_lowercase().starts_with("fig-") {
                    Some(found.sku)
                } else {
                    None
                }
            },
        );
    }
}

fn lookup_rebrickable(
    api_key: &str,
    sku: &str,
    kind: &str,
) -> Result<Option<CatalogLookupResult>, ExternalApiError> {
    let client = http_client(20)?;
    let auth = format!("key {}", api_key.trim());

    if kind == "PART" {
        let url = format!("https://rebrickable.com/api/v3/lego/parts/{sku}/");
        let response = client.get(&url).header("Authorization", &auth).send()?;
        if response.status().is_success() {
            #[derive(Deserialize)]
            struct Part {
                part_num: Option<String>,
                name: Option<String>,
                part_img_url: Option<String>,
            }
            let body: Part = response.json().map_err(|e| {
                ExternalApiError::Business(format!("Rebrickable part JSON: {e}"))
            })?;
            if let Some(name) = body.name.filter(|v| !v.trim().is_empty()) {
                return Ok(Some(CatalogLookupResult {
                    sku: body.part_num.unwrap_or_else(|| sku.to_string()),
                    name,
                    product_type: "PART".into(),
                    series: None,
                    release_year: None,
                    piece_count: None,
                    source: "rebrickable".into(),
                    rebrickable_sku: None,
                    image_path: None,
                    image_url: body.part_img_url.filter(|v| !v.trim().is_empty()),
                }));
            }
        }
        return Ok(None);
    }

    if kind == "FIGURE" {
        let url = format!("https://rebrickable.com/api/v3/lego/minifigs/{sku}/");
        let response = client.get(&url).header("Authorization", &auth).send()?;
        if response.status().is_success() {
            let body: RbMinifig = response.json().map_err(|e| {
                ExternalApiError::Business(format!("Rebrickable minifig JSON: {e}"))
            })?;
            if let Some(found) = catalog_from_rb_minifig(body, sku) {
                return Ok(Some(found));
            }
        }
        pace_external_api();
        let list = client
            .get("https://rebrickable.com/api/v3/lego/minifigs/")
            .header("Authorization", &auth)
            .query(&[("bricklink_id", sku), ("page_size", "1")])
            .send()?;
        if list.status().is_success() {
            #[derive(Deserialize)]
            struct Page {
                results: Option<Vec<RbMinifig>>,
            }
            let body: Page = list.json().map_err(|e| {
                ExternalApiError::Business(format!("Rebrickable minifig search JSON: {e}"))
            })?;
            if let Some(item) = body.results.unwrap_or_default().into_iter().next() {
                if let Some(found) = catalog_from_rb_minifig(item, sku) {
                    return Ok(Some(found));
                }
            }
        }
        return Ok(None);
    }

    for suffix in ["-1", "-2", ""] {
        pace_external_api();
        let set_num = if suffix.is_empty() {
            sku.to_string()
        } else if sku.contains('-') {
            sku.to_string()
        } else {
            format!("{sku}{suffix}")
        };
        let url = format!("https://rebrickable.com/api/v3/lego/sets/{set_num}/");
        let response = client.get(&url).header("Authorization", &auth).send()?;
        if !response.status().is_success() {
            if sku.contains('-') {
                break;
            }
            continue;
        }
        #[derive(Deserialize)]
        struct Theme {
            name: Option<String>,
        }
        #[derive(Deserialize)]
        struct Set {
            set_num: Option<String>,
            name: Option<String>,
            year: Option<i32>,
            num_parts: Option<i32>,
            theme_id: Option<i64>,
            set_img_url: Option<String>,
        }
        let body: Set = response.json().map_err(|e| {
            ExternalApiError::Business(format!("Rebrickable set JSON: {e}"))
        })?;
        let Some(name) = body.name.filter(|v| !v.trim().is_empty()) else {
            continue;
        };
        let mut series = None;
        if let Some(theme_id) = body.theme_id {
            pace_external_api();
            let theme = client
                .get(format!("https://rebrickable.com/api/v3/lego/themes/{theme_id}/"))
                .header("Authorization", &auth)
                .send();
            if let Ok(theme) = theme {
                if theme.status().is_success() {
                    if let Ok(parsed) = theme.json::<Theme>() {
                        series = parsed.name;
                    }
                }
            }
        }
        return Ok(Some(CatalogLookupResult {
            sku: body
                .set_num
                .unwrap_or(set_num)
                .split('-')
                .next()
                .unwrap_or(sku)
                .to_string(),
            name,
            product_type: "SET".into(),
            series,
            release_year: body.year,
            piece_count: usable_piece_count(body.num_parts),
            source: "rebrickable".into(),
            rebrickable_sku: None,
            image_path: None,
            image_url: body.set_img_url.filter(|v| !v.trim().is_empty()),
        }));
    }
    Ok(None)
}

fn lookup_bricklink(
    account: &settings::BrickLinkAccount,
    sku: &str,
    kind: &str,
) -> Result<Option<CatalogLookupResult>, ExternalApiError> {
    let item_type = bricklink_item_type(kind);
    let url = format!("https://api.bricklink.com/api/store/v1/items/{item_type}/{sku}");
    let auth = bricklink_authorization_header(
        "GET",
        &url,
        &[],
        &account.consumer_key,
        &account.consumer_secret,
        &account.token,
        &account.token_secret,
    )?;
    let client = http_client(20)?;
    let response = client
        .get(&url)
        .header("Authorization", auth)
        .header("Accept", "application/json")
        .send()?;
    if !response.status().is_success() {
        return Ok(None);
    }
    #[derive(Deserialize)]
    struct BlItem {
        no: Option<String>,
        name: Option<String>,
        #[serde(rename = "type")]
        item_type: Option<String>,
        year_released: Option<i32>,
    }
    #[derive(Deserialize)]
    struct BlData {
        data: Option<BlItem>,
    }
    let body: BlData = response.json().map_err(|e| {
        ExternalApiError::Business(format!("BrickLink item JSON: {e}"))
    })?;
    let Some(item) = body.data else {
        return Ok(None);
    };
    let Some(name) = item.name.filter(|v| !v.trim().is_empty()) else {
        return Ok(None);
    };
    let product_type = product_type_from_bricklink(item.item_type.as_deref());
    let bl_sku = item.no.unwrap_or_else(|| sku.to_string());
    let image_url = bricklink_cdn_image(&bl_sku, product_type);
    Ok(Some(CatalogLookupResult {
        sku: bl_sku,
        name,
        product_type: product_type.into(),
        series: None,
        release_year: item.year_released,
        piece_count: None,
        source: "bricklink".into(),
        rebrickable_sku: None,
        image_path: None,
        image_url,
    }))
}

#[derive(Debug, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GuideQuote {
    pub avg: Option<i64>,
    pub min: Option<i64>,
    pub max: Option<i64>,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPriceSource {
    pub source: String,
    pub connected: bool,
    pub min_grosze: Option<i64>,
    pub avg_grosze: Option<i64>,
    pub max_grosze: Option<i64>,
    pub period_months: i64,
    pub new_or_used: String,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogPriceGuides {
    pub sku: String,
    pub condition_label: String,
    pub sources: Vec<CatalogPriceSource>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceChangeLine {
    pub sku: String,
    pub name: String,
    pub source: String,
    pub before_grosze: Option<i64>,
    pub after_grosze: Option<i64>,
    pub before_min_grosze: Option<i64>,
    pub after_min_grosze: Option<i64>,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WantedPriceRefresh {
    pub updated: i64,
    pub failed: i64,
    pub changes: Vec<PriceChangeLine>,
}

fn note_change(
    changes: &mut Vec<PriceChangeLine>,
    sku: &str,
    name: &str,
    source: &str,
    before: Option<i64>,
    after: Option<i64>,
    before_min: Option<i64>,
    after_min: Option<i64>,
) {
    if before == after && before_min == after_min {
        return;
    }
    if after.is_none() && after_min.is_none() {
        return;
    }
    changes.push(PriceChangeLine {
        sku: sku.to_string(),
        name: name.to_string(),
        source: source.to_string(),
        before_grosze: before,
        after_grosze: after,
        before_min_grosze: before_min,
        after_min_grosze: after_min,
    });
}

pub fn refresh_wanted_prices<F>(
    db: &Database,
    used: bool,
    mut progress: F,
) -> Result<WantedPriceRefresh, ExternalApiError>
where
    F: FnMut(i64, i64, &str),
{
    let account = db
        .with_conn(settings::get_bricklink_account)?
        .ok_or_else(|| ExternalApiError::Business("BrickLink nie jest połączony".into()))?;
    let currency = db.with_conn(settings::get_currency)?;
    let wanted = db.with_conn(crate::db::products::list_wishlist)?;
    let total = wanted.len() as i64;
    let mut updated = 0i64;
    let mut failed = 0i64;
    let mut changes = Vec::new();
    let nou = if used { "U" } else { "N" };
    for (index, product) in wanted.iter().enumerate() {
        if crate::db::api_cancel::is_cancelled() {
            break;
        }
        progress(index as i64 + 1, total, &product.sku);
        note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
        match lookup_bricklink_avg_price(
            &account,
            &product.sku,
            &product.product_type,
            nou,
            &currency,
        ) {
            Ok(Some(quote)) => {
                db.with_conn(|conn| {
                    crate::db::products::set_bl_price(
                        conn,
                        product.id,
                        quote.avg,
                        quote.min,
                        quote.max,
                    )
                })?;
                note_change(
                    &mut changes,
                    &product.sku,
                    &product.name,
                    "BrickLink",
                    product.bl_price_grosze,
                    quote.avg.or(product.bl_price_grosze),
                    product.bl_min_price_grosze,
                    quote.min.or(product.bl_min_price_grosze),
                );
                updated += 1;
            }
            Ok(None) | Err(_) => failed += 1,
        }
    }
    progress(0, 0, "");
    Ok(WantedPriceRefresh {
        updated,
        failed,
        changes,
    })
}

pub fn refresh_wanted_prices_brickowl<F>(
    db: &Database,
    used: bool,
    mut progress: F,
) -> Result<WantedPriceRefresh, ExternalApiError>
where
    F: FnMut(i64, i64, &str),
{
    let account = db
        .with_conn(settings::get_brickowl_account)?
        .ok_or_else(|| ExternalApiError::Business("BrickOwl nie jest połączony".into()))?;
    let currency = db.with_conn(settings::get_currency)?;
    let gbp_rate = fetch_fx_quote("GBP", &currency)?.rate;
    let wanted = db.with_conn(crate::db::products::list_wishlist)?;
    let total = wanted.len() as i64;
    let mut updated = 0i64;
    let mut failed = 0i64;
    let mut changes = Vec::new();
    for (index, product) in wanted.iter().enumerate() {
        if crate::db::api_cancel::is_cancelled() {
            break;
        }
        progress(index as i64 + 1, total, &product.sku);
        note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
        match lookup_brickowl_price(
            &account.api_key,
            &product.sku,
            &product.product_type,
            used,
            gbp_rate,
        ) {
            Ok(Some(quote)) => {
                db.with_conn(|conn| {
                    crate::db::products::set_bo_price(
                        conn,
                        product.id,
                        quote.avg,
                        quote.min,
                        quote.max,
                    )
                })?;
                note_change(
                    &mut changes,
                    &product.sku,
                    &product.name,
                    "BrickOwl",
                    product.bo_price_grosze,
                    quote.avg.or(product.bo_price_grosze),
                    product.bo_min_price_grosze,
                    quote.min.or(product.bo_min_price_grosze),
                );
                updated += 1;
            }
            Ok(None) | Err(_) => failed += 1,
        }
    }
    progress(0, 0, "");
    Ok(WantedPriceRefresh {
        updated,
        failed,
        changes,
    })
}

fn group_inventory_price_copies(
    items: Vec<crate::db::inventory::InventoryItem>,
) -> Vec<Vec<crate::db::inventory::InventoryItem>> {
    let mut groups: Vec<Vec<crate::db::inventory::InventoryItem>> = Vec::new();
    let mut index = HashMap::<(String, String, bool), usize>::new();
    for item in items {
        let used = condition_is_used(item.condition_label.as_deref());
        let key = (
            item.product_sku.to_ascii_lowercase(),
            item.product_type.clone(),
            used,
        );
        if let Some(&slot) = index.get(&key) {
            groups[slot].push(item);
            continue;
        }
        index.insert(key, groups.len());
        groups.push(vec![item]);
    }
    groups
}

fn filter_locations(
    items: Vec<crate::db::inventory::InventoryItem>,
    location_ids: Option<&[i64]>,
) -> Vec<crate::db::inventory::InventoryItem> {
    let Some(ids) = location_ids.filter(|rows| !rows.is_empty()) else {
        return items;
    };
    items
        .into_iter()
        .filter(|item| item.location_id.is_some_and(|id| ids.contains(&id)))
        .collect()
}

pub fn refresh_inventory_prices<F>(
    db: &Database,
    location_ids: Option<Vec<i64>>,
    mut progress: F,
) -> Result<WantedPriceRefresh, ExternalApiError>
where
    F: FnMut(i64, i64, &str),
{
    let account = db
        .with_conn(settings::get_bricklink_account)?
        .ok_or_else(|| ExternalApiError::Business("BrickLink nie jest połączony".into()))?;
    let currency = db.with_conn(settings::get_currency)?;
    let items = filter_locations(
        db.with_conn(|conn| {
            crate::db::inventory::list_items(
                conn,
                &crate::db::inventory::InventoryListQuery {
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
                },
            )
        })?,
        location_ids.as_deref(),
    );
    let groups = group_inventory_price_copies(items);
    let total = groups.len() as i64;
    let mut updated = 0i64;
    let mut failed = 0i64;
    let mut changes = Vec::new();
    for (index, copies) in groups.into_iter().enumerate() {
        if crate::db::api_cancel::is_cancelled() {
            break;
        }
        let item = &copies[0];
        progress(index as i64 + 1, total, &item.product_sku);
        let nou = if condition_is_used(item.condition_label.as_deref()) {
            "U"
        } else {
            "N"
        };
        note_request(db, crate::db::api_quota::ApiProvider::BrickLink)?;
        let quote = match lookup_bricklink_avg_price(
            &account,
            &item.product_sku,
            &item.product_type,
            nou,
            &currency,
        ) {
            Ok(value) => value,
            Err(_) => None,
        };
        if let Some(quote) = quote {
            db.with_conn(|conn| {
                if nou == "N" {
                    crate::db::products::set_bl_price(
                        conn,
                        item.product_id,
                        quote.avg,
                        quote.min,
                        quote.max,
                    )
                } else {
                    crate::db::products::set_bl_price(
                        conn,
                        item.product_id,
                        None,
                        None,
                        quote.max,
                    )
                }
            })?;
        }
        for copy in &copies {
            match quote.and_then(|quote| quote.avg) {
                Some(price) => {
                    db.with_conn(|conn| {
                        crate::db::reports::update_market_value(
                            conn,
                            copy.id,
                            price,
                            Some("BrickLink"),
                        )
                    })?;
                    if let Some(full) = quote {
                        note_change(
                            &mut changes,
                            &copy.product_sku,
                            &copy.product_name,
                            "BrickLink",
                            Some(copy.market_value_grosze).filter(|v| *v > 0),
                            full.avg,
                            if nou == "N" {
                                copy.bl_min_value_grosze
                            } else {
                                None
                            },
                            if nou == "N" { full.min } else { None },
                        );
                    }
                    updated += 1;
                }
                None => failed += 1,
            }
        }
    }
    progress(0, 0, "");
    Ok(WantedPriceRefresh {
        updated,
        failed,
        changes,
    })
}

pub fn refresh_inventory_prices_brickowl<F>(
    db: &Database,
    location_ids: Option<Vec<i64>>,
    mut progress: F,
) -> Result<WantedPriceRefresh, ExternalApiError>
where
    F: FnMut(i64, i64, &str),
{
    let account = db
        .with_conn(settings::get_brickowl_account)?
        .ok_or_else(|| ExternalApiError::Business("BrickOwl nie jest połączony".into()))?;
    let currency = db.with_conn(settings::get_currency)?;
    let gbp_rate = fetch_fx_quote("GBP", &currency)?.rate;
    let items = filter_locations(
        db.with_conn(|conn| {
            crate::db::inventory::list_items(
                conn,
                &crate::db::inventory::InventoryListQuery {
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
                },
            )
        })?,
        location_ids.as_deref(),
    );
    let groups = group_inventory_price_copies(items);
    let total = groups.len() as i64;
    let mut updated = 0i64;
    let mut failed = 0i64;
    let mut changes = Vec::new();
    for (index, copies) in groups.into_iter().enumerate() {
        if crate::db::api_cancel::is_cancelled() {
            break;
        }
        let item = &copies[0];
        progress(index as i64 + 1, total, &item.product_sku);
        let used = condition_is_used(item.condition_label.as_deref());
        note_request(db, crate::db::api_quota::ApiProvider::BrickOwl)?;
        let quote = lookup_brickowl_price(
            &account.api_key,
            &item.product_sku,
            &item.product_type,
            used,
            gbp_rate,
        )
        .ok()
        .flatten();
        if let Some(quote) = quote {
            db.with_conn(|conn| {
                if !used {
                    crate::db::products::set_bo_price(
                        conn,
                        item.product_id,
                        quote.avg,
                        quote.min,
                        quote.max,
                    )
                } else {
                    crate::db::products::set_bo_price(
                        conn,
                        item.product_id,
                        None,
                        None,
                        quote.max,
                    )
                }
            })?;
        }
        for copy in &copies {
            match quote.and_then(|quote| quote.avg) {
                Some(price) => {
                    db.with_conn(|conn| {
                        crate::db::reports::update_market_value(conn, copy.id, price, Some("BrickOwl"))
                    })?;
                    if let Some(full) = quote {
                        note_change(
                            &mut changes,
                            &copy.product_sku,
                            &copy.product_name,
                            "BrickOwl",
                            Some(copy.market_value_grosze).filter(|v| *v > 0),
                            full.avg,
                            if used { None } else { copy.bo_min_value_grosze },
                            if used { None } else { full.min },
                        );
                    }
                    updated += 1;
                }
                None => failed += 1,
            }
        }
    }
    progress(0, 0, "");
    Ok(WantedPriceRefresh {
        updated,
        failed,
        changes,
    })
}

fn brickowl_client() -> Result<reqwest::blocking::Client, ExternalApiError> {
    Ok(reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("BrickStock/0.1.9")
        .build()?)
}

fn brickowl_resolve_boid(
    client: &reqwest::blocking::Client,
    auth: &str,
    sku: &str,
    kind: &str,
) -> Result<Option<String>, ExternalApiError> {
    let item_type = brickowl_item_type(kind);
    let id_type = brickowl_id_type(kind, sku);
    for id in brickowl_lookup_ids(sku, kind) {
        pace_external_api();
        let response = client
            .get("https://api.brickowl.com/v1/catalog/id_lookup")
            .header("Authorization", auth)
            .query(&[("id", id.as_str()), ("type", item_type), ("id_type", id_type)])
            .send()?;
        if !response.status().is_success() {
            continue;
        }
        let body = response.text().unwrap_or_default();
        if let Some(found) = parse_brickowl_boids(&body).into_iter().next() {
            return Ok(Some(found));
        }
    }
    Ok(None)
}

fn fetch_brickowl_set_minifigs(
    api_key: &str,
    sku: &str,
) -> Result<Vec<SetMinifig>, ExternalApiError> {
    let client = brickowl_client()?;
    let auth = format!("Bearer {}", api_key.trim());
    let Some(boid) = brickowl_resolve_boid(&client, &auth, sku, "SET")? else {
        return Ok(Vec::new());
    };
    pace_external_api();
    let response = client
        .get("https://api.brickowl.com/v1/catalog/inventory")
        .header("Authorization", &auth)
        .query(&[("boid", boid.as_str())])
        .send()?;
    if !response.status().is_success() {
        return Ok(Vec::new());
    }
    let body = response.text().unwrap_or_default();
    Ok(parse_brickowl_inventory_minifigs(&body))
}

fn fetch_brickowl_set_contents(
    api_key: &str,
    sku: &str,
) -> Result<Vec<SetContentItem>, ExternalApiError> {
    let client = brickowl_client()?;
    let auth = format!("Bearer {}", api_key.trim());
    let Some(boid) = brickowl_resolve_boid(&client, &auth, sku, "SET")? else {
        return Ok(Vec::new());
    };
    pace_external_api();
    let response = client
        .get("https://api.brickowl.com/v1/catalog/inventory")
        .header("Authorization", &auth)
        .query(&[("boid", boid.as_str())])
        .send()?;
    if !response.status().is_success() {
        return Ok(Vec::new());
    }
    let body = response.text().unwrap_or_default();
    Ok(parse_brickowl_inventory_contents(&body))
}

fn parse_brickowl_inventory_contents(body: &str) -> Vec<SetContentItem> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    let items = value
        .as_array()
        .cloned()
        .or_else(|| {
            value
                .get("inventory")
                .or_else(|| value.get("items"))
                .and_then(|v| v.as_array())
                .cloned()
        })
        .unwrap_or_default();
    let mut out = Vec::new();
    for item in items {
        let Some(product_type) = brickowl_content_type(&item) else {
            continue;
        };
        let quantity = brickowl_item_qty(&item).unwrap_or(1).max(1);
        let boid = item
            .get("boid")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let sku = brickowl_item_bl_sku(&item).unwrap_or_else(|| boid.clone());
        if sku.is_empty() {
            continue;
        }
        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .unwrap_or(sku.as_str())
            .to_string();
        out.push(SetContentItem {
            sku,
            name,
            quantity,
            product_type: product_type.into(),
            rebrickable_sku: None,
        });
    }
    out
}

fn brickowl_content_type(item: &serde_json::Value) -> Option<&'static str> {
    let ty = item
        .get("type")
        .or_else(|| item.get("item_type"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ty.contains("minifig") {
        Some("FIGURE")
    } else if ty.contains("instruction") {
        Some("INSTRUCTION")
    } else if ty.contains("box") || ty.contains("packaging") {
        Some("BOX")
    } else {
        None
    }
}

fn parse_brickowl_inventory_minifigs(body: &str) -> Vec<SetMinifig> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    let items = value
        .as_array()
        .cloned()
        .or_else(|| {
            value
                .get("inventory")
                .or_else(|| value.get("items"))
                .and_then(|v| v.as_array())
                .cloned()
        })
        .unwrap_or_default();
    let mut out = Vec::new();
    for item in items {
        if !brickowl_item_is_minifig(&item) {
            continue;
        }
        let quantity = brickowl_item_qty(&item).unwrap_or(1).max(1);
        let boid = item
            .get("boid")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let sku = brickowl_item_bl_sku(&item).unwrap_or_else(|| boid.clone());
        if sku.is_empty() {
            continue;
        }
        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .unwrap_or(sku.as_str())
            .to_string();
        out.push(SetMinifig {
            sku,
            name,
            quantity,
            rebrickable_sku: None,
        });
    }
    out
}

fn brickowl_item_is_minifig(item: &serde_json::Value) -> bool {
    let ty = item
        .get("type")
        .or_else(|| item.get("item_type"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    ty.to_ascii_lowercase().contains("minifig")
}

fn brickowl_item_qty(item: &serde_json::Value) -> Option<i32> {
    let value = item.get("qty").or_else(|| item.get("quantity"))?;
    value
        .as_i64()
        .map(|n| n as i32)
        .or_else(|| value.as_str().and_then(|s| s.parse().ok()))
}

fn brickowl_item_bl_sku(item: &serde_json::Value) -> Option<String> {
    if let Some(ids) = item.get("ids") {
        if let Some(sku) = first_id_string(ids.get("bl_item_no").unwrap_or(&serde_json::Value::Null))
        {
            return Some(sku);
        }
        if let Some(sku) = first_id_string(ids.get("BrickLink").unwrap_or(&serde_json::Value::Null))
        {
            return Some(sku);
        }
        if let Some(arr) = ids.as_array() {
            for id in arr {
                let ty = id
                    .get("type")
                    .or_else(|| id.get("id_type"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let lower = ty.to_ascii_lowercase();
                if lower.contains("bl_item") || lower.contains("bricklink") {
                    if let Some(sku) = first_id_string(id.get("id").unwrap_or(&serde_json::Value::Null))
                    {
                        return Some(sku);
                    }
                }
            }
        }
    }
    first_id_string(item.get("bl_item_no").unwrap_or(&serde_json::Value::Null))
}

fn first_id_string(value: &serde_json::Value) -> Option<String> {
    if let Some(text) = value.as_str().map(str::trim).filter(|v| !v.is_empty()) {
        return Some(text.to_string());
    }
    value.as_array().and_then(|arr| {
        arr.iter().find_map(|item| {
            item.as_str()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .map(str::to_string)
        })
    })
}

enum BrickOwlCatalogLookup {
    Found(CatalogLookupResult),
    NeedsCatalogAccess,
    Missing,
}

fn lookup_brickowl_catalog(
    api_key: &str,
    sku: &str,
    kind: &str,
) -> Result<BrickOwlCatalogLookup, ExternalApiError> {
    let client = brickowl_client()?;
    let auth = format!("Bearer {}", api_key.trim());
    let Some(boid) = brickowl_resolve_boid(&client, &auth, sku, kind)? else {
        return Ok(BrickOwlCatalogLookup::Missing);
    };
    pace_external_api();
    let response = client
        .get("https://api.brickowl.com/v1/catalog/lookup")
        .header("Authorization", &auth)
        .query(&[("boid", boid.as_str())])
        .send()?;
    let status = response.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Ok(BrickOwlCatalogLookup::NeedsCatalogAccess);
    }
    if !status.is_success() {
        return Ok(BrickOwlCatalogLookup::Missing);
    }
    let body = response.text().unwrap_or_default();
    if body.to_ascii_lowercase().contains("catalog") && body.to_ascii_lowercase().contains("permission")
    {
        return Ok(BrickOwlCatalogLookup::NeedsCatalogAccess);
    }
    Ok(match parse_brickowl_catalog(&body, sku, kind) {
        Some(found) => BrickOwlCatalogLookup::Found(found),
        None => BrickOwlCatalogLookup::Missing,
    })
}

fn parse_brickowl_catalog(body: &str, sku: &str, kind: &str) -> Option<CatalogLookupResult> {
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    let name = value.get("name")?.as_str()?.trim();
    if name.is_empty() {
        return None;
    }
    let product_type = match value
        .get("type")
        .and_then(|item| item.as_str())
        .unwrap_or(kind)
        .trim()
        .to_ascii_lowercase()
        .as_str()
    {
        "minifigure" | "minifig" => "FIGURE",
        "part" => "PART",
        "gear" => "GEAR",
        "instructions" => "INSTRUCTION",
        "packaging" => "BOX",
        _ => {
            if kind.eq_ignore_ascii_case("FIGURE") {
                "FIGURE"
            } else if kind.eq_ignore_ascii_case("PART") {
                "PART"
            } else {
                "SET"
            }
        }
    };
    let release_year = value
        .get("first_available")
        .and_then(|item| item.as_str())
        .and_then(|raw| raw.trim().get(..4))
        .and_then(|year| year.parse::<i32>().ok());
    let series = value
        .get("cat_name_path")
        .and_then(|item| item.as_str())
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string);
    let image_url = value
        .get("images")
        .and_then(|item| item.as_array())
        .and_then(|images| images.first())
        .and_then(|image| {
            image
                .get("medium")
                .or_else(|| image.get("large"))
                .or_else(|| image.get("small"))
                .and_then(|url| url.as_str())
        })
        .map(str::to_string);
    Some(CatalogLookupResult {
        sku: sku.to_string(),
        name: name.to_string(),
        product_type: product_type.into(),
        series,
        release_year,
        piece_count: None,
        source: "brickowl".into(),
        rebrickable_sku: None,
        image_path: None,
        image_url,
    })
}

fn lookup_brickowl_price(
    api_key: &str,
    sku: &str,
    kind: &str,
    used: bool,
    gbp_rate: f64,
) -> Result<Option<GuideQuote>, ExternalApiError> {
    let client = brickowl_client()?;
    let auth = format!("Bearer {}", api_key.trim());
    let Some(boid) = brickowl_resolve_boid(&client, &auth, sku, kind)? else {
        return Ok(None);
    };
    pace_external_api();
    let response = client
        .get("https://api.brickowl.com/v1/catalog/price_history")
        .header("Authorization", &auth)
        .query(&[("boid", boid.as_str())])
        .send()?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let body = response.text().unwrap_or_default();
    let Some(quote) = parse_brickowl_quote(&body, used) else {
        return Ok(None);
    };
    let scale = |raw: Option<i64>| {
        raw.and_then(|grosze| {
            let next = ((grosze as f64) * gbp_rate).round() as i64;
            if next > 0 { Some(next) } else { None }
        })
    };
    let avg = scale(quote.avg);
    let min = scale(quote.min);
    let max = scale(quote.max);
    if avg.is_none() && min.is_none() && max.is_none() {
        return Ok(None);
    }
    Ok(Some(GuideQuote { avg, min, max }))
}

fn brickowl_item_type(kind: &str) -> &'static str {
    match kind.trim().to_ascii_uppercase().as_str() {
        "FIGURE" => "Minifigure",
        "PART" => "Part",
        _ => "Set",
    }
}

fn brickowl_id_type(kind: &str, sku: &str) -> &'static str {
    let kind = kind.trim().to_ascii_uppercase();
    if kind == "SET" {
        return "set_number";
    }
    if kind == "FIGURE" && sku.trim().to_ascii_lowercase().starts_with("fig-") {
        return "rebrickable_id";
    }
    "bl_item_no"
}

fn brickowl_lookup_ids(sku: &str, kind: &str) -> Vec<String> {
    let sku = sku.trim().to_string();
    if kind.eq_ignore_ascii_case("SET") && !sku.contains('-') {
        vec![format!("{sku}-1"), sku]
    } else {
        vec![sku]
    }
}

fn parse_brickowl_boids(body: &str) -> Vec<String> {
    if let Ok(arr) = serde_json::from_str::<Vec<serde_json::Value>>(body) {
        return arr
            .into_iter()
            .filter_map(|value| {
                value
                    .get("boid")
                    .and_then(|v| v.as_str())
                    .map(str::to_string)
                    .or_else(|| value.as_str().map(str::to_string))
            })
            .filter(|v| !v.trim().is_empty())
            .collect();
    }
    let Ok(obj) = serde_json::from_str::<serde_json::Value>(body) else {
        return Vec::new();
    };
    if let Some(arr) = obj.get("boids").and_then(|v| v.as_array()) {
        return arr
            .iter()
            .filter_map(|value| {
                value
                    .as_str()
                    .or_else(|| value.get("boid").and_then(|v| v.as_str()))
                    .map(str::to_string)
            })
            .filter(|v| !v.trim().is_empty())
            .collect();
    }
    obj.get("boid")
        .and_then(|v| v.as_str())
        .filter(|v| !v.trim().is_empty())
        .map(|v| vec![v.to_string()])
        .unwrap_or_default()
}

fn json_number_string(value: &serde_json::Value) -> Option<String> {
    if let Some(text) = value.as_str() {
        return Some(text.to_string());
    }
    if let Some(num) = value.as_f64() {
        return Some(num.to_string());
    }
    None
}

fn parse_brickowl_gbp(body: &str, used: bool) -> Option<i64> {
    let parsed: serde_json::Value = serde_json::from_str(body).ok()?;
    let keys: &[&str] = if used {
        &[
            "6months_average_used",
            "current_average_used",
            "6months_average_all",
            "current_average_all",
        ]
    } else {
        &[
            "6months_average_new",
            "current_average_new",
            "6months_average_all",
            "current_average_all",
        ]
    };
    for key in keys {
        if let Some(raw) = parsed.get(*key).and_then(json_number_string) {
            if let Some(price) = parse_bl_price(&raw) {
                return Some(price);
            }
        }
    }
    None
}

fn parse_brickowl_quote(body: &str, used: bool) -> Option<GuideQuote> {
    let avg = parse_brickowl_gbp(body, used);
    let parsed: serde_json::Value = serde_json::from_str(body).ok()?;
    let keys: &[&str] = if used {
        &[
            "6months_min_used",
            "6months_lowest_used",
            "current_min_used",
            "current_lowest_used",
        ]
    } else {
        &[
            "6months_min_new",
            "6months_lowest_new",
            "current_min_new",
            "current_lowest_new",
        ]
    };
    let mut min = None;
    for key in keys {
        if let Some(raw) = parsed.get(*key).and_then(json_number_string) {
            if let Some(price) = parse_bl_price(&raw) {
                min = Some(price);
                break;
            }
        }
    }
    let max_keys: &[&str] = if used {
        &["6months_max_used", "current_max_used", "6months_max_all", "current_max_all"]
    } else {
        &["6months_max_new", "current_max_new", "6months_max_all", "current_max_all"]
    };
    let mut max = None;
    for key in max_keys {
        if let Some(raw) = parsed.get(*key).and_then(json_number_string) {
            if let Some(price) = parse_bl_price(&raw) {
                max = Some(price);
                break;
            }
        }
    }
    if avg.is_none() && min.is_none() && max.is_none() {
        None
    } else {
        Some(GuideQuote { avg, min, max })
    }
}

pub(crate) fn condition_is_used(label: Option<&str>) -> bool {
    let Some(raw) = label else {
        return false;
    };
    let lower = raw.to_ascii_lowercase();
    if lower.contains("zafoli") || lower.contains("sealed") || lower == "new" || lower == "nowy" || lower == "n"
    {
        return false;
    }
    lower.contains("używ")
        || lower.contains("uzyw")
        || lower.contains("used")
        || lower.contains("złoż")
        || lower.contains("zloz")
        || lower.contains("zbudow")
        || lower.contains("built")
        || lower.contains("complete")
        || lower.contains("incomplete")
        || lower == "u"
}

fn lookup_bricklink_avg_price(
    account: &settings::BrickLinkAccount,
    sku: &str,
    kind: &str,
    new_or_used: &str,
    currency: &str,
) -> Result<Option<GuideQuote>, ExternalApiError> {
    let item_type = bricklink_item_type(kind);
    let nos = bricklink_item_nos(sku, item_type);
    for no in nos {
        if let Some(price) =
            fetch_bricklink_price(account, item_type, &no, new_or_used, currency)?
        {
            return Ok(Some(price));
        }
    }
    Ok(None)
}

pub(crate) fn bricklink_item_type(kind: &str) -> &'static str {
    match kind.trim().to_ascii_uppercase().as_str() {
        "FIGURE" => "MINIFIG",
        "PART" => "PART",
        "BOOK" => "BOOK",
        "CATALOG" => "CATALOG",
        "BOX" => "ORIGINAL_BOX",
        "GEAR" => "GEAR",
        "INSTRUCTION" => "INSTRUCTION",
        _ => "SET",
    }
}

pub(crate) fn product_type_from_bricklink(item_type: Option<&str>) -> &'static str {
    match item_type.map(|value| value.to_ascii_uppercase()).as_deref() {
        Some("MINIFIG") => "FIGURE",
        Some("PART") => "PART",
        Some("BOOK") => "BOOK",
        Some("CATALOG") => "CATALOG",
        Some("BOX") | Some("ORIGINAL_BOX") => "BOX",
        Some("GEAR") => "GEAR",
        Some("INSTRUCTION") => "INSTRUCTION",
        _ => "SET",
    }
}

fn bricklink_item_nos(sku: &str, item_type: &str) -> Vec<String> {
    let sku = sku.trim().to_string();
    let kind = item_type.trim().to_ascii_uppercase();
    if kind == "MINIFIG"
        || kind == "PART"
        || kind == "BOOK"
        || kind == "CATALOG"
        || kind == "BOX"
        || kind == "ORIGINAL_BOX"
        || kind == "GEAR"
        || kind == "INSTRUCTION"
        || sku.contains('-')
    {
        vec![sku]
    } else {
        vec![sku.clone(), format!("{sku}-1")]
    }
}

fn fetch_bricklink_price(
    account: &settings::BrickLinkAccount,
    item_type: &str,
    no: &str,
    new_or_used: &str,
    currency: &str,
) -> Result<Option<GuideQuote>, ExternalApiError> {
    let url = format!("https://api.bricklink.com/api/store/v1/items/{item_type}/{no}/price");
    let extra = [
        ("guide_type", "sold"),
        ("new_or_used", new_or_used),
        ("currency_code", currency),
    ];
    let auth = bricklink_authorization_header(
        "GET",
        &url,
        &extra,
        &account.consumer_key,
        &account.consumer_secret,
        &account.token,
        &account.token_secret,
    )?;
    let client = http_client(20)?;
    let response = client
        .get(&url)
        .query(&extra)
        .header("Authorization", auth)
        .header("Accept", "application/json")
        .send()?;
    if !response.status().is_success() {
        return Ok(None);
    }
    #[derive(Deserialize)]
    struct BlPriceData {
        qty_avg_price: Option<String>,
        avg_price: Option<String>,
        min_price: Option<String>,
        max_price: Option<String>,
    }
    #[derive(Deserialize)]
    struct BlPriceEnvelope {
        data: Option<BlPriceData>,
    }
    let body: BlPriceEnvelope = response.json().map_err(|e| {
        ExternalApiError::Business(format!("BrickLink price JSON: {e}"))
    })?;
    let Some(data) = body.data else {
        return Ok(None);
    };
    let avg = data
        .qty_avg_price
        .as_deref()
        .and_then(parse_bl_price)
        .or_else(|| data.avg_price.as_deref().and_then(parse_bl_price));
    let min = data.min_price.as_deref().and_then(parse_bl_price);
    let max = data.max_price.as_deref().and_then(parse_bl_price);
    if avg.is_none() && min.is_none() && max.is_none() {
        return Ok(None);
    }
    Ok(Some(GuideQuote { avg, min, max }))
}

pub fn parse_bl_price(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let value: f64 = trimmed.parse().ok()?;
    if !value.is_finite() || value <= 0.0 {
        return None;
    }
    let grosze = (value * 100.0).round() as i64;
    if grosze <= 0 { None } else { Some(grosze) }
}

pub(crate) fn bricklink_authorization_header(
    method: &str,
    url: &str,
    extra_query: &[(&str, &str)],
    consumer_key: &str,
    consumer_secret: &str,
    token: &str,
    token_secret: &str,
) -> Result<String, ExternalApiError> {
    let parsed = Url::parse(url).map_err(|e| ExternalApiError::Business(e.to_string()))?;
    let mut params: BTreeMap<String, String> = BTreeMap::new();
    for (k, v) in parsed.query_pairs() {
        params.insert(k.into_owned(), v.into_owned());
    }
    for (k, v) in extra_query {
        params.insert((*k).to_string(), (*v).to_string());
    }

    let nonce: String = rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(16)
        .map(char::from)
        .collect();
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
        .to_string();

    params.insert("oauth_consumer_key".into(), consumer_key.to_string());
    params.insert("oauth_nonce".into(), nonce.clone());
    params.insert("oauth_signature_method".into(), "HMAC-SHA1".into());
    params.insert("oauth_timestamp".into(), timestamp.clone());
    params.insert("oauth_token".into(), token.to_string());
    params.insert("oauth_version".into(), "1.0".into());

    let param_string = params
        .iter()
        .map(|(k, v)| format!("{}={}", rfc3986(k), rfc3986(v)))
        .collect::<Vec<_>>()
        .join("&");

    let base_url = {
        let mut u = parsed.clone();
        u.set_query(None);
        u.set_fragment(None);
        u.to_string()
    };
    let base = format!(
        "{}&{}&{}",
        method.to_uppercase(),
        rfc3986(&base_url),
        rfc3986(&param_string)
    );
    let key = format!("{}&{}", rfc3986(consumer_secret), rfc3986(token_secret));
    let mut mac = HmacSha1::new_from_slice(key.as_bytes())
        .map_err(|e| ExternalApiError::Business(e.to_string()))?;
    mac.update(base.as_bytes());
    let signature = B64.encode(mac.finalize().into_bytes());

    Ok(format!(
        "OAuth oauth_consumer_key=\"{}\",oauth_token=\"{}\",oauth_signature_method=\"HMAC-SHA1\",oauth_timestamp=\"{}\",oauth_nonce=\"{}\",oauth_version=\"1.0\",oauth_signature=\"{}\"",
        escape_oauth(consumer_key),
        escape_oauth(token),
        escape_oauth(&timestamp),
        escape_oauth(&nonce),
        escape_oauth(&signature),
    ))
}

fn rfc3986(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn escape_oauth(value: &str) -> String {
    rfc3986(value)
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FxQuote {
    pub from: String,
    pub to: String,
    pub rate: f64,
    pub date: String,
}

#[derive(Debug, Deserialize)]
struct FrankfurterResponse {
    date: Option<String>,
    rates: HashMap<String, f64>,
}

pub fn fetch_fx_quote(from: &str, to: &str) -> Result<FxQuote, ExternalApiError> {
    let from = from.trim().to_uppercase();
    let to = to.trim().to_uppercase();
    if from == to {
        return Ok(FxQuote {
            from: from.clone(),
            to,
            rate: 1.0,
            date: String::new(),
        });
    }
    let url = format!("https://api.frankfurter.app/latest?from={from}&to={to}");
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()?;
    let body = client
        .get(&url)
        .header("Accept", "application/json")
        .send()?
        .error_for_status()?
        .text()?;
    parse_frankfurter(&body, &from, &to)
}

fn parse_frankfurter(body: &str, from: &str, to: &str) -> Result<FxQuote, ExternalApiError> {
    let parsed: FrankfurterResponse = serde_json::from_str(body).map_err(|err| {
        ExternalApiError::Business(format!("Kurs walut: zła odpowiedź ({err})"))
    })?;
    let rate = parsed.rates.get(to).copied().ok_or_else(|| {
        ExternalApiError::Business(format!("Brak kursu {from}→{to}"))
    })?;
    if !(rate.is_finite() && rate > 0.0) {
        return Err(ExternalApiError::Business("Kurs walut niepoprawny".into()));
    }
    Ok(FxQuote {
        from: from.to_string(),
        to: to.to_string(),
        rate,
        date: parsed.date.unwrap_or_default(),
    })
}

pub(crate) fn decode_basic_html(input: &str) -> String {
    let mut current = decode_basic_html_once(input);
    for _ in 0..3 {
        let next = decode_basic_html_once(&current);
        if next == current {
            break;
        }
        current = next;
    }
    current
}

fn decode_basic_html_once(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        if let Some(end) = rest.find(';') {
            let ent = &rest[1..end];
            let decoded = if let Some(num) = ent.strip_prefix('#') {
                let code = if let Some(hex) = num.strip_prefix('x').or_else(|| num.strip_prefix('X')) {
                    u32::from_str_radix(hex, 16).ok()
                } else {
                    num.parse().ok()
                };
                code.and_then(char::from_u32)
            } else {
                match ent {
                    "amp" => Some('&'),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    _ => None,
                }
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &rest[end + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &rest[1..];
    }
    out.push_str(rest);
    out
}

fn truncate(s: &str, max: usize) -> String {
    let trimmed = s.trim().replace('\n', " ");
    if trimmed.chars().count() <= max {
        return trimmed;
    }
    trimmed.chars().take(max).collect::<String>() + "…"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merge_minifig_jobs_collapses_same_sku() {
        let merged = merge_minifig_jobs(&[
            SetMinifigJob {
                sku: "75478".into(),
                quantity: 1,
                wanted: false,
            },
            SetMinifigJob {
                sku: "75478".into(),
                quantity: 2,
                wanted: true,
            },
            SetMinifigJob {
                sku: "75301".into(),
                quantity: 1,
                wanted: false,
            },
        ]);
        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].sku, "75478");
        assert_eq!(merged[0].quantity, 3);
        assert!(merged[0].wanted);
        assert_eq!(merged[1].sku, "75301");
    }

    #[test]
    fn parse_bl_price_rounds_to_grosze() {
        assert_eq!(parse_bl_price("12.34"), Some(1_234));
        assert_eq!(parse_bl_price("12.3450"), Some(1_235));
        assert_eq!(parse_bl_price(" 0 "), None);
        assert_eq!(parse_bl_price("0.00"), None);
        assert_eq!(parse_bl_price(""), None);
        assert_eq!(parse_bl_price("-1"), None);
    }

    #[test]
    fn parse_bricklink_subsets_keeps_minifigs() {
        let figs = parse_bricklink_subset_minifigs(
            r#"{
              "data": [
                {
                  "entries": [
                    {"item": {"no": "sw0001", "name": "Trooper", "type": "MINIFIG"}, "quantity": 2},
                    {"item": {"no": "3001", "name": "Brick", "type": "PART"}, "quantity": 4},
                    {"item": {"no": "sw0002", "name": "Pilot", "type": "MINIFIG"}, "quantity": 1, "is_alternate": true}
                  ]
                }
              ]
            }"#,
        );
        assert_eq!(figs.len(), 1);
        assert_eq!(figs[0].sku, "sw0001");
        assert_eq!(figs[0].name, "Trooper");
        assert_eq!(figs[0].quantity, 2);
        let contents = parse_bricklink_subset_contents(
            r#"{
              "data": [
                {
                  "entries": [
                    {"item": {"no": "sw0001", "name": "Trooper", "type": "MINIFIG"}, "quantity": 2},
                    {"item": {"no": "75478", "name": "Box &#40;Jan 1&#41;", "type": "ORIGINAL_BOX"}, "quantity": 1},
                    {"item": {"no": "654321", "name": "BI", "type": "INSTRUCTION"}, "quantity": 1},
                    {"item": {"no": "3001", "name": "Brick", "type": "PART"}, "quantity": 4}
                  ]
                }
              ]
            }"#,
        );
        assert_eq!(contents.len(), 3);
        assert!(contents.iter().any(|item| item.product_type == "BOX" && item.sku == "75478" && item.name == "Box (Jan 1)"));
        assert!(contents.iter().any(|item| item.product_type == "INSTRUCTION"));
    }

    #[test]
    fn uniquify_box_and_instruction_skus() {
        let mut items = vec![
            SetContentItem {
                sku: "75478-1".into(),
                name: "Box".into(),
                quantity: 1,
                product_type: "BOX".into(),
                rebrickable_sku: None,
            },
            SetContentItem {
                sku: "75478-1".into(),
                name: "Instr".into(),
                quantity: 1,
                product_type: "INSTRUCTION".into(),
                rebrickable_sku: None,
            },
        ];
        uniquify_set_content_skus("75478", &mut items);
        assert_eq!(items[0].sku, "75478-1");
        assert_eq!(items[1].sku, "75478-1-instr");
        let mut collide = vec![
            SetContentItem {
                sku: "75478-1".into(),
                name: "Box".into(),
                quantity: 1,
                product_type: "BOX".into(),
                rebrickable_sku: None,
            },
            SetContentItem {
                sku: "75478-1".into(),
                name: "Instr".into(),
                quantity: 1,
                product_type: "INSTRUCTION".into(),
                rebrickable_sku: None,
            },
        ];
        uniquify_set_content_skus("75478-1", &mut collide);
        assert_eq!(collide[0].sku, "75478-1-box");
        assert_eq!(collide[1].sku, "75478-1-instr");
    }

    #[test]
    fn parse_brickowl_boids_from_array_and_object() {
        assert_eq!(
            parse_brickowl_boids(r#"[{"boid":"572308"}]"#),
            vec!["572308".to_string()]
        );
        assert_eq!(
            parse_brickowl_boids(r#"{"boids":["572308"]}"#),
            vec!["572308".to_string()]
        );
    }

    #[test]
    fn parse_brickowl_gbp_prefers_six_month_average() {
        let body = r#"{
            "6months_average_new": "6.27",
            "current_average_new": "4.88",
            "6months_average_used": "0.16"
        }"#;
        assert_eq!(parse_brickowl_gbp(body, false), Some(627));
        assert_eq!(parse_brickowl_gbp(body, true), Some(16));
    }

    #[test]
    fn parse_brickowl_quote_reads_six_month_min_avg_max() {
        let body = r#"{
            "6months_average_new": "6.27",
            "6months_min_new": "4.10",
            "6months_max_new": "9.50",
            "6months_average_used": "0.16",
            "6months_min_used": "0.10",
            "6months_max_used": "0.40"
        }"#;
        let new = parse_brickowl_quote(body, false).expect("new");
        assert_eq!(new.min, Some(410));
        assert_eq!(new.avg, Some(627));
        assert_eq!(new.max, Some(950));
        let used = parse_brickowl_quote(body, true).expect("used");
        assert_eq!(used.min, Some(10));
        assert_eq!(used.avg, Some(16));
        assert_eq!(used.max, Some(40));
    }

    #[test]
    fn parse_brickowl_inventory_keeps_minifigs() {
        let figs = parse_brickowl_inventory_minifigs(
            r#"[
              {"boid":"572308","type":"Minifigure","name":"Trooper","qty":2,"ids":{"bl_item_no":["sw0001"]}},
              {"boid":"1","type":"Part","name":"Brick","qty":4,"ids":{"bl_item_no":["3001"]}}
            ]"#,
        );
        assert_eq!(figs.len(), 1);
        assert_eq!(figs[0].sku, "sw0001");
        assert_eq!(figs[0].name, "Trooper");
        assert_eq!(figs[0].quantity, 2);
    }

    #[test]
    fn parse_frankfurter_reads_rate() {
        let quote = parse_frankfurter(
            r#"{"amount":1.0,"base":"PLN","date":"2026-12-09","rates":{"EUR":0.25}}"#,
            "PLN",
            "EUR",
        )
        .unwrap();
        assert_eq!(quote.rate, 0.25);
        assert_eq!(quote.date, "2026-12-09");
    }

    #[test]
    fn same_currency_quote_is_one() {
        let quote = fetch_fx_quote("eur", "EUR").unwrap();
        assert_eq!(quote.rate, 1.0);
    }

    #[test]
    fn parse_brickowl_catalog_reads_name_and_image() {
        let body = r#"{
          "name": "X-Wing Starfighter",
          "type": "Set",
          "first_available": "2018",
          "cat_name_path": "Sets / Star Wars",
          "images": [{"medium": "https://img.example/x.jpg"}]
        }"#;
        let found = parse_brickowl_catalog(body, "75301", "SET").expect("catalog");
        assert_eq!(found.name, "X-Wing Starfighter");
        assert_eq!(found.product_type, "SET");
        assert_eq!(found.release_year, Some(2018));
        assert_eq!(found.series.as_deref(), Some("Sets / Star Wars"));
        assert_eq!(found.source, "brickowl");
        assert_eq!(found.image_url.as_deref(), Some("https://img.example/x.jpg"));
    }

    #[test]
    fn parse_brickset_pieces_reads_plain_and_linked_counts() {
        assert_eq!(
            parse_brickset_pieces("<dt>Pieces</dt>\n            <dd>676</dd>"),
            Some(676)
        );
        assert_eq!(
            parse_brickset_pieces(
                "<dt>Pieces</dt>\n            <dd><a class='plain' href='/inventories/75301-1'>474</a></dd>"
            ),
            Some(474)
        );
        assert_eq!(parse_brickset_pieces("<dt>Pieces</dt><dd></dd>"), None);
        assert_eq!(usable_piece_count(Some(0)), None);
        assert_eq!(brickset_set_num("75478"), "75478-1");
        assert_eq!(bricklink_item_type("BOX"), "ORIGINAL_BOX");
        assert_eq!(bricklink_item_type("INSTRUCTION"), "INSTRUCTION");
        assert_eq!(decode_basic_html("&amp;#40;not specified&amp;#41;"), "(not specified)");
    }
}
