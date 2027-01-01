use crate::commands::CommandError;
use crate::db::Database;
use crate::services::bricklink_api::{
    self, BricklinkFeedback, BricklinkMemberRatings, BricklinkOrder, BricklinkOrderItem,
    BricklinkOrderMessage, BricklinkSaved, BricklinkStockPrice, BricklinkStoreItem,
    BricklinkStoreWrite, BricklinkSuperset,
};
use crate::services::external_api::{
    self, CatalogLookupResult, CatalogPriceGuides, ConnectionTestResult, FxQuote, MinifigAddResult,
    SetContentItem, SetMinifig, SetMinifigJob,
};
use crate::services::settings::{
    self, BrickLinkAccount, BrickOwlAccount, ConnectedAccountsStatus, KlockoradarAccount,
    PlatformFees, RebrickableAccount, SalesChannels, SellerProfile,
};
use crate::commands::profiles::ProfileRuntime;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ApiProgressPayload {
    current: i64,
    total: i64,
    sku: String,
    kind: String,
}

fn emit_api_progress(app: &AppHandle, current: i64, total: i64, sku: &str, kind: &str) {
    let _ = app.emit(
        "api-progress",
        ApiProgressPayload {
            current,
            total,
            sku: sku.to_string(),
            kind: kind.to_string(),
        },
    );
}

#[tauri::command]
pub fn request_api_cancel() -> Result<(), CommandError> {
    crate::db::api_cancel::request_cancel();
    Ok(())
}

#[tauri::command]
pub fn clear_api_cancel() -> Result<(), CommandError> {
    crate::db::api_cancel::clear_cancel();
    Ok(())
}

#[tauri::command]
pub fn get_api_quota_status(
    db: State<'_, Database>,
) -> Result<Vec<crate::db::api_quota::QuotaStatus>, CommandError> {
    Ok(db.with_conn(crate::db::api_quota::status_all)?)
}

#[tauri::command]
pub fn get_api_quota_cap(db: State<'_, Database>) -> Result<i64, CommandError> {
    Ok(db.with_conn(crate::db::api_quota::get_cap_pct)?)
}

#[tauri::command]
pub fn set_api_quota_cap(db: State<'_, Database>, pct: i64) -> Result<i64, CommandError> {
    Ok(db.with_conn(|conn| crate::db::api_quota::set_cap_pct(conn, pct))?)
}

#[tauri::command]
pub fn get_api_quota_queue(
    db: State<'_, Database>,
) -> Result<crate::db::api_quota::QuotaQueueStatus, CommandError> {
    Ok(db.with_conn(crate::db::api_quota::get_queue)?)
}

#[tauri::command]
pub fn set_api_quota_queue(
    db: State<'_, Database>,
    kinds: Vec<String>,
) -> Result<crate::db::api_quota::QuotaQueueStatus, CommandError> {
    Ok(db.with_conn(|conn| crate::db::api_quota::set_queue(conn, &kinds))?)
}

#[tauri::command]
pub fn clear_api_quota_queue(
    db: State<'_, Database>,
) -> Result<crate::db::api_quota::QuotaQueueStatus, CommandError> {
    Ok(db.with_conn(crate::db::api_quota::clear_queue)?)
}

#[tauri::command]
pub fn has_reset_password(db: State<'_, Database>) -> Result<bool, CommandError> {
    Ok(settings::has_reset_password(&db)?)
}

#[tauri::command]
pub fn check_reset_password(
    db: State<'_, Database>,
    password: String,
) -> Result<bool, CommandError> {
    Ok(settings::check_reset_password(&db, password)?)
}

#[tauri::command]
pub fn set_reset_password(
    db: State<'_, Database>,
    password: String,
    current_password: Option<String>,
    hint_question: Option<String>,
    hint_answer: Option<String>,
) -> Result<(), CommandError> {
    Ok(settings::set_reset_password(
        &db,
        password,
        current_password,
        hint_question,
        hint_answer,
    )?)
}

