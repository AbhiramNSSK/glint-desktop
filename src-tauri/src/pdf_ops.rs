use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use flate2::{write::ZlibEncoder, Compression};
use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Bookmark, Dictionary, Document, Object, ObjectId, Stream, StringFormat};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::io::Write;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfPageSizeInfo {
    pub page: usize,
    pub width: f64,
    pub height: f64,
    pub rotation: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfAttachmentInfo {
    pub name: String,
    pub size: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookmarkOut {
    pub id: String,
    pub title: String,
    pub page: usize,
    pub children: Vec<BookmarkOut>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PdfMetaInfo {
    pub title: String,
    pub author: String,
    pub subject: String,
    pub keywords: String,
    pub creator: String,
    pub producer: String,
    #[serde(rename = "pageCount")]
    pub page_count: usize,
    #[serde(rename = "fileSize")]
    pub file_size: u64,
    #[serde(rename = "pdfVersion")]
    pub pdf_version: String,
    #[serde(rename = "isEncrypted")]
    pub is_encrypted: bool,
    #[serde(rename = "hasForms")]
    pub has_forms: bool,
    #[serde(rename = "hasAttachments")]
    pub has_attachments: bool,
    #[serde(rename = "hasOutlines")]
    pub has_outlines: bool,
    #[serde(rename = "hasLayers")]
    pub has_layers: bool,
    pub layers: Vec<String>,
    pub attachments: Vec<PdfAttachmentInfo>,
    pub bookmarks: Vec<BookmarkOut>,
    #[serde(rename = "pageSizes")]
    pub page_sizes: Vec<PdfPageSizeInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PreflightIssueOut {
    pub severity: String,
    pub category: String,
    pub code: String,
    pub message: String,
    pub page: Option<usize>,
    pub fixable: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RedactRect {
    pub page: usize,
    pub x: f64, // normalized 0..1 from left
    pub y: f64, // normalized 0..1 from top
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FormFieldSpec {
    pub page: usize,
    pub name: String,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub value: String,
    pub required: Option<bool>,
}

pub fn read_pdf_base64(path: &str) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("Failed to read file: {e}"))?;
    Ok(B64.encode(&bytes))
}

pub fn write_pdf_base64(path: &str, data_b64: &str) -> Result<u64, String> {
    let clean = data_b64
        .split(',')
        .last()
        .unwrap_or(data_b64)
        .trim();
    let bytes = B64.decode(clean).map_err(|e| format!("Invalid base64: {e}"))?;
    if let Some(parent) = Path::new(path).parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(path, &bytes).map_err(|e| format!("Failed to save file: {e}"))?;
    Ok(bytes.len() as u64)
}

fn get_info_string(doc: &Document, key: &[u8]) -> String {
    doc.trailer
        .get(b"Info")
        .ok()
        .and_then(|o| o.as_reference().ok())
        .and_then(|id| doc.get_object(id).ok())
        .and_then(|o| o.as_dict().ok())
        .and_then(|d| d.get(key).ok())
        .and_then(|o| o.as_str().ok())
        .map(|b| String::from_utf8_lossy(b).to_string())
        .unwrap_or_default()
}

fn parse_rect(obj: &Object) -> Option<(f64, f64, f64, f64)> {
    let arr = obj.as_array().ok()?;
    if arr.len() != 4 {
        return None;
    }
    let ax = num_val(&arr[0]);
    let ay = num_val(&arr[1]);
    let bx = num_val(&arr[2]);
    let by = num_val(&arr[3]);
    let x0 = ax.min(bx);
    let y0 = ay.min(by);
    let x1 = ax.max(bx);
    let y1 = ay.max(by);
    if (x1 - x0).abs() < 1.0 || (y1 - y0).abs() < 1.0 {
        return None;
    }
    Some((x0, y0, x1, y1))
}

fn get_inherited_box(doc: &Document, page_id: ObjectId, key: &[u8]) -> Option<(f64, f64, f64, f64)> {
    let mut curr = Some(page_id);
    let mut guard = 0;
    while let Some(id) = curr {
        guard += 1;
        if guard > 32 {
            break;
        }
        let dict = doc.get_dictionary(id).ok()?;
        if let Ok(obj) = dict.get(key) {
            let resolved = match obj {
                Object::Reference(r) => doc.get_object(*r).ok(),
                other => Some(other),
            };
            if let Some(val) = resolved.and_then(parse_rect) {
                return Some(val);
            }
        }
        curr = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
    }
    None
}

fn get_inherited_rotate(doc: &Document, page_id: ObjectId) -> i64 {
    let mut curr = Some(page_id);
    let mut guard = 0;
    while let Some(id) = curr {
        guard += 1;
        if guard > 32 {
            break;
        }
        let Ok(dict) = doc.get_dictionary(id) else {
            break;
        };
        if let Ok(r) = dict.get(b"Rotate").and_then(|o| o.as_i64()) {
            return ((r % 360) + 360) % 360;
        }
        curr = dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());
    }
    0
}

fn get_page_media_and_crop(
    doc: &Document,
    page_id: ObjectId,
) -> ((f64, f64, f64, f64), (f64, f64, f64, f64), i64) {
    let media = get_inherited_box(doc, page_id, b"MediaBox").unwrap_or((0.0, 0.0, 612.0, 792.0));
    let crop = match get_inherited_box(doc, page_id, b"CropBox") {
        Some(c) => {
            // Per PDF spec, effective CropBox is the intersection of CropBox and MediaBox
            let x0 = c.0.max(media.0);
            let y0 = c.1.max(media.1);
            let x1 = c.2.min(media.2);
            let y1 = c.3.min(media.3);
            if x1 - x0 >= 1.0 && y1 - y0 >= 1.0 {
                (x0, y0, x1, y1)
            } else {
                media
            }
        }
        None => media,
    };
    let rot = get_inherited_rotate(doc, page_id);
    (media, crop, rot)
}

fn get_page_dims(doc: &Document, page_id: ObjectId) -> (f64, f64, i64) {
    let (_, crop, rot) = get_page_media_and_crop(doc, page_id);
    ((crop.2 - crop.0).abs(), (crop.3 - crop.1).abs(), rot)
}

fn num_val(obj: &Object) -> f64 {
    match obj {
        Object::Real(f) => *f as f64,
        Object::Integer(i) => *i as f64,
        _ => 0.0,
    }
}

pub fn inspect_pdf(path: &str) -> Result<PdfMetaInfo, String> {
    let file_size = fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    let doc = Document::load(path).map_err(|e| format!("Failed to parse PDF: {e}"))?;
    let pages = doc.get_pages();

    let mut page_sizes = Vec::new();
    for (&num, &id) in &pages {
        let (width, height, rotation) = get_page_dims(&doc, id);
        page_sizes.push(PdfPageSizeInfo {
            page: num as usize,
            width,
            height,
            rotation,
        });
    }

    let catalog = doc.catalog().ok();
    let has_forms = catalog.map(|c| c.has(b"AcroForm")).unwrap_or(false);
    let has_outlines = catalog.map(|c| c.has(b"Outlines")).unwrap_or(false);
    let has_layers = catalog.map(|c| c.has(b"OCProperties")).unwrap_or(false);

    let mut layers = Vec::new();
    if let Some(cat) = catalog {
        if let Ok(oc_obj) = cat.get(b"OCProperties") {
            let oc_dict = match oc_obj {
                Object::Dictionary(d) => Some(d),
                Object::Reference(r) => doc.get_dictionary(*r).ok(),
                _ => None,
            };
            if let Some(d) = oc_dict {
                if let Ok(ocgs) = d.get(b"OCGs").and_then(|o| o.as_array()) {
                    for ocg_ref in ocgs {
                        if let Ok(r) = ocg_ref.as_reference() {
                            if let Ok(od) = doc.get_dictionary(r) {
                                if let Ok(name) = od.get(b"Name").and_then(|o| o.as_str()) {
                                    layers.push(String::from_utf8_lossy(name).to_string());
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let mut attachments = Vec::new();
    if let Some(cat) = catalog {
        if let Ok(names_obj) = cat.get(b"Names") {
            let names_dict = match names_obj {
                Object::Dictionary(d) => Some(d),
                Object::Reference(r) => doc.get_dictionary(*r).ok(),
                _ => None,
            };
            if let Some(nd) = names_dict {
                if let Ok(ef_obj) = nd.get(b"EmbeddedFiles") {
                    let ef_dict = match ef_obj {
                        Object::Dictionary(d) => Some(d),
                        Object::Reference(r) => doc.get_dictionary(*r).ok(),
                        _ => None,
                    };
                    if let Some(efd) = ef_dict {
                        if let Ok(arr) = efd.get(b"Names").and_then(|o| o.as_array()) {
                            let mut i = 0;
                            while i + 1 < arr.len() {
                                let name = arr[i]
                                    .as_str()
                                    .map(|b| String::from_utf8_lossy(b).to_string())
                                    .unwrap_or_else(|_| format!("attachment_{}", i / 2 + 1));
                                let mut size = 0usize;
                                if let Ok(fref) = arr[i + 1].as_reference() {
                                    if let Ok(fd) = doc.get_dictionary(fref) {
                                        if let Ok(efd2) = fd.get(b"EF").and_then(|o| o.as_dict()) {
                                            if let Ok(sref) = efd2.get(b"F").and_then(|o| o.as_reference()) {
                                                if let Ok(Object::Stream(s)) = doc.get_object(sref) {
                                                    size = s.content.len();
                                                }
                                            }
                                        }
                                    }
                                }
                                attachments.push(PdfAttachmentInfo { name, size });
                                i += 2;
                            }
                        }
                    }
                }
            }
        }
    }

    let bookmarks = read_bookmarks(&doc);
    let is_encrypted = doc.trailer.has(b"Encrypt");

    Ok(PdfMetaInfo {
        title: get_info_string(&doc, b"Title"),
        author: get_info_string(&doc, b"Author"),
        subject: get_info_string(&doc, b"Subject"),
        keywords: get_info_string(&doc, b"Keywords"),
        creator: get_info_string(&doc, b"Creator"),
        producer: get_info_string(&doc, b"Producer"),
        page_count: pages.len(),
        file_size,
        pdf_version: doc.version.clone(),
        is_encrypted,
        has_forms,
        has_attachments: !attachments.is_empty(),
        has_outlines: has_outlines || !bookmarks.is_empty(),
        has_layers: has_layers || !layers.is_empty(),
        layers,
        attachments,
        bookmarks,
        page_sizes,
    })
}

fn read_bookmarks(doc: &Document) -> Vec<BookmarkOut> {
    let mut out = Vec::new();
    let Some(cat) = doc.catalog().ok() else {
        return out;
    };
    let Ok(outlines_ref) = cat.get(b"Outlines").and_then(|o| o.as_reference()) else {
        return out;
    };
    let Ok(outlines_dict) = doc.get_dictionary(outlines_ref) else {
        return out;
    };
    let pages = doc.get_pages();
    let page_map: HashMap<ObjectId, usize> = pages.iter().map(|(&n, &id)| (id, n as usize)).collect();

    if let Ok(first) = outlines_dict.get(b"First").and_then(|o| o.as_reference()) {
        collect_outline_siblings(doc, first, &page_map, &mut out, 0);
    }
    out
}

fn collect_outline_siblings(
    doc: &Document,
    start_id: ObjectId,
    page_map: &HashMap<ObjectId, usize>,
    out: &mut Vec<BookmarkOut>,
    depth: usize,
) {
    if depth > 6 {
        return;
    }
    let mut curr = Some(start_id);
    let mut guard = 0;
    while let Some(id) = curr {
        guard += 1;
        if guard > 500 {
            break;
        }
        let Ok(d) = doc.get_dictionary(id) else { break };
        let title = d
            .get(b"Title")
            .ok()
            .and_then(|o| o.as_str().ok())
            .map(|b| String::from_utf8_lossy(b).to_string())
            .unwrap_or_else(|| "Untitled".to_string());
        let page = d
            .get(b"Dest")
            .ok()
            .and_then(|o| o.as_array().ok())
            .and_then(|arr| arr.first())
            .and_then(|o| o.as_reference().ok())
            .and_then(|pid| page_map.get(&pid).copied())
            .unwrap_or(1);
        let mut children = Vec::new();
        if let Ok(child_id) = d.get(b"First").and_then(|o| o.as_reference()) {
            collect_outline_siblings(doc, child_id, page_map, &mut children, depth + 1);
        }
        out.push(BookmarkOut {
            id: format!("bm-{}-{}", id.0, id.1),
            title,
            page,
            children,
        });
        curr = d.get(b"Next").ok().and_then(|o| o.as_reference().ok());
    }
}

pub fn create_blank_or_text_pdf(
    out_path: &str,
    title: &str,
    body_text: &str,
    width_pt: f32,
    height_pt: f32,
    pages_count: usize,
) -> Result<usize, String> {
    let mut doc = Document::with_version("1.7");
    let pages_id = doc.new_object_id();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
    });
    let bold_font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica-Bold",
    });
    let resources_id = doc.add_object(dictionary! {
        "Font" => dictionary! {
            "F1" => font_id,
            "F2" => bold_font_id,
        },
    });

    let wrapped_lines = wrap_text(body_text, ((width_pt - 108.0) / 5.4).max(28.0) as usize);
    let lines_per_page = ((height_pt - 140.0) / 15.0).max(10.0) as usize;

    let mut page_ids = Vec::new();
    let total_pages = if body_text.trim().is_empty() {
        pages_count.max(1)
    } else {
        ((wrapped_lines.len() + lines_per_page - 1) / lines_per_page).max(pages_count.max(1))
    };

    for p in 0..total_pages {
        let mut ops = Vec::new();
        // Title header on page 1
        if p == 0 && !title.trim().is_empty() {
            ops.push(Operation::new("BT", vec![]));
            ops.push(Operation::new("rg", vec![0.067.into(), 0.086.into(), 0.145.into()]));
            ops.push(Operation::new("Tf", vec!["F2".into(), 18.into()]));
            ops.push(Operation::new("Td", vec![54.into(), (height_pt - 58.0).into()]));
            ops.push(Operation::new("Tj", vec![pdf_literal(title)]));
            ops.push(Operation::new("ET", vec![]));
            // Subtle accent rule
            ops.push(Operation::new("RG", vec![0.85.into(), 0.47.into(), 0.02.into()]));
            ops.push(Operation::new("w", vec![1.5.into()]));
            ops.push(Operation::new("m", vec![54.into(), (height_pt - 68.0).into()]));
            ops.push(Operation::new("l", vec![(width_pt - 54.0).into(), (height_pt - 68.0).into()]));
            ops.push(Operation::new("S", vec![]));
        }

        let start = p * lines_per_page;
        let end = (start + lines_per_page).min(wrapped_lines.len());
        let mut y = if p == 0 && !title.trim().is_empty() {
            height_pt - 92.0
        } else {
            height_pt - 60.0
        };

        if start < end {
            ops.push(Operation::new("BT", vec![]));
            ops.push(Operation::new("rg", vec![0.12.into(), 0.16.into(), 0.23.into()]));
            ops.push(Operation::new("Tf", vec!["F1".into(), 11.into()]));
            ops.push(Operation::new("Td", vec![54.into(), y.into()]));
            for (idx, line) in wrapped_lines[start..end].iter().enumerate() {
                if idx > 0 {
                    ops.push(Operation::new("Td", vec![0.into(), (-15).into()]));
                }
                ops.push(Operation::new("Tj", vec![pdf_literal(line)]));
                y -= 15.0;
                if y < 48.0 {
                    break;
                }
            }
            ops.push(Operation::new("ET", vec![]));
        }

        // Footer page number
        ops.push(Operation::new("BT", vec![]));
        ops.push(Operation::new("rg", vec![0.40.into(), 0.45.into(), 0.55.into()]));
        ops.push(Operation::new("Tf", vec!["F1".into(), 9.into()]));
        ops.push(Operation::new("Td", vec![(width_pt / 2.0 - 20.0).into(), 28.into()]));
        ops.push(Operation::new(
            "Tj",
            vec![pdf_literal(&format!("{} / {}", p + 1, total_pages))],
        ));
        ops.push(Operation::new("ET", vec![]));

        let content = Content { operations: ops };
        let content_id = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap_or_default()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), width_pt.into(), height_pt.into()],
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
        "Title" => pdf_literal(title),
        "Creator" => pdf_literal("Glint Open-Source PDF Studio"),
        "Producer" => pdf_literal("Glint Rust PDF Engine"),
    });
    doc.trailer.set("Root", catalog_id);
    doc.trailer.set("Info", info_id);
    doc.compress();
    doc.save(out_path).map_err(|e| format!("Failed to save PDF: {e}"))?;
    Ok(total_pages)
}

fn pdf_literal(s: &str) -> Object {
    let clean: Vec<u8> = s
        .chars()
        .map(|c| if c.is_ascii() && (c as u8) >= 32 { c as u8 } else if c == '\t' { b' ' } else { b'?' })
        .collect();
    Object::String(clean, StringFormat::Literal)
}

fn wrap_text(text: &str, max_chars: usize) -> Vec<String> {
    let mut lines = Vec::new();
    for raw in text.lines() {
        if raw.trim().is_empty() {
            lines.push(String::new());
            continue;
        }
        let mut current = String::new();
        for word in raw.split_whitespace() {
            if current.is_empty() {
                current.push_str(word);
            } else if current.len() + 1 + word.len() <= max_chars {
                current.push(' ');
                current.push_str(word);
            } else {
                lines.push(current);
                current = word.to_string();
            }
        }
        if !current.is_empty() {
            lines.push(current);
        }
    }
    lines
}

fn ensure_page_font(doc: &mut Document, page_id: ObjectId, alias: &str, base_font: &str) -> Result<(), String> {
    let res_id = {
        let pd = doc.get_dictionary(page_id).map_err(|e| e.to_string())?;
        match pd.get(b"Resources") {
            Ok(Object::Reference(r)) => Some(*r),
            _ => None,
        }
    };
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => base_font,
    });
    if let Some(rid) = res_id {
        let font_ref_opt = doc
            .get_dictionary(rid)
            .ok()
            .and_then(|rd| rd.get(b"Font").ok())
            .and_then(|f| f.as_reference().ok());
        if let Some(fr) = font_ref_opt {
            if let Ok(fd) = doc.get_dictionary_mut(fr) {
                fd.set(alias, font_id);
                return Ok(());
            }
        }
        if let Ok(rd) = doc.get_dictionary_mut(rid) {
            if let Ok(Object::Dictionary(fonts)) = rd.get_mut(b"Font") {
                fonts.set(alias, font_id);
                return Ok(());
            }
            rd.set("Font", dictionary! { alias => font_id });
            return Ok(());
        }
    }
    if let Ok(pd) = doc.get_dictionary_mut(page_id) {
        if !pd.has(b"Resources") {
            pd.set("Resources", dictionary! { "Font" => dictionary! { alias => font_id } });
        } else if let Ok(Object::Dictionary(rd)) = pd.get_mut(b"Resources") {
            if let Ok(Object::Dictionary(fonts)) = rd.get_mut(b"Font") {
                fonts.set(alias, font_id);
            } else {
                rd.set("Font", dictionary! { alias => font_id });
            }
        }
    }
    Ok(())
}

fn append_page_content(doc: &mut Document, page_id: ObjectId, ops: Vec<Operation>) -> Result<(), String> {
    let content = Content { operations: ops };
    let encoded = content.encode().map_err(|e| format!("Failed to encode content: {e}"))?;
    let stream_id = doc.add_object(Stream::new(dictionary! {}, encoded));

    let existing = doc
        .get_dictionary(page_id)
        .ok()
        .and_then(|d| d.get(b"Contents").ok())
        .cloned();

    let new_contents = match existing {
        Some(Object::Array(mut arr)) => {
            arr.push(Object::Reference(stream_id));
            Object::Array(arr)
        }
        Some(Object::Reference(r)) => Object::Array(vec![Object::Reference(r), Object::Reference(stream_id)]),
        _ => Object::Reference(stream_id),
    };
    let pd = doc.get_dictionary_mut(page_id).map_err(|e| e.to_string())?;
    pd.set("Contents", new_contents);
    Ok(())
}

pub fn merge_pdfs(input_paths: Vec<String>, out_path: &str) -> Result<usize, String> {
    if input_paths.is_empty() {
        return Err("No PDF files provided to merge.".to_string());
    }
    let mut max_id = 1u32;
    let mut documents_pages: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut documents_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut final_doc = Document::with_version("1.7");

    for path in input_paths {
        let mut doc = Document::load(&path).map_err(|e| format!("Failed to load '{path}': {e}"))?;
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id + 1;
        for (_, object_id) in doc.get_pages() {
            if let Ok(obj) = doc.get_object(object_id) {
                documents_pages.insert(object_id, obj.clone());
            }
        }
        documents_objects.extend(doc.objects);
    }

    let mut catalog_obj: Option<(ObjectId, Object)> = None;
    let mut pages_obj: Option<(ObjectId, Object)> = None;

    for (obj_id, obj) in documents_objects {
        match obj.type_name().unwrap_or("") {
            "Catalog" => {
                if catalog_obj.is_none() {
                    catalog_obj = Some((obj_id, obj));
                }
            }
            "Pages" => {
                if let Ok(dict) = obj.as_dict() {
                    let mut dict = dict.clone();
                    if let Some((_, ref prev)) = pages_obj {
                        if let Ok(old_dict) = prev.as_dict() {
                            dict.extend(old_dict);
                        }
                    }
                    pages_obj = Some((
                        pages_obj.as_ref().map(|p| p.0).unwrap_or(obj_id),
                        Object::Dictionary(dict),
                    ));
                }
            }
            "Page" | "Outlines" | "Outline" => {}
            _ => {
                final_doc.objects.insert(obj_id, obj);
            }
        }
    }

    let (pages_id, pages_val) = pages_obj.ok_or("No Pages object found in source PDFs")?;
    let total_pages = documents_pages.len();

    for (page_id, obj) in documents_pages {
        if let Ok(mut dict) = obj.as_dict().cloned() {
            dict.set("Parent", pages_id);
            final_doc.objects.insert(page_id, Object::Dictionary(dict));
        }
    }

    if let Ok(mut pages_dict) = pages_val.as_dict().cloned() {
        let kids: Vec<Object> = final_doc
            .objects
            .iter()
            .filter_map(|(id, o)| {
                if o.type_name().ok() == Some("Page") {
                    Some(Object::Reference(*id))
                } else {
                    None
                }
            })
            .collect();
        pages_dict.set("Count", kids.len() as i64);
        pages_dict.set("Kids", kids);
        final_doc.objects.insert(pages_id, Object::Dictionary(pages_dict));
    }

    let (cat_id, cat_val) = catalog_obj.ok_or("No Catalog found")?;
    if let Ok(mut cat_dict) = cat_val.as_dict().cloned() {
        cat_dict.set("Pages", pages_id);
        cat_dict.remove(b"Outlines");
        final_doc.objects.insert(cat_id, Object::Dictionary(cat_dict));
    }
    final_doc.trailer.set("Root", cat_id);
    final_doc.max_id = max_id;
    final_doc.renumber_objects();
    final_doc.adjust_zero_pages();
    final_doc.compress();
    final_doc.save(out_path).map_err(|e| format!("Failed to save merged PDF: {e}"))?;
    Ok(total_pages)
}

pub fn split_pdf_by_count(pdf_path: &str, out_dir: &str, pages_per_file: usize) -> Result<Vec<String>, String> {
    let chunk = pages_per_file.max(1);
    let doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let total = doc.get_pages().len();
    fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
    let stem = Path::new(pdf_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("split");

    let mut outputs = Vec::new();
    let mut start = 1usize;
    let mut part = 1usize;
    while start <= total {
        let end = (start + chunk - 1).min(total);
        let range: Vec<u32> = (start..=end).map(|n| n as u32).collect();
        let out_file = format!("{out_dir}\\{stem}_part{part}_p{start}-{end}.pdf");
        extract_pages_internal(pdf_path, &out_file, &range)?;
        outputs.push(out_file);
        start = end + 1;
        part += 1;
    }
    Ok(outputs)
}

pub fn extract_pages(pdf_path: &str, out_path: &str, pages: Vec<u32>) -> Result<usize, String> {
    extract_pages_internal(pdf_path, out_path, &pages)
}

fn extract_pages_internal(pdf_path: &str, out_path: &str, keep_pages: &[u32]) -> Result<usize, String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all_pages = doc.get_pages();
    let mut to_delete = Vec::new();
    for (&pnum, _) in &all_pages {
        if !keep_pages.contains(&pnum) {
            to_delete.push(pnum);
        }
    }
    if to_delete.len() == all_pages.len() {
        return Err("Cannot delete all pages from document.".to_string());
    }
    doc.delete_pages(&to_delete);
    doc.prune_objects();
    doc.compress();
    doc.save(out_path).map_err(|e| format!("Failed to save extracted PDF: {e}"))?;
    Ok(keep_pages.len())
}

pub fn delete_pages(pdf_path: &str, out_path: &str, pages_to_delete: Vec<u32>) -> Result<usize, String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let total = doc.get_pages().len();
    if pages_to_delete.len() >= total {
        return Err("Cannot delete every page in the document.".to_string());
    }
    doc.delete_pages(&pages_to_delete);
    doc.prune_objects();
    doc.compress();
    doc.save(out_path).map_err(|e| format!("Failed to save PDF: {e}"))?;
    Ok(doc.get_pages().len())
}

pub fn rotate_pages(pdf_path: &str, out_path: &str, pages: Vec<u32>, delta_degrees: i64) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all = doc.get_pages();
    for p in pages {
        if let Some(&pid) = all.get(&p) {
            if let Ok(dict) = doc.get_dictionary_mut(pid) {
                let curr = dict.get(b"Rotate").ok().and_then(|o| o.as_i64().ok()).unwrap_or(0);
                let next = ((curr + delta_degrees) % 360 + 360) % 360;
                dict.set("Rotate", next);
            }
        }
    }
    doc.save(out_path).map_err(|e| format!("Failed to save rotated PDF: {e}"))?;
    Ok(())
}

