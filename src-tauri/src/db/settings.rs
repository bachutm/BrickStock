use super::DbError;
use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand::rngs::OsRng;
use rand::Rng;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const RESET_PASSWORD_KEY: &str = "reset_password";
const RESET_PASSWORD_PLAIN_KEY: &str = "reset_password_plain";
const RESET_RECOVERY_KEY: &str = "reset_recovery";
const RESET_HINT_QUESTION_KEY: &str = "reset_hint_question";
const RESET_HINT_ANSWER_KEY: &str = "reset_hint_answer";
const ACCOUNT_BRICKLINK: &str = "account.bricklink";
const ACCOUNT_REBRICKABLE: &str = "account.rebrickable";
const ACCOUNT_BRICKOWL: &str = "account.brickowl";
const ACCOUNT_KLOCKORADAR: &str = "account.klockoradar";
const CURRENCY_KEY: &str = "currency";
const DISPLAY_CURRENCY_KEY: &str = "display_currency";
const FX_ENABLED_KEY: &str = "fx_enabled";
const FX_INTERVAL_KEY: &str = "fx_interval_min";
const SELLER_KEY: &str = "seller_profile";
const BACKUP_KEEP_KEY: &str = "backup_keep";
const SALES_CHANNELS_KEY: &str = "sales.channels";
const PLATFORM_FEES_KEY: &str = "sales.platform_fees";
pub const BACKUP_KEEP_DEFAULT: i64 = 5;
pub const IMPORT_HASHES_KEY: &str = "import.file_hashes";
pub const CATALOG_IMAGES_DIR_KEY: &str = "catalog_images_dir";
pub const ACCOUNTING_DOCS_DIR_KEY: &str = "accounting_docs_dir";
const CURRENCIES: &[&str] = &["PLN", "EUR", "USD", "GBP", "CZK"];
const FX_INTERVALS: &[i64] = &[15, 60, 360, 1440];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrickLinkAccount {
    pub consumer_key: String,
    pub consumer_secret: String,
    pub token: String,
    pub token_secret: String,
    pub username: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebrickableAccount {
    pub api_key: String,
    pub username: String,
    /// Hasło tylko do POST /users/_token/ → user_token (kolekcja użytkownika).
    pub password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrickOwlAccount {
    pub api_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KlockoradarAccount {
    /// E-mail konta na klockoradar.pl (brak publicznego API logowania).
    pub email: String,
    #[serde(default)]
    pub public_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectedAccountsStatus {
    pub bricklink: AccountStatus,
    pub rebrickable: AccountStatus,
    pub brickowl: AccountStatus,
    pub klockoradar: AccountStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    pub connected: bool,
    pub username: Option<String>,
    pub public_url: Option<String>,
}

pub fn has_reset_password(conn: &Connection) -> Result<bool, DbError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM app_settings WHERE key = ?1",
        [RESET_PASSWORD_KEY],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

pub fn set_reset_password(
    conn: &Connection,
    password: &str,
    current: Option<&str>,
) -> Result<(), DbError> {
    if has_reset_password(conn)? {
        let current = current.unwrap_or("").trim();
        if current.is_empty() {
            return Err(DbError::Business(
                "Podaj obecne hasło resetu".into(),
            ));
        }
        if !verify_reset_password(conn, current)? {
            return Err(DbError::Business(
                "Obecne hasło resetu jest nieprawidłowe".into(),
            ));
        }
    }
    let password = password.trim();
    if password.len() < 8 {
        return Err(DbError::Business(
            "Hasło resetu musi mieć co najmniej 8 znaków".into(),
        ));
    }
    let stored = hash_password(password)?;
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![RESET_PASSWORD_KEY, stored],
    )?;
    delete_setting(conn, RESET_PASSWORD_PLAIN_KEY)?;
    Ok(())
}

pub fn save_reset_hint(conn: &Connection, question: &str, answer: &str) -> Result<(), DbError> {
    let question = question.trim();
    let answer = answer.trim();
    if question.chars().count() < 3 || answer.chars().count() < 3 {
        return Err(DbError::Business(
            "Pytanie i odpowiedź: min. 3 znaki".into(),
        ));
    }
    set_setting(conn, RESET_HINT_QUESTION_KEY, question)?;
    let stored = hash_password(answer)?;
    set_setting(conn, RESET_HINT_ANSWER_KEY, &stored)?;
    Ok(())
}

pub fn get_reset_hint_question(conn: &Connection) -> Result<Option<String>, DbError> {
    get_setting(conn, RESET_HINT_QUESTION_KEY)
}

pub fn hint_answer_matches(conn: &Connection, answer: &str) -> Result<bool, DbError> {
    let Some(stored) = get_setting(conn, RESET_HINT_ANSWER_KEY)? else {
        return Ok(false);
    };
    Ok(verify_stored_password(&stored, answer.trim()))
}

/// Nowe hasło po dobrej odpowiedzi. Starego nie da się odczytać z hasha.
pub fn recover_reset_password(
    conn: &Connection,
    answer: &str,
    new_password: &str,
) -> Result<(), DbError> {
    let stored = get_setting(conn, RESET_HINT_ANSWER_KEY)?.ok_or_else(|| {
        DbError::Business("Brak pytania pomocniczego".into())
    })?;
    if !verify_stored_password(&stored, answer.trim()) {
        return Err(DbError::Business(
            "Odpowiedź na pytanie pomocnicze jest nieprawidłowa".into(),
        ));
    }
    let password = new_password.trim();
    if password.len() < 8 {
        return Err(DbError::Business(
            "Hasło resetu musi mieć co najmniej 8 znaków".into(),
        ));
    }
    let hashed = hash_password(password)?;
    set_setting(conn, RESET_PASSWORD_KEY, &hashed)?;
    delete_setting(conn, RESET_PASSWORD_PLAIN_KEY)?;
    Ok(())
}

pub fn verify_reset_password(conn: &Connection, password: &str) -> Result<bool, DbError> {
    let stored: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = ?1",
            [RESET_PASSWORD_KEY],
            |row| row.get(0),
        )
        .optional()?;
    let Some(stored) = stored else {
        return Ok(false);
    };
    let trimmed = password.trim();
    if verify_stored_password(&stored, trimmed) {
        return Ok(true);
    }
    let recovery: Option<String> = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = ?1",
            [RESET_RECOVERY_KEY],
            |row| row.get(0),
        )
        .optional()?;
    Ok(recovery
        .as_deref()
        .is_some_and(|hash| verify_stored_password(hash, trimmed)))
}

/// Nowy kod odzyskiwania — plaintext tylko w wyniku, w bazie hash.
pub fn issue_reset_recovery_code(conn: &Connection, current: &str) -> Result<String, DbError> {
    if !has_reset_password(conn)? {
        return Err(DbError::Business("Najpierw ustaw hasło resetu".into()));
    }
    if !verify_reset_password(conn, current)? {
        return Err(DbError::Business(
            "Obecne hasło resetu jest nieprawidłowe".into(),
        ));
    }
    let code = generate_recovery_code();
    let stored = hash_password(&code)?;
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![RESET_RECOVERY_KEY, stored],
    )?;
    Ok(code)
}