#[tauri::command]
pub fn get_reset_hint_question(db: State<'_, Database>) -> Result<Option<String>, CommandError> {
    Ok(settings::get_reset_hint_question(&db)?)
}

#[tauri::command]
pub fn save_reset_hint(
    app: AppHandle,
    db: State<'_, Database>,
    runtime: State<'_, crate::commands::profiles::ProfileRuntime>,
    password: Option<String>,
    question: String,
    answer: String,
) -> Result<(), CommandError> {
    let password = password.unwrap_or_default();
    let reset_ok = !password.is_empty() && settings::check_reset_password(&db, password.clone())?;
    let profile_ok = if password.is_empty() {
        false
    } else {
        let (config_dir, _) = app_dirs(&app)?;
        let id = runtime
            .active_id
            .lock()
            .map_err(|_| CommandError {
                message: "mutex profilu".into(),
            })?
            .clone()
            .ok_or_else(|| CommandError {
                message: "Najpierw wybierz profil".into(),
            })?;
        crate::db::profiles::password_matches(&config_dir, &id, &password)?
    };
    let has_hint = settings::get_reset_hint_question(&db)?.is_some();
    if !has_hint && password.is_empty() {
        db.with_conn(|conn| crate::db::settings::save_reset_hint(conn, &question, &answer))?;
        return Ok(());
    }
    let has_reset = settings::has_reset_password(&db)?;
    let has_profile = {
        let (config_dir, _) = app_dirs(&app)?;
        let id = runtime
            .active_id
            .lock()
            .ok()
            .and_then(|guard| guard.clone());
        match id {
            Some(id) => crate::db::profiles::get(&config_dir, &id)
                .map(|profile| profile.has_password)
                .unwrap_or(false),
            None => false,
        }
    };
    if !reset_ok && !profile_ok && (has_reset || has_profile || !password.is_empty()) {
        return Err(CommandError {
            message: "Podaj hasło profilu albo hasło resetu".into(),
        });
    }
    db.with_conn(|conn| crate::db::settings::save_reset_hint(conn, &question, &answer))?;
    Ok(())
}

#[tauri::command]
pub fn recover_reset_password(
    db: State<'_, Database>,
    answer: String,
    new_password: String,
) -> Result<(), CommandError> {
    Ok(settings::recover_reset_password(&db, answer, new_password)?)
}

fn app_dirs(app: &AppHandle) -> Result<(std::path::PathBuf, std::path::PathBuf), CommandError> {
    let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    let config_dir = app.path().app_config_dir().map_err(|err| err.to_string())?;
    Ok((config_dir, data_dir))
}

#[tauri::command]
pub fn issue_reset_recovery_code(
    db: State<'_, Database>,
    current_password: String,
) -> Result<String, CommandError> {
    Ok(settings::issue_reset_recovery_code(&db, current_password)?)
}

#[tauri::command]
pub fn reset_application(
    app: AppHandle,
    db: State<'_, Database>,
    runtime: State<'_, ProfileRuntime>,
    password: String,
    delete_backups: bool,
) -> Result<(), CommandError> {
    let (config_dir, data_dir) = app_dirs(&app)?;
    settings::reset_application(&db, password, delete_backups, &config_dir, &data_dir)?;
    crate::phone::stop_phone_bridge();
    db.close();
    *runtime.active_id.lock().map_err(|_| CommandError {
        message: "mutex profilu".into(),
    })? = None;
    Ok(())
}

#[tauri::command]
pub fn get_app_currency(db: State<'_, Database>) -> Result<String, CommandError> {
    Ok(settings::get_currency(&db)?)
}

#[tauri::command]
pub fn set_app_currency(
    db: State<'_, Database>,
    code: String,
) -> Result<String, CommandError> {
    Ok(settings::set_currency(&db, code)?)
}

#[tauri::command]
pub fn get_display_currency(db: State<'_, Database>) -> Result<String, CommandError> {
    Ok(settings::get_display_currency(&db)?)
}

#[tauri::command]
pub fn set_display_currency(
    db: State<'_, Database>,
    code: String,
) -> Result<String, CommandError> {
    Ok(settings::set_display_currency(&db, code)?)
}

