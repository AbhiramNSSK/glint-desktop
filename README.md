# Glint Desktop — Open-Source PDF Studio

<p align="center">
  <img src="public/glint-logo.png" alt="Glint Logo" width="88" />
</p>

<p align="center">
  <strong>Every PDF tool you need — built natively on Rust &amp; Tauri v2. Free, fast, offline-first, and zero subscriptions.</strong><br/>
  Part of the <a href="https://hemvar.pages.dev">Hemvar</a> software suite · Windows (<code>.exe</code> / <code>.msi</code>) &amp; macOS Universal (<code>.dmg</code>)
</p>

<p align="center">
  <a href="https://github.com/AbhiramNSSK/glint-desktop/releases/latest"><img src="https://img.shields.io/github/v/release/AbhiramNSSK/glint-desktop?style=flat-square&color=2563eb&label=Release" alt="Latest Release" /></a>
  <a href="https://github.com/AbhiramNSSK/glint-desktop/actions"><img src="https://img.shields.io/github/actions/workflow/status/AbhiramNSSK/glint-desktop/release.yml?style=flat-square&label=Build" alt="Build Status" /></a>
  <img src="https://img.shields.io/badge/Engine-Rust%20%2B%20Tauri%20v2-d97706?style=flat-square" alt="Rust + Tauri v2" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-059669?style=flat-square" alt="Platforms" />
  <img src="https://img.shields.io/badge/License-MIT-111625?style=flat-square" alt="MIT License" />
</p>

---

## Install

### Windows (10 / 11, x64)
Download the latest installer (`Glint_1.0.0_x64-setup.exe`) or portable zip (`Glint-Desktop-v1.0.0-win-x64.zip`) from [**Releases**](https://github.com/AbhiramNSSK/glint-desktop/releases/latest).

**PowerShell one-line install:**
```powershell
$d="$env:LOCALAPPDATA\Programs\Glint"; New-Item -ItemType Directory -Force $d | Out-Null; Invoke-WebRequest "https://github.com/AbhiramNSSK/glint-desktop/releases/latest/download/Glint-Desktop-v1.0.0-win-x64.zip" -OutFile "$env:TEMP\glint.zip"; Expand-Archive "$env:TEMP\glint.zip" $d -Force; Start-Process "$d\glint.exe"
```

**Command Prompt (CMD):**
```cmd
curl -L -o "%TEMP%\glint.zip" "https://github.com/AbhiramNSSK/glint-desktop/releases/latest/download/Glint-Desktop-v1.0.0-win-x64.zip" && mkdir "%LOCALAPPDATA%\Programs\Glint" 2>nul & tar -xf "%TEMP%\glint.zip" -C "%LOCALAPPDATA%\Programs\Glint" && start "" "%LOCALAPPDATA%\Programs\Glint\glint.exe"
```

> **Windows SmartScreen note:** Because Glint is an independent open-source build without an EV certificate, Windows may show *"Windows protected your PC"*. Click **More info → Run anyway**.

---

### macOS (Apple Silicon + Intel Universal `.dmg`)
Download `Glint_1.0.0_universal.dmg` from [**Releases**](https://github.com/AbhiramNSSK/glint-desktop/releases/latest), drag **Glint** into **Applications**, then run the Terminal command below once to clear the macOS Gatekeeper quarantine flag (required for unsigned open-source apps downloaded outside the App Store):

```bash
# After dragging Glint.app into /Applications:
xattr -cr /Applications/Glint.app && open /Applications/Glint.app
```

**Full Terminal install (download, mount, install, clear Gatekeeper & launch):**
```bash
curl -fL -o /tmp/Glint.dmg "https://github.com/AbhiramNSSK/glint-desktop/releases/latest/download/Glint_1.0.0_universal.dmg" && hdiutil attach /tmp/Glint.dmg -nobrowse -quiet -mountpoint /tmp/glint-mnt && cp -R /tmp/glint-mnt/Glint.app /Applications/ && hdiutil detach /tmp/glint-mnt -quiet && rm -f /tmp/Glint.dmg && xattr -cr /Applications/Glint.app && open /Applications/Glint.app
```

---

## Features — All 6 Open-Source PDF Suites

| Suite | Capabilities |
| :--- | :--- |
| **01 · Create & Convert** | Create blank/text/clipboard PDFs, convert DOCX/XLSX/PPTX/images/HTML/RTF/MD/TXT, smart scan filters (`Clean Page`, `Sharp Print`, `Night Reader`), offline OCR (Windows WinRT + Tesseract fallback), Web Capture (URL → PDF), Export to `.docx`/`.xlsx`/`.pptx`/`.html`/`.rtf`/`.ps`/`.txt`, PDF Portfolios, Distiller print presets |
| **02 · Edit & Design** | Prompt-based AI editing (`Ctrl+K`), inline text/callout/note/ink/highlight/link overlays, watermarks with live preview, dynamic headers & footers (`<<page>>`, `<<total>>`, `<<date>>`), metadata editor, embedded attachments, interactive **Three.js 3D CAD viewer**, Express-style templates |
| **03 · Organize Pages** | Merge & reorder PDFs, split by page count, extract/delete/rotate ranges, margin cropping (`CropBox`), nested bookmark outline trees |
| **04 · Forms & E-Signatures** | Auto-detect form fields, live formula calculations, AcroForm export, standalone reusable HTML Web Form generator, Fill & Sign pad + typed signatures, e-sign envelope & bulk send tracker, **Ed25519 + SHA-256** digital certificates & tamper verification |
| **05 · Share, Review & AI** | Offline cited PDF Q&A (plus optional Ollama / Gemini / OpenAI), executive summaries & action items, PDF Spaces with TTS **Audio Overviews**, live Rust LAN **Shared Review HTTP server**, custom dynamic stamps, word-level PDF **Compare / Diff** |
| **06 · Protect & Automate** | **True permanent redaction** (scrubs matching text tokens from content streams + burns black boxes + wipes metadata/XMP/scripts), Bates numbering, compression (`Lossless` / `Balanced` / `Ultra-Compact`), WCAG & PDF/A-2b preflight + auto-fix + Read Aloud TTS, **Action Wizard** folder batch runner, CAD grid, calibrated measure tool & GeoJSON parser |

## Extras
- **Default Windows PDF App:** Register Glint in one click from **Settings → Set as Default PDF App** (writes `HKCU` handler, zero admin required) and open double-clicked `.pdf` files directly.
- **One-Click Google Sign-In & Cloud Sync:** Powered by Firebase Auth + Cloud Firestore per-user vault rules via `https://hemvar.pages.dev/glint-auth` — zero manual Client ID setup.
- **Frosted Parchment Light & Obsidian Dark** themes matching [hemvar.pages.dev](https://hemvar.pages.dev).

## Build from Source
```bash
npm install
npx tauri icon public/glint-logo.png
npm run build
npx tauri build
```

## License
MIT License · Built with Rust, Tauri v2, React, Tailwind CSS, Three.js, and bundled `pdf.js`.
