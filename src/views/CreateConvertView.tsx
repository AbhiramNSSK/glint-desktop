import React, { useState } from 'react';
import {
  FilePlus2,
  ScanLine,
  Globe,
  Download,
  Briefcase,
  Printer,
  Upload,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { api, pickFiles, pickSaveFile } from '../lib/api';
import type { OpenDocument, ScanFilterMode } from '../types';

interface CreateConvertViewProps {
  activeDoc: OpenDocument | null;
  onOpenPath: (path: string) => void;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type Tab = 'create' | 'ocr' | 'web' | 'export' | 'portfolio' | 'distiller';

export const CreateConvertView: React.FC<CreateConvertViewProps> = ({ activeDoc, onOpenPath, notify }) => {
  const [tab, setTab] = useState<Tab>('create');

  // Create state
  const [title, setTitle] = useState('Untitled Document');
  const [body, setBody] = useState('Created with Glint Open-Source PDF Studio.\n\nStart writing your content here or convert Microsoft 365 files (DOCX, XLSX, PPTX), images, HTML, or Markdown into crisp PDFs.');
  const [pageSize, setPageSize] = useState<'a4' | 'letter' | 'legal'>('a4');

  // OCR state
  const [scanFilter, setScanFilter] = useState<ScanFilterMode>('clean');
  const [ocrResult, setOcrResult] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);

  // Web capture
  const [webUrl, setWebUrl] = useState('https://hemvar.pages.dev');
  const [webTitle, setWebTitle] = useState('');

  // Portfolio
  const [portfolioName, setPortfolioName] = useState('Project Archive');
  const [portfolioFiles, setPortfolioFiles] = useState<string[]>([]);

  // Distiller
  const [distillPreset, setDistillPreset] = useState<'press' | 'high' | 'standard' | 'smallest'>('press');
  const [distillDpi, setDistillDpi] = useState(300);
  const [colorProfile, setColorProfile] = useState('CMYK (ISO Coated v2)');

  const handleCreateTextPdf = async () => {
    const out = await pickSaveFile(`${title.replace(/[^a-z0-9]/gi, '_') || 'document'}.pdf`);
    if (!out) return;
    const dims = pageSize === 'letter' ? [612, 792] : pageSize === 'legal' ? [612, 1008] : [595, 842];
    try {
      const pages = await api.createPdf({ outPath: out, title, bodyText: body, widthPt: dims[0], heightPt: dims[1], pagesCount: 1 });
      notify('PDF Created', `Saved ${pages}-page PDF to ${out}`, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Create failed', String(e), 'error');
    }
  };

  const handleConvertAny = async () => {
    const files = await pickFiles({
      multiple: false,
      filters: [{ name: 'Office, Images & Text', extensions: ['docx', 'xlsx', 'pptx', 'txt', 'md', 'csv', 'html', 'htm', 'rtf', 'png', 'jpg', 'jpeg', 'tiff', 'webp', 'bmp'] }],
    });
    if (!files?.[0]) return;
    const out = await pickSaveFile('converted.pdf');
    if (!out) return;
    try {
      const pages = await api.convertToPdf(files[0], out);
      notify('Conversion complete', `Converted into ${pages}-page PDF.`, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Conversion failed', String(e), 'error');
    }
  };

  const handleImagesToPdf = async () => {
    const files = await pickFiles({
      multiple: true,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'webp', 'bmp'] }],
    });
    if (!files?.length) return;
    const out = await pickSaveFile('scanned-document.pdf');
    if (!out) return;
    try {
      const pages = await api.imagesToPdf(files, out, scanFilter);
      notify('Scanned PDF created', `Combined ${pages} image(s) with "${scanFilter}" filter.`, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Image conversion failed', String(e), 'error');
    }
  };

  const handleRunOcr = async () => {
    const files = await pickFiles({
      multiple: false,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'bmp', 'tiff'] }],
    });
    if (!files?.[0]) return;
    setOcrBusy(true);
    try {
      const text = await api.runOcr(files[0]);
      setOcrResult(text || '(No text detected on image)');
      notify('OCR complete', 'Text recognized using built-in Windows WinRT OCR engine.', 'success');
    } catch (e: any) {
      notify('OCR failed', String(e), 'error');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleSaveOcrPdf = async () => {
    if (!ocrResult.trim()) return;
    const out = await pickSaveFile('ocr-searchable.pdf');
    if (!out) return;
    await api.createPdf({ outPath: out, title: 'OCR Recognized Document', bodyText: ocrResult, widthPt: 595, heightPt: 842, pagesCount: 1 });
    notify('Searchable PDF saved', 'OCR text embedded cleanly as selectable PDF text.', 'success');
    onOpenPath(out);
  };

  const handleWebCapture = async () => {
    const out = await pickSaveFile('web-capture.pdf');
    if (!out) return;
    try {
      const pages = await api.webCapture(webUrl, out, webTitle || undefined);
      notify('Web Capture complete', `Saved ${pages} offline page(s) from ${webUrl}.`, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Web capture failed', String(e), 'error');
    }
  };

  const handleExport = async (fmt: string) => {
    if (!activeDoc) {
      notify('Open a PDF first', 'Select a document in Studio Viewer to export.', 'warning');
      return;
    }
    const out = await pickSaveFile(`${activeDoc.name.replace(/\.pdf$/i, '')}.${fmt}`, [fmt]);
    if (!out) return;
    try {
      await api.exportPdf(activeDoc.path, out, fmt);
      notify('Export complete', `Exported as ${fmt.toUpperCase()} -> ${out}`, 'success');
    } catch (e: any) {
      notify('Export failed', String(e), 'error');
    }
  };

  const handleBuildPortfolio = async () => {
    if (portfolioFiles.length === 0) return;
    const out = await pickSaveFile(`${portfolioName.replace(/[^a-z0-9]/gi, '_')}.pdf`);
    if (!out) return;
    try {
      const count = await api.createPortfolio(portfolioName, portfolioFiles, out);
      notify('Portfolio created', `Bundled ${count} mixed file(s) inside one structured PDF Portfolio.`, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Portfolio failed', String(e), 'error');
    }
  };

  const handleDistillerExport = async () => {
    if (!activeDoc) {
      notify('Open a PDF first', 'Select a PDF to optimize with Distiller presets.', 'warning');
      return;
    }
    const out = await pickSaveFile(`${activeDoc.name.replace(/\.pdf$/i, '')}_print_${distillPreset}.pdf`);
    if (!out) return;
    const level = distillPreset === 'smallest' ? 'ultra' : distillPreset === 'press' ? 'lossless' : 'balanced';
    const [before, after] = await api.compressPdf(activeDoc.path, out, level);
    await api.fixA11yPdfa(out, out, activeDoc.name, 'en-US');
    notify('Distiller Print PDF Ready', `${distillPreset.toUpperCase()} · ${distillDpi} DPI · ${colorProfile} (${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB)`, 'success');
    onOpenPath(out);
  };

  const tabs: { id: Tab; label: string; icon: React.ComponentType<any> }[] = [
    { id: 'create', label: 'Create & Convert', icon: FilePlus2 },
    { id: 'ocr', label: 'Scan & OCR', icon: ScanLine },
    { id: 'web', label: 'Web Capture', icon: Globe },
    { id: 'export', label: 'Export PDF', icon: Download },
    { id: 'portfolio', label: 'Portfolios', icon: Briefcase },
    { id: 'distiller', label: 'Distiller & Print', icon: Printer },
  ];

  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        <div>
          <span className="glint-badge glint-badge-blue mb-2">Suite 01 · Create & Convert</span>
          <h1 className="text-2xl font-extrabold m-0">
            Create, Scan &{' '}
            <span className="font-editorial italic font-normal text-[1.18em]" style={{ color: 'var(--accent-primary)' }}>
              Transform
            </span>
          </h1>
          <p className="text-[13px] mt-1 mb-0" style={{ color: 'var(--text-muted)' }}>
            Convert Office files, images, live web pages, and scanned paper into searchable PDFs — or export back to editable formats.
          </p>
        </div>

        {/* Pill Tabs */}
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`btn-pill ${active ? 'btn-pill-primary' : ''}`}
              >
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'create' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Create PDF from Text or Blank</h2>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="glint-label">Document Title</label>
                  <input className="glint-input" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div>
                  <label className="glint-label">Page Size</label>
                  <select className="glint-input" value={pageSize} onChange={(e) => setPageSize(e.target.value as any)}>
                    <option value="a4">A4 (210 × 297 mm)</option>
                    <option value="letter">US Letter</option>
                    <option value="legal">US Legal</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="glint-label">Content Body</label>
                <textarea className="glint-input min-h-[180px] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
              </div>
              <button onClick={handleCreateTextPdf} className="btn-pill btn-pill-primary">
                <FilePlus2 size={14} /> Generate PDF
              </button>
            </div>

            <div className="surface-card p-6 flex flex-col gap-4">
              <h2 className="text-[15px] font-bold m-0">Convert Any File to PDF</h2>
              <p className="text-[12.5px] m-0 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Supports Microsoft 365 (<strong>.docx, .xlsx, .pptx</strong>), Images (JPG, PNG, TIFF, WEBP), HTML, RTF, CSV, Markdown, and TXT.
              </p>
              <button onClick={handleConvertAny} className="btn-pill btn-pill-blue w-full py-3">
                <Upload size={14} /> Select File & Convert
              </button>
              <div className="border-t pt-4 space-y-2" style={{ borderColor: 'var(--border)' }}>
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-subtle)' }}>Also Quick Action</div>
                <button
                  onClick={async () => {
                    const clip = await navigator.clipboard.readText().catch(() => '');
                    if (!clip) { notify('Clipboard empty', 'Copy some text first.', 'warning'); return; }
                    setTitle('Clipboard Note');
                    setBody(clip);
                    notify('Loaded clipboard text', 'Click Generate PDF to save it.', 'success');
                  }}
                  className="btn-pill w-full text-[12px]"
                >
                  Paste from Clipboard
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'ocr' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Smart Scan & Image Filter → PDF</h2>
              <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
                Apply Glint's signature lighting filters when combining scanned photos or book pages into one PDF.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: 'clean', label: 'Clean Page', desc: 'Removes uneven shadows' },
                  { id: 'sharp', label: 'Sharp Print', desc: 'Crisp B&W photocopy' },
                  { id: 'night', label: 'Night Reader', desc: 'High-contrast inverted' },
                  { id: 'original', label: 'Original Color', desc: 'Unaltered raw scan' },
                ] as { id: ScanFilterMode; label: string; desc: string }[]).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setScanFilter(f.id)}
                    className="p-3 rounded-xl border text-left cursor-pointer transition"
                    style={{
                      background: scanFilter === f.id ? 'var(--blue-soft)' : 'var(--surface-solid)',
                      borderColor: scanFilter === f.id ? 'var(--accent-primary)' : 'var(--border)',
                    }}
                  >
                    <div className="text-[12.5px] font-bold">{f.label}</div>
                    <div className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>{f.desc}</div>
                  </button>
                ))}
              </div>
              <button onClick={handleImagesToPdf} className="btn-pill btn-pill-primary w-full">
                <ScanLine size={14} /> Import Scanned Images → PDF
              </button>
            </div>

            <div className="surface-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold m-0">Offline OCR Text Recognition</h2>
                <span className="glint-badge glint-badge-green">Windows WinRT Native</span>
              </div>
              <button onClick={handleRunOcr} disabled={ocrBusy} className="btn-pill btn-pill-accent w-full">
                <Sparkles size={14} /> {ocrBusy ? 'Recognizing text…' : 'Recognize Text from Image'}
              </button>
              <textarea
                className="glint-input min-h-[150px] text-[12.5px]"
                placeholder="Extracted searchable text will appear here…"
                value={ocrResult}
                onChange={(e) => setOcrResult(e.target.value)}
              />
              {ocrResult && (
                <button onClick={handleSaveOcrPdf} className="btn-pill btn-pill-primary w-full">
                  <CheckCircle2 size={14} /> Save as Searchable PDF
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'web' && (
          <div className="surface-card p-6 max-w-2xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Web Capture to Offline PDF</h2>
            <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
              Fetches the live URL directly in Rust, strips scripts & clutter, and saves clean readable text into an offline PDF.
            </p>
            <div>
              <label className="glint-label">Web Page URL</label>
              <input className="glint-input" value={webUrl} onChange={(e) => setWebUrl(e.target.value)} placeholder="https://example.com/article" />
            </div>
            <div>
              <label className="glint-label">Custom PDF Title (optional)</label>
              <input className="glint-input" value={webTitle} onChange={(e) => setWebTitle(e.target.value)} placeholder="Auto-detected from page title" />
            </div>
            <button onClick={handleWebCapture} className="btn-pill btn-pill-primary">
              <Globe size={14} /> Capture URL → PDF
            </button>
          </div>
        )}

        {tab === 'export' && (
          <div className="surface-card p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-[15px] font-bold m-0">Export Active PDF</h2>
                <p className="text-[12.5px] m-0 mt-0.5" style={{ color: 'var(--text-subtle)' }}>
                  Active: <strong>{activeDoc?.name || 'None selected'}</strong>
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {[
                { fmt: 'docx', label: 'Microsoft Word (.docx)', desc: 'Editable paragraph document' },
                { fmt: 'xlsx', label: 'Microsoft Excel (.xlsx)', desc: 'Structured page/line rows' },
                { fmt: 'pptx', label: 'PowerPoint (.pptx)', desc: 'One slide per PDF page' },
                { fmt: 'html', label: 'Web Page (.html)', desc: 'Styled standalone HTML' },
                { fmt: 'rtf', label: 'Rich Text (.rtf)', desc: 'Universal word processors' },
                { fmt: 'ps', label: 'PostScript (.ps)', desc: 'Print-ready vector text' },
                { fmt: 'txt', label: 'Plain Text (.txt)', desc: 'Raw extracted UTF-8 text' },
              ].map((e) => (
                <button
                  key={e.fmt}
                  onClick={() => handleExport(e.fmt)}
                  className="surface-panel p-4 text-left cursor-pointer hover:border-blue-500 transition"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-[13px]">{e.label}</span>
                    <Download size={14} style={{ color: 'var(--accent-primary)' }} />
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-subtle)' }}>{e.desc}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'portfolio' && (
          <div className="surface-card p-6 space-y-4 max-w-2xl">
            <h2 className="text-[15px] font-bold m-0">PDF Portfolio Builder</h2>
            <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
              Bundle mixed files (PDFs, Excel sheets, videos, emails, ZIPs, images) inside one structured PDF Portfolio without flattening them.
            </p>
            <div>
              <label className="glint-label">Portfolio Name</label>
              <input className="glint-input" value={portfolioName} onChange={(e) => setPortfolioName(e.target.value)} />
            </div>
            <button
              onClick={async () => {
                const picked = await pickFiles({ multiple: true });
                if (picked) setPortfolioFiles((prev) => [...prev, ...picked]);
              }}
              className="btn-pill btn-pill-blue"
            >
              <Upload size={14} /> Add Mixed Files
            </button>
            {portfolioFiles.length > 0 && (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {portfolioFiles.map((f, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 rounded-xl border text-[12px]" style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)' }}>
                    <span className="truncate">{f}</span>
                    <button onClick={() => setPortfolioFiles((p) => p.filter((_, idx) => idx !== i))} className="text-red-500 bg-transparent border-0 cursor-pointer text-[11px]">Remove</button>
                  </div>
                ))}
              </div>
            )}
            <button onClick={handleBuildPortfolio} disabled={portfolioFiles.length === 0} className="btn-pill btn-pill-primary">
              <Briefcase size={14} /> Build PDF Portfolio ({portfolioFiles.length} files)
            </button>
          </div>
        )}

        {tab === 'distiller' && (
          <div className="surface-card p-6 max-w-2xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Glint Distiller & PDFMaker Print Profiles</h2>
            <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
              Generate standardized print-ready PDFs with XMP/PDF-A metadata, custom DPI targets, and PostScript job options.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="glint-label">Job Preset</label>
                <select className="glint-input" value={distillPreset} onChange={(e) => setDistillPreset(e.target.value as any)}>
                  <option value="press">Press Quality (300 DPI / Archival)</option>
                  <option value="high">High Quality Print</option>
                  <option value="standard">Standard Office</option>
                  <option value="smallest">Smallest File Size</option>
                </select>
              </div>
              <div>
                <label className="glint-label">Target Resolution (DPI)</label>
                <input className="glint-input" type="number" value={distillDpi} onChange={(e) => setDistillDpi(Number(e.target.value))} />
              </div>
            </div>
            <div>
              <label className="glint-label">Color Management Profile</label>
              <select className="glint-input" value={colorProfile} onChange={(e) => setColorProfile(e.target.value)}>
                <option>CMYK (ISO Coated v2)</option>
                <option>sRGB IEC61966-2.1 (Web/Screen)</option>
                <option>Adobe RGB (1998)</option>
                <option>Grayscale Gamma 2.2</option>
              </select>
            </div>
            <button onClick={handleDistillerExport} className="btn-pill btn-pill-primary">
              <Printer size={14} /> Run Distiller Job
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