fn generate_recovery_code() -> String {
    const ALPH: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = OsRng;
    let groups: Vec<String> = (0..3)
        .map(|_| {
            (0..4)
                .map(|_| ALPH[rng.gen_range(0..ALPH.len())] as char)
                .collect()
        })
        .collect();
    format!("LW-{}", groups.join("-"))
}

/// Czyści dane biznesowe, klucze API i hasło resetu; zostawia migracje.
pub fn wipe_business_data(conn: &Connection) -> Result<(), DbError> {
    conn.pragma_update(None, "foreign_keys", false)?;
    let result = (|| {
        let tx = conn.unchecked_transaction()?;
        crate::db::accounting::wipe_accounting(&tx)?;
        tx.execute_batch(
            "
            DELETE FROM stocktake_counts;
            DELETE FROM stocktake_lines;
            DELETE FROM stocktakes;
            DELETE FROM sale_items;
            DELETE FROM sales;
            DELETE FROM purchase_items;
            DELETE FROM purchases;
            DELETE FROM stock_movements;
            DELETE FROM price_history;
            DELETE FROM inventory_photos;
            DELETE FROM inventory_items;
            DELETE FROM products;
            DELETE FROM locations;
            DELETE FROM customers;
            DELETE FROM issue_counters;
            DELETE FROM reverse_counters;
            DELETE FROM activity_limits;
            DELETE FROM custom_product_types;
            DELETE FROM price_corrections;
            DELETE FROM doc_counters;
            DELETE FROM activity_other_income;
            DELETE FROM accounting_purchase_dismissed;
            DELETE FROM tax_year_params;
            DELETE FROM app_settings;
            UPDATE settings SET value = 'PLN' WHERE key = 'currency';
            ",
        )?;
        let _ = tx.execute("DELETE FROM sqlite_sequence", []);
        crate::db::accounting::seed_default_limit_if_empty(&tx)?;
        tx.execute(
            "INSERT INTO tax_year_params (year, pit_threshold_grosze, vat_limit_grosze, notes)
             VALUES (2026, 12000000, 20000000, 'Próg PIT 12/32 120000 PLN; limit VAT 200000 PLN')",
            [],
        )?;
        set_setting(&tx, "vat_status", "exempt")?;
        tx.commit()?;
        Ok(())
    })();
    let _ = conn.pragma_update(None, "foreign_keys", true);
    result
}

pub(crate) fn hash_password(password: &str) -> Result<String, DbError> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|err| DbError::Business(format!("hash hasła: {err}")))
}

pub(crate) fn verify_stored_password(stored: &str, password: &str) -> bool {
    if stored.starts_with("$argon2") {
        let Ok(parsed) = PasswordHash::new(stored) else {
            return false;
        };
        return Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok();
    }
    let Some((salt, expected)) = stored.split_once(':') else {
        return false;
    };
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b"|");
    hasher.update(password.as_bytes());
    hex::encode(hasher.finalize()) == expected
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SellerProfile {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub street: String,
    #[serde(default)]
    pub postal_code: String,
    #[serde(default)]
    pub city: String,
    #[serde(default)]
    pub country: String,
    #[serde(default)]
    pub nip: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub email: String,
}

pub fn get_seller_profile(conn: &Connection) -> Result<SellerProfile, DbError> {
    let Some(raw) = get_setting(conn, SELLER_KEY)? else {
        return Ok(SellerProfile::default());
    };
    Ok(serde_json::from_str(&raw).unwrap_or_default())
}

fn compose_seller_address(profile: &SellerProfile) -> String {
    let street = profile.street.trim();
    let city_line = [profile.postal_code.trim(), profile.city.trim()]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let country = profile.country.trim();
    let structured = [street, city_line.as_str(), country]
        .into_iter()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(", ");
    if structured.is_empty() {
        profile.address.trim().to_string()
    } else {
        structured
    }
}

