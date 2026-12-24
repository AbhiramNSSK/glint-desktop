use crate::db::glint_data_dir;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use chrono::{Duration, Utc};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use lopdf::{Document, Object, StringFormat};
use rand::rngs::OsRng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DigitalCertPublic {
    pub id: String,
    #[serde(rename = "commonName")]
    pub common_name: String,
    pub email: String,
    pub organization: String,
    #[serde(rename = "publicKeyHex")]
    pub public_key_hex: String,
    pub fingerprint: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
    pub algorithm: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredCert {
    public: DigitalCertPublic,
    secret_key_hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignatureRecord {
    pub cert_id: String,
    pub signer: String,
    pub email: String,
    pub organization: String,
    pub fingerprint: String,
    pub public_key_hex: String,
    pub signature_b64: String,
    pub pdf_sha256: String,
    pub signed_at: String,
    pub reason: String,
    pub location: String,
    pub algorithm: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerificationResult {
    pub valid: bool,
    pub signer: String,
    pub fingerprint: String,
    #[serde(rename = "signedAt")]
    pub signed_at: String,
    pub algorithm: String,
    #[serde(rename = "pdfSha256")]
    pub pdf_sha256: String,
    pub message: String,
}

pub fn create_digital_id(
    common_name: &str,
    email: &str,
    organization: &str,
) -> Result<DigitalCertPublic, String> {
    let mut csprng = OsRng;
    let signing_key = SigningKey::generate(&mut csprng);
    let verifying_key = signing_key.verifying_key();

    let pub_hex = hex::encode(verifying_key.to_bytes());
    let sec_hex = hex::encode(signing_key.to_bytes());

    let mut hasher = Sha256::new();
    hasher.update(verifying_key.to_bytes());
    let digest = hasher.finalize();
    let fingerprint = hex::encode(digest)
        .chars()
        .take(32)
        .collect::<Vec<_>>()
        .chunks(4)
        .map(|c| c.iter().collect::<String>().to_uppercase())
        .collect::<Vec<_>>()
        .join(":");

    let now = Utc::now();
    let expires = now + Duration::days(365 * 3);
    let id = Uuid::new_v4().to_string();

    let public = DigitalCertPublic {
        id: id.clone(),
        common_name: common_name.to_string(),
        email: email.to_string(),
        organization: organization.to_string(),
        public_key_hex: pub_hex,
        fingerprint,
        created_at: now.to_rfc3339(),
        expires_at: expires.to_rfc3339(),
        algorithm: "Ed25519 + SHA-256 (Glint OpenPKI)".to_string(),
    };

    let stored = StoredCert {
        public: public.clone(),
        secret_key_hex: sec_hex,
    };

    let cert_file = glint_data_dir().join("certs").join(format!("{id}.json"));
    let json = serde_json::to_string_pretty(&stored).map_err(|e| e.to_string())?;
    fs::write(cert_file, json).map_err(|e| format!("Failed to save certificate: {e}"))?;

    Ok(public)
}

pub fn list_digital_ids() -> Result<Vec<DigitalCertPublic>, String> {
    let dir = glint_data_dir().join("certs");
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            if let Ok(txt) = fs::read_to_string(entry.path()) {
                if let Ok(sc) = serde_json::from_str::<StoredCert>(&txt) {
                    out.push(sc.public);
                }
            }
        }
    }
    Ok(out)
}

fn compute_content_digest(doc: &Document) -> String {
    let mut hasher = Sha256::new();
    let mut ids: Vec<_> = doc.objects.keys().cloned().collect();
    ids.sort();
    for id in ids {
        if let Ok(obj) = doc.get_object(id) {
            // Skip signature metadata carrier itself so verification matches after embed
            if let Object::Dictionary(dict) = obj {
                if dict.has(b"GlintSigPayload") {
                    continue;
                }
            }
            hasher.update(format!("{:?}:{:?}", id.0, id.1).as_bytes());
            match obj {
                Object::Stream(s) => {
                    hasher.update(&s.content);
                }
                Object::Dictionary(d) => {
                    let mut keys: Vec<_> = d.iter().map(|(k, _)| k.clone()).collect();
                    keys.sort();
                    for k in keys {
                        if k == b"GlintSigPayload" || k == b"GlintSignature" {
                            continue;
                        }
                        if let Ok(v) = d.get(&k) {
                            hasher.update(&k);
                            hasher.update(format!("{v:?}").as_bytes());
                        }
                    }
                }
                other => {
                    hasher.update(format!("{other:?}").as_bytes());
                }
            }
        }
    }
    hex::encode(hasher.finalize())
}

pub fn sign_pdf_with_cert(
    pdf_path: &str,
    out_path: &str,
    cert_id: &str,
    reason: &str,
    location: &str,
) -> Result<VerificationResult, String> {
    let cert_file = glint_data_dir().join("certs").join(format!("{cert_id}.json"));
    let cert_raw = fs::read_to_string(&cert_file).map_err(|_| "Digital ID not found".to_string())?;
    let stored: StoredCert = serde_json::from_str(&cert_raw).map_err(|e| e.to_string())?;

    let secret_bytes = hex::decode(&stored.secret_key_hex).map_err(|e| e.to_string())?;
    let secret_arr: [u8; 32] = secret_bytes
        .try_into()
        .map_err(|_| "Invalid secret key length".to_string())?;
    let signing_key = SigningKey::from_bytes(&secret_arr);

    let mut doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    // Remove any previous Glint signature carrier before computing hash
    if let Ok(info_ref) = doc.trailer.get(b"Info").and_then(|o| o.as_reference()) {
        if let Ok(Object::Dictionary(dict)) = doc.get_object_mut(info_ref) {
            dict.remove(b"GlintSignature");
            dict.remove(b"GlintSigPayload");
        }
    }

    let digest = compute_content_digest(&doc);
    let signed_at = Utc::now().to_rfc3339();
    let payload_to_sign = format!("{digest}|{}|{signed_at}|{reason}|{location}", stored.public.fingerprint);
    let signature: Signature = signing_key.sign(payload_to_sign.as_bytes());
    let sig_b64 = B64.encode(signature.to_bytes());

    let record = SignatureRecord {
        cert_id: stored.public.id.clone(),
        signer: stored.public.common_name.clone(),
        email: stored.public.email.clone(),
        organization: stored.public.organization.clone(),
        fingerprint: stored.public.fingerprint.clone(),
        public_key_hex: stored.public.public_key_hex.clone(),
        signature_b64: sig_b64,
        pdf_sha256: digest.clone(),
        signed_at: signed_at.clone(),
        reason: reason.to_string(),
        location: location.to_string(),
        algorithm: stored.public.algorithm.clone(),
    };

    let record_json = serde_json::to_string(&record).map_err(|e| e.to_string())?;
    let encoded_payload = B64.encode(record_json.as_bytes());

    let info_id = if let Ok(r) = doc.trailer.get(b"Info").and_then(|o| o.as_reference()) {
        r
    } else {
        let id = doc.add_object(lopdf::Dictionary::new());
        doc.trailer.set("Info", Object::Reference(id));
        id
    };

    if let Ok(Object::Dictionary(info_dict)) = doc.get_object_mut(info_id) {
        info_dict.set(
            "GlintSignature",
            Object::String(encoded_payload.into_bytes(), StringFormat::Literal),
        );
    }

    doc.save(out_path).map_err(|e| format!("Failed to save signed PDF: {e}"))?;

    Ok(VerificationResult {
        valid: true,
        signer: stored.public.common_name,
        fingerprint: stored.public.fingerprint,
        signed_at,
        algorithm: stored.public.algorithm,
        pdf_sha256: digest,
        message: "Document cryptographically signed with Ed25519 + SHA-256. Any subsequent modification will invalidate this seal.".to_string(),
    })
}

pub fn verify_pdf_signature(pdf_path: &str) -> Result<VerificationResult, String> {
    let doc = Document::load(pdf_path).map_err(|e| format!("Failed to load PDF: {e}"))?;
    let raw_sig = doc
        .trailer
        .get(b"Info")
        .ok()
        .and_then(|o| o.as_reference().ok())
        .and_then(|id| doc.get_object(id).ok())
        .and_then(|o| o.as_dict().ok())
        .and_then(|d| d.get(b"GlintSignature").ok())
        .and_then(|o| o.as_str().ok())
        .map(|b| String::from_utf8_lossy(b).to_string());

    let Some(encoded) = raw_sig else {
        return Ok(VerificationResult {
            valid: false,
            signer: "Unsigned".to_string(),
            fingerprint: "-".to_string(),
            signed_at: "-".to_string(),
            algorithm: "-".to_string(),
            pdf_sha256: compute_content_digest(&doc),
            message: "No Glint digital signature found in this document.".to_string(),
        });
    };

    let json_bytes = B64.decode(encoded.trim()).map_err(|e| format!("Corrupt signature envelope: {e}"))?;
    let rec: SignatureRecord = serde_json::from_slice(&json_bytes).map_err(|e| format!("Invalid signature record: {e}"))?;

    let pub_bytes = hex::decode(&rec.public_key_hex).map_err(|e| e.to_string())?;
    let pub_arr: [u8; 32] = pub_bytes.try_into().map_err(|_| "Invalid public key".to_string())?;
    let verifying_key = VerifyingKey::from_bytes(&pub_arr).map_err(|e| e.to_string())?;

    let sig_bytes = B64.decode(&rec.signature_b64).map_err(|e| e.to_string())?;
    let sig_arr: [u8; 64] = sig_bytes.try_into().map_err(|_| "Invalid signature length".to_string())?;
    let signature = Signature::from_bytes(&sig_arr);

    let current_digest = compute_content_digest(&doc);
    let expected_payload = format!(
        "{current_digest}|{}|{}|{}|{}",
        rec.fingerprint, rec.signed_at, rec.reason, rec.location
    );

    let crypto_ok = verifying_key
        .verify(expected_payload.as_bytes(), &signature)
        .is_ok();
    let hash_match = current_digest == rec.pdf_sha256;

    if crypto_ok && hash_match {
        Ok(VerificationResult {
            valid: true,
            signer: format!("{} <{}>", rec.signer, rec.email),
            fingerprint: rec.fingerprint,
            signed_at: rec.signed_at,
            algorithm: rec.algorithm,
            pdf_sha256: current_digest,
            message: "VALID — Cryptographic seal verified. Document has not been altered since signing.".to_string(),
        })
    } else {
        Ok(VerificationResult {
            valid: false,
            signer: format!("{} <{}>", rec.signer, rec.email),
            fingerprint: rec.fingerprint,
            signed_at: rec.signed_at,
            algorithm: rec.algorithm,
            pdf_sha256: current_digest,
            message: "TAMPER DETECTED — The document content has changed since it was signed!".to_string(),
        })
    }
}
