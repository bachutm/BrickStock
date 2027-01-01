mod catalog_protocol;
mod commands;
mod db;
mod phone;
mod services;
mod validation;

pub use lego_domain::{realized_result, ItemStatus};

use db::Database;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Okno GTK w procesie pada na „Ostatnich” (GFileInfo bez size). Portal jest osobnym procesem.
    if std::env::var_os("GTK_USE_PORTAL").is_none() {
        std::env::set_var("GTK_USE_PORTAL", "1");
    }
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("catalog", catalog_protocol::handle)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
            std::fs::create_dir_all(&data_dir)?;
            trim_webkit_cache(&data_dir);
            let config_dir = app.path().app_config_dir().map_err(|err| err.to_string())?;
            std::fs::create_dir_all(&config_dir)?;
            // Baza otwiera się dopiero po wyborze profilu. Tu tylko katalogi.
            app.manage(Database::closed());
            app.manage(commands::profiles::ProfileRuntime::new());
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.maximize();
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(2));
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.show();
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.emit("app-close-requested", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::profiles::prepare_profiles,
            commands::profiles::list_profiles,
            commands::profiles::create_profile,
            commands::profiles::rename_profile,
            commands::profiles::delete_profile,
            commands::profiles::open_profile,
            commands::profiles::close_profile,
            commands::profiles::active_profile,
            commands::profiles::set_profile_password,
            commands::profiles::clear_profile_password,
            commands::db_status,
            commands::open_external_url,
            commands::write_text_file,
            commands::open_data_location,
            commands::products::count_products,
            commands::products::list_products,
            commands::products::list_wishlist,
            commands::products::mark_wanted,
            commands::products::get_product,
            commands::products::create_product,
            commands::products::update_product,
            commands::products::delete_product,
            commands::products::list_custom_product_types,
            commands::products::create_custom_product_type,
            commands::products::delete_custom_product_type,
            commands::inventory::inventory_counts,
            commands::inventory::list_inventory,
            commands::inventory::get_inventory_item,
            commands::inventory::preview_instance_number,
            commands::inventory::create_inventory_item,
            commands::inventory::update_inventory_item,
            commands::inventory::mark_purchase_received_free,
            commands::inventory::delete_inventory_item,
            commands::inventory::list_inventory_photos,
            commands::inventory::get_inventory_photo,
            commands::inventory::read_catalog_image,
            commands::inventory::find_catalog_image_path,
            commands::inventory::add_inventory_photo,
            phone::phone_bridge_status,
            phone::start_phone_bridge,
            phone::stop_phone_bridge,
            phone::reset_phone_bridge,
            commands::inventory::delete_inventory_photo,
            commands::inventory::set_inventory_display_photo,
            commands::inventory::list_item_price_history,
            commands::inventory::list_product_price_history,
            commands::purchases::list_purchases,
            commands::purchases::get_purchase,
            commands::purchases::create_purchase,
            commands::purchases::update_purchase_meta,
            commands::purchases::update_purchase_items,
            commands::purchases::delete_receipt,
            commands::receipts::create_receipt,
            commands::stocktake::list_stocktakes,
            commands::stocktake::get_stocktake,
            commands::stocktake::create_stocktake,
            commands::stocktake::set_stocktake_counts,
            commands::stocktake::mark_stocktake_line,
            commands::stocktake::add_stocktake_surplus,
            commands::stocktake::approve_stocktake,
            commands::stocktake::cancel_stocktake,
            commands::stocktake::undo_stocktake,
            commands::sales::list_sales,
            commands::sales::get_sale,
            commands::sales::create_sale,
            commands::sales::update_sale,
            commands::sales::undo_sale,
            commands::sales::realized_profit_total,
            commands::customers::list_customers,
            commands::customers::create_customer,
            commands::customers::update_customer,
            commands::customers::delete_customer,
            commands::customers::set_customer_banned,
            commands::customers::list_customer_sales,
            commands::customers::set_sale_customer_rating,
            commands::reports::dashboard_stats,
            commands::reports::financial_report,
            commands::reports::warehouse_reports,
            commands::reports::finance_series,
            commands::reports::customer_chart,
            commands::reports::list_stock_movements,
            commands::reports::delete_stock_movement,
            commands::reports::update_market_value,
            commands::locations::list_locations,
            commands::locations::create_location,
            commands::locations::update_location,
            commands::locations::delete_location,
            commands::locations::move_item_location,
            commands::backup::data_paths,
            commands::backup::export_database,
            commands::backup::create_local_backup,
            commands::backup::create_auto_backup,
            commands::backup::list_local_backups,
            commands::backup::delete_local_backup,
            commands::backup::restore_database,
            commands::backup::list_app_files,
            commands::backup::delete_app_file,
            commands::backup::delete_all_app_files,
            commands::backup::set_backups_dir,
            commands::backup::set_catalog_images_dir,
            commands::backup::set_accounting_docs_dir,
            commands::backup::get_backup_keep,
            commands::backup::set_backup_keep,
            commands::backup::apply_data_paths,
            commands::backup::apply_data_root,
            commands::accounting::accounting_config,
            commands::accounting::set_accounting_config,
            commands::accounting::accounting_dashboard,
            commands::accounting::list_accounting_sales,
            commands::accounting::update_accounting_sale,
            commands::accounting::list_accounting_purchases,
            commands::accounting::update_accounting_purchase,
            commands::accounting::delete_accounting_purchase,
            commands::accounting::delete_accounting_purchases,
            commands::accounting::delete_accounting_purchases_filtered,
            commands::accounting::list_accounting_costs,
            commands::accounting::create_accounting_cost,
            commands::accounting::update_accounting_cost,
            commands::accounting::delete_accounting_cost,
            commands::accounting::accounting_profitability,
            commands::accounting::platform_channel_summary,
            commands::accounting::simulate_accounting_price,
            commands::accounting::pit36_report,
            commands::accounting::export_pit36,
            commands::accounting::list_activity_limits,
            commands::accounting::upsert_activity_limit,
            commands::accounting::list_accounting_docs,
            commands::accounting::list_purchase_doc_marks,
            commands::accounting::add_accounting_doc,
            commands::accounting::delete_accounting_doc,
            commands::accounting::read_accounting_doc,
            commands::accounting::read_preview_path,
            commands::accounting::list_accounting_audit,
            commands::accounting::tax_report,
            commands::accounting::add_other_income,
            commands::accounting::set_vat_status,
            commands::import_csv::preview_klockoradar_csv,
            commands::import_csv::import_klockoradar_csv,
            commands::import_csv::undo_csv_import,
            commands::import_csv::export_klockoradar_csv,
            commands::import_csv::list_csv_imports,
            commands::exchange::export_rebrickable_csv,
            commands::exchange::preview_rebrickable_csv,
            commands::exchange::import_rebrickable_csv,
            commands::exchange::export_bricklink_xml,
            commands::exchange::preview_bricklink_xml,
            commands::exchange::import_bricklink_xml,
            commands::settings::has_reset_password,
            commands::settings::check_reset_password,
            commands::settings::set_reset_password,
            commands::settings::get_reset_hint_question,
            commands::settings::recover_reset_password,
            commands::settings::save_reset_hint,
            commands::profiles::check_profile_password,
            commands::profiles::profile_hint_question,
            commands::profiles::recover_profile_password,
            commands::profiles::set_profile_avatar,
            commands::profiles::set_profile_avatar_file,
            commands::profiles::read_profile_avatar,
            commands::profiles::check_hint_answer,
            commands::profiles::replace_reset_hint,
            commands::settings::issue_reset_recovery_code,
            commands::settings::reset_application,
            commands::settings::get_app_currency,
            commands::settings::set_app_currency,
            commands::settings::get_display_currency,
            commands::settings::set_display_currency,
            commands::settings::get_fx_enabled,
            commands::settings::set_fx_enabled,
            commands::settings::get_fx_interval_min,
            commands::settings::set_fx_interval_min,
            commands::settings::fetch_fx_quote,
            commands::settings::connected_accounts_status,
            commands::settings::save_bricklink_account,
            commands::settings::clear_bricklink_account,
            commands::settings::save_rebrickable_account,
            commands::settings::clear_rebrickable_account,
            commands::settings::save_brickowl_account,
            commands::settings::clear_brickowl_account,
            commands::settings::save_klockoradar_account,
            commands::settings::clear_klockoradar_account,
            commands::settings::test_bricklink_connection,
            commands::settings::test_rebrickable_connection,
            commands::settings::test_brickowl_connection,
            commands::settings::get_seller_profile,
            commands::settings::set_seller_profile,
            commands::settings::get_sales_channels,
            commands::settings::set_sales_channels,
            commands::settings::get_platform_fees,
            commands::settings::set_platform_fees,
            commands::settings::fetch_catalog_photos_for_skus,
            commands::settings::fetch_import_minifig_skus,
            commands::settings::lookup_catalog_sku,
            commands::settings::lookup_catalog_price,
            commands::settings::lookup_catalog_price_guides,
            commands::settings::lookup_set_minifigs,
            commands::settings::lookup_set_contents,
            commands::settings::add_minifigs_from_sets,
            commands::settings::refresh_wanted_prices,
            commands::settings::refresh_wanted_prices_brickowl,
            commands::settings::refresh_inventory_prices,
            commands::settings::refresh_inventory_prices_brickowl,
            commands::settings::save_price_correction,
            commands::settings::list_price_corrections,
            commands::settings::request_api_cancel,
            commands::settings::clear_api_cancel,
            commands::settings::get_api_quota_status,
            commands::settings::get_api_quota_cap,
            commands::settings::set_api_quota_cap,
            commands::settings::get_api_quota_queue,
            commands::settings::set_api_quota_queue,
            commands::settings::clear_api_quota_queue,
            commands::settings::list_bricklink_orders,
            commands::settings::list_bricklink_saved_orders,
            commands::settings::get_bricklink_order,
            commands::settings::get_bricklink_order_items,
            commands::settings::get_bricklink_order_messages,
            commands::settings::list_bricklink_imported,
            commands::settings::mark_bricklink_imported,
            commands::settings::list_bricklink_store,
            commands::settings::list_bricklink_saved_store,
            commands::settings::create_bricklink_store_item,
            commands::settings::update_bricklink_store_item,
            commands::settings::delete_bricklink_store_item,
            commands::settings::lookup_bricklink_stock_price,
            commands::settings::lookup_bricklink_supersets,
            commands::settings::list_bricklink_feedback,
            commands::settings::list_bricklink_saved_feedback,
            commands::settings::list_bricklink_saved_ratings,
            commands::settings::fetch_bricklink_member_ratings,
            commands::settings::post_bricklink_feedback,
            commands::settings::reply_bricklink_feedback,
        ])
        .run(tauri::generate_context!())
        .expect("błąd startu aplikacji");
}

const WEBKIT_CACHE_LIMIT_BYTES: u64 = 150 * 1024 * 1024;

fn trim_webkit_cache(data_dir: &std::path::Path) {
    let cache = data_dir.join("WebKitCache");
    if dir_size(&cache) > WEBKIT_CACHE_LIMIT_BYTES {
        let _ = std::fs::remove_dir_all(&cache);
    }
}

fn dir_size(path: &std::path::Path) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            total = total.saturating_add(dir_size(&path));
        } else if let Ok(meta) = entry.metadata() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}
