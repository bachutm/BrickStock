//! Lokalne profile. Metadane są poza bazą kolekcji.
//! Istniejący `warehouse.sqlite` zostaje bazą profilu „Domyślny” — bez kopiowania rekordów.

use super::layout::{self, StoredPaths};
use super::settings::{hash_password, verify_stored_password};
use super::DbError;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const INDEX_NAME: &str = "profiles.json";
const DEFAULT_NAME: &str = "Domyślny";
const MIN_PASSWORD: usize = 8;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRecord {
    pub id: String,
    pub name: String,
    pub db_path: String,
    pub secrets_dir: String,
    pub backups_dir: String,
    pub has_password: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    password_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileIndex {
    profiles: Vec<ProfileRecord>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSummary {
    pub id: String,
    pub name: String,
    pub has_password: bool,
    pub avatar: Option<String>,
}

impl ProfileRecord {
    pub(crate) fn summary(&self) -> ProfileSummary {
        ProfileSummary {
            id: self.id.clone(),
            name: self.name.clone(),
            has_password: self.password_hash.is_some(),
            avatar: self.avatar.clone(),
        }
    }
}

pub fn index_path(config_dir: &Path) -> PathBuf {
    config_dir.join(INDEX_NAME)
}

pub fn index_exists(config_dir: &Path) -> bool {
    index_path(config_dir).is_file()
}

fn backup_index_path(config_dir: &Path) -> PathBuf {
    config_dir.join("profiles.json.bak")
}

fn new_id() -> String {
    let mut bytes = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    )
}

fn clean_name(name: &str) -> Result<String, DbError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 40 {
        return Err(DbError::Business("Nazwa profilu: 1–40 znaków".into()));
    }
    Ok(name.to_string())
}

fn read_index(path: &Path) -> Result<ProfileIndex, DbError> {
    let raw = std::fs::read_to_string(path)?;
    serde_json::from_str(&raw).map_err(|_| {
        DbError::Business(
            "Nie można odczytać listy profili. Istniejąca baza nie została ruszona.".into(),
        )
    })
}

fn load_index(config_dir: &Path) -> Result<ProfileIndex, DbError> {
    let path = index_path(config_dir);
    match read_index(&path) {
        Ok(index) => Ok(index),
        Err(err) => {
            let bak = backup_index_path(config_dir);
            if bak.is_file() {
                if let Ok(index) = read_index(&bak) {
                    return Ok(index);
                }
            }
            Err(err)
        }
    }
}