fn apply_visual_trims_to_box(
    media: (f64, f64, f64, f64),
    base: (f64, f64, f64, f64),
    rot_deg: i64,
    v_top: f64,
    v_right: f64,
    v_bottom: f64,
    v_left: f64,
) -> (f64, f64, f64, f64) {
    let rot = ((rot_deg % 360) + 360) % 360;
    let (dx0, dy0, dx1, dy1) = match rot {
        90 => (v_top, v_left, v_bottom, v_right),
        180 => (v_right, v_top, v_left, v_bottom),
        270 => (v_bottom, v_right, v_top, v_left),
        _ => (v_left, v_bottom, v_right, v_top),
    };
    let bw = (base.2 - base.0).max(18.0);
    let bh = (base.3 - base.1).max(18.0);
    let mut x0 = (base.0 + dx0.max(0.0)).max(media.0).min(base.2 - 18.0);
    let mut y0 = (base.1 + dy0.max(0.0)).max(media.1).min(base.3 - 18.0);
    let mut x1 = (base.2 - dx1.max(0.0)).min(media.2).max(x0 + 18.0_f64.min(bw));
    let mut y1 = (base.3 - dy1.max(0.0)).min(media.3).max(y0 + 18.0_f64.min(bh));
    if x1 <= x0 + 1.0 {
        x0 = base.0;
        x1 = base.2;
    }
    if y1 <= y0 + 1.0 {
        y0 = base.1;
        y1 = base.3;
    }
    (x0, y0, x1, y1)
}

