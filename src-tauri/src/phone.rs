use crate::db::inventory::{self, PhoneHit};
use crate::db::sales;
use crate::db::{configure, Database, DbError};
use crate::validation::{validate_sale_input, CustomerDraft, SaleInput};
use rusqlite::Connection;
use serde::Serialize;
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

const MAX_BODY: usize = 8 * 1024 * 1024;

struct Running {
    stop: std::sync::Arc<AtomicBool>,
    port: u16,
    token: String,
    urls: Vec<String>,
    thread: Option<JoinHandle<()>>,
}

fn bridge() -> &'static Mutex<Option<Running>> {
    static BRIDGE: OnceLock<Mutex<Option<Running>>> = OnceLock::new();
    BRIDGE.get_or_init(|| Mutex::new(None))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneStatus {
    pub running: bool,
    pub port: u16,
    pub token: String,
    pub urls: Vec<String>,
}

pub fn parse_scan(raw: &str) -> (Option<String>, Option<String>) {
    let raw = raw.trim().trim_matches(|c: char| c == '\u{feff}' || c.is_whitespace());
    if raw.is_empty() {
        return (None, None);
    }
    let rest = raw
        .strip_prefix("LW:")
        .or_else(|| raw.strip_prefix("lw:"));
    if let Some(rest) = rest {
        let mut parts = rest.splitn(3, ':');
        let number = parts.next().unwrap_or("").trim();
        let sku = parts.next().map(str::trim).filter(|s| !s.is_empty());
        let number = if number.is_empty() {
            None
        } else {
            Some(number.to_string())
        };
        return (number, sku.map(str::to_string));
    }
    (Some(raw.to_string()), None)
}

#[tauri::command]
pub fn phone_bridge_status() -> PhoneStatus {
    let guard = bridge().lock().expect("phone bridge");
    status_of(guard.as_ref())
}

#[tauri::command]
pub fn start_phone_bridge(
    app: AppHandle,
    db: State<'_, Database>,
    locale: String,
) -> Result<PhoneStatus, crate::commands::CommandError> {
    stop_phone_bridge();
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|err| crate::commands::CommandError {
            message: err.to_string(),
        })?;
    let identity = load_or_create_identity(&config_dir).map_err(|err| crate::commands::CommandError {
        message: err.to_string(),
    })?;
    let (port, listener) = bind_http(identity.port)
        .map_err(|err| crate::commands::CommandError { message: err })?;
    if identity.port != Some(port) {
        save_identity(&config_dir, &identity.token, port).map_err(|err| {
            crate::commands::CommandError {
                message: err.to_string(),
            }
        })?;
    }
    let token = identity.token;
    let host = lan_ipv4().unwrap_or(Ipv4Addr::LOCALHOST);
    let urls = vec![format!("http://{host}:{port}/?t={token}")];
    let stop = std::sync::Arc::new(AtomicBool::new(false));
    let stop_thread = stop.clone();
    let db_path = db.db_path();
    if db_path.as_os_str().is_empty() {
        return Err(crate::commands::CommandError {
            message: "Najpierw wybierz profil".into(),
        });
    }
    let token_thread = token.clone();
    let locale = if locale == "en" || locale == "de" {
        locale
    } else {
        "pl".into()
    };
    let thread = thread::spawn(move || {
        serve(listener, stop_thread, token_thread, db_path, app, &locale);
    });
    let running = Running {
        stop,
        port,
        token,
        urls,
        thread: Some(thread),
    };
    let status = status_of(Some(&running));
    *bridge().lock().expect("phone bridge") = Some(running);
    Ok(status)
}

#[tauri::command]
pub fn stop_phone_bridge() -> PhoneStatus {
    let thread = {
        let mut guard = bridge().lock().expect("phone bridge");
        let Some(running) = guard.as_mut() else {
            return status_of(None);
        };
        running.stop.store(true, Ordering::Relaxed);
        running.thread.take()
    };
    if let Some(thread) = thread {
        let _ = thread.join();
    }
    *bridge().lock().expect("phone bridge") = None;
    status_of(None)
}

fn status_of(running: Option<&Running>) -> PhoneStatus {
    match running {
        Some(running) => PhoneStatus {
            running: true,
            port: running.port,
            token: running.token.clone(),
            urls: running.urls.clone(),
        },
        None => PhoneStatus {
            running: false,
            port: 0,
            token: String::new(),
            urls: Vec::new(),
        },
    }
}

fn new_token() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

fn lan_ipv4() -> Option<Ipv4Addr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if !ip.is_loopback() && !ip.is_unspecified() && !ip.is_link_local() => {
            Some(ip)
        }
        _ => None,
    }
}