fn save_index(config_dir: &Path, index: &ProfileIndex) -> Result<(), DbError> {
    std::fs::create_dir_all(config_dir)?;
    let path = index_path(config_dir);
    if path.is_file() {
        let _ = std::fs::copy(&path, backup_index_path(config_dir));
    }
    let json = serde_json::to_vec_pretty(index)
        .map_err(|_| DbError::Business("Nie udało się zapisać profili".into()))?;
    layout::write_atomic(&path, &json)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn copy_if_file(src: &Path, dest: &Path) -> Result<(), DbError> {
    if src.is_file() {
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::copy(src, dest)?;
    }
    Ok(())
}

/// Kopia plików bazy przed pierwszym zapisem profiles.json. Nie otwiera SQLite.
fn backup_existing_db(db_path: &Path, backups_dir: &Path) -> Result<Option<PathBuf>, DbError> {
    if !db_path.is_file() {
        return Ok(None);
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dir = backups_dir.join(format!("before-profiles-{stamp}"));
    std::fs::create_dir_all(&dir)?;
    let dest = dir.join(
        db_path
            .file_name()
            .unwrap_or_else(|| std::ffi::OsStr::new("warehouse.sqlite")),
    );
    std::fs::copy(db_path, &dest)?;
    let raw = db_path.display().to_string();
    copy_if_file(
        &PathBuf::from(format!("{raw}-wal")),
        &dir.join(format!(
            "{}-wal",
            dest.file_name().and_then(|n| n.to_str()).unwrap_or("warehouse.sqlite")
        )),
    )?;
    copy_if_file(
        &PathBuf::from(format!("{raw}-shm")),
        &dir.join(format!(
            "{}-shm",
            dest.file_name().and_then(|n| n.to_str()).unwrap_or("warehouse.sqlite")
        )),
    )?;
    Ok(Some(dir))
}

/// Pierwszy start: jeden profil wskazuje dotychczasową bazę. Kolejne starty nic nie dopisują.
pub fn prepare(config_dir: &Path, data_dir: &Path) -> Result<Vec<ProfileSummary>, DbError> {
    if index_exists(config_dir) {
        return Ok(list(config_dir)?);
    }
    let layout = layout::resolve(config_dir, data_dir);
    let db_path = PathBuf::from(&layout.db_path);
    let backups_dir = PathBuf::from(&layout.backups_dir);
    if db_path.is_file() {
        backup_existing_db(&db_path, &backups_dir).map_err(|err| {
            DbError::Business(format!(
                "Nie udało się zrobić kopii bazy przed profilami: {err}. Baza nie została zmieniona."
            ))
        })?;
    } else {
        // Brak bazy i brak listy: użytkownik sam tworzy pierwszy profil.
        save_index(
            config_dir,
            &ProfileIndex {
                profiles: Vec::new(),
            },
        )?;
        return list(config_dir);
    }
    let record = ProfileRecord {
        id: new_id(),
        name: DEFAULT_NAME.into(),
        db_path: layout.db_path,
        secrets_dir: layout.secrets_dir,
        backups_dir: layout.backups_dir,
        has_password: false,
        avatar: None,
        password_hash: None,
    };
    let index = ProfileIndex {
        profiles: vec![record],
    };
    save_index(config_dir, &index).map_err(|err| {
        DbError::Business(format!(
            "Nie udało się zapisać profili: {err}. Istniejąca baza nie została zmieniona."
        ))
    })?;
    list(config_dir)
}

pub fn list(config_dir: &Path) -> Result<Vec<ProfileSummary>, DbError> {
    let index = load_index(config_dir)?;
    Ok(index.profiles.iter().map(ProfileRecord::summary).collect())
}

pub fn get(config_dir: &Path, id: &str) -> Result<ProfileRecord, DbError> {
    load_index(config_dir)?
        .profiles
        .into_iter()
        .find(|profile| profile.id == id)
        .ok_or_else(|| DbError::Business("Nie ma takiego profilu".into()))
}

pub fn id_for_db(config_dir: &Path, db_path: &Path) -> Result<Option<String>, DbError> {
    if !index_exists(config_dir) {
        return Ok(None);
    }
    Ok(load_index(config_dir)?
        .profiles
        .into_iter()
        .find(|profile| same_file(Path::new(&profile.db_path), db_path))
        .map(|profile| profile.id))
}

/// Zdejmuje profil z listy. Plików otwartej bazy nie rusza — kasuje je następny start.
pub fn drop_open_profile(config_dir: &Path, id: &str) -> Result<(), DbError> {
    let mut index = load_index(config_dir)?;
    let Some(pos) = index.profiles.iter().position(|profile| profile.id == id) else {
        return Ok(());
    };
    let profile = index.profiles.remove(pos);
    remove_custom_avatar(config_dir, &profile);
    save_index(config_dir, &index)
}

pub fn create(
    config_dir: &Path,
    data_dir: &Path,
    name: &str,
) -> Result<ProfileSummary, DbError> {
    let name = clean_name(name)?;
    let mut index = load_index(config_dir)?;
    if index
        .profiles
        .iter()
        .any(|profile| profile.name.eq_ignore_ascii_case(&name))
    {
        return Err(DbError::Business("Profil o tej nazwie już jest".into()));
    }
    let id = new_id();
    let root = data_dir.join("profiles").join(&id);
    let secrets = config_dir.join("profiles").join(&id).join("secrets");
    let backups = root.join("backups");
    std::fs::create_dir_all(&secrets)?;
    std::fs::create_dir_all(&backups)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&secrets, std::fs::Permissions::from_mode(0o700));
    }
    let record = ProfileRecord {
        id: id.clone(),
        name,
        db_path: root.join("warehouse.sqlite").display().to_string(),
        secrets_dir: secrets.display().to_string(),
        backups_dir: backups.display().to_string(),
        has_password: false,
        avatar: None,
        password_hash: None,
    };
    let summary = record.summary();
    index.profiles.push(record);
    save_index(config_dir, &index)?;
    Ok(summary)
}

pub fn rename(config_dir: &Path, id: &str, name: &str) -> Result<(), DbError> {
    let name = clean_name(name)?;
    let mut index = load_index(config_dir)?;
    if index
        .profiles
        .iter()
        .any(|profile| profile.id != id && profile.name.eq_ignore_ascii_case(&name))
    {
        return Err(DbError::Business("Profil o tej nazwie już jest".into()));
    }
    let profile = index
        .profiles
        .iter_mut()
        .find(|profile| profile.id == id)
        .ok_or_else(|| DbError::Business("Nie ma takiego profilu".into()))?;
    profile.name = name;
    save_index(config_dir, &index)
}

fn password_ok(password: &str) -> Result<&str, DbError> {
    let password = password.trim();
    if password.len() < MIN_PASSWORD {
        return Err(DbError::Business(
            "Hasło profilu musi mieć co najmniej 8 znaków".into(),
        ));
    }
    Ok(password)
}

pub fn set_password(
    config_dir: &Path,
    id: &str,
    password: &str,
    current: Option<&str>,
) -> Result<(), DbError> {
    let password = password_ok(password)?;
    let mut index = load_index(config_dir)?;
    let profile = index
        .profiles
        .iter_mut()
        .find(|profile| profile.id == id)
        .ok_or_else(|| DbError::Business("Nie ma takiego profilu".into()))?;
    if let Some(stored) = profile.password_hash.as_deref() {
        let current = current.unwrap_or("");
        if !verify_stored_password(stored, current.trim()) {
            return Err(DbError::Business("Obecne hasło profilu jest nieprawidłowe".into()));
        }
    }
    profile.password_hash = Some(hash_password(password)?);
    profile.has_password = true;
    save_index(config_dir, &index)
}

/// Nowe hasło po dobrej odpowiedzi na pytanie. Starego hasła nie wymaga.
pub fn replace_password(config_dir: &Path, id: &str, password: &str) -> Result<(), DbError> {
    let password = password_ok(password)?;
    let mut index = load_index(config_dir)?;
    let profile = index
        .profiles
        .iter_mut()
        .find(|profile| profile.id == id)
        .ok_or_else(|| DbError::Business("Nie ma takiego profilu".into()))?;
    profile.password_hash = Some(hash_password(password)?);
    profile.has_password = true;
    save_index(config_dir, &index)
}

