use crate::db::{clear_tokens, load_tokens, save_tokens, TokenStore};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::Utc;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::net::TcpListener;
use tiny_http::{Header, Response, Server};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoogleAuthStatus {
    pub connected: bool,
    pub email: String,
    pub name: String,
    pub picture: Option<String>,
    #[serde(rename = "driveFolderId")]
    pub drive_folder_id: Option<String>,
    #[serde(rename = "syncedFilesCount")]
    pub synced_files_count: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveFileItem {
    pub id: String,
    pub name: String,
    #[serde(rename = "mimeType")]
    pub mime_type: String,
    #[serde(rename = "modifiedTime")]
    pub modified_time: Option<String>,
    pub size: Option<String>,
}

fn generate_pkce() -> (String, String) {
    let mut raw = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut raw);
    let verifier = URL_SAFE_NO_PAD.encode(raw);
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());
    (verifier, challenge)
}

fn find_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    Ok(port)
}

/// Real Google OAuth 2.0 Desktop Loopback + PKCE flow
pub fn google_sign_in(client_id: &str, client_secret: &str) -> Result<GoogleAuthStatus, String> {
    if client_id.trim().is_empty() {
        return Err("Please enter your Google OAuth Desktop Client ID first (from Google Cloud Console).".to_string());
    }
    let port = find_free_port()?;
    let redirect_uri = format!("http://127.0.0.1:{port}/oauth/callback");
    let (verifier, challenge) = generate_pkce();
    let scopes = "openid email profile https://www.googleapis.com/auth/drive.file";
    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=offline&prompt=consent&code_challenge={}&code_challenge_method=S256",
        urlencoding::encode(client_id.trim()),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode(scopes),
        urlencoding::encode(&challenge),
    );

    let server = Server::http(format!("127.0.0.1:{port}"))
        .map_err(|e| format!("Failed to start loopback OAuth server: {e}"))?;

    open::that(&auth_url).map_err(|e| format!("Could not open browser for Google Sign-In: {e}"))?;

    let req = server
        .recv_timeout(std::time::Duration::from_secs(180))
        .map_err(|e| format!("OAuth listener error: {e}"))?
        .ok_or_else(|| "Google Sign-In timed out after 3 minutes.".to_string())?;

    let url_str = req.url().to_string();
    let code = extract_query_param(&url_str, "code");

    let html_resp = if code.is_some() {
        "<!doctype html><html><body style='font-family:system-ui;background:#faf8f3;color:#111625;display:flex;align-items:center;justify-content:center;height:90vh'><div style='background:#fff;padding:36px 44px;border-radius:18px;box-shadow:0 14px 36px rgba(17,22,37,.1);text-align:center'><h2>Signed in to Glint</h2><p>You can close this tab and return to the Glint desktop app.</p></div></body></html>"
    } else {
        "<!doctype html><html><body style='font-family:system-ui;background:#faf8f3;color:#991b1b;padding:40px'><h2>Sign-in cancelled or denied</h2><p>Return to Glint and try again.</p></body></html>"
    };
    let header = Header::from_bytes("Content-Type", "text/html; charset=utf-8").unwrap();
    let _ = req.respond(Response::from_string(html_resp).with_header(header));

    let code = code.ok_or_else(|| "No authorization code received from Google.".to_string())?;

    // Exchange authorization code for tokens
    let mut form = vec![
        ("code", code.as_str()),
        ("client_id", client_id.trim()),
        ("redirect_uri", redirect_uri.as_str()),
        ("grant_type", "authorization_code"),
        ("code_verifier", verifier.as_str()),
    ];
    if !client_secret.trim().is_empty() {
        form.push(("client_secret", client_secret.trim()));
    }

    let token_res: serde_json::Value = ureq::post("https://oauth2.googleapis.com/token")
        .send_form(&form)
        .map_err(|e| format!("Token exchange failed: {e}"))?
        .into_json()
        .map_err(|e| format!("Invalid token JSON: {e}"))?;

    let access_token = token_res["access_token"]
        .as_str()
        .ok_or("Missing access_token in Google response")?
        .to_string();
    let refresh_token = token_res["refresh_token"]
        .as_str()
        .unwrap_or("")
        .to_string();
    let expires_in = token_res["expires_in"].as_i64().unwrap_or(3600);

    // Fetch profile
    let profile: serde_json::Value = ureq::get("https://www.googleapis.com/oauth2/v3/userinfo")
        .set("Authorization", &format!("Bearer {access_token}"))
        .call()
        .map_err(|e| format!("Failed to fetch Google profile: {e}"))?
        .into_json()
        .map_err(|e| e.to_string())?;

    let email = profile["email"].as_str().unwrap_or("unknown@gmail.com").to_string();
    let name = profile["name"].as_str().unwrap_or("Glint User").to_string();
    let picture = profile["picture"].as_str().map(|s| s.to_string());

    let folder_id = ensure_drive_folder(&access_token).ok();

    let store = TokenStore {
        access_token,
        refresh_token,
        expires_at: Utc::now().timestamp() + expires_in - 60,
        email: email.clone(),
        name: name.clone(),
        picture: picture.clone(),
        drive_folder_id: folder_id.clone(),
    };
    save_tokens(&store)?;

    Ok(GoogleAuthStatus {
        connected: true,
        email,
        name,
        picture,
        drive_folder_id: folder_id,
        synced_files_count: 0,
        message: "Connected to Google Drive Sync.".to_string(),
    })
}