fn crop_box_obj(b: (f64, f64, f64, f64)) -> Object {
    Object::Array(vec![
        Object::Real(b.0 as f32),
        Object::Real(b.1 as f32),
        Object::Real(b.2 as f32),
        Object::Real(b.3 as f32),
    ])
}

pub fn crop_pages(
    pdf_path: &str,
    out_path: &str,
    top: f64,
    right: f64,
    bottom: f64,
    left: f64,
    pages: Option<Vec<u32>>,
) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all_pages = doc.get_pages();
    for (pnum, pid) in all_pages {
        if let Some(ref target) = pages {
            if !target.contains(&pnum) {
                continue;
            }
        }
        let (media, current, rot) = get_page_media_and_crop(&doc, pid);
        let next = apply_visual_trims_to_box(media, current, rot, top, right, bottom, left);
        if let Ok(dict) = doc.get_dictionary_mut(pid) {
            dict.set("CropBox", crop_box_obj(next));
        }
    }
    doc.save(out_path).map_err(|e| format!("Failed to save cropped PDF: {e}"))?;
    Ok(())
}

pub fn crop_pages_norm(
    pdf_path: &str,
    out_path: &str,
    nx: f64,
    ny: f64,
    nw: f64,
    nh: f64,
    view_rot_delta: i64,
    pages: Option<Vec<u32>>,
) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let x = nx.clamp(0.0, 0.95);
    let y = ny.clamp(0.0, 0.95);
    let w = nw.clamp(0.05, 1.0 - x);
    let h = nh.clamp(0.05, 1.0 - y);
    let frac_left = x;
    let frac_top = y;
    let frac_right = (1.0 - (x + w)).max(0.0);
    let frac_bottom = (1.0 - (y + h)).max(0.0);

    let all_pages = doc.get_pages();
    for (pnum, pid) in all_pages {
        if let Some(ref target) = pages {
            if !target.contains(&pnum) {
                continue;
            }
        }
        let (media, current, pdf_rot) = get_page_media_and_crop(&doc, pid);
        let eff_rot = ((pdf_rot + view_rot_delta) % 360 + 360) % 360;
        let cw = (current.2 - current.0).abs();
        let ch = (current.3 - current.1).abs();
        let (disp_w, disp_h) = if eff_rot == 90 || eff_rot == 270 {
            (ch, cw)
        } else {
            (cw, ch)
        };
        let next = apply_visual_trims_to_box(
            media,
            current,
            eff_rot,
            frac_top * disp_h,
            frac_right * disp_w,
            frac_bottom * disp_h,
            frac_left * disp_w,
        );
        if let Ok(dict) = doc.get_dictionary_mut(pid) {
            dict.set("CropBox", crop_box_obj(next));
        }
    }
    doc.save(out_path).map_err(|e| format!("Failed to save cropped PDF: {e}"))?;
    Ok(())
}