#[tauri::command]
pub fn get_fx_enabled(db: State<'_, Database>) -> Result<bool, CommandError> {
    Ok(settings::get_fx_enabled(&db)?)
}

#[tauri::command]
pub fn set_fx_enabled(db: State<'_, Database>, enabled: bool) -> Result<bool, CommandError> {
    Ok(settings::set_fx_enabled(&db, enabled)?)
}

#[tauri::command]
pub fn get_fx_interval_min(db: State<'_, Database>) -> Result<i64, CommandError> {
    Ok(settings::get_fx_interval_min(&db)?)
}

#[tauri::command]
pub fn set_fx_interval_min(
    db: State<'_, Database>,
    minutes: i64,
) -> Result<i64, CommandError> {
    Ok(settings::set_fx_interval_min(&db, minutes)?)
}

#[tauri::command]
pub async fn fetch_fx_quote(from: String, to: String) -> Result<FxQuote, CommandError> {
    tauri::async_runtime::spawn_blocking(move || external_api::fetch_fx_quote(&from, &to))
        .await
        .map_err(|err| CommandError {
            message: err.to_string(),
        })?
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn connected_accounts_status(
    db: State<'_, Database>,
) -> Result<ConnectedAccountsStatus, CommandError> {
    Ok(settings::connected_accounts_status(&db)?)
}

#[tauri::command]
pub fn save_bricklink_account(
    db: State<'_, Database>,
    account: BrickLinkAccount,
) -> Result<(), CommandError> {
    Ok(settings::save_bricklink_account(&db, account)?)
}

#[tauri::command]
pub fn clear_bricklink_account(db: State<'_, Database>) -> Result<(), CommandError> {
    Ok(settings::clear_bricklink_account(&db)?)
}

#[tauri::command]
pub fn save_rebrickable_account(
    db: State<'_, Database>,
    account: RebrickableAccount,
) -> Result<(), CommandError> {
    Ok(settings::save_rebrickable_account(&db, account)?)
}

#[tauri::command]
pub fn clear_rebrickable_account(db: State<'_, Database>) -> Result<(), CommandError> {
    Ok(settings::clear_rebrickable_account(&db)?)
}

#[tauri::command]
pub fn save_brickowl_account(
    db: State<'_, Database>,
    account: BrickOwlAccount,
) -> Result<(), CommandError> {
    Ok(settings::save_brickowl_account(&db, account)?)
}

#[tauri::command]
pub fn clear_brickowl_account(db: State<'_, Database>) -> Result<(), CommandError> {
    Ok(settings::clear_brickowl_account(&db)?)
}

#[tauri::command]
pub fn save_klockoradar_account(
    db: State<'_, Database>,
    account: KlockoradarAccount,
) -> Result<(), CommandError> {
    Ok(settings::save_klockoradar_account(&db, account)?)
}

#[tauri::command]
pub fn clear_klockoradar_account(db: State<'_, Database>) -> Result<(), CommandError> {
    Ok(settings::clear_klockoradar_account(&db)?)
}

#[tauri::command]
pub async fn test_bricklink_connection(
    app: AppHandle,
) -> Result<ConnectionTestResult, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::test_bricklink(&db)
    })
    .await
}

#[tauri::command]
pub async fn test_brickowl_connection(
    app: AppHandle,
) -> Result<ConnectionTestResult, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::test_brickowl(&db)
    })
    .await
}

#[tauri::command]
pub async fn test_rebrickable_connection(
    app: AppHandle,
) -> Result<ConnectionTestResult, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::test_rebrickable(&db)
    })
    .await
}

#[tauri::command]
pub fn get_seller_profile(db: State<'_, Database>) -> Result<SellerProfile, CommandError> {
    Ok(settings::get_seller_profile(&db)?)
}

#[tauri::command]
pub fn set_seller_profile(
    db: State<'_, Database>,
    profile: SellerProfile,
) -> Result<SellerProfile, CommandError> {
    Ok(settings::set_seller_profile(&db, profile)?)
}