fn ensure_drive_folder(access_token: &str) -> Result<String, String> {
    let q = "name = 'Glint PDF Studio' and mimeType = 'application/vnd.google-apps.folder' and trashed = false";
    let list_url = format!(
        "https://www.googleapis.com/drive/v3/files?q={}&fields=files(id,name)",
        urlencoding::encode(q)
    );
    let res: serde_json::Value = ureq::get(&list_url)
        .set("Authorization", &format!("Bearer {access_token}"))
        .call()
        .map_err(|e| e.to_string())?
        .into_json()
        .map_err(|e| e.to_string())?;

    if let Some(id) = res["files"][0]["id"].as_str() {
        return Ok(id.to_string());
    }
    let created: serde_json::Value = ureq::post("https://www.googleapis.com/drive/v3/files")
        .set("Authorization", &format!("Bearer {access_token}"))
        .send_json(serde_json::json!({
            "name": "Glint PDF Studio",
            "mimeType": "application/vnd.google-apps.folder"
        }))
        .map_err(|e| e.to_string())?
        .into_json()
        .map_err(|e| e.to_string())?;
    created["id"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| "Failed to create Drive folder".to_string())
}

pub fn google_sign_out() -> Result<(), String> {
    clear_tokens()
}

pub fn google_status() -> GoogleAuthStatus {
    if let Some(t) = load_tokens() {
        GoogleAuthStatus {
            connected: true,
            email: t.email,
            name: t.name,
            picture: t.picture,
            drive_folder_id: t.drive_folder_id,
            synced_files_count: 0,
            message: "Signed in to Google.".to_string(),
        }
    } else {
        GoogleAuthStatus {
            connected: false,
            email: String::new(),
            name: String::new(),
            picture: None,
            drive_folder_id: None,
            synced_files_count: 0,
            message: "Offline / Local Vault Mode.".to_string(),
        }
    }
}

pub fn list_drive_files() -> Result<Vec<DriveFileItem>, String> {
    let t = load_tokens().ok_or("Not signed in to Google.")?;
    let q = if let Some(ref fid) = t.drive_folder_id {
        format!("'{fid}' in parents and trashed = false")
    } else {
        "mimeType = 'application/pdf' and trashed = false".to_string()
    };
    let url = format!(
        "https://www.googleapis.com/drive/v3/files?q={}&fields=files(id,name,mimeType,modifiedTime,size)&pageSize=50",
        urlencoding::encode(&q)
    );
    let res: serde_json::Value = ureq::get(&url)
        .set("Authorization", &format!("Bearer {}", t.access_token))
        .call()
        .map_err(|e| format!("Google Drive list failed: {e}"))?
        .into_json()
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    if let Some(files) = res["files"].as_array() {
        for f in files {
            out.push(DriveFileItem {
                id: f["id"].as_str().unwrap_or("").to_string(),
                name: f["name"].as_str().unwrap_or("unnamed").to_string(),
                mime_type: f["mimeType"].as_str().unwrap_or("").to_string(),
                modified_time: f["modifiedTime"].as_str().map(|s| s.to_string()),
                size: f["size"].as_str().map(|s| s.to_string()),
            });
        }
    }
    Ok(out)
}

pub fn upload_file_to_drive(local_path: &str) -> Result<DriveFileItem, String> {
    let t = load_tokens().ok_or("Not signed in to Google.")?;
    let file_name = std::path::Path::new(local_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("document.pdf");
    let mut bytes = Vec::new();
    std::fs::File::open(local_path)
        .map_err(|e| e.to_string())?
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;

    let meta = if let Some(ref fid) = t.drive_folder_id {
        serde_json::json!({ "name": file_name, "parents": [fid] })
    } else {
        serde_json::json!({ "name": file_name })
    };
    let boundary = "glint_drive_boundary_77";
    let mut body = Vec::new();
    body.extend_from_slice(format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{}\r\n", meta).as_bytes());
    body.extend_from_slice(format!("--{boundary}\r\nContent-Type: application/octet-stream\r\n\r\n").as_bytes());
    body.extend_from_slice(&bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let res: serde_json::Value = ureq::post("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size")
        .set("Authorization", &format!("Bearer {}", t.access_token))
        .set("Content-Type", &format!("multipart/related; boundary={boundary}"))
        .send_bytes(&body)
        .map_err(|e| format!("Drive upload failed: {e}"))?
        .into_json()
        .map_err(|e| e.to_string())?;

    Ok(DriveFileItem {
        id: res["id"].as_str().unwrap_or("").to_string(),
        name: res["name"].as_str().unwrap_or(file_name).to_string(),
        mime_type: res["mimeType"].as_str().unwrap_or("").to_string(),
        modified_time: res["modifiedTime"].as_str().map(|s| s.to_string()),
        size: res["size"].as_str().map(|s| s.to_string()),
    })
}

fn extract_query_param(url: &str, key: &str) -> Option<String> {
    let query = url.split('?').nth(1)?;
    for pair in query.split('&') {
        let mut it = pair.splitn(2, '=');
        if it.next() == Some(key) {
            return it.next().map(|v| urlencoding::decode(v).unwrap_or_default().to_string());
        }
    }
    None
}