fn bind_http(preferred: Option<u16>) -> Result<(u16, TcpListener), String> {
    if let Some(port) = preferred {
        if (8741..=8746).contains(&port) {
            if let Ok(listener) = TcpListener::bind(("0.0.0.0", port)) {
                return Ok((port, listener));
            }
        }
    }
    for port in 8741..=8746 {
        if preferred == Some(port) {
            continue;
        }
        if let Ok(listener) = TcpListener::bind(("0.0.0.0", port)) {
            return Ok((port, listener));
        }
    }
    Err("Porty 8741–8746 są zajęte".into())
}

#[derive(serde::Serialize, serde::Deserialize)]
struct BrickAirIdentity {
    token: String,
    port: Option<u16>,
}

fn identity_path(config_dir: &Path) -> PathBuf {
    config_dir.join("brickair.json")
}

fn load_or_create_identity(config_dir: &Path) -> Result<BrickAirIdentity, crate::db::DbError> {
    let path = identity_path(config_dir);
    if let Ok(raw) = std::fs::read_to_string(&path) {
        if let Ok(saved) = serde_json::from_str::<BrickAirIdentity>(&raw) {
            if saved.token.len() >= 8 {
                return Ok(saved);
            }
        }
    }
    let identity = BrickAirIdentity {
        token: new_token(),
        port: None,
    };
    save_identity(config_dir, &identity.token, 0)?;
    Ok(BrickAirIdentity {
        token: identity.token,
        port: None,
    })
}

fn save_identity(config_dir: &Path, token: &str, port: u16) -> Result<(), crate::db::DbError> {
    let identity = BrickAirIdentity {
        token: token.to_string(),
        port: if port == 0 { None } else { Some(port) },
    };
    let json = serde_json::to_vec_pretty(&identity)
        .map_err(|_| crate::db::DbError::Business("Nie udało się zapisać BrickAir".into()))?;
    crate::db::layout::write_atomic(&identity_path(config_dir), &json)
}

#[tauri::command]
pub fn reset_phone_bridge(app: AppHandle) -> Result<PhoneStatus, crate::commands::CommandError> {
    stop_phone_bridge();
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|err| crate::commands::CommandError {
            message: err.to_string(),
        })?;
    save_identity(&config_dir, &new_token(), 0).map_err(|err| crate::commands::CommandError {
        message: err.to_string(),
    })?;
    Ok(status_of(None))
}

fn serve(
    http: TcpListener,
    stop: std::sync::Arc<AtomicBool>,
    token: String,
    db_path: PathBuf,
    app: AppHandle,
    locale: &str,
) {
    let _ = http.set_nonblocking(true);
    let page = phone_page(&token, locale);
    let jsqr = include_str!("../phone/jsQR.js");
    while !stop.load(Ordering::Relaxed) {
        match http.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(20)));
                if let Ok(req) = read_request(&mut stream) {
                    let res = dispatch(&req, &token, &page, jsqr, &db_path, &app);
                    let _ = write_response(&mut stream, res);
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {}
            Err(_) => break,
        }
        thread::sleep(Duration::from_millis(120));
    }
}

struct Request {
    method: String,
    path: String,
    query: Vec<(String, String)>,
    body: Vec<u8>,
}

struct Response {
    status: u16,
    content_type: &'static str,
    body: Vec<u8>,
}

fn dispatch(
    req: &Request,
    token: &str,
    page: &str,
    jsqr: &str,
    db_path: &Path,
    app: &AppHandle,
) -> Response {
    if query_token(&req.query) != Some(token) {
        return text(403, "forbidden");
    }
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/") => html(page),
        ("GET", "/jsQR.js") => Response {
            status: 200,
            content_type: "text/javascript; charset=utf-8",
            body: jsqr.as_bytes().to_vec(),
        },
        ("POST", "/find") => find_response(req, db_path),
        ("POST", "/photo") => photo_response(req, db_path, app),
        ("POST", "/status") => status_response(req, db_path, app),
        ("POST", "/sell") => sell_response(req, db_path, app),
        ("POST", "/sale-code") => sale_code_response(req, app),
        _ => text(404, "not_found"),
    }
}

fn find_response(req: &Request, db_path: &Path) -> Response {
    let code = String::from_utf8_lossy(&req.body);
    let (instance, sku) = parse_scan(&code);
    let sku_fallback = sku.clone().or_else(|| instance.clone());
    match open_db(db_path).and_then(|conn| {
        inventory::find_phone_hit(&conn, instance.as_deref(), sku_fallback.as_deref())
    }) {
        Ok(hit) => json_ok(&hit),
        Err(DbError::Business(code)) => json_err(&code),
        Err(err) => json_err(&err.to_string()),
    }
}

