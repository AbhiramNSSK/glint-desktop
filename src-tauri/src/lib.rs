mod automation;
mod convert;
mod crypto_sig;
mod db;
mod firebase_auth;
mod google_sync;
mod ocr;
mod pdf_assoc;
mod pdf_ops;
mod share_server;

use serde_json::Value;

#[tauri::command]
fn cmd_load_store() -> Result<Value, String> {
    db::load_store()
}

#[tauri::command]
fn cmd_save_store(data: Value) -> Result<(), String> {
    db::save_store(data)
}

#[tauri::command]
fn cmd_data_dir() -> String {
    db::glint_data_dir().to_string_lossy().to_string()
}

#[tauri::command]
fn cmd_read_pdf_base64(path: String) -> Result<String, String> {
    pdf_ops::read_pdf_base64(&path)
}

#[tauri::command]
fn cmd_write_pdf_base64(path: String, data_b64: String) -> Result<u64, String> {
    pdf_ops::write_pdf_base64(&path, &data_b64)
}

#[tauri::command]
fn cmd_inspect_pdf(path: String) -> Result<pdf_ops::PdfMetaInfo, String> {
    pdf_ops::inspect_pdf(&path)
}

#[tauri::command]
fn cmd_create_pdf(
    out_path: String,
    title: String,
    body_text: String,
    width_pt: f32,
    height_pt: f32,
    pages_count: usize,
) -> Result<usize, String> {
    pdf_ops::create_blank_or_text_pdf(&out_path, &title, &body_text, width_pt, height_pt, pages_count)
}

#[tauri::command]
fn cmd_merge_pdfs(input_paths: Vec<String>, out_path: String) -> Result<usize, String> {
    pdf_ops::merge_pdfs(input_paths, &out_path)
}

#[tauri::command]
fn cmd_split_pdf(pdf_path: String, out_dir: String, pages_per_file: usize) -> Result<Vec<String>, String> {
    pdf_ops::split_pdf_by_count(&pdf_path, &out_dir, pages_per_file)
}

#[tauri::command]
fn cmd_extract_pages(pdf_path: String, out_path: String, pages: Vec<u32>) -> Result<usize, String> {
    pdf_ops::extract_pages(&pdf_path, &out_path, pages)
}

#[tauri::command]
fn cmd_delete_pages(pdf_path: String, out_path: String, pages: Vec<u32>) -> Result<usize, String> {
    pdf_ops::delete_pages(&pdf_path, &out_path, pages)
}

#[tauri::command]
fn cmd_rotate_pages(pdf_path: String, out_path: String, pages: Vec<u32>, degrees: i64) -> Result<(), String> {
    pdf_ops::rotate_pages(&pdf_path, &out_path, pages, degrees)
}

#[tauri::command]
fn cmd_crop_pages(
    pdf_path: String,
    out_path: String,
    top: f64,
    right: f64,
    bottom: f64,
    left: f64,
    pages: Option<Vec<u32>>,
) -> Result<(), String> {
    pdf_ops::crop_pages(&pdf_path, &out_path, top, right, bottom, left, pages)
}

#[tauri::command]
fn cmd_crop_pages_norm(
    pdf_path: String,
    out_path: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    view_rot_delta: i64,
    pages: Option<Vec<u32>>,
) -> Result<(), String> {
    pdf_ops::crop_pages_norm(&pdf_path, &out_path, x, y, w, h, view_rot_delta, pages)
}

#[tauri::command]
fn cmd_reset_crop(
    pdf_path: String,
    out_path: String,
    pages: Option<Vec<u32>>,
) -> Result<(), String> {
    pdf_ops::reset_crop(&pdf_path, &out_path, pages)
}

#[tauri::command]
fn cmd_apply_watermark(
    pdf_path: String,
    out_path: String,
    text: String,
    opacity: f32,
    angle: f32,
    font_size: f32,
    r: f32,
    g: f32,
    b: f32,
    pages: Option<Vec<u32>>,
) -> Result<(), String> {
    pdf_ops::apply_watermark(&pdf_path, &out_path, &text, opacity, angle, font_size, (r, g, b), pages)
}

#[tauri::command]
fn cmd_apply_header_footer(
    pdf_path: String,
    out_path: String,
    header_left: String,
    header_center: String,
    header_right: String,
    footer_left: String,
    footer_center: String,
    footer_right: String,
    font_size: f32,
) -> Result<(), String> {
    pdf_ops::apply_header_footer(
        &pdf_path,
        &out_path,
        &header_left,
        &header_center,
        &header_right,
        &footer_left,
        &footer_center,
        &footer_right,
        font_size,
    )
}

#[tauri::command]
fn cmd_apply_bates(
    pdf_path: String,
    out_path: String,
    prefix: String,
    suffix: String,
    start_number: u64,
    digits: usize,
    position: String,
) -> Result<u64, String> {
    pdf_ops::apply_bates_numbering(&pdf_path, &out_path, &prefix, &suffix, start_number, digits, &position)
}

