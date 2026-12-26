use crate::db::{inventory, Database};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{Manager, UriSchemeContext, UriSchemeResponder};

pub fn sku_from_uri_path(path: &str) -> Option<String> {
    let raw = path.trim_start_matches('/');
    if raw.is_empty() {
        return None;
    }
    let decoded = percent_decode(raw);
    let sku = decoded.trim();
    if sku.is_empty() {
        None
    } else {
        Some(sku.to_string())
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(value) = u8::from_str_radix(hex, 16) {
                out.push(value);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn not_found() -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/plain")
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

pub fn handle<R: tauri::Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let sku = sku_from_uri_path(request.uri().path());
    let app = ctx.app_handle().clone();
    std::thread::spawn(move || {
        let response = sku
            .and_then(|sku| {
                let db = app.state::<Database>();
                let dir = db.resolved_catalog_images_dir();
                db.with_conn(|conn| inventory::read_catalog_image_bytes(conn, &dir, &sku))
                    .ok()
                    .flatten()
            })
            .map(|(bytes, mime)| {
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, mime)
                    .header(header::CACHE_CONTROL, "private, max-age=60")
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(bytes)
                    .unwrap_or_else(|_| not_found())
            })
            .unwrap_or_else(not_found);
        responder.respond(response);
    });
}

#[cfg(test)]
mod tests {
    use super::sku_from_uri_path;

    #[test]
    fn sku_from_uri_path_decodes_and_rejects_empty() {
        assert_eq!(sku_from_uri_path("/40744").as_deref(), Some("40744"));
        assert_eq!(sku_from_uri_path("/sw1321").as_deref(), Some("sw1321"));
        assert_eq!(sku_from_uri_path("/75301%2D1").as_deref(), Some("75301-1"));
        assert_eq!(sku_from_uri_path("/"), None);
        assert_eq!(sku_from_uri_path(""), None);
    }
}