#[tauri::command]
pub fn get_sales_channels(db: State<'_, Database>) -> Result<SalesChannels, CommandError> {
    Ok(settings::get_sales_channels(&db)?)
}

#[tauri::command]
pub fn set_sales_channels(
    db: State<'_, Database>,
    input: SalesChannels,
) -> Result<SalesChannels, CommandError> {
    Ok(settings::set_sales_channels(&db, input)?)
}

#[tauri::command]
pub fn get_platform_fees(db: State<'_, Database>) -> Result<PlatformFees, CommandError> {
    Ok(settings::get_platform_fees(&db)?)
}

#[tauri::command]
pub fn set_platform_fees(
    db: State<'_, Database>,
    input: PlatformFees,
) -> Result<PlatformFees, CommandError> {
    Ok(settings::set_platform_fees(&db, input)?)
}

fn join_api<T, E: std::fmt::Display>(
    result: Result<Result<T, CommandError>, E>,
) -> Result<T, CommandError> {
    result
        .map_err(|err| CommandError {
            message: err.to_string(),
        })?
}

#[tauri::command]
pub async fn fetch_import_minifig_skus(
    app: AppHandle,
    purchase_id: Option<i64>,
) -> Result<i64, CommandError> {
    join_api(
        tauri::async_runtime::spawn_blocking(move || {
            let db = app.state::<Database>();
            let result =
                external_api::fetch_import_minifig_skus(&db, purchase_id, |current, total, sku| {
                    emit_api_progress(&app, current, total, sku, "sku");
                });
            emit_api_progress(&app, 0, 0, "", "sku");
            Ok(result?)
        })
        .await,
    )
}

#[tauri::command]
pub async fn fetch_catalog_photos_for_skus(
    app: AppHandle,
    skus: Vec<String>,
) -> Result<i64, CommandError> {
    join_api(
        tauri::async_runtime::spawn_blocking(move || {
            let db = app.state::<Database>();
            let result =
                external_api::fetch_catalog_photos_for_skus(&db, skus, |current, total, sku| {
                    emit_api_progress(&app, current, total, sku, "photos");
                });
            emit_api_progress(&app, 0, 0, "", "photos");
            Ok(result?)
        })
        .await,
    )
}

#[tauri::command]
pub async fn lookup_catalog_price(
    app: AppHandle,
    sku: String,
    product_type: Option<String>,
    condition_label: Option<String>,
) -> Result<Option<i64>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::lookup_catalog_price(
            &db,
            &sku,
            product_type.as_deref(),
            condition_label.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn lookup_catalog_price_guides(
    app: AppHandle,
    sku: String,
    product_type: Option<String>,
    condition_label: Option<String>,
) -> Result<CatalogPriceGuides, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::lookup_catalog_price_guides(
            &db,
            &sku,
            product_type.as_deref(),
            condition_label.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn lookup_catalog_sku(
    app: AppHandle,
    sku: String,
    product_type: Option<String>,
) -> Result<CatalogLookupResult, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::lookup_catalog_sku(&db, &sku, product_type.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn lookup_set_minifigs(
    app: AppHandle,
    sku: String,
) -> Result<Vec<SetMinifig>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::lookup_set_minifigs(&db, &sku)
    })
    .await
}

#[tauri::command]
pub async fn lookup_set_contents(
    app: AppHandle,
    sku: String,
) -> Result<Vec<SetContentItem>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::lookup_set_contents(&db, &sku)
    })
    .await
}

#[tauri::command]
pub async fn add_minifigs_from_sets(
    app: AppHandle,
    jobs: Vec<SetMinifigJob>,
    location_id: Option<i64>,
    purchase_id: Option<i64>,
) -> Result<MinifigAddResult, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        external_api::add_minifigs_from_sets(&db, &jobs, location_id, purchase_id)
    })
    .await
}