pub fn password_matches(config_dir: &Path, id: &str, password: &str) -> Result<bool, DbError> {
    let profile = get(config_dir, id)?;
    Ok(profile
        .password_hash
        .as_deref()
        .is_some_and(|stored| verify_stored_password(stored, password.trim())))
}

pub fn clear_password(config_dir: &Path, id: &str, current: &str) -> Result<(), DbError> {
    let mut index = load_index(config_dir)?;
    let profile = index
        .profiles
        .iter_mut()
        .find(|profile| profile.id == id)
        .ok_or_else(|| DbError::Business("Nie ma takiego profilu".into()))?;
    let Some(stored) = profile.password_hash.as_deref() else {
        return Ok(());
    };
    if !verify_stored_password(stored, current.trim()) {
        return Err(DbError::Business("Obecne hasło profilu jest nieprawidłowe".into()));
    }
    profile.password_hash = None;
    profile.has_password = false;
    save_index(config_dir, &index)
}

pub fn verify_open(config_dir: &Path, id: &str, password: Option<&str>) -> Result<ProfileRecord, DbError> {
    let profile = get(config_dir, id)?;
    match profile.password_hash.as_deref() {
        None => Ok(profile),
        Some(stored) => {
            let password = password.unwrap_or("");
            if verify_stored_password(stored, password.trim()) {
                Ok(profile)
            } else {
                Err(DbError::Business("Hasło profilu jest nieprawidłowe".into()))
            }
        }
    }
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(left), Ok(right)) => left == right,
        _ => a == b,
    }
}

pub fn retarget_db(
    config_dir: &Path,
    old_db: &Path,
    new_db: &Path,
    secrets_dir: &Path,
    backups_dir: &Path,
) -> Result<(), DbError> {
    if !index_exists(config_dir) {
        return Ok(());
    }
    let mut index = load_index(config_dir)?;
    let Some(profile) = index
        .profiles
        .iter_mut()
        .find(|profile| same_file(Path::new(&profile.db_path), old_db))
    else {
        return Ok(());
    };
    profile.db_path = new_db.display().to_string();
    profile.secrets_dir = secrets_dir.display().to_string();
    profile.backups_dir = backups_dir.display().to_string();
    save_index(config_dir, &index)
}

fn owned_by_other(index: &ProfileIndex, id: &str, path: &Path) -> bool {
    index.profiles.iter().any(|profile| {
        profile.id != id
            && (same_file(Path::new(&profile.db_path), path)
                || same_file(Path::new(&profile.secrets_dir), path)
                || same_file(Path::new(&profile.backups_dir), path))
    })
}

fn remove_empty_dir(path: &Path) {
    if path.is_dir()
        && std::fs::read_dir(path)
            .map(|mut entries| entries.next().is_none())
            .unwrap_or(false)
    {
        let _ = std::fs::remove_dir(path);
    }
}

/// Usuwa pliki jednego profilu. Ścieżek innego profilu nie rusza.
pub fn delete(config_dir: &Path, id: &str, delete_backups: bool) -> Result<(), DbError> {
    let mut index = load_index(config_dir)?;
    let Some(pos) = index.profiles.iter().position(|profile| profile.id == id) else {
        return Err(DbError::Business("Nie ma takiego profilu".into()));
    };
    let profile = index.profiles[pos].clone();
    let db = PathBuf::from(&profile.db_path);
    if owned_by_other(&index, id, &db) {
        return Err(DbError::Business(
            "Ta baza należy też do innego profilu. Nic nie usunięto.".into(),
        ));
    }
    for sidecar in layout::db_sidecars(&db) {
        if sidecar.is_file() {
            std::fs::remove_file(&sidecar)?;
        }
    }
    if let Some(parent) = db.parent() {
        let parent_shared = index.profiles.iter().any(|other| {
            other.id != id && Path::new(&other.db_path).parent() == Some(parent)
        });
        if !parent_shared {
            let _ = std::fs::remove_dir_all(parent.join("catalog-images"));
            let _ = std::fs::remove_dir_all(parent.join("accounting-docs"));
        }
    }
    let secrets = PathBuf::from(&profile.secrets_dir);
    if secrets.is_dir() && !owned_by_other(&index, id, &secrets) {
        std::fs::remove_dir_all(&secrets)?;
    }
    let backups = PathBuf::from(&profile.backups_dir);
    if delete_backups && backups.is_dir() && !owned_by_other(&index, id, &backups) {
        std::fs::remove_dir_all(&backups)?;
    }
    remove_custom_avatar(config_dir, &profile);
    if let Some(parent) = db.parent() {
        remove_empty_dir(parent);
    }
    if let Some(parent) = secrets.parent() {
        remove_empty_dir(parent);
    }
    index.profiles.remove(pos);
    save_index(config_dir, &index)
}

const AVATAR_PRESETS: [&str; 4] = ["1", "2", "3", "4"];
const AVATAR_MAX_BYTES: usize = 20_000_000;
const AVATAR_SIZE: u32 = 256;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AvatarPreview {
    pub mime_type: String,
    pub data_base64: String,
}

fn avatar_dir(config_dir: &Path) -> PathBuf {
    config_dir.join("profile-avatars")
}