fn photo_response(req: &Request, db_path: &Path, app: &AppHandle) -> Response {
    let Some(id) = query_value(&req.query, "id").and_then(|v| v.parse::<i64>().ok()) else {
        return json_err("not_found");
    };
    let name = format!("phone.{ext}", ext = ext_of(&req.body));
    match open_db(db_path).and_then(|conn| save_phone_photo(&conn, db_path, id, &name, &req.body)) {
        Ok(hit) => {
            let _ = app.emit("phone-bridge", ());
            json_ok(&hit)
        }
        Err(DbError::Business(code)) => json_err(&code),
        Err(err) => json_err(&err.to_string()),
    }
}

fn status_response(req: &Request, db_path: &Path, app: &AppHandle) -> Response {
    let Some(id) = query_value(&req.query, "id").and_then(|v| v.parse::<i64>().ok()) else {
        return json_err("not_found");
    };
    let status = String::from_utf8_lossy(&req.body).trim().to_string();
    match open_db(db_path).and_then(|conn| inventory::set_phone_status(&conn, id, &status)) {
        Ok(hit) => {
            let _ = app.emit("phone-bridge", ());
            json_ok(&hit)
        }
        Err(DbError::Business(code)) => json_err(&code),
        Err(err) => json_err(&err.to_string()),
    }
}

fn sell_response(req: &Request, db_path: &Path, app: &AppHandle) -> Response {
    let Some(id) = query_value(&req.query, "id").and_then(|v| v.parse::<i64>().ok()) else {
        return json_err("not_found");
    };
    let raw = String::from_utf8_lossy(&req.body);
    let (name, price_raw) = raw.split_once('\n').unwrap_or(("", raw.trim()));
    let name = name.trim();
    if name.is_empty() {
        return json_err("need_customer");
    }
    let Ok(price) = parse_grosze(price_raw) else {
        return json_err("bad_price");
    };
    let input = SaleInput {
        inventory_item_id: id,
        sale_date: today_iso(),
        channel: Some("telefon".into()),
        sale_price_grosze: price,
        commission_grosze: 0,
        shipping_cost_grosze: 0,
        packaging_cost_grosze: 0,
        other_costs_grosze: 0,
        notes: None,
        customer_id: None,
        customer: Some(CustomerDraft {
            name: name.to_string(),
            ..CustomerDraft::default()
        }),
        gift_inventory_item_ids: Vec::new(),
        extra_items: Vec::new(),
        payment_method: None,
        shipping_method: None,
        sale_kind: None,
        shipping_charged_grosze: 0,
    };
    let validated = match validate_sale_input(&input) {
        Ok(value) => value,
        Err(err) => return json_err(&err.to_string()),
    };
    match open_db(db_path).and_then(|conn| {
        sales::create_sale(&conn, &validated)?;
        inventory::find_phone_hit_by_id(&conn, id)
    }) {
        Ok(hit) => {
            let _ = app.emit("phone-bridge", ());
            json_ok(&hit)
        }
        Err(DbError::Business(code)) => json_err(&sale_code(&code)),
        Err(err) => json_err(&err.to_string()),
    }
}

fn sale_code_response(req: &Request, app: &AppHandle) -> Response {
    let code = String::from_utf8_lossy(&req.body).trim().to_string();
    if code.is_empty() {
        return json_err("unreadable");
    }
    match app.emit("phone-sale-code", &code) {
        Ok(()) => Response {
            status: 200,
            content_type: "application/json",
            body: br#"{"ok":true}"#.to_vec(),
        },
        Err(err) => json_err(&err.to_string()),
    }
}

fn sale_code(message: &str) -> String {
    if message.to_lowercase().contains("sprzedan") {
        "sold".into()
    } else {
        message.to_string()
    }
}

fn parse_grosze(raw: &str) -> Result<i64, ()> {
    let trimmed = raw.trim().trim_end_matches('.');
    let lower = trimmed.to_lowercase();
    let text = ["złotych", "złoty", "zł", "zlotych", "zloty", "pln", "eur", "usd", "gbp", "czk", "kč", "kc", "zl"]
        .iter()
        .find_map(|suffix| lower.strip_suffix(suffix))
        .map(|head| trimmed[..head.len()].trim())
        .unwrap_or(trimmed);
    let text = text.replace([' ', '\u{00a0}', '€', '$', '£'], "").replace(',', ".");
    if text.is_empty() {
        return Err(());
    }
    let (major, minor) = text.split_once('.').unwrap_or((text.as_str(), "0"));
    if major.is_empty()
        || !major.chars().all(|c| c.is_ascii_digit())
        || !minor.chars().all(|c| c.is_ascii_digit())
        || minor.len() > 2
    {
        return Err(());
    }
    let minor = format!("{minor:0<2}");
    let major: i64 = major.parse().map_err(|_| ())?;
    let minor: i64 = minor.parse().map_err(|_| ())?;
    major.checked_mul(100).and_then(|v| v.checked_add(minor)).ok_or(())
}