#[tauri::command]
fn cmd_set_metadata(
    pdf_path: String,
    out_path: String,
    title: String,
    author: String,
    subject: String,
    keywords: String,
) -> Result<(), String> {
    pdf_ops::set_metadata(&pdf_path, &out_path, &title, &author, &subject, &keywords)
}

#[tauri::command]
fn cmd_set_bookmarks(pdf_path: String, out_path: String, items: Vec<(String, u32)>) -> Result<(), String> {
    pdf_ops::set_bookmarks(&pdf_path, &out_path, items)
}

#[tauri::command]
fn cmd_embed_attachment(pdf_path: String, out_path: String, attachment_path: String) -> Result<String, String> {
    pdf_ops::embed_attachment(&pdf_path, &out_path, &attachment_path)
}

#[tauri::command]
fn cmd_compress_pdf(pdf_path: String, out_path: String, level: String) -> Result<(u64, u64), String> {
    pdf_ops::compress_pdf(&pdf_path, &out_path, &level)
}

#[tauri::command]
fn cmd_redact_sanitize(
    pdf_path: String,
    out_path: String,
    rects: Vec<pdf_ops::RedactRect>,
    terms: Vec<String>,
    sanitize_metadata: bool,
    remove_annotations: bool,
) -> Result<usize, String> {
    pdf_ops::true_redact_and_sanitize(&pdf_path, &out_path, rects, terms, sanitize_metadata, remove_annotations)
}

#[tauri::command]
fn cmd_add_form_fields(
    pdf_path: String,
    out_path: String,
    fields: Vec<pdf_ops::FormFieldSpec>,
) -> Result<usize, String> {
    pdf_ops::add_form_fields(&pdf_path, &out_path, fields)
}

#[tauri::command]
fn cmd_preflight_audit(pdf_path: String) -> Result<Vec<pdf_ops::PreflightIssueOut>, String> {
    pdf_ops::run_preflight_and_a11y_audit(&pdf_path)
}

#[tauri::command]
fn cmd_fix_a11y_pdfa(pdf_path: String, out_path: String, title: String, lang: String) -> Result<(), String> {
    pdf_ops::auto_fix_a11y_and_pdfa(&pdf_path, &out_path, &title, &lang)
}

#[tauri::command]
fn cmd_extract_text(pdf_path: String) -> Result<Vec<(u32, String)>, String> {
    pdf_ops::extract_text_all_pages(&pdf_path)
}

#[tauri::command]
fn cmd_images_to_pdf(image_paths: Vec<String>, out_path: String, filter_mode: String) -> Result<usize, String> {
    convert::images_to_pdf(image_paths, &out_path, &filter_mode)
}

#[tauri::command]
fn cmd_convert_to_pdf(input_path: String, out_path: String) -> Result<usize, String> {
    convert::office_or_text_to_pdf(&input_path, &out_path)
}

#[tauri::command]
fn cmd_web_capture(url: String, out_path: String, title: Option<String>) -> Result<usize, String> {
    convert::web_capture_to_pdf(&url, &out_path, title.as_deref())
}

#[tauri::command]
fn cmd_export_pdf(pdf_path: String, out_path: String, format: String) -> Result<String, String> {
    convert::export_pdf(&pdf_path, &out_path, &format)
}

#[tauri::command]
fn cmd_create_portfolio(name: String, file_paths: Vec<String>, out_path: String) -> Result<usize, String> {
    convert::create_pdf_portfolio(&name, file_paths, &out_path)
}

#[tauri::command]
fn cmd_parse_geojson(path: String) -> Result<Vec<convert::GeoFeature>, String> {
    convert::parse_geojson(&path)
}

#[tauri::command]
fn cmd_run_ocr(image_path: String) -> Result<String, String> {
    ocr::run_ocr_on_image(&image_path)
}

#[tauri::command]
fn cmd_create_digital_id(
    common_name: String,
    email: String,
    organization: String,
) -> Result<crypto_sig::DigitalCertPublic, String> {
    crypto_sig::create_digital_id(&common_name, &email, &organization)
}

#[tauri::command]
fn cmd_list_digital_ids() -> Result<Vec<crypto_sig::DigitalCertPublic>, String> {
    crypto_sig::list_digital_ids()
}

#[tauri::command]
fn cmd_sign_pdf_cert(
    pdf_path: String,
    out_path: String,
    cert_id: String,
    reason: String,
    location: String,
) -> Result<crypto_sig::VerificationResult, String> {
    crypto_sig::sign_pdf_with_cert(&pdf_path, &out_path, &cert_id, &reason, &location)
}

#[tauri::command]
fn cmd_verify_pdf_sig(pdf_path: String) -> Result<crypto_sig::VerificationResult, String> {
    crypto_sig::verify_pdf_signature(&pdf_path)
}

#[tauri::command]
fn cmd_google_sign_in(client_id: String, client_secret: String) -> Result<google_sync::GoogleAuthStatus, String> {
    google_sync::google_sign_in(&client_id, &client_secret)
}

