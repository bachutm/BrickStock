use crate::commands::{spawn_cmd, CommandError};
use crate::db::{
    backup::{AppFile, ApplyPathsResult, BackupInfo, DataPaths},
    Database,
};
use crate::services::backup;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
pub fn data_paths(db: State<'_, Database>) -> Result<DataPaths, CommandError> {
    Ok(backup::data_paths(&db))
}

#[tauri::command]
pub async fn export_database(
    app: AppHandle,
    path: String,
    password: String,
    ui_settings: Option<String>,
) -> Result<BackupInfo, CommandError> {
    let extras = {
        let runtime = app.state::<crate::commands::profiles::ProfileRuntime>();
        require_profile_password(&app, &runtime, &password)?;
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
        let profile = crate::db::profiles::get(&config_dir, &id).map_err(CommandError::from)?;
        let avatar_file = profile.avatar.as_ref().and_then(|avatar| {
            let path = std::path::PathBuf::from(avatar);
            path.is_file().then_some(path)
        });
        crate::db::backup::ProfileZipExtras {
            name: profile.name,
            avatar: profile.avatar.filter(|avatar| avatar.len() <= 2),
            avatar_file,
            ui_settings,
        }
    };
    spawn_cmd(move || {
        let db = app.state::<Database>();
        backup::export_database(&db, path, password, Some(&extras))
    })
    .await
}

#[tauri::command]
pub async fn create_local_backup(app: AppHandle) -> Result<BackupInfo, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        backup::create_local_backup(&db)
    })
    .await
}

#[tauri::command]
pub async fn create_auto_backup(app: AppHandle) -> Result<BackupInfo, CommandError> {
    spawn_cmd(move || {
        let db = app.state::<Database>();
        backup::create_auto_backup(&db)
    })
    .await
}

#[tauri::command]
pub fn list_local_backups(db: State<'_, Database>) -> Result<Vec<BackupInfo>, CommandError> {
    Ok(backup::list_local_backups(&db)?)
}

#[tauri::command]
pub fn delete_local_backup(db: State<'_, Database>, path: String) -> Result<(), CommandError> {
    Ok(backup::delete_local_backup(&db, path)?)
}

#[tauri::command]
pub async fn restore_database(
    app: AppHandle,
    path: String,
    password: String,
) -> Result<Option<String>, CommandError> {
    let (config_dir, _) = app_dirs(&app)?;
    let id = app
        .state::<crate::commands::profiles::ProfileRuntime>()
        .active_id
        .lock()
        .map_err(|_| CommandError {
            message: "mutex profilu".into(),
        })?
        .clone();
    spawn_cmd(move || {
        let db = app.state::<Database>();
        let profile = id.as_deref().map(|id| (config_dir.as_path(), id));
        backup::restore_database(&db, path, password, profile)
    })
    .await
}

fn require_profile_password(
    app: &AppHandle,
    runtime: &crate::commands::profiles::ProfileRuntime,
    password: &str,
) -> Result<(), CommandError> {
    let config_dir = app.path().app_config_dir().map_err(|err| CommandError {
        message: err.to_string(),
    })?;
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
    let profile = crate::db::profiles::get(&config_dir, &id).map_err(CommandError::from)?;
    if !profile.has_password {
        return Err(CommandError {
            message: "Najpierw ustaw hasło profilu".into(),
        });
    }
    crate::db::profiles::verify_open(&config_dir, &id, Some(password)).map_err(CommandError::from)?;
    Ok(())
}

fn app_dirs(app: &AppHandle) -> Result<(std::path::PathBuf, std::path::PathBuf), CommandError> {
    let data_dir = app.path().app_data_dir().map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    let config_dir = app.path().app_config_dir().map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    Ok((config_dir, data_dir))
}

#[tauri::command]
pub fn list_app_files(app: AppHandle, db: State<'_, Database>) -> Result<Vec<AppFile>, CommandError> {
    let (config_dir, data_dir) = app_dirs(&app)?;
    crate::db::backup::list_app_files(&db, &config_dir, &data_dir).map_err(CommandError::from)
}