pub fn set_seller_profile(conn: &Connection, profile: &SellerProfile) -> Result<SellerProfile, DbError> {
    let mut clean = SellerProfile {
        name: profile.name.trim().to_string(),
        street: profile.street.trim().to_string(),
        postal_code: profile.postal_code.trim().to_string(),
        city: profile.city.trim().to_string(),
        country: profile.country.trim().to_string(),
        nip: profile.nip.trim().to_string(),
        phone: profile.phone.trim().to_string(),
        email: profile.email.trim().to_string(),
        address: profile.address.trim().to_string(),
    };
    clean.address = compose_seller_address(&clean);
    set_setting(conn, SELLER_KEY, &serde_json::to_string(&clean).unwrap_or_else(|_| "{}".into()))?;
    Ok(clean)
}

pub fn get_currency(conn: &Connection) -> Result<String, DbError> {
    Ok(normalize_currency(get_setting(conn, CURRENCY_KEY)?.as_deref()))
}

pub fn set_currency(conn: &Connection, value: &str) -> Result<String, DbError> {
    let code = normalize_currency(Some(value));
    set_setting(conn, CURRENCY_KEY, &code)?;
    Ok(code)
}

pub fn get_display_currency(conn: &Connection) -> Result<String, DbError> {
    let raw = get_setting(conn, DISPLAY_CURRENCY_KEY)?;
    if raw.is_some() {
        Ok(normalize_currency(raw.as_deref()))
    } else {
        get_currency(conn)
    }
}

pub fn set_display_currency(conn: &Connection, value: &str) -> Result<String, DbError> {
    let code = normalize_currency(Some(value));
    set_setting(conn, DISPLAY_CURRENCY_KEY, &code)?;
    Ok(code)
}

pub fn get_fx_enabled(conn: &Connection) -> Result<bool, DbError> {
    Ok(matches!(
        get_setting(conn, FX_ENABLED_KEY)?.as_deref(),
        Some("1" | "true" | "yes")
    ))
}

pub fn set_fx_enabled(conn: &Connection, enabled: bool) -> Result<bool, DbError> {
    set_setting(conn, FX_ENABLED_KEY, if enabled { "1" } else { "0" })?;
    Ok(enabled)
}

pub fn get_fx_interval_min(conn: &Connection) -> Result<i64, DbError> {
    Ok(normalize_fx_interval(
        get_setting(conn, FX_INTERVAL_KEY)?.as_deref(),
    ))
}

pub fn set_fx_interval_min(conn: &Connection, minutes: i64) -> Result<i64, DbError> {
    let value = normalize_fx_interval(Some(&minutes.to_string()));
    set_setting(conn, FX_INTERVAL_KEY, &value.to_string())?;
    Ok(value)
}

fn normalize_fx_interval(raw: Option<&str>) -> i64 {
    let parsed = raw.and_then(|value| value.trim().parse::<i64>().ok()).unwrap_or(60);
    if FX_INTERVALS.contains(&parsed) {
        parsed
    } else {
        60
    }
}

