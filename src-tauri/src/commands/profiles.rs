use crate::commands::{spawn_cmd, CommandError};
use crate::db::profiles::{self, ProfileSummary};
use crate::db::Database;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

pub struct ProfileRuntime {
    pub active_id: Mutex<Option<String>>,
}

impl ProfileRuntime {
    pub fn new() -> Self {
        Self {
            active_id: Mutex::new(None),
        }
    }
}

fn dirs(app: &AppHandle) -> Result<(std::path::PathBuf, std::path::PathBuf), CommandError> {
    let data_dir = app.path().app_data_dir().map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    let config_dir = app.path().app_config_dir().map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    Ok((config_dir, data_dir))
}

#[tauri::command]
pub fn prepare_profiles(app: AppHandle) -> Result<Vec<ProfileSummary>, CommandError> {
    let (config_dir, data_dir) = dirs(&app)?;
    std::fs::create_dir_all(&config_dir).map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    std::fs::create_dir_all(&data_dir).map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    crate::db::layout::consume_reset_deletes(&config_dir).map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    profiles::prepare(&config_dir, &data_dir).map_err(CommandError::from)
}

#[tauri::command]
pub fn list_profiles(app: AppHandle) -> Result<Vec<ProfileSummary>, CommandError> {
    let (config_dir, _) = dirs(&app)?;
    profiles::list(&config_dir).map_err(CommandError::from)
}

#[tauri::command]
pub fn create_profile(app: AppHandle, name: String) -> Result<ProfileSummary, CommandError> {
    let (config_dir, data_dir) = dirs(&app)?;
    profiles::create(&config_dir, &data_dir, &name).map_err(CommandError::from)
}

#[tauri::command]
pub fn rename_profile(app: AppHandle, id: String, name: String) -> Result<(), CommandError> {
    let (config_dir, _) = dirs(&app)?;
    profiles::rename(&config_dir, &id, &name).map_err(CommandError::from)
}

#[tauri::command]
pub fn delete_profile(
    app: AppHandle,
    db: State<'_, Database>,
    runtime: State<'_, ProfileRuntime>,
    id: String,
    password: Option<String>,
    delete_backups: bool,
) -> Result<(), CommandError> {
    let (config_dir, _) = dirs(&app)?;
    profiles::verify_open(&config_dir, &id, password.as_deref())?;
    let active = runtime
        .active_id
        .lock()
        .map_err(|_| CommandError {
            message: "mutex profilu".into(),
        })?
        .clone();
    if active.as_deref() == Some(id.as_str()) {
        crate::phone::stop_phone_bridge();
        db.close();
        *runtime.active_id.lock().map_err(|_| CommandError {
            message: "mutex profilu".into(),
        })? = None;
    }
    profiles::delete(&config_dir, &id, delete_backups).map_err(CommandError::from)
}

#[tauri::command]
pub fn open_profile(
    app: AppHandle,
    db: State<'_, Database>,
    runtime: State<'_, ProfileRuntime>,
    id: String,
    password: Option<String>,
) -> Result<ProfileSummary, CommandError> {
    let (config_dir, _) = dirs(&app)?;
    let profile = profiles::verify_open(&config_dir, &id, password.as_deref())?;
    crate::phone::stop_phone_bridge();
    db.close();
    let db_path = std::path::PathBuf::from(&profile.db_path);
    let secrets_dir = std::path::PathBuf::from(&profile.secrets_dir);
    let backups_dir = std::path::PathBuf::from(&profile.backups_dir);
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| CommandError {
            message: err.to_string(),
        })?;
    }
    std::fs::create_dir_all(&secrets_dir).map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    std::fs::create_dir_all(&backups_dir).map_err(|err| CommandError {
        message: err.to_string(),
    })?;
    let opened = Database::open_with_layout(&db_path, &secrets_dir, &backups_dir)?;
    if let Err(err) = opened.create_startup_backup() {
        eprintln!("auto-backup przy otwarciu profilu: {err}");
    }
    db.replace_with(opened)?;
    crate::db::layout::save(&config_dir, &profiles::paths_of(&profile))?;
    *runtime.active_id.lock().map_err(|_| CommandError {
        message: "mutex profilu".into(),
    })? = Some(profile.id.clone());
    Ok(profile.summary())
}

#[tauri::command]
pub fn close_profile(
    db: State<'_, Database>,
    runtime: State<'_, ProfileRuntime>,
) -> Result<(), CommandError> {
    crate::phone::stop_phone_bridge();
    db.close();
    *runtime.active_id.lock().map_err(|_| CommandError {
        message: "mutex profilu".into(),
    })? = None;
    Ok(())
}

#[tauri::command]
pub fn active_profile(
    app: AppHandle,
    runtime: State<'_, ProfileRuntime>,
) -> Result<Option<ProfileSummary>, CommandError> {
    let (config_dir, _) = dirs(&app)?;
    let id = runtime
        .active_id
        .lock()
        .map_err(|_| CommandError {
            message: "mutex profilu".into(),
        })?
        .clone();
    let Some(id) = id else {
        return Ok(None);
    };
    let profile = profiles::get(&config_dir, &id)?;
    Ok(Some(profile.summary()))
}

#[tauri::command]
pub fn set_profile_password(
    app: AppHandle,
    runtime: State<'_, ProfileRuntime>,
    password: String,
    current_password: Option<String>,
) -> Result<(), CommandError> {
    let (config_dir, _) = dirs(&app)?;
    let id = active_id(&runtime)?;
    profiles::set_password(
        &config_dir,
        &id,
        &password,
        current_password.as_deref(),
    )
    .map_err(CommandError::from)
}