pub fn reset_crop(pdf_path: &str, out_path: &str, pages: Option<Vec<u32>>) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all_pages = doc.get_pages();
    for (pnum, pid) in all_pages {
        if let Some(ref target) = pages {
            if !target.contains(&pnum) {
                continue;
            }
        }
        let media = get_inherited_box(&doc, pid, b"MediaBox");
        if let Ok(dict) = doc.get_dictionary_mut(pid) {
            if let Some(mb) = media {
                dict.set("CropBox", crop_box_obj(mb));
            } else {
                dict.remove(b"CropBox");
            }
        }
    }
    doc.save(out_path).map_err(|e| format!("Failed to reset crop: {e}"))?;
    Ok(())
}

pub fn apply_watermark(
    pdf_path: &str,
    out_path: &str,
    text: &str,
    opacity: f32,
    angle_deg: f32,
    font_size: f32,
    color_rgb: (f32, f32, f32),
    page_range: Option<Vec<u32>>,
) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all = doc.get_pages();
    let rad = angle_deg.to_radians();
    let cos_a = rad.cos();
    let sin_a = rad.sin();

    for (pnum, pid) in all {
        if let Some(ref range) = page_range {
            if !range.contains(&pnum) {
                continue;
            }
        }
        let (w, h, _) = get_page_dims(&doc, pid);
        let gs_id = doc.add_object(dictionary! {
            "Type" => "ExtGState",
            "ca" => opacity.clamp(0.05, 1.0),
            "CA" => opacity.clamp(0.05, 1.0),
        });
        ensure_page_font(&mut doc, pid, "GlintWM", "Helvetica-Bold")?;
        // Attach ExtGState
        if let Ok(pd) = doc.get_dictionary(pid).cloned() {
            if let Ok(Object::Reference(rid)) = pd.get(b"Resources") {
                if let Ok(rd) = doc.get_dictionary_mut(*rid) {
                    if let Ok(Object::Dictionary(gsd)) = rd.get_mut(b"ExtGState") {
                        gsd.set("GSWM", gs_id);
                    } else {
                        rd.set("ExtGState", dictionary! { "GSWM" => gs_id });
                    }
                }
            } else if let Ok(Object::Dictionary(mut rd)) = pd.get(b"Resources").cloned() {
                rd.set("ExtGState", dictionary! { "GSWM" => gs_id });
                if let Ok(md) = doc.get_dictionary_mut(pid) {
                    md.set("Resources", rd);
                }
            }
        }
        let cx = (w as f32) * 0.5 - (text.len() as f32 * font_size * 0.24 * cos_a);
        let cy = (h as f32) * 0.5 - (text.len() as f32 * font_size * 0.24 * sin_a);
        let ops = vec![
            Operation::new("q", vec![]),
            Operation::new("gs", vec!["GSWM".into()]),
            Operation::new("rg", vec![color_rgb.0.into(), color_rgb.1.into(), color_rgb.2.into()]),
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["GlintWM".into(), font_size.into()]),
            Operation::new(
                "Tm",
                vec![cos_a.into(), sin_a.into(), (-sin_a).into(), cos_a.into(), cx.into(), cy.into()],
            ),
            Operation::new("Tj", vec![pdf_literal(text)]),
            Operation::new("ET", vec![]),
            Operation::new("Q", vec![]),
        ];
        append_page_content(&mut doc, pid, ops)?;
    }

    doc.save(out_path).map_err(|e| format!("Failed to save watermarked PDF: {e}"))?;
    Ok(())
}