#[tauri::command]
pub async fn refresh_wanted_prices(
    app: AppHandle,
    used: Option<bool>,
) -> Result<external_api::WantedPriceRefresh, CommandError> {
    let used = used.unwrap_or(false);
    join_api(
        tauri::async_runtime::spawn_blocking(move || {
            let db = app.state::<Database>();
            let result = external_api::refresh_wanted_prices(&db, used, |current, total, sku| {
                emit_api_progress(&app, current, total, sku, "prices");
            });
            emit_api_progress(&app, 0, 0, "", "prices");
            Ok(result?)
        })
        .await,
    )
}

#[tauri::command]
pub async fn refresh_wanted_prices_brickowl(
    app: AppHandle,
    used: bool,
) -> Result<external_api::WantedPriceRefresh, CommandError> {
    join_api(
        tauri::async_runtime::spawn_blocking(move || {
            let db = app.state::<Database>();
            let result =
                external_api::refresh_wanted_prices_brickowl(&db, used, |current, total, sku| {
                    emit_api_progress(&app, current, total, sku, "prices");
                });
            emit_api_progress(&app, 0, 0, "", "prices");
            Ok(result?)
        })
        .await,
    )
}

#[tauri::command]
pub async fn refresh_inventory_prices(
    app: AppHandle,
    location_ids: Option<Vec<i64>>,
) -> Result<external_api::WantedPriceRefresh, CommandError> {
    join_api(
        tauri::async_runtime::spawn_blocking(move || {
            let db = app.state::<Database>();
            let result = external_api::refresh_inventory_prices(&db, location_ids, |current, total, sku| {
                emit_api_progress(&app, current, total, sku, "prices");
            });
            emit_api_progress(&app, 0, 0, "", "prices");
            Ok(result?)
        })
        .await,
    )
}

#[tauri::command]
pub async fn refresh_inventory_prices_brickowl(
    app: AppHandle,
    location_ids: Option<Vec<i64>>,
) -> Result<external_api::WantedPriceRefresh, CommandError> {
    join_api(
        tauri::async_runtime::spawn_blocking(move || {
            let db = app.state::<Database>();
            let result =
                external_api::refresh_inventory_prices_brickowl(&db, location_ids, |current, total, sku| {
                    emit_api_progress(&app, current, total, sku, "prices");
                });
            emit_api_progress(&app, 0, 0, "", "prices");
            Ok(result?)
        })
        .await,
    )
}

#[tauri::command]
pub fn save_price_correction(
    db: State<Database>,
    lines: Vec<external_api::PriceChangeLine>,
) -> Result<String, CommandError> {
    if lines.is_empty() {
        return Err(CommandError::from(crate::db::DbError::Business(
            "Brak zmian cen".into(),
        )));
    }
    let json = serde_json::to_string(&lines).map_err(|err| {
        CommandError::from(crate::db::DbError::Business(err.to_string()))
    })?;
    Ok(db.with_conn(|conn| crate::db::products::save_price_correction(conn, &json))?)
}

#[tauri::command]
pub fn list_price_corrections(
    db: State<Database>,
) -> Result<Vec<crate::db::products::PriceCorrectionDoc>, CommandError> {
    Ok(db.with_conn(crate::db::products::list_price_corrections)?)
}

#[tauri::command]
pub async fn list_bricklink_orders(
    app: AppHandle,
    direction: String,
) -> Result<Vec<BricklinkOrder>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::list_orders(&db, &direction)
    })
    .await
}

#[tauri::command]
pub async fn get_bricklink_order(
    app: AppHandle,
    order_id: String,
) -> Result<BricklinkOrder, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::get_order(&db, &order_id)
    })
    .await
}

#[tauri::command]
pub async fn get_bricklink_order_items(
    app: AppHandle,
    order_id: String,
) -> Result<Vec<BricklinkOrderItem>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::get_order_items(&db, &order_id)
    })
    .await
}

#[tauri::command]
pub async fn get_bricklink_order_messages(
    app: AppHandle,
    order_id: String,
) -> Result<Vec<BricklinkOrderMessage>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::get_order_messages(&db, &order_id)
    })
    .await
}

#[tauri::command]
pub fn list_bricklink_imported(db: State<'_, Database>) -> Result<Vec<String>, CommandError> {
    Ok(bricklink_api::list_imported(&db)?)
}