fn normalize_currency(raw: Option<&str>) -> String {
    let code = raw.unwrap_or("PLN").trim().to_uppercase();
    if CURRENCIES.iter().any(|item| *item == code) {
        code
    } else {
        "PLN".into()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SalesChannels {
    pub decided: bool,
    pub channels: Vec<String>,
    pub rejected: Vec<String>,
}

fn clean_channel_name(raw: &str) -> Option<String> {
    let name = raw.trim();
    if name.is_empty() || name.len() > 40 {
        return None;
    }
    Some(name.to_string())
}

fn unique_channels(rows: Vec<String>) -> Vec<String> {
    let mut out = Vec::new();
    for row in rows {
        if let Some(name) = clean_channel_name(&row) {
            if !out.iter().any(|item: &String| item.eq_ignore_ascii_case(&name)) {
                out.push(name);
            }
        }
    }
    out
}

pub fn get_sales_channels(conn: &Connection) -> Result<SalesChannels, DbError> {
    let Some(raw) = get_setting(conn, SALES_CHANNELS_KEY)? else {
        return Ok(SalesChannels::default());
    };
    let mut parsed: SalesChannels = serde_json::from_str(&raw).unwrap_or_default();
    parsed.channels = unique_channels(parsed.channels);
    parsed.rejected = unique_channels(parsed.rejected);
    Ok(parsed)
}

pub fn set_sales_channels(conn: &Connection, input: &SalesChannels) -> Result<SalesChannels, DbError> {
    let next = SalesChannels {
        decided: input.decided,
        channels: unique_channels(input.channels.clone()),
        rejected: unique_channels(input.rejected.clone()),
    };
    let raw = serde_json::to_string(&next).map_err(|err| DbError::Business(err.to_string()))?;
    set_setting(conn, SALES_CHANNELS_KEY, &raw)?;
    Ok(next)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PlatformFee {
    pub name: String,
    pub commission_bps: i64,
    pub fixed_fee_grosze: i64,
    pub payment_bps: i64,
    pub shipping_grosze: i64,
    pub packaging_grosze: i64,
    pub other_grosze: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PlatformFees {
    #[serde(default)]
    pub seller_kind: String,
    #[serde(default)]
    pub fees: Vec<PlatformFee>,
    #[serde(default)]
    pub private_fees: Vec<PlatformFee>,
    #[serde(default)]
    pub company_fees: Vec<PlatformFee>,
    #[serde(default)]
    pub fees_version: i64,
}

fn seller_kind_of(raw: &str) -> String {
    if raw.trim().eq_ignore_ascii_case("company") {
        "company".into()
    } else {
        "private".into()
    }
}

fn default_platform_fee(name: &str, kind: &str) -> PlatformFee {
    let company = kind == "company";
    let key = name.trim().to_ascii_lowercase();
    let (commission_bps, fixed_fee_grosze, payment_bps) = match key.as_str() {
        "allegro" => (615, 49, 0),
        "olx" => (650, 0, 0),
        "ebay" if company => (1100, 190, 35),
        "ebay" => (1100, 135, 43),
        "amazon" if company => (1000, 0, 0),
        "amazon" => (1000, 400, 0),
        "bricklink" => (300, 0, 0),
        "brickowl" => (265, 0, 0),
        _ => (0, 0, 0),
    };
    PlatformFee {
        name: name.trim().to_string(),
        commission_bps,
        fixed_fee_grosze,
        payment_bps,
        shipping_grosze: 0,
        packaging_grosze: 0,
        other_grosze: 0,
    }
}

fn clamp_fee(mut fee: PlatformFee) -> Option<PlatformFee> {
    let name = clean_channel_name(&fee.name)?;
    fee.name = name;
    fee.commission_bps = fee.commission_bps.clamp(0, 10_000);
    fee.payment_bps = fee.payment_bps.clamp(0, 10_000);
    fee.fixed_fee_grosze = fee.fixed_fee_grosze.max(0);
    fee.shipping_grosze = fee.shipping_grosze.max(0);
    fee.packaging_grosze = fee.packaging_grosze.max(0);
    fee.other_grosze = fee.other_grosze.max(0);
    Some(fee)
}

fn clamp_fee_list(rows: &[PlatformFee]) -> Vec<PlatformFee> {
    let mut fees = Vec::new();
    for row in rows {
        if let Some(clean) = clamp_fee(row.clone()) {
            if !fees
                .iter()
                .any(|item: &PlatformFee| item.name.eq_ignore_ascii_case(&clean.name))
            {
                fees.push(clean);
            }
        }
    }
    fees
}

fn fee_is_blank(fee: &PlatformFee) -> bool {
    fee.commission_bps == 0
        && fee.fixed_fee_grosze == 0
        && fee.payment_bps == 0
        && fee.shipping_grosze == 0
        && fee.packaging_grosze == 0
        && fee.other_grosze == 0
}

fn upgrade_fee_defaults(fees: &mut [PlatformFee], kind: &str, version: i64) {
    if version >= 2 {
        return;
    }
    for fee in fees {
        if fee.name.eq_ignore_ascii_case("olx") && fee_is_blank(fee) {
            *fee = default_platform_fee(&fee.name, kind);
        }
    }
}

fn merge_fee_list(saved: &[PlatformFee], names: &[String], kind: &str) -> Vec<PlatformFee> {
    let mut fees = Vec::new();
    for name in names {
        if let Some(existing) = saved
            .iter()
            .find(|row| row.name.eq_ignore_ascii_case(name))
        {
            if let Some(clean) = clamp_fee(existing.clone()) {
                fees.push(clean);
            }
        } else {
            fees.push(default_platform_fee(name, kind));
        }
    }
    fees
}

/// Paczkomaty InPost w Allegro Smart. Konto zwykłe ma tylko tę metodę.
/// shortcut: konto firmowe liczy InPost, nie tańsze Allegro Delivery; gdy trzeba, wpisz inną kwotę w wysyłce.
pub fn allegro_smart_inpost_grosze(sale_grosze: i64) -> i64 {
    match sale_grosze.max(0) {
        0..=2_999 => 0,
        3_000..=4_499 => 159,
        4_500..=6_499 => 319,
        6_500..=9_999 => 519,
        10_000..=14_999 => 789,
        _ => 999,
    }
}

pub fn platform_shipping_grosze(fee: &PlatformFee, sale_grosze: i64) -> i64 {
    if fee.shipping_grosze > 0 {
        return fee.shipping_grosze;
    }
    if fee.name.eq_ignore_ascii_case("allegro") {
        return allegro_smart_inpost_grosze(sale_grosze);
    }
    0
}

pub fn fee_amounts(fee: &PlatformFee, sale_grosze: i64) -> (i64, i64) {
    let sale = sale_grosze.max(0);
    let commission = sale
        .saturating_mul(fee.commission_bps)
        .saturating_add(5_000)
        / 10_000
        + fee.fixed_fee_grosze;
    let payment = sale.saturating_mul(fee.payment_bps).saturating_add(5_000) / 10_000;
    (commission, payment)
}

pub fn get_platform_fees(conn: &Connection) -> Result<PlatformFees, DbError> {
    let saved: PlatformFees = match get_setting(conn, PLATFORM_FEES_KEY)? {
        Some(raw) => serde_json::from_str(&raw).unwrap_or_default(),
        None => PlatformFees::default(),
    };
    let channels = get_sales_channels(conn)?;
    let mut names = vec![
        "Allegro".to_string(),
        "OLX".to_string(),
        "ebay".to_string(),
        "Amazon".to_string(),
        "BrickLink".to_string(),
        "BrickOwl".to_string(),
        "prywatnie".to_string(),
        "telefon".to_string(),
    ];
    for name in channels.channels {
        if !names.iter().any(|item| item.eq_ignore_ascii_case(&name)) {
            names.push(name);
        }
    }
    let old_blob = saved.private_fees.is_empty()
        && saved.company_fees.is_empty()
        && !saved.fees.is_empty();
    let kind = if saved.seller_kind.trim().is_empty() {
        if old_blob {
            "company".into()
        } else {
            "private".into()
        }
    } else {
        seller_kind_of(&saved.seller_kind)
    };
    let private_src = if saved.private_fees.is_empty() && old_blob {
        Vec::new()
    } else {
        saved.private_fees
    };
    let company_src = if saved.company_fees.is_empty() && old_blob {
        saved.fees
    } else {
        saved.company_fees
    };
    let mut private_fees = merge_fee_list(&private_src, &names, "private");
    let mut company_fees = merge_fee_list(&company_src, &names, "company");
    upgrade_fee_defaults(&mut private_fees, "private", saved.fees_version);
    upgrade_fee_defaults(&mut company_fees, "company", saved.fees_version);
    let fees = if kind == "company" {
        company_fees.clone()
    } else {
        private_fees.clone()
    };
    Ok(PlatformFees {
        seller_kind: kind,
        fees,
        private_fees,
        company_fees,
        fees_version: saved.fees_version.max(2),
    })
}

pub fn set_platform_fees(conn: &Connection, input: &PlatformFees) -> Result<PlatformFees, DbError> {
    let kind = seller_kind_of(&input.seller_kind);
    let mut private_fees = clamp_fee_list(&input.private_fees);
    let mut company_fees = clamp_fee_list(&input.company_fees);
    if private_fees.is_empty() && kind == "private" {
        private_fees = clamp_fee_list(&input.fees);
    }
    if company_fees.is_empty() && kind == "company" {
        company_fees = clamp_fee_list(&input.fees);
    }
    let raw = serde_json::to_string(&PlatformFees {
        seller_kind: kind,
        fees: Vec::new(),
        private_fees,
        company_fees,
        fees_version: 2,
    })
    .map_err(|err| DbError::Business(err.to_string()))?;
    set_setting(conn, PLATFORM_FEES_KEY, &raw)?;
    get_platform_fees(conn)
}

pub fn find_platform_fee(conn: &Connection, name: &str) -> Result<Option<PlatformFee>, DbError> {
    let fees = get_platform_fees(conn)?;
    Ok(fees
        .fees
        .into_iter()
        .find(|row| row.name.eq_ignore_ascii_case(name.trim())))
}

pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, DbError> {
    let value = conn
        .query_row(
            "SELECT value FROM app_settings WHERE key = ?1",
            [key],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value)
}

pub fn get_backup_keep(conn: &Connection) -> Result<i64, DbError> {
    Ok(match get_setting(conn, BACKUP_KEEP_KEY)?.as_deref() {
        Some(raw) => raw.parse::<i64>().unwrap_or(BACKUP_KEEP_DEFAULT).max(0),
        None => BACKUP_KEEP_DEFAULT,
    })
}

pub fn set_backup_keep(conn: &Connection, keep: i64) -> Result<i64, DbError> {
    let keep = keep.max(0);
    set_setting(conn, BACKUP_KEEP_KEY, &keep.to_string())?;
    Ok(keep)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), DbError> {
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn delete_setting(conn: &Connection, key: &str) -> Result<(), DbError> {
    conn.execute("DELETE FROM app_settings WHERE key = ?1", [key])?;
    Ok(())
}

pub fn connected_accounts_status(conn: &Connection) -> Result<ConnectedAccountsStatus, DbError> {
    Ok(ConnectedAccountsStatus {
        bricklink: account_status::<BrickLinkAccount>(conn, ACCOUNT_BRICKLINK, |a| {
            a.username.clone()
        })?,
        rebrickable: account_status::<RebrickableAccount>(conn, ACCOUNT_REBRICKABLE, |a| {
            a.username.clone()
        })?,
        brickowl: account_status::<BrickOwlAccount>(conn, ACCOUNT_BRICKOWL, |_| {
            String::new()
        })?,
        klockoradar: klockoradar_status(conn)?,
    })
}

fn account_status<T: for<'de> Deserialize<'de>>(
    conn: &Connection,
    key: &str,
    username: impl FnOnce(&T) -> String,
) -> Result<AccountStatus, DbError> {
    let Some(account) = load_account::<T>(conn, key)? else {
        return Ok(disconnected_status());
    };
    let name = username(&account);
    Ok(AccountStatus {
        connected: true,
        username: if name.trim().is_empty() {
            None
        } else {
            Some(name)
        },
        public_url: None,
    })
}

fn disconnected_status() -> AccountStatus {
    AccountStatus {
        connected: false,
        username: None,
        public_url: None,
    }
}

fn klockoradar_status(conn: &Connection) -> Result<AccountStatus, DbError> {
    let Some(account) = load_account::<KlockoradarAccount>(conn, ACCOUNT_KLOCKORADAR)? else {
        return Ok(disconnected_status());
    };
    let email = account.email.trim();
    let url = account.public_url.trim();
    Ok(AccountStatus {
        connected: true,
        username: if email.is_empty() {
            None
        } else {
            Some(email.to_string())
        },
        public_url: if url.is_empty() {
            None
        } else {
            Some(url.to_string())
        },
    })
}

fn normalize_public_url(raw: &str) -> Result<String, DbError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let url = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{trimmed}")
    };
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(DbError::Business("Publiczny link musi być adresem http(s)".into()));
    }
    Ok(url)
}

pub fn save_bricklink_account(conn: &Connection, account: &BrickLinkAccount) -> Result<(), DbError> {
    validate_nonempty(
        &[
            ("Consumer Key", &account.consumer_key),
            ("Consumer Secret", &account.consumer_secret),
            ("Token", &account.token),
            ("Token Secret", &account.token_secret),
        ],
    )?;
    let mut account = account.clone();
    account.username = account.username.trim().to_string();
    set_account_json(conn, ACCOUNT_BRICKLINK, &account)
}

pub fn clear_bricklink_account(conn: &Connection) -> Result<(), DbError> {
    delete_setting(conn, ACCOUNT_BRICKLINK)
}

pub fn get_bricklink_account(conn: &Connection) -> Result<Option<BrickLinkAccount>, DbError> {
    load_account(conn, ACCOUNT_BRICKLINK)
}

pub fn save_rebrickable_account(
    conn: &Connection,
    account: &RebrickableAccount,
) -> Result<(), DbError> {
    validate_nonempty(&[
        ("API Key", &account.api_key),
        ("Username / e-mail", &account.username),
        ("Hasło", &account.password),
    ])?;
    set_account_json(conn, ACCOUNT_REBRICKABLE, account)
}

pub fn clear_rebrickable_account(conn: &Connection) -> Result<(), DbError> {
    delete_setting(conn, ACCOUNT_REBRICKABLE)
}

pub fn get_rebrickable_account(conn: &Connection) -> Result<Option<RebrickableAccount>, DbError> {
    load_account(conn, ACCOUNT_REBRICKABLE)
}

pub fn save_brickowl_account(conn: &Connection, account: &BrickOwlAccount) -> Result<(), DbError> {
    validate_nonempty(&[("API Key", &account.api_key)])?;
    set_account_json(conn, ACCOUNT_BRICKOWL, account)
}

pub fn clear_brickowl_account(conn: &Connection) -> Result<(), DbError> {
    delete_setting(conn, ACCOUNT_BRICKOWL)
}

pub fn get_brickowl_account(conn: &Connection) -> Result<Option<BrickOwlAccount>, DbError> {
    load_account(conn, ACCOUNT_BRICKOWL)
}

pub fn save_klockoradar_account(
    conn: &Connection,
    account: &KlockoradarAccount,
) -> Result<(), DbError> {
    validate_nonempty(&[("E-mail", &account.email)])?;
    let mut stored = account.clone();
    stored.public_url = normalize_public_url(&account.public_url)?;
    set_account_json(conn, ACCOUNT_KLOCKORADAR, &stored)
}

pub fn clear_klockoradar_account(conn: &Connection) -> Result<(), DbError> {
    delete_setting(conn, ACCOUNT_KLOCKORADAR)
}

fn set_account_json<T: Serialize>(
    conn: &Connection,
    key: &str,
    value: &T,
) -> Result<(), DbError> {
    let json = serde_json::to_string(value).map_err(|e| DbError::Business(e.to_string()))?;
    set_setting(conn, key, &super::secret::seal(&json)?)
}

fn load_account<T: for<'de> Deserialize<'de>>(
    conn: &Connection,
    key: &str,
) -> Result<Option<T>, DbError> {
    let Some(raw) = get_setting(conn, key)? else {
        return Ok(None);
    };
    let json = super::secret::open_blob(&raw)?;
    if !raw.trim().starts_with("lw1.") {
        let _ = set_setting(conn, key, &super::secret::seal(&json)?);
    }
    let account = serde_json::from_str(&json).map_err(|e| DbError::Business(e.to_string()))?;
    Ok(Some(account))
}

fn validate_nonempty(fields: &[(&str, &str)]) -> Result<(), DbError> {
    for (label, value) in fields {
        if value.trim().is_empty() {
            return Err(DbError::Business(format!("{label} jest wymagane")));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn password_set_verify_and_wipe_clears_password() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            assert!(!has_reset_password(conn)?);
            set_reset_password(conn, "sekret12", None)?;
            assert!(get_setting(conn, RESET_PASSWORD_PLAIN_KEY)?.is_none());
            assert!(matches!(
                set_reset_password(conn, "innehaslo", None),
                Err(DbError::Business(_))
            ));
            assert!(matches!(
                set_reset_password(conn, "innehaslo", Some("zle")),
                Err(DbError::Business(_))
            ));
            set_reset_password(conn, "innehaslo", Some("sekret12"))?;
            assert!(verify_reset_password(conn, "innehaslo")?);
            assert!(!verify_reset_password(conn, "sekret12")?);
            set_reset_password(conn, "sekret12", Some("innehaslo"))?;
            assert!(has_reset_password(conn)?);
            assert!(verify_reset_password(conn, "sekret12")?);
            assert!(!verify_reset_password(conn, "zle")?);
            let code = issue_reset_recovery_code(conn, "sekret12")?;
            assert!(code.starts_with("LW-"));
            assert!(verify_reset_password(conn, &code)?);
            let code2 = issue_reset_recovery_code(conn, &code)?;
            assert_ne!(code, code2);
            assert!(!verify_reset_password(conn, &code)?);
            assert!(verify_reset_password(conn, &code2)?);
            assert!(verify_reset_password(conn, "sekret12")?);

            conn.execute(
                "INSERT INTO locations (name) VALUES ('Dom')",
                [],
            )?;
            conn.execute(
                "INSERT INTO products (sku, name, product_type) VALUES ('75301', 'X', 'SET')",
                [],
            )?;
            let product_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (?1, '75301.001', 0)",
                [product_id],
            )?;
            let item_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO inventory_photos (inventory_item_id, file_name, mime_type, bytes)
                 VALUES (?1, 'a.jpg', 'image/jpeg', x'FF')",
                [item_id],
            )?;
            save_rebrickable_account(
                conn,
                &RebrickableAccount {
                    api_key: "key".into(),
                    username: "user".into(),
                    password: "secret".into(),
                },
            )?;
            set_seller_profile(
                conn,
                &SellerProfile {
                    name: "Jan".into(),
                    ..Default::default()
                },
            )?;
            crate::db::customers::insert_customer(
                conn,
                &crate::validation::CustomerDraft {
                    name: "Klient".into(),
                    ..Default::default()
                },
            )?;
            conn.execute(
                "INSERT INTO purchases (purchase_date, vendor) VALUES ('2024-07-10', 'Test')",
                [],
            )?;
            conn.execute(
                "INSERT INTO issue_counters (year, last_n) VALUES (2026, 3)",
                [],
            )?;
            conn.execute("INSERT INTO custom_product_types (name) VALUES ('MOC')", [])?;
            conn.execute(
                "INSERT INTO price_corrections (doc_number, lines_json) VALUES ('KC/1', '[]')",
                [],
            )?;
            conn.execute(
                "INSERT INTO doc_counters (kind, year, last_n) VALUES ('KC', 2026, 4)",
                [],
            )?;
            conn.execute(
                "INSERT INTO activity_other_income (income_date, amount_grosze, description)
                 VALUES ('2026-01-01', 1000, 'x')",
                [],
            )?;
            conn.execute(
                "INSERT INTO accounting_purchase_dismissed (purchase_id) VALUES (1)",
                [],
            )?;
            set_currency(conn, "EUR")?;
            set_setting(conn, "origin_pl", "1")?;
            set_setting(conn, ACCOUNTING_DOCS_DIR_KEY, "/tmp/docs")?;
            save_reset_hint(conn, "Ulubiony zestaw?", "75301")?;
            assert_eq!(
                get_reset_hint_question(conn)?.as_deref(),
                Some("Ulubiony zestaw?")
            );
            assert!(matches!(
                recover_reset_password(conn, "zla", "nowehaslo"),
                Err(DbError::Business(_))
            ));
            recover_reset_password(conn, "75301", "nowehaslo")?;
            assert!(verify_reset_password(conn, "nowehaslo")?);
            assert!(hint_answer_matches(conn, "75301")?);
            assert!(!hint_answer_matches(conn, "zla")?);
            wipe_business_data(conn)?;
            assert!(!connected_accounts_status(conn)?.rebrickable.connected);
            assert_eq!(get_seller_profile(conn)?.name, "");
            let customers: i64 =
                conn.query_row("SELECT COUNT(*) FROM customers", [], |row| row.get(0))?;
            assert_eq!(customers, 0);
            let locations: i64 =
                conn.query_row("SELECT COUNT(*) FROM locations", [], |row| row.get(0))?;
            assert_eq!(locations, 0);
            let photos: i64 =
                conn.query_row("SELECT COUNT(*) FROM inventory_photos", [], |row| row.get(0))?;
            assert_eq!(photos, 0);
            let purchases: i64 =
                conn.query_row("SELECT COUNT(*) FROM purchases", [], |row| row.get(0))?;
            assert_eq!(purchases, 0);
            let issue_n: i64 =
                conn.query_row("SELECT COUNT(*) FROM issue_counters", [], |row| row.get(0))?;
            assert_eq!(issue_n, 0);
            let limits: i64 =
                conn.query_row("SELECT COUNT(*) FROM activity_limits", [], |row| row.get(0))?;
            assert_eq!(limits, 1);
            assert!(get_reset_hint_question(conn)?.is_none());
            assert!(!has_reset_password(conn)?);
            assert!(!verify_reset_password(conn, "nowehaslo")?);
            assert!(get_setting(conn, RESET_PASSWORD_PLAIN_KEY)?.is_none());
            let leftover_types: i64 =
                conn.query_row("SELECT COUNT(*) FROM custom_product_types", [], |row| row.get(0))?;
            assert_eq!(leftover_types, 0);
            let leftover_kc: i64 =
                conn.query_row("SELECT COUNT(*) FROM price_corrections", [], |row| row.get(0))?;
            assert_eq!(leftover_kc, 0);
            let leftover_docs: i64 =
                conn.query_row("SELECT COUNT(*) FROM doc_counters", [], |row| row.get(0))?;
            assert_eq!(leftover_docs, 0);
            let leftover_income: i64 =
                conn.query_row("SELECT COUNT(*) FROM activity_other_income", [], |row| row.get(0))?;
            assert_eq!(leftover_income, 0);
            let leftover_dismissed: i64 = conn.query_row(
                "SELECT COUNT(*) FROM accounting_purchase_dismissed",
                [],
                |row| row.get(0),
            )?;
            assert_eq!(leftover_dismissed, 0);
            let tax_years: i64 =
                conn.query_row("SELECT COUNT(*) FROM tax_year_params", [], |row| row.get(0))?;
            assert_eq!(tax_years, 1);
            assert_eq!(get_currency(conn)?, "PLN");
            assert!(get_setting(conn, "origin_pl")?.is_none());
            assert!(get_setting(conn, ACCOUNTING_DOCS_DIR_KEY)?.is_none());
            assert_eq!(get_setting(conn, "vat_status")?.as_deref(), Some("exempt"));
            save_rebrickable_account(
                conn,
                &RebrickableAccount {
                    api_key: "key".into(),
                    username: "user".into(),
                    password: "secret".into(),
                },
            )?;
            let stored = get_setting(conn, ACCOUNT_REBRICKABLE)?.expect("blob");
            assert!(!stored.contains("secret"));
            assert!(stored.starts_with("lw1."));
            let status = connected_accounts_status(conn)?;
            assert!(status.rebrickable.connected);
            assert_eq!(status.rebrickable.username.as_deref(), Some("user"));
            clear_rebrickable_account(conn)?;
            assert!(!connected_accounts_status(conn)?.rebrickable.connected);

            assert_eq!(get_currency(conn)?, "PLN");
            assert_eq!(set_currency(conn, "eur")?, "EUR");
            assert_eq!(get_currency(conn)?, "EUR");
            assert_eq!(set_currency(conn, "xxx")?, "PLN");
            assert!(!get_fx_enabled(conn)?);
            assert_eq!(get_display_currency(conn)?, "PLN");
            set_fx_enabled(conn, true)?;
            set_display_currency(conn, "usd")?;
            assert!(get_fx_enabled(conn)?);
            assert_eq!(get_display_currency(conn)?, "USD");
            assert_eq!(get_fx_interval_min(conn)?, 60);
            assert_eq!(set_fx_interval_min(conn, 15)?, 15);
            assert_eq!(get_fx_interval_min(conn)?, 15);
            assert_eq!(set_fx_interval_min(conn, 7)?, 60);

            save_klockoradar_account(
                conn,
                &KlockoradarAccount {
                    email: "a@b.pl".into(),
                    public_url: "klockoradar.pl/u/x".into(),
                },
            )?;
            let kr = connected_accounts_status(conn)?.klockoradar;
            assert!(kr.connected);
            assert_eq!(kr.username.as_deref(), Some("a@b.pl"));
            assert_eq!(
                kr.public_url.as_deref(),
                Some("https://klockoradar.pl/u/x")
            );
            set_setting(conn, ACCOUNT_KLOCKORADAR, r#"{"email":"old@x.pl"}"#)?;
            let kr_old = connected_accounts_status(conn)?.klockoradar;
            assert_eq!(kr_old.username.as_deref(), Some("old@x.pl"));
            assert!(kr_old.public_url.is_none());
            let empty = get_sales_channels(conn)?;
            assert!(!empty.decided);
            assert!(empty.channels.is_empty());
            let saved = set_sales_channels(
                conn,
                &SalesChannels {
                    decided: true,
                    channels: vec![" Allegro ".into(), "allegro".into(), "OLX".into()],
                    rejected: vec!["ebay".into()],
                },
            )?;
            assert_eq!(saved.channels, vec!["Allegro".to_string(), "OLX".to_string()]);
            assert_eq!(get_sales_channels(conn)?.rejected, vec!["ebay".to_string()]);
            let fees = get_platform_fees(conn)?;
            let allegro = fees
                .fees
                .iter()
                .find(|row| row.name == "Allegro")
                .expect("Allegro");
            assert_eq!(fees.seller_kind, "private");
            assert_eq!(allegro.commission_bps, 615);
            let olx_private = fees
                .private_fees
                .iter()
                .find(|row| row.name == "OLX")
                .expect("OLX private");
            assert_eq!(olx_private.commission_bps, 650);
            set_setting(
                conn,
                PLATFORM_FEES_KEY,
                r#"{"sellerKind":"private","privateFees":[{"name":"OLX","commissionBps":0,"fixedFeeGrosze":0,"paymentBps":0,"shippingGrosze":0,"packagingGrosze":0,"otherGrosze":0}],"companyFees":[{"name":"OLX","commissionBps":650,"fixedFeeGrosze":0,"paymentBps":0,"shippingGrosze":0,"packagingGrosze":0,"otherGrosze":0}]}"#,
            )?;
            let upgraded = get_platform_fees(conn)?;
            let olx_upgraded = upgraded
                .private_fees
                .iter()
                .find(|row| row.name == "OLX")
                .expect("OLX upgraded");
            assert_eq!(olx_upgraded.commission_bps, 650);
            let olx_company = fees
                .company_fees
                .iter()
                .find(|row| row.name == "OLX")
                .expect("OLX company");
            assert_eq!(olx_company.commission_bps, 650);
            let ebay_private = fees
                .private_fees
                .iter()
                .find(|row| row.name == "ebay")
                .expect("ebay private");
            assert_eq!(ebay_private.fixed_fee_grosze, 135);
            assert_eq!(ebay_private.payment_bps, 43);
            let ebay_company = fees
                .company_fees
                .iter()
                .find(|row| row.name == "ebay")
                .expect("ebay company");
            assert_eq!(ebay_company.fixed_fee_grosze, 190);
            assert_eq!(ebay_company.payment_bps, 35);
            let (commission, payment) = fee_amounts(allegro, 10_000);
            assert_eq!(commission, 615 + 49);
            assert_eq!(payment, 0);
            assert_eq!(allegro_smart_inpost_grosze(2_999), 0);
            assert_eq!(allegro_smart_inpost_grosze(3_000), 159);
            assert_eq!(allegro_smart_inpost_grosze(10_000), 789);
            assert_eq!(allegro_smart_inpost_grosze(15_000), 999);
            assert_eq!(platform_shipping_grosze(allegro, 10_000), 789);
            let saved_fees = set_platform_fees(
                conn,
                &PlatformFees {
                    seller_kind: "private".into(),
                    fees: vec![PlatformFee {
                        name: "Allegro".into(),
                        commission_bps: 500,
                        fixed_fee_grosze: 0,
                        payment_bps: 100,
                        shipping_grosze: 200,
                        packaging_grosze: 0,
                        other_grosze: 0,
                    }],
                    ..PlatformFees::default()
                },
            )?;
            let allegro = saved_fees
                .fees
                .iter()
                .find(|row| row.name == "Allegro")
                .expect("Allegro");
            assert_eq!(allegro.commission_bps, 500);
            assert_eq!(allegro.shipping_grosze, 200);
            let company = set_platform_fees(
                conn,
                &PlatformFees {
                    seller_kind: "company".into(),
                    private_fees: saved_fees.private_fees,
                    company_fees: saved_fees.company_fees,
                    ..PlatformFees::default()
                },
            )?;
            assert_eq!(company.seller_kind, "company");
            let olx = company
                .fees
                .iter()
                .find(|row| row.name == "OLX")
                .expect("OLX");
            assert_eq!(olx.commission_bps, 650);
            Ok(())
        })
        .unwrap();
    }
}
