use crate::db::glint_data_dir;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::Read;
use std::net::TcpListener;
use std::path::PathBuf;
use tiny_http::{Header, Method, Response, Server};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FirebaseSession {
    #[serde(rename = "idToken")]
    pub id_token: String,
    #[serde(rename = "refreshToken")]
    pub refresh_token: String,
    pub uid: String,
    pub email: String,
    #[serde(rename = "displayName")]
    pub display_name: String,
    #[serde(rename = "photoUrl")]
    pub photo_url: Option<String>,
    #[serde(rename = "expiresAt")]
    pub expires_at: i64,
    #[serde(rename = "apiKey")]
    pub api_key: String,
    #[serde(rename = "projectId")]
    pub project_id: String,
    #[serde(rename = "storageBucket")]
    pub storage_bucket: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FirebasePublicStatus {
    pub connected: bool,
    pub uid: String,
    pub email: String,
    pub name: String,
    pub picture: Option<String>,
    #[serde(rename = "projectId")]
    pub project_id: String,
    pub message: String,
}

fn session_path() -> PathBuf {
    glint_data_dir().join("firebase-session.json")
}

pub fn load_session() -> Option<FirebaseSession> {
    let txt = fs::read_to_string(session_path()).ok()?;
    serde_json::from_str(&txt).ok()
}

pub fn save_session(s: &FirebaseSession) -> Result<(), String> {
    let txt = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    fs::write(session_path(), txt).map_err(|e| e.to_string())
}

pub fn sign_out() -> Result<(), String> {
    let p = session_path();
    if p.exists() {
        fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn get_status() -> FirebasePublicStatus {
    if let Some(s) = load_session() {
        FirebasePublicStatus {
            connected: true,
            uid: s.uid,
            email: s.email,
            name: s.display_name,
            picture: s.photo_url,
            project_id: s.project_id,
            message: "Signed in with Google (Firebase Cloud Sync active)".to_string(),
        }
    } else {
        FirebasePublicStatus {
            connected: false,
            uid: String::new(),
            email: String::new(),
            name: String::new(),
            picture: None,
            project_id: String::new(),
            message: "Offline / Local Vault Mode".to_string(),
        }
    }
}

fn ensure_valid_session() -> Result<FirebaseSession, String> {
    let mut s = load_session().ok_or("Not signed in to Google yet.")?;
    let now = Utc::now().timestamp();
    if s.expires_at <= now + 60 && !s.refresh_token.is_empty() && !s.api_key.is_empty() {
        let url = format!("https://securetoken.googleapis.com/v1/token?key={}", s.api_key);
        let resp: Value = ureq::post(&url)
            .send_form(&[("grant_type", "refresh_token"), ("refresh_token", &s.refresh_token)])
            .map_err(|e| format!("Failed to refresh Google session: {e}"))?
            .into_json()
            .map_err(|e| e.to_string())?;
        if let Some(tok) = resp["id_token"].as_str() {
            s.id_token = tok.to_string();
        }
        if let Some(rt) = resp["refresh_token"].as_str() {
            s.refresh_token = rt.to_string();
        }
        let exp_in = resp["expires_in"]
            .as_str()
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(3600);
        s.expires_at = now + exp_in;
        let _ = save_session(&s);
    }
    Ok(s)
}

/// One-click Google Sign-In powered by Firebase Auth hosted on hemvar.pages.dev/glint-auth.html
/// Zero manual Client ID or API keys required for end users.
pub fn google_sign_in_firebase(auth_bridge_url: &str) -> Result<FirebasePublicStatus, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    drop(listener);

    let server = Server::http(format!("127.0.0.1:{port}"))
        .map_err(|e| format!("Could not start local sign-in callback server: {e}"))?;

    let sep = if auth_bridge_url.contains('?') { '&' } else { '?' };
    let target = format!("{auth_bridge_url}{sep}port={port}");
    open::that(&target).map_err(|e| format!("Could not open browser for Google Sign-In: {e}"))?;

    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(240);
    while std::time::Instant::now() < deadline {
        let maybe_req = server
            .recv_timeout(std::time::Duration::from_secs(2))
            .map_err(|e| e.to_string())?;
        let Some(mut req) = maybe_req else { continue };

        let cors_allow = Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap();
        let cors_headers = Header::from_bytes("Access-Control-Allow-Headers", "Content-Type").unwrap();
        let cors_methods = Header::from_bytes("Access-Control-Allow-Methods", "POST, OPTIONS").unwrap();

        if req.method() == &Method::Options {
            let _ = req.respond(
                Response::empty(204)
                    .with_header(cors_allow)
                    .with_header(cors_headers)
                    .with_header(cors_methods),
            );
            continue;
        }

        if req.url().starts_with("/callback") && req.method() == &Method::Post {
            let mut body = String::new();
            let _ = req.as_reader().read_to_string(&mut body);
            let parsed: Value = serde_json::from_str(&body).map_err(|e| format!("Invalid auth payload: {e}"))?;

            let session = FirebaseSession {
                id_token: parsed["idToken"].as_str().ok_or("Missing idToken")?.to_string(),
                refresh_token: parsed["refreshToken"].as_str().unwrap_or("").to_string(),
                uid: parsed["uid"].as_str().ok_or("Missing uid")?.to_string(),
                email: parsed["email"].as_str().unwrap_or("").to_string(),
                display_name: parsed["displayName"].as_str().unwrap_or("Glint User").to_string(),
                photo_url: parsed["photoUrl"].as_str().map(|s| s.to_string()),
                expires_at: Utc::now().timestamp() + 3500,
                api_key: parsed["apiKey"].as_str().unwrap_or("").to_string(),
                project_id: parsed["projectId"].as_str().unwrap_or("").to_string(),
                storage_bucket: parsed["storageBucket"].as_str().unwrap_or("").to_string(),
            };
            save_session(&session)?;

            let ct = Header::from_bytes("Content-Type", "application/json").unwrap();
            let _ = req.respond(
                Response::from_string(r#"{"ok":true}"#)
                    .with_header(ct)
                    .with_header(cors_allow),
            );

            return Ok(FirebasePublicStatus {
                connected: true,
                uid: session.uid,
                email: session.email,
                name: session.display_name,
                picture: session.photo_url,
                project_id: session.project_id,
                message: "Signed in with Google via Firebase!".to_string(),
            });
        }
    }

    Err("Google Sign-In timed out. Please try again.".to_string())
}

/// Sync local Glint store JSON to Firestore document: users/{uid}/glint/vault
pub fn push_vault_to_firestore(vault: Value) -> Result<String, String> {
    let s = ensure_valid_session()?;
    let url = format!(
        "https://firestore.googleapis.com/v1/projects/{}/databases/(default)/documents/users/{}/glint/vault",
        s.project_id, s.uid
    );
    let payload_str = serde_json::to_string(&vault).map_err(|e| e.to_string())?;
    let body = json!({
        "fields": {
            "payloadJson": { "stringValue": payload_str },
            "updatedAt": { "stringValue": Utc::now().to_rfc3339() },
            "email": { "stringValue": s.email },
            "appVersion": { "stringValue": "1.0.0" }
        }
    });
    ureq::patch(&url)
        .set("Authorization", &format!("Bearer {}", s.id_token))
        .send_json(body)
        .map_err(|e| format!("Firestore sync push failed: {e}"))?;
    Ok(Utc::now().to_rfc3339())
}

/// Pull Glint vault JSON from Firestore: users/{uid}/glint/vault
pub fn pull_vault_from_firestore() -> Result<Option<Value>, String> {
    let s = ensure_valid_session()?;
    let url = format!(
        "https://firestore.googleapis.com/v1/projects/{}/databases/(default)/documents/users/{}/glint/vault",
        s.project_id, s.uid
    );
    let resp = ureq::get(&url)
        .set("Authorization", &format!("Bearer {}", s.id_token))
        .call();
    match resp {
        Ok(r) => {
            let doc: Value = r.into_json().map_err(|e| e.to_string())?;
            if let Some(raw) = doc["fields"]["payloadJson"]["stringValue"].as_str() {
                let parsed: Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
                return Ok(Some(parsed));
            }
            Ok(None)
        }
        Err(ureq::Error::Status(404, _)) => Ok(None),
        Err(e) => Err(format!("Firestore sync pull failed: {e}")),
    }
}

/// Upload a PDF to Firebase Cloud Storage under users/{uid}/pdfs/{filename}
pub fn upload_pdf_to_storage(local_path: &str) -> Result<Value, String> {
    let s = ensure_valid_session()?;
    let fname = std::path::Path::new(local_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("document.pdf");
    let object_name = format!("users/{}/pdfs/{}", s.uid, fname);
    let mut bytes = Vec::new();
    fs::File::open(local_path)
        .map_err(|e| e.to_string())?
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    let url = format!(
        "https://firebasestorage.googleapis.com/v0/b/{}/o?uploadType=media&name={}",
        s.storage_bucket,
        urlencoding::encode(&object_name)
    );
    let res: Value = ureq::post(&url)
        .set("Authorization", &format!("Firebase {}", s.id_token))
        .set("Content-Type", "application/pdf")
        .send_bytes(&bytes)
        .map_err(|e| format!("Storage upload failed: {e}"))?
        .into_json()
        .map_err(|e| e.to_string())?;
    Ok(res)
}

/// List synced PDFs in Firebase Cloud Storage under users/{uid}/pdfs/
pub fn list_storage_pdfs() -> Result<Vec<Value>, String> {
    let s = ensure_valid_session()?;
    let prefix = format!("users/{}/pdfs/", s.uid);
    let url = format!(
        "https://firebasestorage.googleapis.com/v0/b/{}/o?prefix={}",
        s.storage_bucket,
        urlencoding::encode(&prefix)
    );
    let res: Value = ureq::get(&url)
        .set("Authorization", &format!("Firebase {}", s.id_token))
        .call()
        .map_err(|e| format!("Storage list failed: {e}"))?
        .into_json()
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    if let Some(items) = res["items"].as_array() {
        for item in items {
            let full = item["name"].as_str().unwrap_or("");
            let name = full.split('/').last().unwrap_or(full);
            out.push(json!({
                "id": full,
                "name": name,
                "size": item["size"].as_str().unwrap_or("0"),
                "updated": item["updated"].as_str().unwrap_or("")
            }));
        }
    }
    Ok(out)
}
