//! Dzienne limity zapytań do BrickLink / BrickOwl / Rebrickable.

use super::settings::{get_setting, set_setting};
use super::DbError;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

pub const API_QUOTA_KEY: &str = "api.request_quota";
pub const API_QUOTA_CAP_KEY: &str = "api.quota_cap_pct";
pub const API_QUOTA_QUEUE_KEY: &str = "api.quota_queue";

/// Soft limit / dobę (UTC). Po wyczerpaniu blokada do północy UTC.
pub const LIMIT_BRICKLINK: i64 = 4_000;
pub const LIMIT_BRICKOWL: i64 = 1_000;
pub const LIMIT_REBRICKABLE: i64 = 1_000;
const WARN_PCT: i64 = 85;
const CAP_PCT_DEFAULT: i64 = 100;
const CAP_PCT_MIN: i64 = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApiProvider {
    BrickLink,
    BrickOwl,
    Rebrickable,
}

impl ApiProvider {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::BrickLink => "bricklink",
            Self::BrickOwl => "brickowl",
            Self::Rebrickable => "rebrickable",
        }
    }

    pub fn limit(self) -> i64 {
        match self {
            Self::BrickLink => LIMIT_BRICKLINK,
            Self::BrickOwl => LIMIT_BRICKOWL,
            Self::Rebrickable => LIMIT_REBRICKABLE,
        }
    }

}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct QuotaStore {
    #[serde(default)]
    bricklink: DayBucket,
    #[serde(default)]
    brickowl: DayBucket,
    #[serde(default)]
    rebrickable: DayBucket,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct DayBucket {
    day: String,
    count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaStatus {
    pub provider: String,
    pub count: i64,
    pub limit: i64,
    pub remaining: i64,
    pub warn: bool,
    pub blocked: bool,
    pub resets_at_unix: i64,
    pub resets_in_secs: i64,
    pub cap_pct: i64,
    pub cap: i64,
    pub over_cap: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct QuotaQueue {
    #[serde(default)]
    pub queued_day: String,
    #[serde(default)]
    pub kinds: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaQueueStatus {
    pub kinds: Vec<String>,
    pub ready: bool,
}

fn utc_day() -> String {
    let secs = now_unix();
    let days = secs / 86_400;
    // YYYY-MM-DD via simple civil from days since epoch
    civil_date_from_unix_days(days)
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn next_utc_midnight_unix() -> i64 {
    let now = now_unix();
    (now / 86_400 + 1) * 86_400
}

fn civil_date_from_unix_days(days: i64) -> String {
    // Algorithm from civil_from_days (Howard Hinnant), days since 1970-01-01.
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{:02}-{:02}", m, d)
}

fn load(conn: &Connection) -> Result<QuotaStore, DbError> {
    let raw = get_setting(conn, API_QUOTA_KEY)?.unwrap_or_else(|| "{}".into());
    Ok(serde_json::from_str(&raw).unwrap_or_default())
}

fn save(conn: &Connection, store: &QuotaStore) -> Result<(), DbError> {
    set_setting(
        conn,
        API_QUOTA_KEY,
        &serde_json::to_string(store).unwrap_or_else(|_| "{}".into()),
    )
}

fn bucket_mut(store: &mut QuotaStore, provider: ApiProvider) -> &mut DayBucket {
    match provider {
        ApiProvider::BrickLink => &mut store.bricklink,
        ApiProvider::BrickOwl => &mut store.brickowl,
        ApiProvider::Rebrickable => &mut store.rebrickable,
    }
}

fn refresh_day(bucket: &mut DayBucket) {
    let today = utc_day();
    if bucket.day != today {
        bucket.day = today;
        bucket.count = 0;
    }
}

pub fn clamp_cap_pct(pct: i64) -> i64 {
    pct.clamp(CAP_PCT_MIN, 100)
}

pub fn cap_limit(limit: i64, pct: i64) -> i64 {
    ((limit * clamp_cap_pct(pct)) / 100).max(1)
}

pub fn get_cap_pct(conn: &Connection) -> Result<i64, DbError> {
    Ok(match get_setting(conn, API_QUOTA_CAP_KEY)?.as_deref() {
        Some(raw) => clamp_cap_pct(raw.parse::<i64>().unwrap_or(CAP_PCT_DEFAULT)),
        None => CAP_PCT_DEFAULT,
    })
}

pub fn set_cap_pct(conn: &Connection, pct: i64) -> Result<i64, DbError> {
    let pct = clamp_cap_pct(pct);
    set_setting(conn, API_QUOTA_CAP_KEY, &pct.to_string())?;
    Ok(pct)
}

fn status_from(provider: ApiProvider, count: i64, cap_pct: i64) -> QuotaStatus {
    let limit = provider.limit();
    let remaining = (limit - count).max(0);
    let resets_at_unix = next_utc_midnight_unix();
    let resets_in_secs = (resets_at_unix - now_unix()).max(0);
    let blocked = count >= limit;
    let warn = !blocked && count * 100 >= limit * WARN_PCT;
    let cap = cap_limit(limit, cap_pct);
    QuotaStatus {
        provider: provider.as_str().into(),
        count,
        limit,
        remaining,
        warn,
        blocked,
        resets_at_unix,
        resets_in_secs,
        cap_pct: clamp_cap_pct(cap_pct),
        cap,
        over_cap: count >= cap,
    }
}

pub fn status(conn: &Connection, provider: ApiProvider) -> Result<QuotaStatus, DbError> {
    let mut store = load(conn)?;
    let b = bucket_mut(&mut store, provider);
    refresh_day(b);
    let count = b.count;
    save(conn, &store)?;
    Ok(status_from(provider, count, get_cap_pct(conn)?))
}

pub fn status_all(conn: &Connection) -> Result<Vec<QuotaStatus>, DbError> {
    Ok(vec![
        status(conn, ApiProvider::BrickLink)?,
        status(conn, ApiProvider::BrickOwl)?,
        status(conn, ApiProvider::Rebrickable)?,
    ])
}

/// Zwiększ licznik. Err gdy limit wyczerpany (blokada do północy UTC).
pub fn consume(conn: &Connection, provider: ApiProvider) -> Result<QuotaStatus, DbError> {
    let mut store = load(conn)?;
    let b = bucket_mut(&mut store, provider);
    refresh_day(b);
    let limit = provider.limit();
    if b.count >= limit {
        let st = status_from(provider, b.count, get_cap_pct(conn)?);
        return Err(DbError::Business(format!(
            "Limit API {} wyczerpany ({}/{}). Odblokowanie ~za {} min (północ UTC).",
            provider.as_str(),
            st.count,
            st.limit,
            (st.resets_in_secs + 59) / 60
        )));
    }
    b.count += 1;
    let count = b.count;
    save(conn, &store)?;
    Ok(status_from(provider, count, get_cap_pct(conn)?))
}

fn clean_kinds(kinds: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for kind in kinds {
        let kind = kind.trim();
        if matches!(kind, "prices" | "photos" | "sku") && !out.iter().any(|item| item == kind) {
            out.push(kind.to_string());
        }
    }
    out
}

pub fn get_queue(conn: &Connection) -> Result<QuotaQueueStatus, DbError> {
    let raw = get_setting(conn, API_QUOTA_QUEUE_KEY)?.unwrap_or_else(|| "{}".into());
    let stored: QuotaQueue = serde_json::from_str(&raw).unwrap_or_default();
    let kinds = clean_kinds(&stored.kinds);
    let today = utc_day();
    Ok(QuotaQueueStatus {
        ready: !kinds.is_empty() && stored.queued_day != today,
        kinds,
    })
}

pub fn set_queue(conn: &Connection, kinds: &[String]) -> Result<QuotaQueueStatus, DbError> {
    let kinds = clean_kinds(kinds);
    if kinds.is_empty() {
        return clear_queue(conn);
    }
    let stored = QuotaQueue {
        queued_day: utc_day(),
        kinds,
    };
    set_setting(
        conn,
        API_QUOTA_QUEUE_KEY,
        &serde_json::to_string(&stored).unwrap_or_else(|_| "{}".into()),
    )?;
    get_queue(conn)
}

pub fn clear_queue(conn: &Connection) -> Result<QuotaQueueStatus, DbError> {
    set_setting(conn, API_QUOTA_QUEUE_KEY, "{}")?;
    get_queue(conn)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn cap_limit_uses_percent_of_hard_limit() {
        assert_eq!(cap_limit(4_000, 70), 2_800);
        assert_eq!(cap_limit(1_000, 70), 700);
        assert_eq!(clamp_cap_pct(40), 50);
        assert_eq!(clamp_cap_pct(140), 100);
    }

    #[test]
    fn queue_waits_until_next_utc_day() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            set_queue(conn, &["prices".into(), "photos".into(), "nope".into()])?;
            let queued = get_queue(conn)?;
            assert_eq!(queued.kinds, vec!["prices", "photos"]);
            assert!(!queued.ready);
            set_setting(
                conn,
                API_QUOTA_QUEUE_KEY,
                r#"{"queuedDay":"2000-01-01","kinds":["sku"]}"#,
            )?;
            let ready = get_queue(conn)?;
            assert_eq!(ready.kinds, vec!["sku"]);
            assert!(ready.ready);
            Ok(())
        })
        .unwrap();
    }
}