fn remove_custom_avatar(config_dir: &Path, profile: &ProfileRecord) {
    let Some(avatar) = profile.avatar.as_deref() else {
        return;
    };
    if AVATAR_PRESETS.contains(&avatar) {
        return;
    }
    let path = PathBuf::from(avatar);
    if path.starts_with(avatar_dir(config_dir)) && path.is_file() {
        let _ = std::fs::remove_file(path);
    }
}

pub fn set_avatar(config_dir: &Path, id: &str, avatar: Option<&str>) -> Result<ProfileSummary, DbError> {
    let mut index = load_index(config_dir)?;
    let profile = index
        .profiles
        .iter_mut()
        .find(|profile| profile.id == id)
        .ok_or_else(|| DbError::Business("Nie ma takiego profilu".into()))?;
    match avatar.map(str::trim).filter(|value| !value.is_empty()) {
        None => {
            remove_custom_avatar(config_dir, profile);
            profile.avatar = None;
        }
        Some(preset) if AVATAR_PRESETS.contains(&preset) => {
            remove_custom_avatar(config_dir, profile);
            profile.avatar = Some(preset.to_string());
        }
        Some(_) => {
            return Err(DbError::Business("Nieznany avatar".into()));
        }
    }
    let summary = profile.summary();
    save_index(config_dir, &index)?;
    Ok(summary)
}

fn is_margin_pixel(pixel: image::Rgba<u8>, background: image::Rgba<u8>) -> bool {
    if pixel[3] < 16 {
        return true;
    }
    pixel[0].abs_diff(background[0]) <= 18
        && pixel[1].abs_diff(background[1]) <= 18
        && pixel[2].abs_diff(background[2]) <= 18
}

fn content_box(img: &image::RgbaImage) -> (u32, u32, u32, u32) {
    let (width, height) = img.dimensions();
    if width == 0 || height == 0 {
        return (0, 0, width, height);
    }
    let background = *img.get_pixel(0, 0);
    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0;
    let mut max_y = 0;
    for y in 0..height {
        for x in 0..width {
            if is_margin_pixel(*img.get_pixel(x, y), background) {
                continue;
            }
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }
    if min_x > max_x || min_y > max_y {
        return (0, 0, width, height);
    }
    let pad_x = ((max_x - min_x + 1) / 20).max(1);
    let pad_y = ((max_y - min_y + 1) / 20).max(1);
    let left = min_x.saturating_sub(pad_x);
    let top = min_y.saturating_sub(pad_y);
    let right = (max_x + pad_x + 1).min(width);
    let bottom = (max_y + pad_y + 1).min(height);
    (left, top, right - left, bottom - top)
}

fn shrink_for_scan(decoded: image::DynamicImage) -> image::RgbaImage {
    let max_side = decoded.width().max(decoded.height());
    if max_side <= 512 {
        return decoded.to_rgba8();
    }
    let scale = 512.0 / max_side as f32;
    let width = ((decoded.width() as f32) * scale).round().max(1.0) as u32;
    let height = ((decoded.height() as f32) * scale).round().max(1.0) as u32;
    decoded
        .resize_exact(width, height, image::imageops::FilterType::Nearest)
        .to_rgba8()
}

fn avatar_mime(path: &Path, bytes: &[u8]) -> &'static str {
    let ext = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();
    if ext == "png" || bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else if ext == "gif" || bytes.starts_with(b"GIF8") {
        "image/gif"
    } else if ext == "webp" {
        "image/webp"
    } else {
        "image/jpeg"
    }
}

pub fn normalize_avatar(bytes: &[u8]) -> Result<(Vec<u8>, &'static str), DbError> {
    let decoded = image::load_from_memory(bytes)
        .map_err(|_| DbError::Business("Nie można odczytać avatara".into()))?;
    let rgba = shrink_for_scan(decoded);
    let (left, top, crop_w, crop_h) = content_box(&rgba);
    let cropped = image::imageops::crop_imm(&rgba, left, top, crop_w.max(1), crop_h.max(1)).to_image();
    let side = cropped.width().max(cropped.height()).max(1);
    let background = *rgba.get_pixel(0, 0);
    let mut square = image::RgbaImage::from_pixel(side, side, background);
    let offset_x = (side - cropped.width()) / 2;
    let offset_y = (side - cropped.height()) / 2;
    image::imageops::overlay(&mut square, &cropped, i64::from(offset_x), i64::from(offset_y));
    let resized = image::imageops::resize(
        &square,
        AVATAR_SIZE,
        AVATAR_SIZE,
        image::imageops::FilterType::Triangle,
    );
    let has_alpha = resized.pixels().any(|pixel| pixel[3] < 250);
    let mut out = Vec::new();
    if has_alpha {
        image::DynamicImage::ImageRgba8(resized)
            .write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png)
            .map_err(|_| DbError::Business("Nie można zapisać avatara".into()))?;
        Ok((out, "image/png"))
    } else {
        image::DynamicImage::ImageRgba8(resized)
            .to_rgb8()
            .write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Jpeg)
            .map_err(|_| DbError::Business("Nie można zapisać avatara".into()))?;
        Ok((out, "image/jpeg"))
    }
}