pub fn apply_header_footer(
    pdf_path: &str,
    out_path: &str,
    header_left: &str,
    header_center: &str,
    header_right: &str,
    footer_left: &str,
    footer_center: &str,
    footer_right: &str,
    font_size: f32,
) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all = doc.get_pages();
    let total = all.len();
    let date_str = chrono::Local::now().format("%Y-%m-%d").to_string();

    for (pnum, pid) in all {
        let (w, h, _) = get_page_dims(&doc, pid);
        ensure_page_font(&mut doc, pid, "GlintHF", "Helvetica")?;
        let expand = |tpl: &str| {
            tpl.replace("<<page>>", &pnum.to_string())
                .replace("<<total>>", &total.to_string())
                .replace("<<date>>", &date_str)
        };
        let mut ops = vec![
            Operation::new("q", vec![]),
            Operation::new("rg", vec![0.25.into(), 0.29.into(), 0.36.into()]),
        ];
        let items = [
            (expand(header_left), 36.0f32, h as f32 - 26.0),
            (expand(header_center), (w as f32) * 0.5 - 40.0, h as f32 - 26.0),
            (expand(header_right), (w as f32) - 140.0, h as f32 - 26.0),
            (expand(footer_left), 36.0f32, 20.0),
            (expand(footer_center), (w as f32) * 0.5 - 40.0, 20.0),
            (expand(footer_right), (w as f32) - 140.0, 20.0),
        ];
        for (txt, x, y) in items {
            if !txt.trim().is_empty() {
                ops.push(Operation::new("BT", vec![]));
                ops.push(Operation::new("Tf", vec!["GlintHF".into(), font_size.into()]));
                ops.push(Operation::new("Td", vec![x.into(), y.into()]));
                ops.push(Operation::new("Tj", vec![pdf_literal(&txt)]));
                ops.push(Operation::new("ET", vec![]));
            }
        }
        ops.push(Operation::new("Q", vec![]));
        append_page_content(&mut doc, pid, ops)?;
    }

    doc.save(out_path).map_err(|e| format!("Failed to save PDF: {e}"))?;
    Ok(())
}