fn require_reset_password(db: &Database, password: &str) -> Result<(), CommandError> {
    if !crate::services::settings::has_reset_password(db).map_err(CommandError::from)? {
        return Err(CommandError {
            message: "Najpierw ustaw hasło resetu".into(),
        });
    }
    if !crate::services::settings::check_reset_password(db, password.to_string())
        .map_err(CommandError::from)?
    {
        return Err(CommandError {
            message: "Nieprawidłowe hasło resetu".into(),
        });
    }
    Ok(())
}

#[tauri::command]
pub fn delete_app_file(
    app: AppHandle,
    db: State<'_, Database>,
    path: String,
    password: String,
) -> Result<(), CommandError> {
    require_reset_password(&db, &password)?;
    let (config_dir, data_dir) = app_dirs(&app)?;
    let target = std::path::PathBuf::from(&path);
    let live = db.db_path();
    let key = db.secrets_dir().join("account.key");
    crate::db::backup::delete_app_file(&db, &config_dir, &data_dir, &target)
        .map_err(CommandError::from)?;
    if target == live || target == key {
        db.close();
    }
    Ok(())
}

#[tauri::command]
pub fn delete_all_app_files(
    app: AppHandle,
    db: State<'_, Database>,
    password: String,
) -> Result<(), CommandError> {
    require_reset_password(&db, &password)?;
    let (config_dir, data_dir) = app_dirs(&app)?;
    crate::db::backup::delete_all_app_files(&db, &config_dir, &data_dir)
        .map_err(CommandError::from)?;
    db.close();
    Ok(())
}

#[tauri::command]
pub fn set_backups_dir(
    db: State<'_, Database>,
    path: Option<String>,
) -> Result<String, CommandError> {
    Ok(backup::set_backups_dir(&db, path)?)
}

#[tauri::command]
pub fn set_catalog_images_dir(
    db: State<'_, Database>,
    path: Option<String>,
) -> Result<String, CommandError> {
    Ok(db
        .set_catalog_images_dir(path.as_deref())
        .map(|dir| dir.display().to_string())?)
}

#[tauri::command]
pub fn set_accounting_docs_dir(
    db: State<'_, Database>,
    path: Option<String>,
) -> Result<String, CommandError> {
    Ok(db
        .set_accounting_docs_dir(path.as_deref())
        .map(|dir| dir.display().to_string())?)
}

#[tauri::command]
pub fn get_backup_keep(db: State<'_, Database>) -> Result<i64, CommandError> {
    Ok(db.with_conn(crate::db::settings::get_backup_keep)?)
}

#[tauri::command]
pub fn set_backup_keep(db: State<'_, Database>, keep: i64) -> Result<i64, CommandError> {
    Ok(db.with_conn(|conn| crate::db::settings::set_backup_keep(conn, keep))?)
}

#[tauri::command]
pub async fn apply_data_paths(
    app: AppHandle,
    db_path: String,
    secrets_dir: String,
    backups_dir: String,
) -> Result<ApplyPathsResult, CommandError> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|err| CommandError {
            message: err.to_string(),
        })?;
    spawn_cmd(move || {
        let db = app.state::<Database>();
        let result = backup::apply_data_paths(
            &db,
            &config_dir,
            db_path,
            secrets_dir,
            backups_dir,
        )?;
        if result.needs_relaunch {
            let opened = Database::open_with_layout(
                &result.db_path,
                &result.secrets_dir,
                &result.backups_dir,
            )?;
            db.replace_with(opened)?;
        }
        Ok::<_, CommandError>(result)
    })
    .await
}

#[tauri::command]
pub async fn apply_data_root(
    app: AppHandle,
    root: String,
) -> Result<ApplyPathsResult, CommandError> {
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|err| CommandError {
            message: err.to_string(),
        })?;
    spawn_cmd(move || {
        let db = app.state::<Database>();
        let result = backup::apply_data_root(&db, &config_dir, root)?;
        if result.needs_relaunch {
            let opened = Database::open_with_layout(
                &result.db_path,
                &result.secrets_dir,
                &result.backups_dir,
            )?;
            db.replace_with(opened)?;
        }
        Ok::<_, CommandError>(result)
    })
    .await
}