pub fn read_avatar_preview(config_dir: &Path, path: &Path) -> Result<AvatarPreview, DbError> {
    let dir = avatar_dir(config_dir);
    let canon = path
        .canonicalize()
        .map_err(|_| DbError::Business("Nie ma pliku avatara".into()))?;
    let dir_canon = dir
        .canonicalize()
        .map_err(|_| DbError::Business("Nie ma pliku avatara".into()))?;
    if !canon.starts_with(&dir_canon) || !canon.is_file() {
        return Err(DbError::Business("Nie ma pliku avatara".into()));
    }
    let bytes = std::fs::read(&canon)?;
    if let Ok(img) = image::load_from_memory(&bytes) {
        if img.width() <= AVATAR_SIZE && img.height() <= AVATAR_SIZE {
            return Ok(AvatarPreview {
                mime_type: avatar_mime(&canon, &bytes).to_string(),
                data_base64: base64::Engine::encode(
                    &base64::engine::general_purpose::STANDARD,
                    bytes,
                ),
            });
        }
    }
    let (preview, mime) = normalize_avatar(&bytes)?;
    Ok(AvatarPreview {
        mime_type: mime.to_string(),
        data_base64: base64::Engine::encode(&base64::engine::general_purpose::STANDARD, preview),
    })
}

pub fn set_avatar_file(config_dir: &Path, id: &str, source: &Path) -> Result<ProfileSummary, DbError> {
    let ext = source
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif") {
        return Err(DbError::Business("Avatar: png, jpg, webp albo gif".into()));
    }
    let bytes = std::fs::read(source)?;
    if bytes.len() > AVATAR_MAX_BYTES {
        return Err(DbError::Business("Avatar może mieć najwyżej 20 MB".into()));
    }
    let (normalized, mime) = normalize_avatar(&bytes)?;
    let stored_ext = if mime == "image/png" { "png" } else { "jpg" };
    let dir = avatar_dir(config_dir);
    std::fs::create_dir_all(&dir)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|value| value.as_millis())
        .unwrap_or(0);
    let mut dest = dir.join(format!("{id}-{stamp}.{stored_ext}"));
    let mut n = 0u32;
    while dest.exists() {
        n += 1;
        dest = dir.join(format!("{id}-{stamp}-{n}.{stored_ext}"));
    }
    layout::write_atomic(&dest, &normalized)?;
    let mut index = load_index(config_dir)?;
    let profile = index
        .profiles
        .iter_mut()
        .find(|profile| profile.id == id)
        .ok_or_else(|| DbError::Business("Nie ma takiego profilu".into()))?;
    remove_custom_avatar(config_dir, profile);
    profile.avatar = Some(dest.display().to_string());
    let summary = profile.summary();
    save_index(config_dir, &index)?;
    Ok(summary)
}

