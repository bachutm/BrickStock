use crate::db::{settings, Database, DbError};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use thiserror::Error;

static RESET_GATE: Mutex<(u8, Option<Instant>)> = Mutex::new((0, None));

pub use settings::{
    BrickLinkAccount, BrickOwlAccount, ConnectedAccountsStatus, KlockoradarAccount,
    PlatformFees, RebrickableAccount, SalesChannels, SellerProfile,
};

#[derive(Debug, Error)]
pub enum SettingsServiceError {
    #[error("{0}")]
    Db(#[from] DbError),
    #[error("Hasło resetu nie jest ustawione")]
    PasswordNotSet,
    #[error("Nieprawidłowe hasło resetu")]
    BadPassword,
    #[error("Za dużo prób hasła resetu — poczekaj 30 sekund")]
    TooManyAttempts,
}

fn reset_gate_allow() -> Result<(), SettingsServiceError> {
    let mut gate = RESET_GATE
        .lock()
        .map_err(|_| SettingsServiceError::TooManyAttempts)?;
    if let Some(until) = gate.1 {
        if Instant::now() < until {
            return Err(SettingsServiceError::TooManyAttempts);
        }
        *gate = (0, None);
    }
    Ok(())
}

fn reset_gate_fail() {
    if let Ok(mut gate) = RESET_GATE.lock() {
        gate.0 = gate.0.saturating_add(1);
        if gate.0 >= 5 {
            gate.1 = Some(Instant::now() + Duration::from_secs(30));
        }
    }
}

fn reset_gate_clear() {
    if let Ok(mut gate) = RESET_GATE.lock() {
        *gate = (0, None);
    }
}

pub fn has_reset_password(db: &Database) -> Result<bool, SettingsServiceError> {
    Ok(db.with_conn(settings::has_reset_password)?)
}

pub fn check_reset_password(db: &Database, password: String) -> Result<bool, SettingsServiceError> {
    // shortcut: brak limitu prób przy podglądzie, argon2 hamuje zgadywanie; limit zostaje na zapisie i resecie
    Ok(db.with_conn(|conn| settings::verify_reset_password(conn, &password))?)
}

pub fn set_reset_password(
    db: &Database,
    password: String,
    current_password: Option<String>,
    hint_question: Option<String>,
    hint_answer: Option<String>,
) -> Result<(), SettingsServiceError> {
    if current_password.is_some() {
        reset_gate_allow()?;
    }
    let result = db.with_conn(|conn| {
        settings::set_reset_password(conn, &password, current_password.as_deref())?;
        if let (Some(question), Some(answer)) = (hint_question.as_deref(), hint_answer.as_deref())
        {
            if !question.trim().is_empty() || !answer.trim().is_empty() {
                settings::save_reset_hint(conn, question, answer)?;
            }
        }
        Ok(())
    });
    if current_password.is_some() {
        if matches!(&result, Err(DbError::Business(msg)) if msg.contains("nieprawidłowe")) {
            reset_gate_fail();
        } else if result.is_ok() {
            reset_gate_clear();
        }
    }
    Ok(result?)
}

pub fn issue_reset_recovery_code(
    db: &Database,
    current_password: String,
) -> Result<String, SettingsServiceError> {
    reset_gate_allow()?;
    let result = db.with_conn(|conn| {
        settings::issue_reset_recovery_code(conn, current_password.trim())
    });
    match &result {
        Err(DbError::Business(msg)) if msg.contains("nieprawidłowe") => {
            reset_gate_fail();
        }
        Ok(_) => reset_gate_clear(),
        _ => {}
    }
    Ok(result?)
}

pub fn get_reset_hint_question(db: &Database) -> Result<Option<String>, SettingsServiceError> {
    Ok(db.with_conn(settings::get_reset_hint_question)?)
}

pub fn recover_reset_password(
    db: &Database,
    answer: String,
    new_password: String,
) -> Result<(), SettingsServiceError> {
    reset_gate_allow()?;
    let result = db.with_conn(|conn| settings::recover_reset_password(conn, &answer, &new_password));
    match &result {
        Err(DbError::Business(msg)) if msg.contains("nieprawidłowa") => reset_gate_fail(),
        Ok(_) => reset_gate_clear(),
        _ => {}
    }
    Ok(result?)
}

fn reset_locations(
    db: &Database,
    config_dir: &std::path::Path,
    data_dir: &std::path::Path,
) -> Result<(), SettingsServiceError> {
    Ok(db.reset_locations_to_defaults(config_dir, data_dir)?)
}

pub fn reset_application(
    db: &Database,
    password: String,
    delete_backups: bool,
    config_dir: &std::path::Path,
    data_dir: &std::path::Path,
) -> Result<(), SettingsServiceError> {
    reset_gate_allow()?;
    let has = db.with_conn(settings::has_reset_password)?;
    if !has {
        return Err(SettingsServiceError::PasswordNotSet);
    }
    let ok = db.with_conn(|conn| settings::verify_reset_password(conn, &password))?;
    if !ok {
        reset_gate_fail();
        return Err(SettingsServiceError::BadPassword);
    }
    reset_gate_clear();
    db.with_conn(settings::wipe_business_data)?;
    db.clear_catalog_images()?;
    let docs = db.accounting_docs_dir();
    if docs.is_absolute() && docs.is_dir() {
        let _ = std::fs::remove_dir_all(&docs);
    }
    if delete_backups {
        db.delete_all_local_backups()?;
    }
    if let Some(id) = crate::db::profiles::id_for_db(config_dir, &db.db_path())? {
        crate::db::profiles::drop_open_profile(config_dir, &id)?;
    }
    reset_locations(db, config_dir, data_dir)
}

pub fn connected_accounts_status(
    db: &Database,
) -> Result<ConnectedAccountsStatus, SettingsServiceError> {
    Ok(db.with_conn(settings::connected_accounts_status)?)
}

pub fn save_bricklink_account(
    db: &Database,
    account: BrickLinkAccount,
) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::save_bricklink_account(conn, &account))?)
}