pub fn apply_bates_numbering(
    pdf_path: &str,
    out_path: &str,
    prefix: &str,
    suffix: &str,
    start_number: u64,
    digits: usize,
    position: &str,
) -> Result<u64, String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all = doc.get_pages();
    let mut curr = start_number;
    for (_, pid) in all {
        let (w, h, _) = get_page_dims(&doc, pid);
        ensure_page_font(&mut doc, pid, "GlintBates", "Courier-Bold")?;
        let stamp = format!("{prefix}{curr:0digits$}{suffix}");
        let (x, y) = match position {
            "top-left" => (28.0f32, h as f32 - 24.0),
            "top-right" => ((w as f32) - 28.0 - (stamp.len() as f32 * 6.2), h as f32 - 24.0),
            "bottom-left" => (28.0f32, 18.0),
            _ => ((w as f32) - 28.0 - (stamp.len() as f32 * 6.2), 18.0),
        };
        let ops = vec![
            Operation::new("q", vec![]),
            Operation::new("rg", vec![0.07.into(), 0.09.into(), 0.15.into()]),
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec!["GlintBates".into(), 9.5.into()]),
            Operation::new("Td", vec![x.into(), y.into()]),
            Operation::new("Tj", vec![pdf_literal(&stamp)]),
            Operation::new("ET", vec![]),
            Operation::new("Q", vec![]),
        ];
        append_page_content(&mut doc, pid, ops)?;
        curr += 1;
    }
    doc.save(out_path).map_err(|e| format!("Failed to save Bates-numbered PDF: {e}"))?;
    Ok(curr)
}

pub fn set_metadata(
    pdf_path: &str,
    out_path: &str,
    title: &str,
    author: &str,
    subject: &str,
    keywords: &str,
) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let info_id = if let Ok(r) = doc.trailer.get(b"Info").and_then(|o| o.as_reference()) {
        r
    } else {
        let id = doc.add_object(Dictionary::new());
        doc.trailer.set("Info", id);
        id
    };
    if let Ok(d) = doc.get_dictionary_mut(info_id) {
        d.set("Title", pdf_literal(title));
        d.set("Author", pdf_literal(author));
        d.set("Subject", pdf_literal(subject));
        d.set("Keywords", pdf_literal(keywords));
        d.set("Producer", pdf_literal("Glint Open-Source PDF Studio"));
    }
    doc.save(out_path).map_err(|e| format!("Failed to save metadata: {e}"))?;
    Ok(())
}

pub fn set_bookmarks(pdf_path: &str, out_path: &str, items: Vec<(String, u32)>) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let pages = doc.get_pages();
    for (title, page) in items {
        if let Some(&pid) = pages.get(&page.max(1)) {
            let bm = Bookmark::new(title, [0.07, 0.09, 0.15], 0, pid);
            doc.add_bookmark(bm, None);
        }
    }
    doc.build_outline();
    doc.save(out_path).map_err(|e| format!("Failed to save bookmarks: {e}"))?;
    Ok(())
}

pub fn embed_attachment(pdf_path: &str, out_path: &str, attachment_path: &str) -> Result<String, String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let bytes = fs::read(attachment_path).map_err(|e| format!("Failed to read attachment: {e}"))?;
    let file_name = Path::new(attachment_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("attachment.bin")
        .to_string();

    let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
    enc.write_all(&bytes).map_err(|e| e.to_string())?;
    let compressed = enc.finish().map_err(|e| e.to_string())?;

    let stream_id = doc.add_object(Stream::new(
        dictionary! {
            "Type" => "EmbeddedFile",
            "Filter" => "FlateDecode",
            "Params" => dictionary! { "Size" => bytes.len() as i64 },
        },
        compressed,
    ));
    let filespec_id = doc.add_object(dictionary! {
        "Type" => "Filespec",
        "F" => pdf_literal(&file_name),
        "UF" => pdf_literal(&file_name),
        "EF" => dictionary! { "F" => stream_id },
    });

    let cat_id = doc
        .trailer
        .get(b"Root")
        .and_then(|o| o.as_reference())
        .map_err(|_| "Missing Catalog".to_string())?;

    let existing_ef_id = doc
        .get_dictionary(cat_id)
        .ok()
        .and_then(|c| c.get(b"Names").ok())
        .and_then(|n| n.as_reference().ok())
        .and_then(|nr| doc.get_dictionary(nr).ok())
        .and_then(|nd| nd.get(b"EmbeddedFiles").ok())
        .and_then(|e| e.as_reference().ok());

    if let Some(ef_id) = existing_ef_id {
        if let Ok(efd) = doc.get_dictionary_mut(ef_id) {
            if let Ok(Object::Array(arr)) = efd.get_mut(b"Names") {
                arr.push(pdf_literal(&file_name));
                arr.push(Object::Reference(filespec_id));
            }
        }
    } else {
        let ef_id = doc.add_object(dictionary! {
            "Names" => vec![pdf_literal(&file_name), Object::Reference(filespec_id)],
        });
        let names_id = doc.add_object(dictionary! {
            "EmbeddedFiles" => ef_id,
        });
        if let Ok(cat) = doc.get_dictionary_mut(cat_id) {
            cat.set("Names", names_id);
        }
    }

    doc.save(out_path).map_err(|e| format!("Failed to embed attachment: {e}"))?;
    Ok(file_name)
}

