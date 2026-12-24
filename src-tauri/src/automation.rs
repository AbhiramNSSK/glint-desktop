use crate::pdf_ops::{
    apply_bates_numbering, apply_header_footer, apply_watermark, auto_fix_a11y_and_pdfa,
    compress_pdf, rotate_pages, true_redact_and_sanitize,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchStep {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub label: String,
    pub params: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchReport {
    pub processed: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub outputs: Vec<String>,
    pub logs: Vec<String>,
}

pub fn run_action_batch(
    input_paths: Vec<String>,
    out_dir: &str,
    steps: Vec<BatchStep>,
) -> Result<BatchReport, String> {
    fs::create_dir_all(out_dir).map_err(|e| format!("Failed to create output folder: {e}"))?;
    let mut files = Vec::new();
    for p in input_paths {
        let path = Path::new(&p);
        if path.is_dir() {
            for entry in WalkDir::new(path).max_depth(3).into_iter().flatten() {
                if entry.file_type().is_file()
                    && entry.path().extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("pdf")).unwrap_or(false)
                {
                    files.push(entry.path().to_string_lossy().to_string());
                }
            }
        } else if path.is_file() {
            files.push(p);
        }
    }

    let mut report = BatchReport {
        processed: files.len(),
        succeeded: 0,
        failed: 0,
        outputs: Vec::new(),
        logs: Vec::new(),
    };
    let mut bates_counter = 1u64;

    for src in files {
        let fname = Path::new(&src).file_name().and_then(|s| s.to_str()).unwrap_or("doc.pdf");
        let target = format!("{out_dir}\\{fname}");
        if fs::copy(&src, &target).is_err() {
            report.failed += 1;
            report.logs.push(format!("✗ Could not copy {fname}"));
            continue;
        }
        let mut ok = true;
        for step in &steps {
            let res: Result<(), String> = match step.kind.as_str() {
                "watermark" => {
                    let text = step.params["text"].as_str().unwrap_or("CONFIDENTIAL");
                    let opacity = step.params["opacity"].as_f64().unwrap_or(0.22) as f32;
                    let angle = step.params["angle"].as_f64().unwrap_or(40.0) as f32;
                    apply_watermark(&target, &target, text, opacity, angle, 54.0, (0.45, 0.32, 0.14), None)
                }
                "header_footer" => {
                    let hl = step.params["headerLeft"].as_str().unwrap_or("");
                    let fc = step.params["footerCenter"].as_str().unwrap_or("Page <<page>> of <<total>>");
                    apply_header_footer(&target, &target, hl, "", "", "", fc, "", 9.0)
                }
                "bates" => {
                    let prefix = step.params["prefix"].as_str().unwrap_or("GLINT-");
                    let digits = step.params["digits"].as_u64().unwrap_or(6) as usize;
                    match apply_bates_numbering(&target, &target, prefix, "", bates_counter, digits, "bottom-right") {
                        Ok(next) => {
                            bates_counter = next;
                            Ok(())
                        }
                        Err(e) => Err(e),
                    }
                }
                "compress" => {
                    let level = step.params["level"].as_str().unwrap_or("balanced");
                    compress_pdf(&target, &target, level).map(|_| ())
                }
                "sanitize" => true_redact_and_sanitize(&target, &target, vec![], vec![], true, false).map(|_| ()),
                "rotate" => {
                    let deg = step.params["degrees"].as_i64().unwrap_or(90);
                    let meta = crate::pdf_ops::inspect_pdf(&target);
                    let count = meta.map(|m| m.page_count).unwrap_or(1);
                    let pages: Vec<u32> = (1..=count as u32).collect();
                    rotate_pages(&target, &target, pages, deg)
                }
                "pdfa_tag" => auto_fix_a11y_and_pdfa(&target, &target, fname, "en-US"),
                _ => Ok(()),
            };
            if let Err(e) = res {
                report.logs.push(format!("✗ {fname} [{label}]: {e}", label = step.label));
                ok = false;
                break;
            }
        }
        if ok {
            report.succeeded += 1;
            report.outputs.push(target);
            report.logs.push(format!("✓ Completed {fname} ({} steps)", steps.len()));
        } else {
            report.failed += 1;
        }
    }
    Ok(report)
}
