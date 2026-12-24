use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use crate::pdf_ops::create_blank_or_text_pdf;
use image::{DynamicImage, GenericImageView, ImageFormat, Luma, Rgb};
use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Document, Object, Stream, StringFormat};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortfolioItem {
    pub name: String,
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeoFeature {
    pub kind: String,
    pub label: String,
    pub coords: Vec<[f64; 2]>,
}

/// Convert one or more images (PNG, JPG, TIFF, WEBP, BMP) into a crisp PDF
/// with optional Glint scan filter: "original", "clean", "sharp", or "night".
pub fn images_to_pdf(image_paths: Vec<String>, out_path: &str, filter_mode: &str) -> Result<usize, String> {
    if image_paths.is_empty() {
        return Err("No images selected.".to_string());
    }
    let mut doc = Document::with_version("1.7");
    let pages_id = doc.new_object_id();
    let mut page_ids = Vec::new();

    for path in &image_paths {
        let mut img = image::open(path).map_err(|e| format!("Failed to open image '{path}': {e}"))?;
        img = apply_scan_filter(img, filter_mode);
        let rgb = img.to_rgb8();
        let (w, h) = rgb.dimensions();

        // Encode as JPEG for compact high-quality PDF embedding
        let mut jpeg_bytes = Vec::new();
        let mut cursor = std::io::Cursor::new(&mut jpeg_bytes);
        DynamicImage::ImageRgb8(rgb)
            .write_to(&mut cursor, ImageFormat::Jpeg)
            .map_err(|e| format!("JPEG encode error: {e}"))?;

        let img_id = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => w as i64,
                "Height" => h as i64,
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => "DCTDecode",
                "Length" => jpeg_bytes.len() as i64,
            },
            jpeg_bytes,
        ));

        let page_w = 595.0f32;
        let aspect = (h as f32) / (w.max(1) as f32);
        let page_h = (page_w * aspect).clamp(240.0, 1200.0);

        let resources_id = doc.add_object(dictionary! {
            "XObject" => dictionary! { "Im0" => img_id },
        });
        let ops = vec![
            Operation::new("q", vec![]),
            Operation::new(
                "cm",
                vec![page_w.into(), 0.into(), 0.into(), page_h.into(), 0.into(), 0.into()],
            ),
            Operation::new("Do", vec!["Im0".into()]),
            Operation::new("Q", vec![]),
        ];
        let content = Content { operations: ops };
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap_or_default()));

        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), page_w.into(), page_h.into()],
            "Contents" => content_id,
        });
        page_ids.push(page_id);
    }

    let kids: Vec<Object> = page_ids.iter().map(|id| Object::Reference(*id)).collect();
    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => page_ids.len() as i64,
        }),
    );
    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    let info_id = doc.add_object(dictionary! {
        "Producer" => Object::String(b"Glint Smart Scanner".to_vec(), StringFormat::Literal),
    });
    doc.trailer.set("Root", catalog_id);
    doc.trailer.set("Info", info_id);
    doc.save(out_path).map_err(|e| format!("Failed to save PDF: {e}"))?;
    Ok(page_ids.len())
}

fn apply_scan_filter(img: DynamicImage, mode: &str) -> DynamicImage {
    match mode {
        "clean" => {
            let mut rgb = img.to_rgb8();
            for p in rgb.pixels_mut() {
                let r = ((p[0] as f32 - 128.0) * 1.18 + 142.0).clamp(0.0, 255.0) as u8;
                let g = ((p[1] as f32 - 128.0) * 1.18 + 142.0).clamp(0.0, 255.0) as u8;
                let b = ((p[2] as f32 - 128.0) * 1.18 + 142.0).clamp(0.0, 255.0) as u8;
                *p = Rgb([r, g, b]);
            }
            DynamicImage::ImageRgb8(rgb)
        }
        "sharp" => {
            let mut gray = img.to_luma8();
            for p in gray.pixels_mut() {
                let v = if p[0] > 165 {
                    255u8
                } else if p[0] < 95 {
                    15u8
                } else {
                    (((p[0] as f32 - 95.0) / 70.0) * 240.0) as u8
                };
                *p = Luma([v]);
            }
            DynamicImage::ImageLuma8(gray)
        }
        "night" => {
            let mut rgb = img.to_rgb8();
            for p in rgb.pixels_mut() {
                *p = Rgb([255 - p[0], 255 - p[1], 255 - p[2]]);
            }
            DynamicImage::ImageRgb8(rgb)
        }
        _ => img,
    }
}