#[tauri::command]
fn cmd_google_sign_out() -> Result<(), String> {
    google_sync::google_sign_out()
}

#[tauri::command]
fn cmd_google_status() -> google_sync::GoogleAuthStatus {
    google_sync::google_status()
}

#[tauri::command]
fn cmd_drive_list_files() -> Result<Vec<google_sync::DriveFileItem>, String> {
    google_sync::list_drive_files()
}

#[tauri::command]
fn cmd_drive_upload_file(local_path: String) -> Result<google_sync::DriveFileItem, String> {
    google_sync::upload_file_to_drive(&local_path)
}

#[tauri::command]
fn cmd_start_share_server(doc_name: String, port: u16) -> Result<String, String> {
    share_server::start_review_server(doc_name, port)
}

#[tauri::command]
fn cmd_stop_share_server() {
    share_server::stop_review_server();
}

#[tauri::command]
fn cmd_get_share_comments() -> Vec<share_server::ReviewComment> {
    share_server::get_review_comments()
}

#[tauri::command]
fn cmd_run_action_batch(
    input_paths: Vec<String>,
    out_dir: String,
    steps: Vec<automation::BatchStep>,
) -> Result<automation::BatchReport, String> {
    automation::run_action_batch(input_paths, &out_dir, steps)
}

#[tauri::command]
fn cmd_open_path(path: String) -> Result<(), String> {
    open::that(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn cmd_get_startup_pdf() -> Option<String> {
    pdf_assoc::get_startup_pdf_path()
}

#[tauri::command]
fn cmd_register_default_pdf() -> Result<String, String> {
    pdf_assoc::register_as_default_pdf_app()
}

#[tauri::command]
fn cmd_pdf_default_status() -> serde_json::Value {
    pdf_assoc::get_pdf_default_status()
}

#[tauri::command]
fn cmd_open_default_apps() -> Result<(), String> {
    pdf_assoc::open_default_apps_settings()
}

#[tauri::command]
fn cmd_fb_google_sign_in(auth_bridge_url: String) -> Result<firebase_auth::FirebasePublicStatus, String> {
    firebase_auth::google_sign_in_firebase(&auth_bridge_url)
}

#[tauri::command]
fn cmd_fb_sign_out() -> Result<(), String> {
    firebase_auth::sign_out()
}

#[tauri::command]
fn cmd_fb_status() -> firebase_auth::FirebasePublicStatus {
    firebase_auth::get_status()
}

#[tauri::command]
fn cmd_fb_push_vault(vault: Value) -> Result<String, String> {
    firebase_auth::push_vault_to_firestore(vault)
}

#[tauri::command]
fn cmd_fb_pull_vault() -> Result<Option<Value>, String> {
    firebase_auth::pull_vault_from_firestore()
}

#[tauri::command]
fn cmd_fb_upload_pdf(local_path: String) -> Result<Value, String> {
    firebase_auth::upload_pdf_to_storage(&local_path)
}

#[tauri::command]
fn cmd_fb_list_pdfs() -> Result<Vec<Value>, String> {
    firebase_auth::list_storage_pdfs()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            cmd_load_store,
            cmd_save_store,
            cmd_data_dir,
            cmd_read_pdf_base64,
            cmd_write_pdf_base64,
            cmd_inspect_pdf,
            cmd_create_pdf,
            cmd_merge_pdfs,
            cmd_split_pdf,
            cmd_extract_pages,
            cmd_delete_pages,
            cmd_rotate_pages,
            cmd_crop_pages,
            cmd_crop_pages_norm,
            cmd_reset_crop,
            cmd_apply_watermark,
            cmd_apply_header_footer,
            cmd_apply_bates,
            cmd_set_metadata,
            cmd_set_bookmarks,
            cmd_embed_attachment,
            cmd_compress_pdf,
            cmd_redact_sanitize,
            cmd_add_form_fields,
            cmd_preflight_audit,
            cmd_fix_a11y_pdfa,
            cmd_extract_text,
            cmd_images_to_pdf,
            cmd_convert_to_pdf,
            cmd_web_capture,
            cmd_export_pdf,
            cmd_create_portfolio,
            cmd_parse_geojson,
            cmd_run_ocr,
            cmd_create_digital_id,
            cmd_list_digital_ids,
            cmd_sign_pdf_cert,
            cmd_verify_pdf_sig,
            cmd_google_sign_in,
            cmd_google_sign_out,
            cmd_google_status,
            cmd_drive_list_files,
            cmd_drive_upload_file,
            cmd_start_share_server,
            cmd_stop_share_server,
            cmd_get_share_comments,
            cmd_run_action_batch,
            cmd_open_path,
            cmd_get_startup_pdf,
            cmd_register_default_pdf,
            cmd_pdf_default_status,
            cmd_open_default_apps,
            cmd_fb_google_sign_in,
            cmd_fb_sign_out,
            cmd_fb_status,
            cmd_fb_push_vault,
            cmd_fb_pull_vault,
            cmd_fb_upload_pdf,
            cmd_fb_list_pdfs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Glint Desktop");
}
