use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;

pub fn glint_data_dir() -> PathBuf {
    let base = dirs::data_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("Glint");
    let _ = fs::create_dir_all(&dir);
    let _ = fs::create_dir_all(dir.join("certs"));
    let _ = fs::create_dir_all(dir.join("vault"));
    let _ = fs::create_dir_all(dir.join("exports"));
    let _ = fs::create_dir_all(dir.join("temp"));
    dir
}

pub fn store_path() -> PathBuf {
    glint_data_dir().join("glint-store.json")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenStore {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
    pub email: String,
    pub name: String,
    pub picture: Option<String>,
    pub drive_folder_id: Option<String>,
}

pub fn tokens_path() -> PathBuf {
    glint_data_dir().join("google-tokens.json")
}

pub fn load_store() -> Result<Value, String> {
    let path = store_path();
    if !path.exists() {
        return Ok(Value::Null);
    }
    let content = fs::read_to_string(&path).map_err(|e| format!("Failed to read store: {e}"))?;
    let val: Value = serde_json::from_str(&content).map_err(|e| format!("Invalid store JSON: {e}"))?;
    Ok(val)
}

pub fn save_store(data: Value) -> Result<(), String> {
    let path = store_path();
    let tmp = path.with_extension("json.tmp");
    let serialized = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    fs::write(&tmp, serialized).map_err(|e| format!("Failed to write store: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Failed to commit store: {e}"))?;
    Ok(())
}

pub fn save_tokens(tokens: &TokenStore) -> Result<(), String> {
    let path = tokens_path();
    let serialized = serde_json::to_string_pretty(tokens).map_err(|e| e.to_string())?;
    fs::write(&path, serialized).map_err(|e| format!("Failed to save tokens: {e}"))?;
    Ok(())
}

pub fn load_tokens() -> Option<TokenStore> {
    let path = tokens_path();
    let content = fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

pub fn clear_tokens() -> Result<(), String> {
    let path = tokens_path();
    if path.exists() {
        fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    Ok(())
}