pub fn paths_of(profile: &ProfileRecord) -> StoredPaths {
    StoredPaths {
        db_path: profile.db_path.clone(),
        secrets_dir: profile.secrets_dir.clone(),
        backups_dir: profile.backups_dir.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::settings::{
        has_reset_password, hint_answer_matches, save_reset_hint, set_reset_password,
        verify_reset_password,
    };
    use crate::db::Database;
    use rusqlite::Connection;
    use tempfile::tempdir;

    fn seed_collection(db_path: &Path) -> (i64, String) {
        let db = Database::open(db_path).unwrap();
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO products (sku, name, product_type) VALUES ('75301', 'X-Wing', 'SET')",
                [],
            )?;
            let product_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (?1, '75301.001', 12000)",
                [product_id],
            )?;
            let item_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO purchases (purchase_date, vendor) VALUES ('2026-01-02', 'Sklep')",
                [],
            )?;
            let purchase_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO purchase_items (purchase_id, product_id, inventory_item_id, unit_cost_grosze)
                 VALUES (?1, ?2, ?3, 12000)",
                [purchase_id, product_id, item_id],
            )?;
            conn.execute(
                "INSERT INTO sales (sale_date, channel) VALUES ('2026-02-03', 'OLX')",
                [],
            )?;
            let sale_id = conn.last_insert_rowid();
            conn.execute(
                "INSERT INTO sale_items (sale_id, inventory_item_id, sale_price_grosze, result_grosze)
                 VALUES (?1, ?2, 15000, 3000)",
                [sale_id, item_id],
            )?;
            conn.execute(
                "INSERT INTO inventory_photos (inventory_item_id, file_name, mime_type, bytes)
                 VALUES (?1, 'a.jpg', 'image/jpeg', X'010203')",
                [item_id],
            )?;
            Ok(())
        })
        .unwrap();
        let id = db
            .with_conn(|conn| {
                conn.query_row(
                    "SELECT id, instance_number FROM inventory_items",
                    [],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                )
                .map_err(DbError::from)
            })
            .unwrap();
        drop(db);
        id
    }

    fn counts(db_path: &Path) -> (i64, i64, i64, i64) {
        let conn = Connection::open(db_path).unwrap();
        let items: i64 = conn
            .query_row("SELECT COUNT(*) FROM inventory_items", [], |row| row.get(0))
            .unwrap();
        let purchases: i64 = conn
            .query_row("SELECT COUNT(*) FROM purchases", [], |row| row.get(0))
            .unwrap();
        let sales: i64 = conn
            .query_row("SELECT COUNT(*) FROM sales", [], |row| row.get(0))
            .unwrap();
        let photos: i64 = conn
            .query_row("SELECT COUNT(*) FROM inventory_photos", [], |row| row.get(0))
            .unwrap();
        (items, purchases, sales, photos)
    }

    #[test]
    fn existing_db_becomes_default_without_rewriting_rows() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        let db_path = data.join("warehouse.sqlite");
        let (item_id, instance) = seed_collection(&db_path);
        let before = counts(&db_path);

        let listed = prepare(&config, &data).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "Domyślny");
        assert!(!listed[0].has_password);
        let profile = get(&config, &listed[0].id).unwrap();
        assert_eq!(PathBuf::from(&profile.db_path), db_path);
        assert!(db_path.is_file());
        assert_eq!(counts(&db_path), before);

        let opened = Database::open(&profile.db_path).unwrap();
        opened
            .with_conn(|conn| {
                let (id, number): (i64, String) = conn.query_row(
                    "SELECT id, instance_number FROM inventory_items",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )?;
                assert_eq!(id, item_id);
                assert_eq!(number, instance);
                let purchases: i64 =
                    conn.query_row("SELECT COUNT(*) FROM purchases", [], |row| row.get(0))?;
                let sales: i64 =
                    conn.query_row("SELECT COUNT(*) FROM sales", [], |row| row.get(0))?;
                let photos: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM inventory_photos WHERE bytes = X'010203'",
                    [],
                    |row| row.get(0),
                )?;
                assert_eq!(purchases, 1);
                assert_eq!(sales, 1);
                assert_eq!(photos, 1);
                Ok(())
            })
            .unwrap();

        let again = prepare(&config, &data).unwrap();
        assert_eq!(again.len(), 1);
        assert_eq!(again[0].id, listed[0].id);
        let backups: Vec<_> = std::fs::read_dir(data.join("backups"))
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("before-profiles-")
            })
            .collect();
        assert_eq!(backups.len(), 1);
    }

    #[test]
    fn second_profile_has_its_own_empty_db() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        let db_path = data.join("warehouse.sqlite");
        seed_collection(&db_path);
        prepare(&config, &data).unwrap();
        let other = create(&config, &data, "Ala").unwrap();
        let profile = get(&config, &other.id).unwrap();
        assert_ne!(PathBuf::from(&profile.db_path), db_path);
        assert!(!Path::new(&profile.db_path).exists());
        let opened = Database::open(&profile.db_path).unwrap();
        let count: i64 = opened
            .with_conn(|conn| {
                conn.query_row("SELECT COUNT(*) FROM inventory_items", [], |row| row.get(0))
                    .map_err(DbError::from)
            })
            .unwrap();
        assert_eq!(count, 0);
        assert_eq!(counts(&db_path).0, 1);
    }

    #[test]
    fn password_is_optional_and_separate_from_reset() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        let db_path = data.join("warehouse.sqlite");
        let db = Database::open(&db_path).unwrap();
        db.with_conn(|conn| set_reset_password(conn, "reset-haslo", None))
            .unwrap();
        drop(db);
        let listed = prepare(&config, &data).unwrap();
        let id = listed[0].id.clone();
        assert!(verify_open(&config, &id, None).is_ok());

        set_password(&config, &id, "profil12", None).unwrap();
        assert!(verify_open(&config, &id, Some("zle-haslo")).is_err());
        assert!(verify_open(&config, &id, Some("profil12")).is_ok());
        set_password(&config, &id, "profil99", Some("profil12")).unwrap();
        assert!(verify_open(&config, &id, Some("profil12")).is_err());
        assert!(verify_open(&config, &id, Some("profil99")).is_ok());
        clear_password(&config, &id, "profil99").unwrap();
        assert!(verify_open(&config, &id, None).is_ok());

        let db = Database::open(&db_path).unwrap();
        db.with_conn(|conn| {
            assert!(has_reset_password(conn)?);
            assert!(verify_reset_password(conn, "reset-haslo")?);
            assert!(!verify_reset_password(conn, "profil99")?);
            Ok(())
        })
        .unwrap();
        let raw = std::fs::read_to_string(index_path(&config)).unwrap();
        assert!(!raw.contains("profil99"));
        assert!(!raw.contains("reset-haslo"));
    }

    #[test]
    fn failed_metadata_write_keeps_old_db() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        let db_path = data.join("warehouse.sqlite");
        seed_collection(&db_path);
        let before = counts(&db_path);
        // config_dir jest plikiem — zapis profiles.json musi się nie udać.
        let blocked = dir.path().join("blocked");
        std::fs::write(&blocked, b"nie katalog").unwrap();
        let err = prepare(&blocked, &data).unwrap_err();
        assert!(err.to_string().contains("profil") || err.to_string().contains("Baza") || err.to_string().contains("katalog") || err.to_string().contains("Nie"));
        assert!(db_path.is_file());
        assert_eq!(counts(&db_path), before);
        assert!(!index_path(&blocked).is_file());
    }

    #[test]
    fn missing_db_leaves_profile_list_empty() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        let listed = prepare(&config, &data).unwrap();
        assert!(listed.is_empty());
        assert!(!data.join("warehouse.sqlite").exists());
        let again = prepare(&config, &data).unwrap();
        assert!(again.is_empty());
    }

    #[test]
    fn avatar_preset_is_saved_on_profile() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        let listed = prepare(&config, &data).unwrap();
        let saved = set_avatar(&config, &listed[0].id, Some("2")).unwrap();
        assert_eq!(saved.avatar.as_deref(), Some("2"));
        assert!(set_avatar(&config, &listed[0].id, Some("9")).is_err());
        assert_eq!(list(&config).unwrap()[0].avatar.as_deref(), Some("2"));
    }

    #[test]
    fn custom_avatar_file_replaces_previous_file() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        let listed = prepare(&config, &data).unwrap();
        let first = dir.path().join("one.png");
        let second = dir.path().join("two.png");
        write_test_png(&first, [220, 30, 30, 255]);
        write_test_png(&second, [30, 30, 220, 255]);
        let saved = set_avatar_file(&config, &listed[0].id, &first).unwrap();
        let first_path = saved.avatar.clone().unwrap();
        assert!(std::path::Path::new(&first_path).is_file());
        let replaced = set_avatar_file(&config, &listed[0].id, &second).unwrap();
        let second_path = replaced.avatar.unwrap();
        assert_ne!(first_path, second_path);
        assert!(!std::path::Path::new(&first_path).is_file());
        let stored = image::load_from_memory(&std::fs::read(&second_path).unwrap()).unwrap();
        assert_eq!(stored.width(), 256);
        assert_eq!(stored.height(), 256);
    }

    fn write_test_png(path: &std::path::Path, color: [u8; 4]) {
        let img = image::RgbaImage::from_pixel(8, 8, image::Rgba(color));
        img.save(path).unwrap();
    }

    #[test]
    fn avatar_preview_crops_black_margins_and_squares() {
        let mut img = image::RgbaImage::from_pixel(80, 40, image::Rgba([0, 0, 0, 255]));
        for y in 12..28 {
            for x in 30..50 {
                img.put_pixel(x, y, image::Rgba([220, 40, 40, 255]));
            }
        }
        let mut bytes = Vec::new();
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut std::io::Cursor::new(&mut bytes), image::ImageFormat::Png)
            .unwrap();
        let (preview, mime) = normalize_avatar(&bytes).unwrap();
        assert_eq!(mime, "image/jpeg");
        let out = image::load_from_memory(&preview).unwrap().to_rgb8();
        assert_eq!(out.dimensions(), (256, 256));
        let center = out.get_pixel(128, 128);
        assert!(center[0] > 150);
        let corner = out.get_pixel(2, 2);
        assert!(corner[0] < 40 && corner[1] < 40 && corner[2] < 40);
    }

    #[test]
    fn avatar_preview_skips_normalize_for_ready_square() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        let listed = prepare(&config, &data).unwrap();
        let source = dir.path().join("ready.png");
        write_test_png(&source, [40, 180, 40, 255]);
        let saved = set_avatar_file(&config, &listed[0].id, &source).unwrap();
        let preview = read_avatar_preview(&config, std::path::Path::new(&saved.avatar.unwrap())).unwrap();
        assert_eq!(preview.mime_type, "image/jpeg");
        assert!(!preview.data_base64.is_empty());
    }

    #[test]
    fn hint_answer_replaces_profile_password() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        let listed = prepare(&config, &data).unwrap();
        let id = listed[0].id.clone();
        set_password(&config, &id, "profil12", None).unwrap();
        let profile = get(&config, &id).unwrap();
        let db = Database::open_with_layout(
            &profile.db_path,
            &profile.secrets_dir,
            &profile.backups_dir,
        )
        .unwrap();
        db.with_conn(|conn| save_reset_hint(conn, "Ulubiony zestaw?", "75301"))
            .unwrap();
        assert!(!db
            .with_conn(|conn| hint_answer_matches(conn, "zla"))
            .unwrap());
        assert!(db
            .with_conn(|conn| hint_answer_matches(conn, "75301"))
            .unwrap());
        drop(db);
        replace_password(&config, &id, "nowehaslo").unwrap();
        assert!(password_matches(&config, &id, "nowehaslo").unwrap());
        assert!(!password_matches(&config, &id, "profil12").unwrap());
    }

    #[test]
    fn delete_with_password_rejects_wrong_password() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        let listed = prepare(&config, &data).unwrap();
        set_password(&config, &listed[0].id, "profil12", None).unwrap();
        assert!(verify_open(&config, &listed[0].id, Some("zle")).is_err());
        assert!(data.join("warehouse.sqlite").is_file());
        verify_open(&config, &listed[0].id, Some("profil12")).unwrap();
        delete(&config, &listed[0].id, true).unwrap();
        assert!(!data.join("warehouse.sqlite").exists());
    }

    #[test]
    fn delete_one_profile_leaves_the_other_db() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        let db_path = data.join("warehouse.sqlite");
        seed_collection(&db_path);
        let listed = prepare(&config, &data).unwrap();
        let other = create(&config, &data, "Bartek").unwrap();
        let other_rec = get(&config, &other.id).unwrap();
        let other_db = other_rec.db_path.clone();
        Database::open_with_layout(
            &other_rec.db_path,
            &other_rec.secrets_dir,
            &other_rec.backups_dir,
        )
        .unwrap();
        delete(&config, &other.id, true).unwrap();
        assert!(!Path::new(&other_db).exists());
        assert!(!data.join("profiles").join(&other.id).exists());
        assert!(!config.join("profiles").join(&other.id).exists());
        assert!(db_path.is_file());
        assert_eq!(counts(&db_path).0, 1);
        assert_eq!(list(&config).unwrap().len(), 1);
        assert_eq!(list(&config).unwrap()[0].id, listed[0].id);
    }

    #[test]
    fn default_profile_delete_keeps_or_removes_own_backups() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        let listed = prepare(&config, &data).unwrap();
        let other = create(&config, &data, "Bartek").unwrap();
        let other_rec = get(&config, &other.id).unwrap();
        std::fs::create_dir_all(&other_rec.backups_dir).unwrap();
        std::fs::write(
            PathBuf::from(&other_rec.backups_dir).join("warehouse-1.sqlite"),
            b"other",
        )
        .unwrap();
        let before = std::fs::read_dir(data.join("backups"))
            .unwrap()
            .filter_map(|entry| entry.ok())
            .any(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("before-profiles-")
            });
        assert!(before);
        delete(&config, &listed[0].id, false).unwrap();
        assert!(!data.join("warehouse.sqlite").exists());
        assert!(data.join("backups").is_dir());
        assert!(PathBuf::from(&other_rec.backups_dir)
            .join("warehouse-1.sqlite")
            .is_file());

        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        let listed = prepare(&config, &data).unwrap();
        delete(&config, &listed[0].id, true).unwrap();
        assert!(!data.join("backups").exists());
    }

    #[test]
    fn reset_delete_backups_removes_before_profiles_of_open_profile_only() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        seed_collection(&data.join("warehouse.sqlite"));
        prepare(&config, &data).unwrap();
        let other = create(&config, &data, "Bartek").unwrap();
        let other_rec = get(&config, &other.id).unwrap();
        let other_db = Database::open_with_layout(
            &other_rec.db_path,
            &other_rec.secrets_dir,
            &other_rec.backups_dir,
        )
        .unwrap();
        drop(other_db);
        std::fs::write(
            PathBuf::from(&other_rec.backups_dir).join("warehouse-1.sqlite"),
            b"other",
        )
        .unwrap();
        let listed = list(&config).unwrap();
        let default = get(&config, &listed[0].id).unwrap();
        set_password(&config, &default.id, "profil12", None).unwrap();
        let db = Database::open_with_layout(
            &default.db_path,
            &default.secrets_dir,
            &default.backups_dir,
        )
        .unwrap();
        db.with_conn(|conn| set_reset_password(conn, "reset123", None))
            .unwrap();
        crate::services::settings::reset_application(
            &db,
            "reset123".into(),
            true,
            &config,
            &data,
        )
        .unwrap();
        let before_left = std::fs::read_dir(&default.backups_dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .any(|entry| {
                entry
                    .file_name()
                    .to_string_lossy()
                    .starts_with("before-profiles-")
            });
        assert!(!before_left);
        assert!(PathBuf::from(&other_rec.backups_dir)
            .join("warehouse-1.sqlite")
            .is_file());
        assert!(get(&config, &default.id).is_err());
        assert_eq!(list(&config).unwrap().len(), 1);
        assert_eq!(list(&config).unwrap()[0].id, other.id);
        let stored = crate::db::layout::load(&config).unwrap();
        assert_eq!(
            stored.db_path,
            data.join("warehouse.sqlite").display().to_string()
        );
    }

    #[test]
    fn two_new_profiles_keep_separate_db_secrets_and_keys() {
        let dir = tempdir().unwrap();
        let data = dir.path().join("data");
        let config = dir.path().join("config");
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        save_index(
            &config,
            &ProfileIndex {
                profiles: Vec::new(),
            },
        )
        .unwrap();
        let a = create(&config, &data, "Ala").unwrap();
        let b = create(&config, &data, "Bartek").unwrap();
        let a = get(&config, &a.id).unwrap();
        let b = get(&config, &b.id).unwrap();
        assert_ne!(a.db_path, b.db_path);
        assert_ne!(a.secrets_dir, b.secrets_dir);
        assert_ne!(a.backups_dir, b.backups_dir);
        let db_a = Database::open_with_layout(&a.db_path, &a.secrets_dir, &a.backups_dir).unwrap();
        db_a.with_conn(|conn| {
            conn.execute(
                "INSERT INTO products (sku, name, product_type) VALUES ('111', 'Ala', 'SET')",
                [],
            )?;
            Ok(())
        })
        .unwrap();
        db_a.close();
        let db_b = Database::open_with_layout(&b.db_path, &b.secrets_dir, &b.backups_dir).unwrap();
        let count_b: i64 = db_b
            .with_conn(|conn| {
                Ok(conn.query_row("SELECT COUNT(*) FROM products", [], |row| row.get(0))?)
            })
            .unwrap();
        db_b.close();
        assert_eq!(count_b, 0);
        let key_a = std::fs::read(PathBuf::from(&a.secrets_dir).join("account.key")).unwrap();
        let key_b = std::fs::read(PathBuf::from(&b.secrets_dir).join("account.key")).unwrap();
        assert_eq!(key_a.len(), 32);
        assert_eq!(key_b.len(), 32);
        assert_ne!(key_a, key_b);
        assert!(Path::new(&a.db_path).is_file());
        assert!(Path::new(&b.db_path).is_file());
    }

    #[test]
    fn closed_database_rejects_queries() {
        let db = Database::closed();
        let err = db.with_conn(|_| Ok(())).unwrap_err();
        assert!(err.to_string().contains("profil"));
    }
}