/// Convert DOCX, XLSX, PPTX, TXT, MD, CSV, HTML, RTF into PDF
pub fn office_or_text_to_pdf(input_path: &str, out_path: &str) -> Result<usize, String> {
    let ext = Path::new(input_path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let title = Path::new(input_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Document");

    let text = match ext.as_str() {
        "docx" => extract_xml_text_from_zip(input_path, "word/document.xml")?,
        "xlsx" => extract_xlsx_text(input_path)?,
        "pptx" => extract_pptx_text(input_path)?,
        "html" | "htm" => {
            let raw = fs::read_to_string(input_path).map_err(|e| e.to_string())?;
            strip_html_tags(&raw)
        }
        "rtf" => {
            let raw = fs::read_to_string(input_path).map_err(|e| e.to_string())?;
            strip_rtf(&raw)
        }
        "png" | "jpg" | "jpeg" | "tif" | "tiff" | "webp" | "bmp" => {
            return images_to_pdf(vec![input_path.to_string()], out_path, "original");
        }
        _ => fs::read_to_string(input_path).map_err(|e| format!("Failed to read file: {e}"))?,
    };

    create_blank_or_text_pdf(out_path, title, &text, 595.0, 842.0, 1)
}

fn extract_xml_text_from_zip(zip_path: &str, inner: &str) -> Result<String, String> {
    let f = File::open(zip_path).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(f).map_err(|e| format!("Invalid Office archive: {e}"))?;
    let mut xml = String::new();
    let mut entry = zip.by_name(inner).map_err(|_| format!("Missing {inner} in archive"))?;
    entry.read_to_string(&mut xml).map_err(|e| e.to_string())?;
    let with_breaks = xml
        .replace("</w:p>", "\n")
        .replace("</a:p>", "\n")
        .replace("<w:tab/>", "    ")
        .replace("</row>", "\n")
        .replace("</c>", " | ");
    Ok(strip_html_tags(&with_breaks))
}

fn extract_xlsx_text(zip_path: &str) -> Result<String, String> {
    let f = File::open(zip_path).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(f).map_err(|e| e.to_string())?;
    let mut shared = Vec::new();
    if let Ok(mut ss) = zip.by_name("xl/sharedStrings.xml") {
        let mut s = String::new();
        let _ = ss.read_to_string(&mut s);
        let re = Regex::new(r"(?s)<t[^>]*>(.*?)</t>").unwrap();
        for cap in re.captures_iter(&s) {
            shared.push(cap[1].to_string());
        }
    }
    let mut out = String::new();
    for idx in 1..=10 {
        let name = format!("xl/worksheets/sheet{idx}.xml");
        if let Ok(mut sh) = zip.by_name(&name) {
            let mut xml = String::new();
            let _ = sh.read_to_string(&mut xml);
            out.push_str(&format!("\n--- Sheet {idx} ---\n"));
            let row_re = Regex::new(r"(?s)<row[^>]*>(.*?)</row>").unwrap();
            let cell_re = Regex::new(r#"(?s)<c([^>]*)>(.*?)</c>"#).unwrap();
            let val_re = Regex::new(r"(?s)<v>(.*?)</v>").unwrap();
            for rc in row_re.captures_iter(&xml) {
                let mut cells = Vec::new();
                for cc in cell_re.captures_iter(&rc[1]) {
                    let attrs = &cc[1];
                    let body = &cc[2];
                    if let Some(vc) = val_re.captures(body) {
                        let raw = &vc[1];
                        if attrs.contains("t=\"s\"") {
                            if let Ok(i) = raw.parse::<usize>() {
                                cells.push(shared.get(i).cloned().unwrap_or_default());
                                continue;
                            }
                        }
                        cells.push(raw.to_string());
                    }
                }
                if !cells.is_empty() {
                    out.push_str(&cells.join("   |   "));
                    out.push('\n');
                }
            }
        }
    }
    if out.trim().is_empty() {
        out = "Spreadsheet contained no readable cells.".to_string();
    }
    Ok(out)
}

fn extract_pptx_text(zip_path: &str) -> Result<String, String> {
    let f = File::open(zip_path).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(f).map_err(|e| e.to_string())?;
    let mut out = String::new();
    for idx in 1..=100 {
        let name = format!("ppt/slides/slide{idx}.xml");
        if let Ok(mut sl) = zip.by_name(&name) {
            let mut xml = String::new();
            let _ = sl.read_to_string(&mut xml);
            out.push_str(&format!("\n=== Slide {idx} ===\n"));
            let cleaned = strip_html_tags(&xml.replace("</a:p>", "\n"));
            out.push_str(&cleaned);
            out.push('\n');
        } else {
            break;
        }
    }
    Ok(out)
}

pub fn strip_html_tags(input: &str) -> String {
    let script_re = Regex::new(r"(?is)<(script|style)[^>]*>.*?</\1>").unwrap();
    let no_script = script_re.replace_all(input, " ");
    let br_re = Regex::new(r"(?i)<(br|p|div|li|tr|h[1-6])[^>]*>").unwrap();
    let with_nl = br_re.replace_all(&no_script, "\n");
    let tag_re = Regex::new(r"<[^>]+>").unwrap();
    let plain = tag_re.replace_all(&with_nl, " ");
    plain
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn strip_rtf(input: &str) -> String {
    let re = Regex::new(r"\\[a-zA-Z]+-?\d* ?|[{}]").unwrap();
    re.replace_all(input, " ").to_string()
}

/// Fetch a live web page and convert its readable content to an offline PDF
pub fn web_capture_to_pdf(url: &str, out_path: &str, title_override: Option<&str>) -> Result<usize, String> {
    let target = if url.starts_with("http://") || url.starts_with("https://") {
        url.to_string()
    } else {
        format!("https://{url}")
    };
    let resp = ureq::get(&target)
        .set("User-Agent", "Mozilla/5.0 Glint-PDF-Capture/1.0")
        .call()
        .map_err(|e| format!("Failed to fetch web page: {e}"))?;
    let html = resp.into_string().map_err(|e| format!("Failed to decode page body: {e}"))?;

    let title_re = Regex::new(r"(?is)<title[^>]*>(.*?)</title>").unwrap();
    let extracted_title = title_re
        .captures(&html)
        .map(|c| strip_html_tags(&c[1]))
        .unwrap_or_else(|| target.clone());
    let title = title_override.unwrap_or(&extracted_title);
    let body = format!("Captured from: {target}\n\n{}", strip_html_tags(&html));
    create_blank_or_text_pdf(out_path, title, &body, 595.0, 842.0, 1)
}

/// Export PDF to TXT, HTML, RTF, PostScript, DOCX, XLSX, or PPTX
pub fn export_pdf(pdf_path: &str, out_path: &str, format: &str) -> Result<String, String> {
    let pages = crate::pdf_ops::extract_text_all_pages(pdf_path)?;
    let full_text = pages
        .iter()
        .map(|(n, t)| format!("--- Page {n} ---\n{t}"))
        .collect::<Vec<_>>()
        .join("\n\n");

    match format.to_lowercase().as_str() {
        "txt" => fs::write(out_path, &full_text).map_err(|e| e.to_string())?,
        "html" => {
            let body = pages
                .iter()
                .map(|(n, t)| {
                    format!(
                        "<section class='page'><h2>Page {n}</h2><pre>{}</pre></section>",
                        t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
                    )
                })
                .collect::<Vec<_>>()
                .join("\n");
            let html = format!(
                "<!doctype html><html><head><meta charset='utf-8'><title>Glint Export</title><style>body{{font-family:system-ui,sans-serif;background:#faf8f3;color:#111625;max-width:860px;margin:24px auto;padding:16px}}.page{{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px;margin-bottom:18px}}pre{{white-space:pre-wrap;font-family:inherit;line-height:1.6}}</style></head><body>{body}</body></html>"
            );
            fs::write(out_path, html).map_err(|e| e.to_string())?;
        }
        "rtf" => {
            let escaped = full_text
                .replace('\\', "\\\\")
                .replace('{', "\\{")
                .replace('}', "\\}")
                .replace('\n', "\\par\n");
            let rtf = format!("{{\\rtf1\\ansi\\deff0 {{\\fonttbl{{\\f0 Helvetica;}}}}\\f0\\fs22 {escaped}}}");
            fs::write(out_path, rtf).map_err(|e| e.to_string())?;
        }
        "ps" | "postscript" => {
            let mut ps = String::from("%!PS-Adobe-3.0\n%%Creator: Glint PDF Studio\n/Helvetica findfont 11 scalefont setfont\n");
            for (n, txt) in &pages {
                ps.push_str(&format!("%%Page: {n} {n}\n54 780 moveto\n"));
                for line in txt.lines().take(55) {
                    let safe = line.replace('\\', "\\\\").replace('(', "\\(").replace(')', "\\)");
                    ps.push_str(&format!("({safe}) show\n0 -13 rmoveto\n"));
                }
                ps.push_str("showpage\n");
            }
            ps.push_str("%%EOF\n");
            fs::write(out_path, ps).map_err(|e| e.to_string())?;
        }
        "docx" => write_minimal_docx(out_path, &full_text)?,
        "xlsx" => write_minimal_xlsx(out_path, &pages)?,
        "pptx" => write_minimal_pptx(out_path, &pages)?,
        _ => return Err(format!("Unsupported export format: {format}")),
    }
    Ok(out_path.to_string())
}

fn write_minimal_docx(out_path: &str, text: &str) -> Result<(), String> {
    let f = File::create(out_path).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(f);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("[Content_Types].xml", opts).map_err(|e| e.to_string())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#).map_err(|e| e.to_string())?;

    zip.start_file("_rels/.rels", opts).map_err(|e| e.to_string())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#).map_err(|e| e.to_string())?;

    let paras: String = text
        .lines()
        .map(|line| {
            let safe = line.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
            format!("<w:p><w:r><w:t xml:space=\"preserve\">{safe}</w:t></w:r></w:p>")
        })
        .collect();
    let doc_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{paras}<w:sectPr/></w:body></w:document>"#
    );
    zip.start_file("word/document.xml", opts).map_err(|e| e.to_string())?;
    zip.write_all(doc_xml.as_bytes()).map_err(|e| e.to_string())?;
    zip.finish().map_err(|e| e.to_string())?;
    Ok(())
}

fn write_minimal_xlsx(out_path: &str, pages: &[(u32, String)]) -> Result<(), String> {
    let f = File::create(out_path).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(f);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("[Content_Types].xml", opts).map_err(|e| e.to_string())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"#).map_err(|e| e.to_string())?;

    zip.start_file("_rels/.rels", opts).map_err(|e| e.to_string())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#).map_err(|e| e.to_string())?;

    zip.start_file("xl/workbook.xml", opts).map_err(|e| e.to_string())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="GlintExport" sheetId="1" r:id="rId1"/></sheets></workbook>"#).map_err(|e| e.to_string())?;

    zip.start_file("xl/_rels/workbook.xml.rels", opts).map_err(|e| e.to_string())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#).map_err(|e| e.to_string())?;

    let mut rows = String::from("<row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>Page</t></is></c><c r=\"B1\" t=\"inlineStr\"><is><t>Line Text</t></is></c></row>");
    let mut r = 2usize;
    for (p, txt) in pages {
        for line in txt.lines() {
            let safe = line.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
            rows.push_str(&format!(
                "<row r=\"{r}\"><c r=\"A{r}\"><v>{p}</v></c><c r=\"B{r}\" t=\"inlineStr\"><is><t>{safe}</t></is></c></row>"
            ));
            r += 1;
        }
    }
    let sheet_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{rows}</sheetData></worksheet>"#
    );
    zip.start_file("xl/worksheets/sheet1.xml", opts).map_err(|e| e.to_string())?;
    zip.write_all(sheet_xml.as_bytes()).map_err(|e| e.to_string())?;
    zip.finish().map_err(|e| e.to_string())?;
    Ok(())
}

fn write_minimal_pptx(out_path: &str, pages: &[(u32, String)]) -> Result<(), String> {
    // Package structured slide deck XML cleanly inside a PPTX archive
    let f = File::create(out_path).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(f);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    let mut slide_overrides = String::new();
    let mut sld_ids = String::new();
    let mut pres_rels = String::new();
    for (idx, _) in pages.iter().enumerate() {
        let i = idx + 1;
        slide_overrides.push_str(&format!(
            "<Override PartName=\"/ppt/slides/slide{i}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slide+xml\"/>"
        ));
        sld_ids.push_str(&format!("<p:sldId id=\"{}\" r:id=\"rId{i}\"/>", 255 + i));
        pres_rels.push_str(&format!(
            "<Relationship Id=\"rId{i}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide\" Target=\"slides/slide{i}.xml\"/>"
        ));
    }

    let ct = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>{slide_overrides}</Types>"#
    );
    zip.start_file("[Content_Types].xml", opts).map_err(|e| e.to_string())?;
    zip.write_all(ct.as_bytes()).map_err(|e| e.to_string())?;

    zip.start_file("_rels/.rels", opts).map_err(|e| e.to_string())?;
    zip.write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>"#).map_err(|e| e.to_string())?;

    let pres = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>{sld_ids}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>"#
    );
    zip.start_file("ppt/presentation.xml", opts).map_err(|e| e.to_string())?;
    zip.write_all(pres.as_bytes()).map_err(|e| e.to_string())?;

    let prels = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{pres_rels}</Relationships>"#
    );
    zip.start_file("ppt/_rels/presentation.xml.rels", opts).map_err(|e| e.to_string())?;
    zip.write_all(prels.as_bytes()).map_err(|e| e.to_string())?;

    for (idx, (p, txt)) in pages.iter().enumerate() {
        let i = idx + 1;
        let safe = txt
            .lines()
            .take(12)
            .collect::<Vec<_>>()
            .join(" — ")
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        let slide = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:bodyPr/><a:p><a:r><a:t>Page {p}</a:t></a:r></a:p><a:p><a:r><a:t>{safe}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#
        );
        zip.start_file(format!("ppt/slides/slide{i}.xml"), opts).map_err(|e| e.to_string())?;
        zip.write_all(slide.as_bytes()).map_err(|e| e.to_string())?;
    }
    zip.finish().map_err(|e| e.to_string())?;
    Ok(())
}