fn today_iso() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|dur| dur.as_secs() as i64)
        .unwrap_or(0);
    let (year, month, day) = civil_from_days(secs.div_euclid(86_400));
    format!("{year:04}-{month:02}-{day:02}")
}

fn save_phone_photo(
    conn: &Connection,
    db_path: &Path,
    id: i64,
    file_name: &str,
    bytes: &[u8],
) -> Result<PhoneHit, DbError> {
    inventory::add_photo_from_bytes(conn, id, file_name, bytes)?;
    let hit = inventory::find_phone_hit_by_id(conn, id)?;
    let mime = inventory_mime(file_name, bytes);
    let dir = catalog_dir(conn, db_path);
    if let Err(err) = inventory::save_catalog_sku_file(conn, &dir, &hit.sku, bytes, mime) {
        eprintln!("telefon, grafika SKU: {err}");
    }
    Ok(hit)
}

fn inventory_mime(file_name: &str, bytes: &[u8]) -> &'static str {
    if file_name.ends_with(".png") || bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else if file_name.ends_with(".webp") {
        "image/webp"
    } else if file_name.ends_with(".gif") {
        "image/gif"
    } else {
        "image/jpeg"
    }
}

fn ext_of(bytes: &[u8]) -> &'static str {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        "png"
    } else if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        "webp"
    } else if bytes.starts_with(b"GIF8") {
        "gif"
    } else {
        "jpg"
    }
}

fn catalog_dir(conn: &Connection, db_path: &Path) -> PathBuf {
    let custom = crate::db::settings::get_setting(conn, crate::db::settings::CATALOG_IMAGES_DIR_KEY)
        .ok()
        .flatten();
    match custom {
        Some(path) if !path.trim().is_empty() => PathBuf::from(path.trim()),
        _ => db_path
            .parent()
            .map(|parent| parent.join("catalog-images"))
            .unwrap_or_else(|| PathBuf::from("catalog-images")),
    }
}

fn open_db(path: &Path) -> Result<Connection, DbError> {
    let conn = Connection::open(path)?;
    configure(&conn)?;
    Ok(conn)
}

fn json_ok(hit: &PhoneHit) -> Response {
    let body = serde_json::to_vec(hit).unwrap_or_else(|_| b"{}".to_vec());
    Response {
        status: 200,
        content_type: "application/json",
        body,
    }
}

fn json_err(code: &str) -> Response {
    let body = serde_json::json!({ "error": code }).to_string().into_bytes();
    let status = if code == "not_found" { 404 } else { 400 };
    Response {
        status,
        content_type: "application/json",
        body,
    }
}

fn html(page: &str) -> Response {
    Response {
        status: 200,
        content_type: "text/html; charset=utf-8",
        body: page.as_bytes().to_vec(),
    }
}

fn text(status: u16, body: &str) -> Response {
    Response {
        status,
        content_type: "text/plain; charset=utf-8",
        body: body.as_bytes().to_vec(),
    }
}

fn query_token(query: &[(String, String)]) -> Option<&str> {
    query_value(query, "t")
}

fn query_value<'a>(query: &'a [(String, String)], key: &str) -> Option<&'a str> {
    query
        .iter()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.as_str())
}

fn write_response(stream: &mut impl Write, res: Response) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {ctype}\r\nContent-Length: {len}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n",
        status = res.status,
        reason = if res.status == 200 { "OK" } else { "ERR" },
        ctype = res.content_type,
        len = res.body.len(),
    );
    let extra = match res.content_type {
        "application/x-apple-aspen-config" => {
            "Content-Disposition: attachment; filename=\"BrickStock.mobileconfig\"\r\n"
        }
        "application/x-x509-ca-cert" => {
            "Content-Disposition: attachment; filename=\"BrickStock.cer\"\r\n"
        }
        _ => "",
    };
    let head = head.replacen("\r\n\r\n", &format!("\r\n{extra}\r\n"), 1);
    stream.write_all(head.as_bytes())?;
    stream.write_all(&res.body)?;
    stream.flush()
}