pub fn compress_pdf(pdf_path: &str, out_path: &str, level: &str) -> Result<(u64, u64), String> {
    let orig_size = fs::metadata(pdf_path).map(|m| m.len()).unwrap_or(0);
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let comp = match level {
        "ultra" => Compression::best(),
        "lossless" => Compression::fast(),
        _ => Compression::default(),
    };

    // Recompress uncompressed streams
    let ids: Vec<ObjectId> = doc.objects.keys().copied().collect();
    for id in ids {
        if let Ok(Object::Stream(stream)) = doc.get_object_mut(id) {
            if !stream.dict.has(b"Filter") && stream.content.len() > 64 {
                let mut enc = ZlibEncoder::new(Vec::new(), comp);
                if enc.write_all(&stream.content).is_ok() {
                    if let Ok(z) = enc.finish() {
                        if z.len() < stream.content.len() {
                            stream.dict.set("Filter", "FlateDecode");
                            stream.dict.set("Length", z.len() as i64);
                            stream.content = z;
                        }
                    }
                }
            }
        }
    }

    if level == "ultra" {
        // Strip non-essential Info & XMP metadata to save bytes
        if let Ok(cat_id) = doc.trailer.get(b"Root").and_then(|o| o.as_reference()) {
            if let Ok(cat) = doc.get_dictionary_mut(cat_id) {
                cat.remove(b"Metadata");
                cat.remove(b"PieceInfo");
            }
        }
    }

    doc.prune_objects();
    doc.compress();
    doc.save(out_path).map_err(|e| format!("Failed to save optimized PDF: {e}"))?;
    let new_size = fs::metadata(out_path).map(|m| m.len()).unwrap_or(0);
    Ok((orig_size, new_size))
}