pub fn clear_bricklink_account(db: &Database) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(settings::clear_bricklink_account)?)
}

pub fn save_rebrickable_account(
    db: &Database,
    account: RebrickableAccount,
) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::save_rebrickable_account(conn, &account))?)
}

pub fn clear_rebrickable_account(db: &Database) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(settings::clear_rebrickable_account)?)
}

pub fn save_brickowl_account(
    db: &Database,
    account: BrickOwlAccount,
) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::save_brickowl_account(conn, &account))?)
}

pub fn clear_brickowl_account(db: &Database) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(settings::clear_brickowl_account)?)
}

pub fn save_klockoradar_account(
    db: &Database,
    account: KlockoradarAccount,
) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::save_klockoradar_account(conn, &account))?)
}

pub fn clear_klockoradar_account(db: &Database) -> Result<(), SettingsServiceError> {
    Ok(db.with_conn(settings::clear_klockoradar_account)?)
}

pub fn get_seller_profile(db: &Database) -> Result<SellerProfile, SettingsServiceError> {
    Ok(db.with_conn(settings::get_seller_profile)?)
}

pub fn set_seller_profile(
    db: &Database,
    profile: SellerProfile,
) -> Result<SellerProfile, SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::set_seller_profile(conn, &profile))?)
}

pub fn get_currency(db: &Database) -> Result<String, SettingsServiceError> {
    Ok(db.with_conn(settings::get_currency)?)
}

pub fn set_currency(db: &Database, code: String) -> Result<String, SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::set_currency(conn, &code))?)
}

pub fn get_display_currency(db: &Database) -> Result<String, SettingsServiceError> {
    Ok(db.with_conn(settings::get_display_currency)?)
}

pub fn set_display_currency(db: &Database, code: String) -> Result<String, SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::set_display_currency(conn, &code))?)
}

pub fn get_fx_enabled(db: &Database) -> Result<bool, SettingsServiceError> {
    Ok(db.with_conn(settings::get_fx_enabled)?)
}

pub fn set_fx_enabled(db: &Database, enabled: bool) -> Result<bool, SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::set_fx_enabled(conn, enabled))?)
}

pub fn get_fx_interval_min(db: &Database) -> Result<i64, SettingsServiceError> {
    Ok(db.with_conn(settings::get_fx_interval_min)?)
}

pub fn set_fx_interval_min(db: &Database, minutes: i64) -> Result<i64, SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::set_fx_interval_min(conn, minutes))?)
}

pub fn get_sales_channels(db: &Database) -> Result<SalesChannels, SettingsServiceError> {
    Ok(db.with_conn(settings::get_sales_channels)?)
}

pub fn set_sales_channels(
    db: &Database,
    input: SalesChannels,
) -> Result<SalesChannels, SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::set_sales_channels(conn, &input))?)
}

pub fn get_platform_fees(db: &Database) -> Result<PlatformFees, SettingsServiceError> {
    Ok(db.with_conn(settings::get_platform_fees)?)
}

pub fn set_platform_fees(
    db: &Database,
    input: PlatformFees,
) -> Result<PlatformFees, SettingsServiceError> {
    Ok(db.with_conn(|conn| settings::set_platform_fees(conn, &input))?)
}