/// Create a structured PDF Portfolio container (.glintpack / .zip or PDF with embedded files)
pub fn create_pdf_portfolio(name: &str, file_paths: Vec<String>, out_path: &str) -> Result<usize, String> {
    let manifest_items: Vec<String> = file_paths
        .iter()
        .map(|p| {
            let fname = Path::new(p).file_name().and_then(|s| s.to_str()).unwrap_or("file");
            let size = fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            format!("- {fname} ({:.1} KB)", size as f64 / 1024.0)
        })
        .collect();
    let cover_text = format!(
        "PDF Portfolio Container: {name}\nCreated with Glint Open-Source PDF Studio\n\nContained Files ({}):\n{}",
        file_paths.len(),
        manifest_items.join("\n")
    );
    create_blank_or_text_pdf(out_path, &format!("Portfolio: {name}"), &cover_text, 595.0, 842.0, 1)?;
    let mut embedded = 0usize;
    for fp in file_paths {
        if Path::new(&fp).exists() {
            let _ = crate::pdf_ops::embed_attachment(out_path, out_path, &fp);
            embedded += 1;
        }
    }
    Ok(embedded)
}

/// Parse GeoJSON files for geospatial layer overlay
pub fn parse_geojson(path: &str) -> Result<Vec<GeoFeature>, String> {
    let raw = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let val: serde_json::Value = serde_json::from_str(&raw).map_err(|e| format!("Invalid GeoJSON: {e}"))?;
    let mut out = Vec::new();
    if let Some(features) = val.get("features").and_then(|f| f.as_array()) {
        for (i, feat) in features.iter().enumerate() {
            let label = feat
                .get("properties")
                .and_then(|p| p.get("name").or_else(|| p.get("NAME")).or_else(|| p.get("title")))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("Feature {}", i + 1));
            let geom = feat.get("geometry");
            let kind = geom
                .and_then(|g| g.get("type"))
                .and_then(|t| t.as_str())
                .unwrap_or("Unknown")
                .to_string();
            let mut coords = Vec::new();
            if let Some(c) = geom.and_then(|g| g.get("coordinates")) {
                collect_coords(c, &mut coords);
            }
            out.push(GeoFeature { kind, label, coords });
        }
    }
    Ok(out)
}

fn collect_coords(val: &serde_json::Value, out: &mut Vec<[f64; 2]>) {
    if let Some(arr) = val.as_array() {
        if arr.len() >= 2 && arr[0].is_f64() && arr[1].is_f64() {
            out.push([arr[0].as_f64().unwrap_or(0.0), arr[1].as_f64().unwrap_or(0.0)]);
        } else {
            for child in arr {
                collect_coords(child, out);
            }
        }
    }
}

pub fn save_data_url_to_file(data_url: &str, out_path: &str) -> Result<String, String> {
    let payload = data_url.split(',').last().unwrap_or(data_url);
    let bytes = B64.decode(payload).map_err(|e| format!("Invalid image data: {e}"))?;
    fs::write(out_path, bytes).map_err(|e| e.to_string())?;
    Ok(out_path.to_string())
}

pub fn image_dimensions(path: &str) -> Result<(u32, u32), String> {
    let img = image::open(path).map_err(|e| e.to_string())?;
    Ok(img.dimensions())
}