#[tauri::command]
pub fn mark_bricklink_imported(
    db: State<'_, Database>,
    direction: String,
    order_id: String,
) -> Result<Vec<String>, CommandError> {
    Ok(bricklink_api::mark_imported(&db, &direction, &order_id)?)
}

#[tauri::command]
pub fn list_bricklink_saved_orders(
    db: State<'_, Database>,
    direction: String,
) -> Result<BricklinkSaved<Vec<BricklinkOrder>>, CommandError> {
    Ok(bricklink_api::list_saved_orders(&db, &direction)?)
}

#[tauri::command]
pub async fn list_bricklink_store(app: AppHandle) -> Result<Vec<BricklinkStoreItem>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::list_store(&db)
    })
    .await
}

#[tauri::command]
pub fn list_bricklink_saved_store(
    db: State<'_, Database>,
) -> Result<BricklinkSaved<Vec<BricklinkStoreItem>>, CommandError> {
    Ok(bricklink_api::list_saved_store(&db)?)
}

#[tauri::command]
pub async fn create_bricklink_store_item(
    app: AppHandle,
    input: BricklinkStoreWrite,
) -> Result<BricklinkStoreItem, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::create_store_item(&db, &input)
    })
    .await
}

#[tauri::command]
pub async fn update_bricklink_store_item(
    app: AppHandle,
    inventory_id: i64,
    quantity_delta: Option<i64>,
    unit_price_grosze: Option<i64>,
) -> Result<BricklinkStoreItem, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::update_store_item(&db, inventory_id, quantity_delta, unit_price_grosze)
    })
    .await
}

#[tauri::command]
pub async fn delete_bricklink_store_item(
    app: AppHandle,
    inventory_id: i64,
) -> Result<(), CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::delete_store_item(&db, inventory_id)
    })
    .await
}

#[tauri::command]
pub async fn lookup_bricklink_stock_price(
    app: AppHandle,
    sku: String,
    product_type: Option<String>,
    condition_label: Option<String>,
) -> Result<BricklinkStockPrice, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::lookup_stock_price(
            &db,
            &sku,
            product_type.as_deref(),
            condition_label.as_deref(),
        )
    })
    .await
}

#[tauri::command]
pub async fn lookup_bricklink_supersets(
    app: AppHandle,
    sku: String,
    product_type: Option<String>,
) -> Result<Vec<BricklinkSuperset>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::lookup_supersets(&db, &sku, product_type.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn list_bricklink_feedback(
    app: AppHandle,
    direction: String,
) -> Result<Vec<BricklinkFeedback>, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::list_feedback(&db, &direction)
    })
    .await
}

#[tauri::command]
pub fn list_bricklink_saved_feedback(
    db: State<'_, Database>,
    direction: String,
) -> Result<BricklinkSaved<Vec<BricklinkFeedback>>, CommandError> {
    Ok(bricklink_api::list_saved_feedback(&db, &direction)?)
}

#[tauri::command]
pub fn list_bricklink_saved_ratings(
    db: State<'_, Database>,
) -> Result<BricklinkSaved<Option<BricklinkMemberRatings>>, CommandError> {
    Ok(bricklink_api::list_saved_ratings(&db)?)
}

#[tauri::command]
pub async fn fetch_bricklink_member_ratings(
    app: AppHandle,
) -> Result<BricklinkMemberRatings, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::fetch_member_ratings(&db)
    })
    .await
}

#[tauri::command]
pub async fn post_bricklink_feedback(
    app: AppHandle,
    order_id: String,
    rating: i64,
    comment: String,
) -> Result<BricklinkFeedback, CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::post_feedback(&db, &order_id, rating, &comment)
    })
    .await
}

#[tauri::command]
pub async fn reply_bricklink_feedback(
    app: AppHandle,
    feedback_id: i64,
    reply: String,
) -> Result<(), CommandError> {
    crate::commands::spawn_cmd(move || {
        let db = app.state::<Database>();
        bricklink_api::reply_feedback(&db, feedback_id, &reply)
    })
    .await
}
