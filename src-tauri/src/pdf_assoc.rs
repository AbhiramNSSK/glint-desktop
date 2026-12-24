use std::env;
use std::process::Command;

/// Returns a PDF file path passed on the command line (e.g., when double-clicking a .pdf in Explorer).
pub fn get_startup_pdf_path() -> Option<String> {
    env::args().skip(1).find(|arg| {
        let low = arg.to_lowercase();
        (low.ends_with(".pdf") || low.ends_with(".PDF")) && std::path::Path::new(arg).exists()
    })
}

/// Registers Glint in HKCU (user-scope, zero admin required) as a Windows PDF handler
/// so it appears in "Open With" and Windows 11 Default Apps settings.
pub fn register_as_default_pdf_app() -> Result<String, String> {
    let exe_path = env::current_exe().map_err(|e| format!("Failed to locate glint.exe: {e}"))?;
    let exe = exe_path.to_string_lossy().to_string();
    let open_cmd = format!("\"{exe}\" \"%1\"");
    let icon_val = format!("\"{exe}\",0");

    let commands: Vec<Vec<String>> = vec![
        // ProgID: Glint.PDF
        vec!["add".into(), r"HKCU\Software\Classes\Glint.PDF".into(), "/ve".into(), "/d".into(), "Glint PDF Document".into(), "/f".into()],
        vec!["add".into(), r"HKCU\Software\Classes\Glint.PDF\DefaultIcon".into(), "/ve".into(), "/d".into(), icon_val.clone(), "/f".into()],
        vec!["add".into(), r"HKCU\Software\Classes\Glint.PDF\shell\open\command".into(), "/ve".into(), "/d".into(), open_cmd.clone(), "/f".into()],
        // Applications\glint.exe
        vec!["add".into(), r"HKCU\Software\Classes\Applications\glint.exe".into(), "/v".into(), "FriendlyAppName".into(), "/d".into(), "Glint PDF Studio".into(), "/f".into()],
        vec!["add".into(), r"HKCU\Software\Classes\Applications\glint.exe\SupportedTypes".into(), "/v".into(), ".pdf".into(), "/d".into(), "".into(), "/f".into()],
        vec!["add".into(), r"HKCU\Software\Classes\Applications\glint.exe\shell\open\command".into(), "/ve".into(), "/d".into(), open_cmd, "/f".into()],
        // .pdf OpenWithProgids
        vec!["add".into(), r"HKCU\Software\Classes\.pdf\OpenWithProgids".into(), "/v".into(), "Glint.PDF".into(), "/t".into(), "REG_NONE".into(), "/f".into()],
        // Capabilities + RegisteredApplications (makes Glint show cleanly in Windows 11 Default Apps)
        vec!["add".into(), r"HKCU\Software\Hemvar\Glint\Capabilities".into(), "/v".into(), "ApplicationName".into(), "/d".into(), "Glint PDF Studio".into(), "/f".into()],
        vec!["add".into(), r"HKCU\Software\Hemvar\Glint\Capabilities".into(), "/v".into(), "ApplicationDescription".into(), "/d".into(), "Open-source PDF viewer, editor, OCR, e-sign, and studio powered by Rust.".into(), "/f".into()],
        vec!["add".into(), r"HKCU\Software\Hemvar\Glint\Capabilities".into(), "/v".into(), "ApplicationIcon".into(), "/d".into(), icon_val, "/f".into()],
        vec!["add".into(), r"HKCU\Software\Hemvar\Glint\Capabilities\FileAssociations".into(), "/v".into(), ".pdf".into(), "/d".into(), "Glint.PDF".into(), "/f".into()],
        vec!["add".into(), r"HKCU\Software\RegisteredApplications".into(), "/v".into(), "Glint PDF Studio".into(), "/d".into(), r"Software\Hemvar\Glint\Capabilities".into(), "/f".into()],
    ];

    for args in commands {
        let status = Command::new("reg")
            .args(&args)
            .output()
            .map_err(|e| format!("Failed to invoke reg.exe: {e}"))?;
        if !status.status.success() {
            let stderr = String::from_utf8_lossy(&status.stderr);
            return Err(format!("Registry registration failed: {stderr}"));
        }
    }

    // Open Windows 11 Default Apps directly to Glint so the user can confirm in 1 click
    let _ = open::that("ms-settings:defaultapps?registeredAppUser=Glint%20PDF%20Studio");

    Ok("Glint is now registered as a PDF handler. Pick Glint under '.pdf' in the Windows Default Apps window that opened.".to_string())
}

/// Checks whether Glint is registered as a PDF handler and whether it's the current UserChoice default.
pub fn get_pdf_default_status() -> serde_json::Value {
    let registered = Command::new("reg")
        .args(["query", r"HKCU\Software\Classes\Glint.PDF"])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false);

    let is_default = Command::new("reg")
        .args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf\UserChoice", "/v", "ProgId"])
        .output()
        .map(|o| {
            let out = String::from_utf8_lossy(&o.stdout);
            out.contains("Glint.PDF")
        })
        .unwrap_or(false);

    serde_json::json!({
        "registered": registered,
        "isDefault": is_default
    })
}

/// Opens Windows Default Apps settings directly.
pub fn open_default_apps_settings() -> Result<(), String> {
    open::that("ms-settings:defaultapps?registeredAppUser=Glint%20PDF%20Studio")
        .map_err(|e| format!("Could not open Default Apps settings: {e}"))
}