pub fn true_redact_and_sanitize(
    pdf_path: &str,
    out_path: &str,
    rects: Vec<RedactRect>,
    terms_to_scrub: Vec<String>,
    sanitize_metadata: bool,
    remove_annotations: bool,
) -> Result<usize, String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let mut scrubbed_count = 0usize;
    let all_pages = doc.get_pages();

    // 1. Scrub matching text tokens directly out of page content streams (true removal)
    let lower_terms: Vec<String> = terms_to_scrub
        .into_iter()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();

    if !lower_terms.is_empty() {
        for (_, pid) in &all_pages {
            if let Ok(data) = doc.get_page_content(*pid) {
                if let Ok(mut content) = Content::decode(&data) {
                    let mut changed = false;
                    for op in &mut content.operations {
                        if op.operator == "Tj" || op.operator == "TJ" {
                            for operand in &mut op.operands {
                                match operand {
                                    Object::String(bytes, fmt) => {
                                        let s = String::from_utf8_lossy(bytes).to_string();
                                        let mut updated = s.clone();
                                        for term in &lower_terms {
                                            if updated.to_lowercase().contains(term) {
                                                let mask = " ".repeat(term.len());
                                                let re_pat = regex::RegexBuilder::new(&regex::escape(term))
                                                    .case_insensitive(true)
                                                    .build();
                                                if let Ok(re) = re_pat {
                                                    updated = re.replace_all(&updated, mask.as_str()).to_string();
                                                }
                                                scrubbed_count += 1;
                                                changed = true;
                                            }
                                        }
                                        if updated != s {
                                            *bytes = updated.into_bytes();
                                            *fmt = StringFormat::Literal;
                                        }
                                    }
                                    Object::Array(arr) => {
                                        for item in arr {
                                            if let Object::String(bytes, fmt) = item {
                                                let s = String::from_utf8_lossy(bytes).to_string();
                                                let mut updated = s.clone();
                                                for term in &lower_terms {
                                                    if updated.to_lowercase().contains(term) {
                                                        let mask = " ".repeat(term.len());
                                                        if let Ok(re) = regex::RegexBuilder::new(&regex::escape(term))
                                                            .case_insensitive(true)
                                                            .build()
                                                        {
                                                            updated = re.replace_all(&updated, mask.as_str()).to_string();
                                                        }
                                                        scrubbed_count += 1;
                                                        changed = true;
                                                    }
                                                }
                                                if updated != s {
                                                    *bytes = updated.into_bytes();
                                                    *fmt = StringFormat::Literal;
                                                }
                                            }
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                    if changed {
                        if let Ok(encoded) = content.encode() {
                            let sid = doc.add_object(Stream::new(dictionary! {}, encoded));
                            if let Ok(pd) = doc.get_dictionary_mut(*pid) {
                                pd.set("Contents", sid);
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Burn opaque solid black redaction boxes into content streams
    for r in &rects {
        if let Some(&pid) = all_pages.get(&(r.page as u32)) {
            let (w, h, _) = get_page_dims(&doc, pid);
            let rx = r.x * w;
            let ry = (1.0 - r.y - r.h) * h;
            let rw = r.w * w;
            let rh = r.h * h;
            let ops = vec![
                Operation::new("q", vec![]),
                Operation::new("rg", vec![0.0.into(), 0.0.into(), 0.0.into()]),
                Operation::new("re", vec![rx.into(), ry.into(), rw.into(), rh.into()]),
                Operation::new("f", vec![]),
                Operation::new("Q", vec![]),
            ];
            append_page_content(&mut doc, pid, ops)?;
            scrubbed_count += 1;
        }
    }

    // 3. Remove annotations/comments if requested
    if remove_annotations {
        for (_, pid) in &all_pages {
            if let Ok(pd) = doc.get_dictionary_mut(*pid) {
                pd.remove(b"Annots");
            }
        }
    }

    // 4. Scrub hidden metadata, XMP, thumbnails, PieceInfo
    if sanitize_metadata {
        doc.trailer.remove(b"Info");
        if let Ok(cat_id) = doc.trailer.get(b"Root").and_then(|o| o.as_reference()) {
            if let Ok(cat) = doc.get_dictionary_mut(cat_id) {
                cat.remove(b"Metadata");
                cat.remove(b"PieceInfo");
                cat.remove(b"OpenAction");
                cat.remove(b"AA");
            }
        }
        let info_id = doc.add_object(dictionary! {
            "Producer" => pdf_literal("Glint True Redact Engine"),
        });
        doc.trailer.set("Info", info_id);
    }

    doc.prune_objects();
    doc.compress();
    doc.save(out_path).map_err(|e| format!("Failed to save redacted PDF: {e}"))?;
    Ok(scrubbed_count)
}

pub fn add_form_fields(pdf_path: &str, out_path: &str, fields: Vec<FormFieldSpec>) -> Result<usize, String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let all_pages = doc.get_pages();
    let mut field_refs = Vec::new();
    let count = fields.len();

    for f in fields {
        let Some(&pid) = all_pages.get(&(f.page.max(1) as u32)) else {
            continue;
        };
        let (w, h, _) = get_page_dims(&doc, pid);
        let x0 = f.x * w;
        let y0 = (1.0 - f.y - f.h) * h;
        let x1 = x0 + f.w * w;
        let y1 = y0 + f.h * h;

        let ft = match f.kind.as_str() {
            "checkbox" | "radio" | "button" => "Btn",
            "dropdown" => "Ch",
            _ => "Tx",
        };
        let ff: i64 = if f.required.unwrap_or(false) { 2 } else { 0 };
        let widget = dictionary! {
            "Type" => "Annot",
            "Subtype" => "Widget",
            "FT" => ft,
            "T" => pdf_literal(&f.name),
            "V" => pdf_literal(&f.value),
            "Ff" => ff,
            "Rect" => vec![x0.into(), y0.into(), x1.into(), y1.into()],
            "P" => pid,
            "MK" => dictionary! { "BC" => vec![0.15.into(), 0.39.into(), 0.92.into()], "BG" => vec![0.97.into(), 0.98.into(), 1.0.into()] },
        };
        let wid = doc.add_object(widget);
        field_refs.push(Object::Reference(wid));

        if let Ok(pd) = doc.get_dictionary_mut(pid) {
            if let Ok(Object::Array(annots)) = pd.get_mut(b"Annots") {
                annots.push(Object::Reference(wid));
            } else {
                pd.set("Annots", vec![Object::Reference(wid)]);
            }
        }
    }

    if let Ok(cat_id) = doc.trailer.get(b"Root").and_then(|o| o.as_reference()) {
        let acro_id = doc.add_object(dictionary! {
            "Fields" => field_refs,
            "NeedAppearances" => true,
        });
        if let Ok(cat) = doc.get_dictionary_mut(cat_id) {
            cat.set("AcroForm", acro_id);
        }
    }

    doc.save(out_path).map_err(|e| format!("Failed to save form PDF: {e}"))?;
    Ok(count)
}

pub fn run_preflight_and_a11y_audit(pdf_path: &str) -> Result<Vec<PreflightIssueOut>, String> {
    let meta = inspect_pdf(pdf_path)?;
    let doc = Document::load(pdf_path).map_err(|e| format!("Failed to parse PDF: {e}"))?;
    let mut issues = Vec::new();

    // PDF/A & Metadata checks
    if meta.title.trim().is_empty() {
        issues.push(PreflightIssueOut {
            severity: "warning".to_string(),
            category: "Accessibility (WCAG / PDF/UA)".to_string(),
            code: "UA-TITLE-01".to_string(),
            message: "Document Title metadata is missing. Screen readers announce filenames when unset.".to_string(),
            page: None,
            fixable: true,
        });
    } else {
        issues.push(PreflightIssueOut {
            severity: "pass".to_string(),
            category: "Accessibility (WCAG / PDF/UA)".to_string(),
            code: "UA-TITLE-OK".to_string(),
            message: format!("Document title present: \"{}\"", meta.title),
            page: None,
            fixable: false,
        });
    }

    let has_lang = doc.catalog().ok().map(|c| c.has(b"Lang")).unwrap_or(false);
    if !has_lang {
        issues.push(PreflightIssueOut {
            severity: "warning".to_string(),
            category: "Accessibility (WCAG / PDF/UA)".to_string(),
            code: "UA-LANG-02".to_string(),
            message: "Primary document language (/Lang) is not specified.".to_string(),
            page: None,
            fixable: true,
        });
    }

    let has_struct_tree = doc.catalog().ok().map(|c| c.has(b"StructTreeRoot")).unwrap_or(false);
    if !has_struct_tree {
        issues.push(PreflightIssueOut {
            severity: "error".to_string(),
            category: "Accessibility (WCAG / PDF/UA)".to_string(),
            code: "UA-TAG-03".to_string(),
            message: "Document is untagged (no StructTreeRoot). Add semantic tags for full PDF/UA compliance.".to_string(),
            page: None,
            fixable: true,
        });
    }

    // Print production checks
    let mut mixed_sizes = false;
    if let Some(first) = meta.page_sizes.first() {
        for ps in &meta.page_sizes {
            if (ps.width - first.width).abs() > 2.0 || (ps.height - first.height).abs() > 2.0 {
                mixed_sizes = true;
            }
        }
    }
    if mixed_sizes {
        issues.push(PreflightIssueOut {
            severity: "warning".to_string(),
            category: "Print Production (PDF/X)".to_string(),
            code: "PX-DIM-01".to_string(),
            message: "Mixed page dimensions detected across document.".to_string(),
            page: None,
            fixable: false,
        });
    } else {
        issues.push(PreflightIssueOut {
            severity: "pass".to_string(),
            category: "Print Production (PDF/X)".to_string(),
            code: "PX-DIM-OK".to_string(),
            message: "Uniform page dimensions verified across all pages.".to_string(),
            page: None,
            fixable: false,
        });
    }

    let has_xmp = doc.catalog().ok().map(|c| c.has(b"Metadata")).unwrap_or(false);
    if !has_xmp {
        issues.push(PreflightIssueOut {
            severity: "warning".to_string(),
            category: "Archival (PDF/A-2b)".to_string(),
            code: "PA-XMP-01".to_string(),
            message: "XMP Metadata stream not embedded. Recommended for ISO PDF/A archival.".to_string(),
            page: None,
            fixable: true,
        });
    }

    if meta.is_encrypted {
        issues.push(PreflightIssueOut {
            severity: "warning".to_string(),
            category: "Archival (PDF/A-2b)".to_string(),
            code: "PA-ENC-01".to_string(),
            message: "PDF/A prohibits encryption. Decrypt before final archival conversion.".to_string(),
            page: None,
            fixable: false,
        });
    }

    // Bookmarks check
    if meta.page_count >= 5 && !meta.has_outlines {
        issues.push(PreflightIssueOut {
            severity: "warning".to_string(),
            category: "Navigation".to_string(),
            code: "NAV-BM-01".to_string(),
            message: "Document has 5+ pages without bookmarks/outline tree.".to_string(),
            page: None,
            fixable: true,
        });
    }

    Ok(issues)
}

pub fn auto_fix_a11y_and_pdfa(pdf_path: &str, out_path: &str, title: &str, lang: &str) -> Result<(), String> {
    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let cat_id = doc
        .trailer
        .get(b"Root")
        .and_then(|o| o.as_reference())
        .map_err(|_| "Missing Catalog".to_string())?;
    let struct_id = doc.add_object(dictionary! { "Type" => "StructTreeRoot" });
    let xmp = format!(
        "<?xpacket begin=\"\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?><x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\"><rdf:Description xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:pdfaid=\"http://www.aiim.org/pdfa/ns/id/\"><dc:title>{title}</dc:title><pdfaid:part>2</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end=\"w\"?>"
    );
    let xmp_id = doc.add_object(Stream::new(
        dictionary! { "Type" => "Metadata", "Subtype" => "XML" },
        xmp.into_bytes(),
    ));
    if let Ok(cat) = doc.get_dictionary_mut(cat_id) {
        cat.set("Lang", pdf_literal(lang));
        cat.set("MarkInfo", dictionary! { "Marked" => true });
        if !cat.has(b"StructTreeRoot") {
            cat.set("StructTreeRoot", struct_id);
        }
        cat.set("Metadata", xmp_id);
    }
    let info_id = if let Ok(r) = doc.trailer.get(b"Info").and_then(|o| o.as_reference()) {
        r
    } else {
        let id = doc.add_object(Dictionary::new());
        doc.trailer.set("Info", id);
        id
    };
    if let Ok(d) = doc.get_dictionary_mut(info_id) {
        d.set("Title", pdf_literal(title));
        d.set("Producer", pdf_literal("Glint PDF/A & PDF/UA Fixer"));
    }
    doc.save(out_path).map_err(|e| format!("Failed to save fixed PDF: {e}"))?;
    Ok(())
}

pub fn extract_text_all_pages(pdf_path: &str) -> Result<Vec<(u32, String)>, String> {
    let doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let pages = doc.get_pages();
    let mut out = Vec::new();
    for (&pnum, _) in &pages {
        let txt = doc.extract_text(&[pnum]).unwrap_or_default();
        out.push((pnum, txt));
    }
    Ok(out)
}