fn read_request(stream: &mut impl Read) -> std::io::Result<Request> {
    let mut buf = Vec::new();
    let mut tmp = [0u8; 8192];
    let header_end = loop {
        if buf.len() > 65_536 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "nagłówek",
            ));
        }
        let n = stream.read(&mut tmp)?;
        if n == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                "puste",
            ));
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = find_header_end(&buf) {
            break pos;
        }
    };
    let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = head.split("\r\n");
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("/");
    let (path, query) = split_target(target);
    let mut length = 0usize;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        if name.eq_ignore_ascii_case("content-length") {
            length = value.trim().parse().unwrap_or(0);
        }
    }
    if length > MAX_BODY {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "za duże",
        ));
    }
    let mut body = buf[header_end + 4..].to_vec();
    while body.len() < length {
        let n = stream.read(&mut tmp)?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(length);
    Ok(Request {
        method,
        path,
        query,
        body,
    })
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

fn split_target(target: &str) -> (String, Vec<(String, String)>) {
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let query = query
        .split('&')
        .filter(|part| !part.is_empty())
        .map(|part| {
            let (k, v) = part.split_once('=').unwrap_or((part, ""));
            (
                percent_decode(k).replace('+', " "),
                percent_decode(v).replace('+', " "),
            )
        })
        .collect();
    (path.to_string(), query)
}

fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""), 16)
            {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn phone_page(token: &str, locale: &str) -> String {
    let labels = page_labels(locale);
    let labels = serde_json::to_string(&labels).unwrap_or_else(|_| "{}".into());
    format!(
        r#"<!doctype html>
<html lang="{locale}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BrickStock</title>
<style>
body{{margin:0;font:18px/1.4 system-ui,sans-serif;background:#111;color:#f2f2f2}}
main{{max-width:28rem;margin:0 auto;padding:1rem;display:flex;flex-direction:column;gap:.85rem}}
section{{background:#1b1b1b;border:1px solid #2e2e2e;border-radius:16px;padding:1rem;display:flex;flex-direction:column;gap:.6rem}}
h1,h2,p{{margin:0}}
h2{{font-size:1rem;letter-spacing:.02em}}
button,input,label.shoot{{font:inherit;border-radius:12px;border:0;padding:.85rem 1rem}}
button{{background:#3b82f6;color:#fff}}
button.alt,label.shoot.alt{{background:#2a2a2a;color:#f2f2f2}}
button:disabled{{opacity:.45}}
input{{background:#111;color:#fff;border:1px solid #333}}
label.shoot{{position:relative;display:block;background:#3b82f6;color:#fff;text-align:center}}
label.shoot.off{{opacity:.45;pointer-events:none}}
label.shoot input{{position:absolute;inset:0;width:100%;height:100%;opacity:0;font-size:4rem;padding:0}}
#status{{color:#bbb;min-height:1.4em}}
.card{{font-weight:600;white-space:pre-line;min-height:1.4em}}
</style>
<main>
<h1>BrickStock</h1>
<p id="status"></p>
<section>
<h2 id="scanTitle"></h2>
<label class="shoot"><span id="scan"></span><input type="file" accept="image/*" capture="environment" data-mode="info" data-job="code"></label>
<p id="hit" class="card"></p>
<input id="manual" autocomplete="off">
<button id="go" type="button" class="alt"></button>
</section>
<section>
<h2 id="saleTitle"></h2>
<label class="shoot alt"><span id="scanSale"></span><input type="file" accept="image/*" capture="environment" data-mode="sale" data-job="code"></label>
<p id="saleItem" class="card"></p>
<input id="customer" autocomplete="name">
<input id="price" inputmode="decimal" autocomplete="off">
<button id="hold" type="button" class="alt" disabled></button>
<button id="sell" type="button" disabled></button>
</section>
<section>
<h2 id="photoTitle"></h2>
<label class="shoot alt"><span id="scanPhoto"></span><input type="file" accept="image/*" capture="environment" data-mode="photo" data-job="code"></label>
<p id="photoItem" class="card"></p>
<label class="shoot off" id="shotLabel"><span id="shot"></span><input type="file" accept="image/*" capture="environment" data-mode="photo" data-job="shot"></label>
</section>
</main>
<script src="/jsQR.js?t={token}"></script>
<script>
const TOKEN = "{token}";
const L = {labels};
const statusEl = document.getElementById("status");
const hitEl = document.getElementById("hit");
const saleItem = document.getElementById("saleItem");
const photoItem = document.getElementById("photoItem");
const shotLabel = document.getElementById("shotLabel");
const customer = document.getElementById("customer");
const price = document.getElementById("price");
const holdBtn = document.getElementById("hold");
const sellBtn = document.getElementById("sell");
const manual = document.getElementById("manual");
const go = document.getElementById("go");
document.getElementById("scanTitle").textContent = L.scanTitle;
document.getElementById("saleTitle").textContent = L.saleTitle;
document.getElementById("photoTitle").textContent = L.photoTitle;
document.getElementById("scan").textContent = L.scan;
document.getElementById("scanSale").textContent = L.scanSale;
document.getElementById("scanPhoto").textContent = L.scanPhoto;
document.getElementById("shot").textContent = L.photo;
customer.placeholder = L.customer;
price.placeholder = L.price;
holdBtn.textContent = L.hold;
sellBtn.textContent = L.sell;
go.textContent = L.find;
manual.placeholder = L.placeholder;
saleItem.textContent = L.noItem;
photoItem.textContent = L.noItem;
statusEl.textContent = L.ready;
let saleHit = null;
let photoHit = null;
let scanMode = "info";
let detector = null;
if ("BarcodeDetector" in window) {{
  try {{ detector = new BarcodeDetector({{ formats: ["qr_code", "code_39", "code_128"] }}); }} catch (e) {{}}
}}
function money(grosze) {{
  return (Number(grosze || 0) / 100).toFixed(2);
}}
function linesOf(row) {{
  const where = row.locationName || L.noWarehouse;
  const state = L[row.status] || row.status;
  const lines = [
    row.instanceNumber + " · " + row.sku,
    row.name,
    where + " · " + state
  ];
  if (row.conditionLabel) lines.push(row.conditionLabel);
  lines.push(L.purchase + " " + money(row.purchasePriceGrosze));
  lines.push(L.market + " " + (Number(row.marketValueGrosze) > 0 ? money(row.marketValueGrosze) : "—"));
  return lines.join("\n");
}}
function showInfo(row) {{
  hitEl.textContent = linesOf(row);
  statusEl.textContent = L.found;
}}
function showSale(row) {{
  saleHit = row;
  saleItem.textContent = linesOf(row);
  const sold = row.status === "SOLD";
  holdBtn.disabled = sold;
  sellBtn.disabled = sold;
  customer.disabled = sold;
  price.disabled = sold;
  holdBtn.textContent = row.status === "RESERVED" ? L.release : L.hold;
  if (!price.value && Number(row.marketValueGrosze) > 0) price.value = money(row.marketValueGrosze);
  statusEl.textContent = L.found;
}}
function showPhoto(row) {{
  photoHit = row;
  photoItem.textContent = [row.instanceNumber + " · " + row.sku, row.name].join("\n");
  shotLabel.classList.remove("off");
  statusEl.textContent = L.found;
}}
async function postAction(path, body) {{
  if (!saleHit) return;
  statusEl.textContent = L.working;
  const res = await fetch(path + "?t=" + TOKEN + "&id=" + saleHit.id, {{ method: "POST", body }});
  const data = await res.json();
  if (!res.ok) {{ statusEl.textContent = L[data.error] || data.error || L.fail; return; }}
  showSale(data);
  statusEl.textContent = L.saved;
}}
async function sendSaleCode(code) {{
  statusEl.textContent = L.working;
  const res = await fetch("/sale-code?t=" + TOKEN, {{ method: "POST", body: code }});
  const data = await res.json().catch(() => ({{}}));
  statusEl.textContent = res.ok ? L.sent : (L[data.error] || L.fail);
}}
async function lookup(code) {{
  statusEl.textContent = L.working;
  const res = await fetch("/find?t=" + TOKEN, {{ method: "POST", body: code }});
  const data = await res.json();
  if (!res.ok) {{ statusEl.textContent = L[data.error] || data.error || L.fail; return; }}
  if (scanMode === "sale") showSale(data);
  else if (scanMode === "photo") showPhoto(data);
  else showInfo(data);
}}
async function decodeFile(blob) {{
  const bmp = await createImageBitmap(blob);
  if (detector) {{
    const codes = await detector.detect(bmp);
    if (codes[0] && codes[0].rawValue) return codes[0].rawValue;
  }}
  if (typeof jsQR === "function") {{
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width; canvas.height = bmp.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bmp, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(pixels.data, pixels.width, pixels.height);
    if (code && code.data) return code.data;
  }}
  return "";
}}
holdBtn.onclick = () => {{
  if (!saleHit || saleHit.status === "SOLD") return;
  void postAction("/status", saleHit.status === "RESERVED" ? "IN_STOCK" : "RESERVED");
}};
sellBtn.onclick = () => {{
  if (!saleHit || saleHit.status === "SOLD") return;
  void postAction("/sell", customer.value.trim() + "\n" + price.value.trim());
}};
document.querySelectorAll("label.shoot input").forEach((input) => {{
  input.addEventListener("change", async () => {{
    const blob = input.files && input.files[0];
    input.value = "";
    if (!blob) return;
    scanMode = input.dataset.mode || "info";
    if (input.dataset.job === "shot") {{
      if (!photoHit) {{ statusEl.textContent = L.noItem; return; }}
      statusEl.textContent = L.working;
      const res = await fetch("/photo?t=" + TOKEN + "&id=" + photoHit.id, {{ method: "POST", body: blob }});
      const data = await res.json();
      statusEl.textContent = res.ok ? L.saved : (L[data.error] || L.fail);
      return;
    }}
    const code = await decodeFile(blob);
    if (!code) {{ statusEl.textContent = L.unreadable; return; }}
    if (scanMode === "sale") await sendSaleCode(code);
    else await lookup(code);
  }});
}});
go.onclick = () => {{
  scanMode = "info";
  if (manual.value.trim()) void lookup(manual.value.trim());
}};
</script>
</html>
"#,
        locale = locale,
        token = token,
        labels = labels,
    )
}

fn page_labels(locale: &str) -> serde_json::Value {
    match locale {
        "en" => serde_json::json!({
            "scanTitle": "Scanner",
            "saleTitle": "Sale",
            "photoTitle": "Picture",
            "scan": "Scan",
            "scanSale": "Scan into the sale",
            "sent": "Code sent to the sale on this computer.",
            "scanPhoto": "Scan the copy",
            "photo": "Add picture",
            "noItem": "Scan a copy first.",
            "find": "Find number",
            "placeholder": "Instance number or LW:…",
            "ready": "Choose a mode: scanner, sale, or picture.",
            "working": "Working…",
            "found": "Filled in.",
            "saved": "Saved.",
            "unreadable": "Could not read the code. Type the number.",
            "fail": "Failed.",
            "not_found": "No such copy.",
            "many": "Several copies of this SKU. Scan the copy QR.",
            "noWarehouse": "No warehouse",
            "purchase": "Purchase",
            "market": "Valuation",
            "IN_STOCK": "In stock",
            "RESERVED": "Reserved",
            "SOLD": "Sold",
            "customer": "Customer",
            "price": "Sale price",
            "hold": "Reserve",
            "release": "Back in stock",
            "sell": "Sell",
            "need_customer": "Enter the customer.",
            "bad_price": "Enter the price, for example 12.50.",
            "sold": "This copy is already sold."
        }),
        "de" => serde_json::json!({
            "scanTitle": "Scanner",
            "saleTitle": "Verkauf",
            "photoTitle": "Bild",
            "scan": "Scannen",
            "scanSale": "In den Verkauf scannen",
            "sent": "Code ist im Verkauf auf diesem Computer.",
            "scanPhoto": "Exemplar scannen",
            "photo": "Bild hinzufügen",
            "noItem": "Zuerst ein Exemplar scannen.",
            "find": "Nummer suchen",
            "placeholder": "Exemplarnummer oder LW:…",
            "ready": "Modus wählen: Scanner, Verkauf oder Bild.",
            "working": "Einen Moment…",
            "found": "Eingetragen.",
            "saved": "Gespeichert.",
            "unreadable": "Code nicht lesbar. Nummer eintippen.",
            "fail": "Fehler.",
            "not_found": "Exemplar nicht gefunden.",
            "many": "Mehrere Exemplare dieser SKU. Den Exemplar-QR scannen.",
            "noWarehouse": "Kein Lager",
            "purchase": "Einkauf",
            "market": "Bewertung",
            "IN_STOCK": "Auf Lager",
            "RESERVED": "Reserviert",
            "SOLD": "Verkauft",
            "customer": "Kunde",
            "price": "Verkaufspreis",
            "hold": "Reservieren",
            "release": "Zurück auf Lager",
            "sell": "Verkaufen",
            "need_customer": "Kunden eintragen.",
            "bad_price": "Preis eintragen, zum Beispiel 12,50.",
            "sold": "Dieses Exemplar ist schon verkauft."
        }),
        _ => serde_json::json!({
            "scanTitle": "Skaner",
            "saleTitle": "Sprzedaż",
            "photoTitle": "Grafika",
            "scan": "Skanuj",
            "scanSale": "Skanuj do sprzedaży",
            "sent": "Kod poszedł do sprzedaży na tym komputerze.",
            "scanPhoto": "Skanuj egzemplarz",
            "photo": "Dodaj zdjęcie",
            "noItem": "Najpierw zeskanuj egzemplarz.",
            "find": "Szukaj numeru",
            "placeholder": "Numer egzemplarza albo LW:…",
            "ready": "Wybierz tryb: skaner, sprzedaż albo zdjęcie.",
            "working": "Chwila…",
            "found": "Wpisane.",
            "saved": "Zapisane.",
            "unreadable": "Nie odczytano kodu. Wpisz numer.",
            "fail": "Nie wyszło.",
            "not_found": "Nie ma takiego egzemplarza.",
            "many": "Kilka egzemplarzy tego SKU. Zeskanuj QR egzemplarza.",
            "noWarehouse": "Bez magazynu",
            "purchase": "Zakup",
            "market": "Wycena",
            "IN_STOCK": "Na stanie",
            "RESERVED": "Rezerwacja",
            "SOLD": "Sprzedane",
            "customer": "Klient",
            "price": "Cena sprzedaży",
            "hold": "Rezerwuj",
            "release": "Cofnij rezerwację",
            "sell": "Sprzedaj",
            "need_customer": "Wpisz klienta.",
            "bad_price": "Wpisz cenę, na przykład 12,50.",
            "sold": "Ten egzemplarz jest już sprzedany."
        }),
    }
}

fn civil_from_days(days: i64) -> (i32, u8, u8) {
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }
    (y as i32, m as u8, d as u8)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_printed_qr_and_plain_number() {
        assert_eq!(
            parse_scan("LW:75301.001:75301-1"),
            (Some("75301.001".into()), Some("75301-1".into()))
        );
        assert_eq!(parse_scan("  75301.001 "), (Some("75301.001".into()), None));
        assert_eq!(parse_scan(""), (None, None));
    }

    #[test]
    fn finds_instance_from_qr() {
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO products (sku, name, product_type) VALUES ('75301-1', 'Falcon', 'SET')",
                [],
            )?;
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (1, '75301.001', 1000)",
                [],
            )?;
            let (number, sku) = parse_scan("LW:75301.001:75301-1");
            let hit = inventory::find_phone_hit(conn, number.as_deref(), sku.as_deref())?;
            assert_eq!(hit.instance_number, "75301.001");
            assert_eq!(hit.sku, "75301-1");
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn phone_can_reserve_and_sell() {
        assert_eq!(parse_grosze("12,50").unwrap(), 1250);
        assert_eq!(parse_grosze("12.5").unwrap(), 1250);
        assert_eq!(parse_grosze("12,50 zł").unwrap(), 1250);
        assert_eq!(parse_grosze("100zł").unwrap(), 10000);
        assert!(parse_grosze("").is_err());
        let db = Database::open_in_memory().unwrap();
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO products (sku, name, product_type) VALUES ('75301-1', 'Falcon', 'SET')",
                [],
            )?;
            conn.execute(
                "INSERT INTO inventory_items (product_id, instance_number, purchase_price_grosze)
                 VALUES (1, '75301.001', 1000)",
                [],
            )?;
            let held = inventory::set_phone_status(conn, 1, "RESERVED")?;
            assert_eq!(held.status, "RESERVED");
            let input = SaleInput {
                inventory_item_id: 1,
                sale_date: today_iso(),
                channel: Some("telefon".into()),
                sale_price_grosze: 2500,
                commission_grosze: 0,
                shipping_cost_grosze: 0,
                packaging_cost_grosze: 0,
                other_costs_grosze: 0,
                notes: None,
                customer_id: None,
                customer: Some(CustomerDraft {
                    name: "Anna".into(),
                    ..CustomerDraft::default()
                }),
                gift_inventory_item_ids: Vec::new(),
        extra_items: Vec::new(),
                payment_method: None,
                shipping_method: None,
                sale_kind: None,
                shipping_charged_grosze: 0,
            };
            let validated = validate_sale_input(&input).unwrap();
            sales::create_sale(conn, &validated)?;
            let sold = inventory::find_phone_hit_by_id(conn, 1)?;
            assert_eq!(sold.status, "SOLD");
            assert!(inventory::set_phone_status(conn, 1, "IN_STOCK").is_err());
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn http_page_opens_the_camera_from_the_button() {
        let page = phone_page("abc", "pl");
        assert!(page.contains("capture=\"environment\""));
        assert!(page.contains("<label class=\"shoot\">"));
        assert!(!page.contains("hidden"));
        assert!(!page.contains("getUserMedia"));
    }

    #[test]
    fn civil_dates_match_known_days() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(20804), (2026, 12, 17));
    }

    #[test]
    fn brickair_identity_stays_until_reset() {
        let dir = tempfile::tempdir().unwrap();
        let first = load_or_create_identity(dir.path()).unwrap();
        let second = load_or_create_identity(dir.path()).unwrap();
        assert_eq!(first.token, second.token);
        save_identity(dir.path(), "ffffffffffffffff", 8742).unwrap();
        let saved = load_or_create_identity(dir.path()).unwrap();
        assert_eq!(saved.token, "ffffffffffffffff");
        assert_eq!(saved.port, Some(8742));
    }

}
