//! AES-256-GCM dla JSON kont i klientów.
//! Klucz w osobnym katalogu (`secrets/account.key`), nie obok pliku SQLite.

use super::DbError;
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use rand::rngs::OsRng;
use rand::RngCore;
use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const PREFIX: &str = "lw1.";
const NONCE_LEN: usize = 12;

static KEY: Mutex<Option<[u8; 32]>> = Mutex::new(None);

thread_local! {
    static LOCAL_KEY: RefCell<Option<[u8; 32]>> = const { RefCell::new(None) };
}

fn store_key(key: [u8; 32]) {
    LOCAL_KEY.with(|slot| *slot.borrow_mut() = Some(key));
    *KEY.lock().expect("klucz kont") = Some(key);
}

fn random_key() -> [u8; 32] {
    let mut key = [0u8; 32];
    OsRng.fill_bytes(&mut key);
    key
}

pub fn init_from_dir(secrets_dir: &Path, legacy_key: Option<&Path>) -> Result<(), DbError> {
    migrate_legacy_key(secrets_dir, legacy_key)?;
    let key = load_or_create_key(secrets_dir)?;
    store_key(key);
    Ok(())
}

pub fn clear_key() {
    LOCAL_KEY.with(|slot| *slot.borrow_mut() = None);
    *KEY.lock().expect("klucz kont") = None;
}

#[cfg(test)]
pub fn init_ephemeral() {
    let local = LOCAL_KEY.with(|slot| *slot.borrow());
    if local.is_some() {
        return;
    }
    let key = KEY.lock().expect("klucz kont").unwrap_or_else(random_key);
    store_key(key);
}

fn current_key() -> Result<[u8; 32], DbError> {
    if let Some(key) = LOCAL_KEY.with(|slot| *slot.borrow()) {
        return Ok(key);
    }
    KEY.lock()
        .expect("klucz kont")
        .ok_or_else(|| DbError::Business("Brak klucza kont".into()))
}

pub(crate) fn migrate_legacy_key(
    secrets_dir: &Path,
    legacy_key: Option<&Path>,
) -> Result<PathBuf, DbError> {
    std::fs::create_dir_all(secrets_dir)?;
    chmod_dir_private(secrets_dir);
    let path = secrets_dir.join("account.key");
    if !path.is_file() {
        if let Some(legacy) = legacy_key.filter(|p| p.is_file()) {
            match std::fs::rename(legacy, &path) {
                Ok(()) => {}
                Err(_) => {
                    std::fs::copy(legacy, &path)?;
                    let _ = std::fs::remove_file(legacy);
                }
            }
        }
    }
    if path.is_file() {
        chmod_file_private(&path);
    }
    Ok(path)
}

fn load_or_create_key(secrets_dir: &Path) -> Result<[u8; 32], DbError> {
    let path = migrate_legacy_key(secrets_dir, None)?;
    if path.is_file() {
        let bytes = std::fs::read(&path)?;
        if bytes.len() == 32 {
            let mut key = [0u8; 32];
            key.copy_from_slice(&bytes);
            return Ok(key);
        }
    }
    let key = random_key();
    std::fs::write(&path, key)?;
    chmod_file_private(&path);
    Ok(key)
}

fn chmod_dir_private(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700));
    }
}

fn chmod_file_private(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }
}

const FILE_MAGIC: &[u8] = b"lw1b";

pub fn seal(plain: &str) -> Result<String, DbError> {
    let packed = seal_raw(plain.as_bytes())?;
    Ok(format!("{PREFIX}{}", B64.encode(packed)))
}

pub fn seal_bytes(plain: &[u8]) -> Result<Vec<u8>, DbError> {
    let packed = seal_raw(plain)?;
    let mut out = Vec::with_capacity(FILE_MAGIC.len() + packed.len());
    out.extend_from_slice(FILE_MAGIC);
    out.extend_from_slice(&packed);
    Ok(out)
}

pub fn open_bytes(raw: &[u8]) -> Result<Vec<u8>, DbError> {
    if !raw.starts_with(FILE_MAGIC) {
        return Ok(raw.to_vec());
    }
    open_raw(&raw[FILE_MAGIC.len()..])
}

fn seal_raw(plain: &[u8]) -> Result<Vec<u8>, DbError> {
    let key = current_key()?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| DbError::Business("Klucz kont".into()))?;
    let mut nonce_bytes = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct = cipher
        .encrypt(nonce, plain)
        .map_err(|_| DbError::Business("Nie udało się zaszyfrować konta".into()))?;
    let mut packed = Vec::with_capacity(NONCE_LEN + ct.len());
    packed.extend_from_slice(&nonce_bytes);
    packed.extend_from_slice(&ct);
    Ok(packed)
}

fn open_raw(packed: &[u8]) -> Result<Vec<u8>, DbError> {
    if packed.len() <= NONCE_LEN {
        return Err(DbError::Business("Uszkodzony blob konta".into()));
    }
    let key = current_key()?;
    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| DbError::Business("Klucz kont".into()))?;
    let nonce = Nonce::from_slice(&packed[..NONCE_LEN]);
    cipher
        .decrypt(nonce, &packed[NONCE_LEN..])
        .map_err(|_| DbError::Business("Nie udało się odszyfrować konta".into()))
}

pub fn open_blob(raw: &str) -> Result<String, DbError> {
    let trimmed = raw.trim();
    if !trimmed.starts_with(PREFIX) {
        return Ok(trimmed.to_string());
    }
    let packed = B64
        .decode(&trimmed[PREFIX.len()..])
        .map_err(|_| DbError::Business("Uszkodzony blob konta".into()))?;
    let plain = open_raw(&packed)?;
    String::from_utf8(plain).map_err(|_| DbError::Business("Konto nie jest UTF-8".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_legacy_json() {
        init_ephemeral();
        let sealed = seal(r#"{"password":"secret"}"#).unwrap();
        assert!(!sealed.contains("secret"));
        assert!(sealed.starts_with(PREFIX));
        assert_eq!(open_blob(&sealed).unwrap(), r#"{"password":"secret"}"#);
        assert_eq!(open_blob(r#"{"email":"a"}"#).unwrap(), r#"{"email":"a"}"#);
        let sealed_file = seal_bytes(b"%PDF-secret").unwrap();
        assert!(!sealed_file.windows(11).any(|chunk| chunk == b"%PDF-secret"));
        assert_eq!(open_bytes(&sealed_file).unwrap(), b"%PDF-secret");
        assert_eq!(open_bytes(b"%PDF-plain").unwrap(), b"%PDF-plain");
    }

    #[test]
    fn migrates_legacy_key_out_of_data_dir() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        let legacy = data.join("account.key");
        std::fs::write(&legacy, [7u8; 32]).unwrap();
        let secrets = data.join("secrets");
        let moved = migrate_legacy_key(&secrets, Some(&legacy)).unwrap();
        assert!(!legacy.exists());
        assert_eq!(moved, secrets.join("account.key"));
        assert_eq!(std::fs::read(&moved).unwrap(), vec![7u8; 32]);
    }
}