#[tauri::command]
pub fn clear_profile_password(
    app: AppHandle,
    runtime: State<'_, ProfileRuntime>,
    current_password: String,
) -> Result<(), CommandError> {
    let (config_dir, _) = dirs(&app)?;
    let id = active_id(&runtime)?;
    profiles::clear_password(&config_dir, &id, &current_password).map_err(CommandError::from)
}

#[tauri::command]
pub fn check_profile_password(
    app: AppHandle,
    runtime: State<'_, ProfileRuntime>,
    password: String,
) -> Result<bool, CommandError> {
    let (config_dir, _) = dirs(&app)?;
    let id = active_id(&runtime)?;
    profiles::password_matches(&config_dir, &id, &password).map_err(CommandError::from)
}

fn hint_answer_ok(db_path: &str, secrets_dir: &str, backups_dir: &str, answer: &str) -> Result<(), CommandError> {
    let db = crate::db::Database::open_with_layout(db_path, secrets_dir, backups_dir)?;
    let ok = db.with_conn(|conn| crate::db::settings::hint_answer_matches(conn, answer))?;
    db.close();
    if ok {
        Ok(())
    } else {
        Err(CommandError {
            message: "Odpowiedź na pytanie pomocnicze jest nieprawidłowa".into(),
        })
    }
}

#[tauri::command]
pub fn profile_hint_question(
    app: AppHandle,
    db: State<'_, crate::db::Database>,
    runtime: State<'_, ProfileRuntime>,
    id: String,
) -> Result<Option<String>, CommandError> {
    let active = runtime.active_id.lock().ok().and_then(|guard| guard.clone());
    if active.as_deref() == Some(id.as_str()) {
        return db
            .with_conn(crate::db::settings::get_reset_hint_question)
            .map_err(CommandError::from);
    }
    let (config_dir, _) = dirs(&app)?;
    let profile = profiles::get(&config_dir, &id)?;
    let temp = crate::db::Database::open_with_layout(
        &profile.db_path,
        &profile.secrets_dir,
        &profile.backups_dir,
    )?;
    let question = temp.with_conn(crate::db::settings::get_reset_hint_question)?;
    temp.close();
    Ok(question)
}

#[tauri::command]
pub fn recover_profile_password(
    app: AppHandle,
    db: State<'_, crate::db::Database>,
    runtime: State<'_, ProfileRuntime>,
    id: String,
    answer: String,
    new_password: String,
) -> Result<(), CommandError> {
    let (config_dir, _) = dirs(&app)?;
    let active = runtime.active_id.lock().ok().and_then(|guard| guard.clone());
    let ok = if active.as_deref() == Some(id.as_str()) {
        db.with_conn(|conn| crate::db::settings::hint_answer_matches(conn, &answer))?
    } else {
        let profile = profiles::get(&config_dir, &id)?;
        hint_answer_ok(
            &profile.db_path,
            &profile.secrets_dir,
            &profile.backups_dir,
            &answer,
        )?;
        true
    };
    if !ok {
        return Err(CommandError {
            message: "Odpowiedź na pytanie pomocnicze jest nieprawidłowa".into(),
        });
    }
    profiles::replace_password(&config_dir, &id, &new_password).map_err(CommandError::from)
}

#[tauri::command]
pub fn set_profile_avatar(
    app: AppHandle,
    id: String,
    avatar: Option<String>,
) -> Result<ProfileSummary, CommandError> {
    let (config_dir, _) = dirs(&app)?;
    profiles::set_avatar(&config_dir, &id, avatar.as_deref()).map_err(CommandError::from)
}

#[tauri::command]
pub async fn set_profile_avatar_file(
    app: AppHandle,
    id: String,
    path: String,
) -> Result<ProfileSummary, CommandError> {
    let (config_dir, _) = dirs(&app)?;
    spawn_cmd(move || {
        profiles::set_avatar_file(&config_dir, &id, std::path::Path::new(&path))
            .map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub async fn read_profile_avatar(
    app: AppHandle,
    path: String,
) -> Result<profiles::AvatarPreview, CommandError> {
    let (config_dir, _) = dirs(&app)?;
    spawn_cmd(move || {
        profiles::read_avatar_preview(&config_dir, std::path::Path::new(&path))
            .map_err(CommandError::from)
    })
    .await
}

#[tauri::command]
pub fn check_hint_answer(db: State<'_, Database>, answer: String) -> Result<bool, CommandError> {
    db.with_conn(|conn| crate::db::settings::hint_answer_matches(conn, &answer))
        .map_err(CommandError::from)
}

#[tauri::command]
pub fn replace_reset_hint(
    db: State<'_, Database>,
    answer: String,
    question: String,
    new_answer: String,
) -> Result<(), CommandError> {
    let ok = db.with_conn(|conn| crate::db::settings::hint_answer_matches(conn, &answer))?;
    if !ok {
        return Err(CommandError {
            message: "Odpowiedź na pytanie pomocnicze jest nieprawidłowa".into(),
        });
    }
    db.with_conn(|conn| crate::db::settings::save_reset_hint(conn, &question, &new_answer))?;
    Ok(())
}

fn active_id(runtime: &ProfileRuntime) -> Result<String, CommandError> {
    runtime
        .active_id
        .lock()
        .map_err(|_| CommandError {
            message: "mutex profilu".into(),
        })?
        .clone()
        .ok_or_else(|| CommandError {
            message: "Najpierw wybierz profil".into(),
        })
}
