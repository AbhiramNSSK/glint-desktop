import React, { useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCw,
  MousePointer2,
  Hand,
  Highlighter,
  Underline,
  Strikethrough,
  MessageSquare,
  Type,
  PenTool,
  Stamp,
  Link2,
  ShieldAlert,
  Ruler,
  Paperclip,
  Bookmark,
  Layers,
  Sparkles,
  Volume2,
  FolderOpen,
  Sun,
  Moon,
  Printer,
  Send,
  Pencil,
} from 'lucide-react';
import { PdfCanvas } from '../components/PdfCanvas';
import { extractPdfPagesText, renderThumbnailDataUrl } from '../lib/pdfEngine';
import { askPdfAi } from '../lib/aiLocal';
import type {
  AnnotationItem,
  AppSettings,
  FormFieldItem,
  OpenDocument,
  PdfMetadata,
  ScanFilterMode,
  SignatureAsset,
  StampPreset,
  ViewerTool,
} from '../types';

interface WorkspaceViewProps {
  activeDoc: OpenDocument | null;
  pdfProxy: PDFDocumentProxy | null;
  meta: PdfMetadata | null;
  annotations: AnnotationItem[];
  formFields: FormFieldItem[];
  signatures: SignatureAsset[];
  stamps: StampPreset[];
  settings: AppSettings;
  onAddAnnotation: (a: AnnotationItem) => void;
  onDeleteAnnotation: (id: string) => void;
  onUpdateFormField: (id: string, value: string) => void;
  onAddFormField: (f: FormFieldItem) => void;
  onOpenFile: () => void;
  onApplyTrueRedactions: () => void;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type LeftTab = 'thumbs' | 'bookmarks' | 'comments' | 'attachments' | 'layers' | 'ai';

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  activeDoc,
  pdfProxy,
  meta,
  annotations,
  formFields,
  signatures,
  stamps,
  settings,
  onAddAnnotation,
  onDeleteAnnotation,
  onUpdateFormField,
  onAddFormField,
  onOpenFile,
  onApplyTrueRedactions,
  notify,
}) => {
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1.25);
  const [rotDelta, setRotDelta] = useState(0);
  const [filterMode, setFilterMode] = useState<ScanFilterMode>('original');
  const [activeTool, setActiveTool] = useState<ViewerTool>('select');
  const [leftTab, setLeftTab] = useState<LeftTab>('thumbs');
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [showGrid, setShowGrid] = useState(false);
  const [selectedSigId, setSelectedSigId] = useState<string | null>(signatures[0]?.id ?? null);
  const [selectedStampId, setSelectedStampId] = useState<string | null>(stamps[0]?.id ?? null);

  // Quick inline AI chat
  const [aiInput, setAiInput] = useState('');
  const [aiMessages, setAiMessages] = useState<{ role: 'user' | 'ai'; text: string }[]>([]);
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    setPage(1);
    setRotDelta(0);
    setThumbs([]);
    if (!pdfProxy) return;
    let cancelled = false;
    (async () => {
      const limit = Math.min(pdfProxy.numPages, 24);
      const urls: string[] = [];
      for (let i = 1; i <= limit; i++) {
        if (cancelled) return;
        urls.push(await renderThumbnailDataUrl(pdfProxy, i, 150));
      }
      if (!cancelled) setThumbs(urls);
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfProxy]);

  if (!activeDoc || !pdfProxy) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="surface-card p-10 text-center max-w-md">
          <img src="/glint-logo.png" alt="" className="w-16 h-16 rounded-2xl mx-auto mb-4 border" style={{ borderColor: 'var(--border)' }} />
          <h2 className="text-xl font-bold m-0">No Document Open</h2>
          <p className="text-[13px] mt-2 mb-5" style={{ color: 'var(--text-muted)' }}>
            Open a PDF from your PC to read, annotate, measure, sign, redact, or chat with Glint's AI assistant.
          </p>
          <button onClick={onOpenFile} className="btn-pill btn-pill-primary px-6">
            <FolderOpen size={15} /> Open PDF
          </button>
        </div>
      </div>
    );
  }

  const docAnns = annotations.filter((a) => a.docPath === activeDoc.path);
  const redactCount = docAnns.filter((a) => a.kind === 'redact').length;

  const handleReadAloud = async () => {
    if (!('speechSynthesis' in window)) {
      notify('Speech unavailable', 'Read Aloud TTS is not available on this system.', 'warning');
      return;
    }
    window.speechSynthesis.cancel();
    const pages = await extractPdfPagesText(pdfProxy);
    const currentText = pages.find((p) => p.page === page)?.text || '';
    if (!currentText) {
      notify('No text on this page', 'Run Scan & OCR first for scanned pages.', 'warning');
      return;
    }
    const utter = new SpeechSynthesisUtterance(currentText.slice(0, 1500));
    window.speechSynthesis.speak(utter);
    notify('Reading aloud', `Playing Page ${page} with built-in Text-to-Speech.`, 'info');
  };

  const handleAskAi = async () => {
    if (!aiInput.trim() || !pdfProxy) return;
    const q = aiInput.trim();
    setAiInput('');
    setAiMessages((prev) => [...prev, { role: 'user', text: q }]);
    setAiBusy(true);
    try {
      const pages = await extractPdfPagesText(pdfProxy);
      const res = await askPdfAi(q, pages, settings);
      setAiMessages((prev) => [...prev, { role: 'ai', text: res.answer }]);
    } finally {
      setAiBusy(false);
    }
  };

  const tools: { id: ViewerTool; label: string; icon: React.ComponentType<any> }[] = [
    { id: 'select', label: 'Select', icon: MousePointer2 },
    { id: 'hand', label: 'Pan', icon: Hand },
    { id: 'text_edit', label: 'Add/Edit Text', icon: Type },
    { id: 'highlight', label: 'Highlight', icon: Highlighter },
    { id: 'underline', label: 'Underline', icon: Underline },
    { id: 'strikethrough', label: 'Strike', icon: Strikethrough },
    { id: 'note', label: 'Sticky Note', icon: MessageSquare },
    { id: 'ink', label: 'Freehand Ink', icon: Pencil },
    { id: 'sign', label: 'Signature', icon: PenTool },
    { id: 'stamp', label: 'Stamp', icon: Stamp },
    { id: 'link', label: 'Link', icon: Link2 },
    { id: 'measure', label: 'Measure', icon: Ruler },
    { id: 'redact', label: 'Redact Box', icon: ShieldAlert },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Contextual Studio Toolbar */}
      <div
        className="px-4 py-2 border-b flex items-center justify-between gap-2 overflow-x-auto shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        {/* Tool buttons */}
        <div className="flex items-center gap-1">
          {tools.map((t) => {
            const Icon = t.icon;
            const active = activeTool === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTool(t.id)}
                title={t.label}
                className="w-8 h-8 rounded-lg flex items-center justify-center border cursor-pointer transition shrink-0"
                style={{
                  background: active ? (t.id === 'redact' ? '#dc2626' : 'var(--pill-active-bg)') : 'transparent',
                  color: active ? '#fff' : t.id === 'redact' ? '#dc2626' : 'var(--text-muted)',
                  borderColor: active ? 'transparent' : 'transparent',
                }}
              >
                <Icon size={14.5} />
              </button>
            );
          })}
        </div>

        {/* Apply redactions shortcut when boxes exist */}
        {redactCount > 0 && (
          <button onClick={onApplyTrueRedactions} className="btn-pill btn-pill-danger text-[11.5px] py-1 px-3 min-h-[30px]">
            <ShieldAlert size={13} /> Permanently Apply {redactCount} Redaction{redactCount > 1 ? 's' : ''}
          </button>
        )}

        {/* Right view controls */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Scan/Reader lighting filters */}
          <div className="flex items-center rounded-full p-0.5 border" style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)' }}>
            {([
              { id: 'original', label: 'Orig' },
              { id: 'clean', label: 'Clean' },
              { id: 'sharp', label: 'Sharp' },
              { id: 'night', label: 'Night' },
            ] as { id: ScanFilterMode; label: string }[]).map((fm) => (
              <button
                key={fm.id}
                onClick={() => setFilterMode(fm.id)}
                className="px-2 py-0.5 rounded-full text-[10.5px] font-bold border-0 cursor-pointer transition"
                style={{
                  background: filterMode === fm.id ? 'var(--accent-primary)' : 'transparent',
                  color: filterMode === fm.id ? '#fff' : 'var(--text-muted)',
                }}
              >
                {fm.id === 'night' ? <Moon size={10} className="inline mr-0.5" /> : fm.id === 'clean' ? <Sun size={10} className="inline mr-0.5" /> : null}
                {fm.label}
              </button>
            ))}
          </div>

          {/* Page nav */}
          <div className="flex items-center gap-1 text-[12px] font-semibold">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }}>
              <ChevronLeft size={15} />
            </button>
            <span className="min-w-[54px] text-center">{page} / {pdfProxy.numPages}</span>
            <button onClick={() => setPage((p) => Math.min(pdfProxy.numPages, p + 1))} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }}>
              <ChevronRight size={15} />
            </button>
          </div>

          {/* Zoom */}
          <div className="flex items-center gap-0.5">
            <button onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }}>
              <ZoomOut size={14} />
            </button>
            <span className="text-[11.5px] font-semibold w-10 text-center">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }}>
              <ZoomIn size={14} />
            </button>
            <button onClick={() => setRotDelta((r) => (r + 90) % 360)} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Rotate view">
              <RotateCw size={14} />
            </button>
            <button onClick={handleReadAloud} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Read Aloud (TTS)">
              <Volume2 size={14} />
            </button>
            <button onClick={() => window.print()} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Print">
              <Printer size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Inspector Rail */}
        <aside className="w-64 shrink-0 border-r flex flex-col min-h-0" style={{ background: 'var(--sidebar-bg)', borderColor: 'var(--border)' }}>
          <div className="flex items-center border-b px-1.5 py-1.5 gap-0.5 shrink-0" style={{ borderColor: 'var(--border)' }}>
            {([
              { id: 'thumbs', icon: Layers, title: 'Pages' },
              { id: 'bookmarks', icon: Bookmark, title: 'Bookmarks' },
              { id: 'comments', icon: MessageSquare, title: 'Markups' },
              { id: 'attachments', icon: Paperclip, title: 'Files' },
              { id: 'ai', icon: Sparkles, title: 'AI Chat' },
            ] as { id: LeftTab; icon: React.ComponentType<any>; title: string }[]).map((tab) => {
              const Icon = tab.icon;
              const active = leftTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setLeftTab(tab.id)}
                  title={tab.title}
                  className="flex-1 py-1.5 rounded-lg flex items-center justify-center border-0 cursor-pointer transition"
                  style={{
                    background: active ? 'var(--blue-soft)' : 'transparent',
                    color: active ? 'var(--accent-primary)' : 'var(--text-subtle)',
                  }}
                >
                  <Icon size={14} />
                </button>
              );
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {leftTab === 'thumbs' && (
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-[11.5px] font-medium cursor-pointer" style={{ color: 'var(--text-muted)' }}>
                  <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} className="accent-teal-600" />
                  Show CAD / Measure Grid
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {Array.from({ length: pdfProxy.numPages }, (_, i) => i + 1).map((pnum) => (
                    <button
                      key={pnum}
                      onClick={() => setPage(pnum)}
                      className="p-1.5 rounded-xl border text-center cursor-pointer transition"
                      style={{
                        background: page === pnum ? 'var(--blue-soft)' : 'var(--surface-solid)',
                        borderColor: page === pnum ? 'var(--accent-primary)' : 'var(--border)',
                      }}
                    >
                      {thumbs[pnum - 1] ? (
                        <img src={thumbs[pnum - 1]} alt={`Page ${pnum}`} className="w-full rounded border" style={{ borderColor: 'var(--border)' }} />
                      ) : (
                        <div className="h-24 rounded flex items-center justify-center text-[11px] opacity-50" style={{ background: 'var(--surface-muted)' }}>
                          p.{pnum}
                        </div>
                      )}
                      <div className="text-[10.5px] font-bold mt-1" style={{ color: page === pnum ? 'var(--accent-primary)' : 'var(--text-muted)' }}>
                        Page {pnum}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {leftTab === 'bookmarks' && (
              <div className="space-y-1.5">
                {meta?.bookmarks && meta.bookmarks.length > 0 ? (
                  meta.bookmarks.map((bm) => (
                    <button
                      key={bm.id}
                      onClick={() => setPage(bm.page)}
                      className="w-full text-left px-3 py-2 rounded-lg text-[12px] font-medium hover:bg-black/5 bg-transparent border-0 cursor-pointer flex items-center justify-between"
                      style={{ color: 'var(--text)' }}
                    >
                      <span className="truncate">{bm.title}</span>
                      <span className="text-[10.5px] opacity-60">p.{bm.page}</span>
                    </button>
                  ))
                ) : (
                  <p className="text-[12px] text-center py-6" style={{ color: 'var(--text-subtle)' }}>
                    No bookmarks in this PDF. Add nested bookmarks in Organize Pages.
                  </p>
                )}
              </div>
            )}

            {leftTab === 'comments' && (
              <div className="space-y-2">
                {docAnns.length === 0 ? (
                  <p className="text-[12px] text-center py-6" style={{ color: 'var(--text-subtle)' }}>
                    Pick Highlight, Sticky Note, Stamp, or Redact from the toolbar to add markups.
                  </p>
                ) : (
                  docAnns.map((a) => (
                    <div
                      key={a.id}
                      onClick={() => setPage(a.page)}
                      className="p-2.5 rounded-xl border cursor-pointer"
                      style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center justify-between text-[10.5px] font-bold mb-1">
                        <span className="uppercase" style={{ color: a.kind === 'redact' ? '#dc2626' : 'var(--accent-primary)' }}>{a.kind}</span>
                        <span style={{ color: 'var(--text-subtle)' }}>Page {a.page}</span>
                      </div>
                      <div className="text-[11.5px] truncate" style={{ color: 'var(--text-muted)' }}>
                        {a.text?.startsWith('data:') ? 'Signature stamp' : a.text || a.author}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {leftTab === 'attachments' && (
              <div className="space-y-2">
                {meta?.attachments && meta.attachments.length > 0 ? (
                  meta.attachments.map((att, idx) => (
                    <div key={idx} className="p-2.5 rounded-xl border text-[12px]" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                      <div className="font-semibold truncate">{att.name}</div>
                      <div className="text-[10.5px]" style={{ color: 'var(--text-subtle)' }}>{(att.size / 1024).toFixed(1)} KB</div>
                    </div>
                  ))
                ) : (
                  <p className="text-[12px] text-center py-6" style={{ color: 'var(--text-subtle)' }}>
                    No embedded files. Add attachments in Edit & Design or build a PDF Portfolio.
                  </p>
                )}
              </div>
            )}

            {leftTab === 'ai' && (
              <div className="flex flex-col h-full gap-2">
                <div className="flex-1 space-y-2 overflow-y-auto">
                  {aiMessages.length === 0 && (
                    <div className="text-[11.5px] p-3 rounded-xl border" style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}>
                      Ask anything about <strong>{activeDoc.name}</strong>. Runs offline locally by default with page citations!
                    </div>
                  )}
                  {aiMessages.map((m, i) => (
                    <div
                      key={i}
                      className="p-2.5 rounded-xl text-[11.5px] leading-relaxed whitespace-pre-wrap"
                      style={{
                        background: m.role === 'user' ? 'var(--blue-soft)' : 'var(--surface-solid)',
                        border: '1px solid var(--border)',
                        color: 'var(--text)',
                      }}
                    >
                      {m.text}
                    </div>
                  ))}
                  {aiBusy && <div className="text-[11px] opacity-60 px-2">Thinking…</div>}
                </div>
                <div className="flex gap-1.5">
                  <input
                    className="glint-input text-[11.5px] py-2"
                    placeholder="Ask PDF…"
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAskAi()}
                  />
                  <button onClick={handleAskAi} className="btn-pill btn-pill-primary px-2.5">
                    <Send size={13} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Quick picker when Signature or Stamp tool is active */}
          {activeTool === 'sign' && signatures.length > 0 && (
            <div className="p-2.5 border-t space-y-1.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-solid)' }}>
              <div className="glint-label mb-1">Active Signature (click page)</div>
              <select className="glint-input py-1.5 text-[12px]" value={selectedSigId || ''} onChange={(e) => setSelectedSigId(e.target.value)}>
                {signatures.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
          )}
          {activeTool === 'stamp' && (
            <div className="p-2.5 border-t space-y-1.5" style={{ borderColor: 'var(--border)', background: 'var(--surface-solid)' }}>
              <div className="glint-label mb-1">Active Stamp (click page)</div>
              <select className="glint-input py-1.5 text-[12px]" value={selectedStampId || ''} onChange={(e) => setSelectedStampId(e.target.value)}>
                {stamps.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
          )}
        </aside>

        {/* Scrollable PDF Canvas Stage */}
        <div className="flex-1 overflow-auto" style={{ background: 'var(--canvas-bg)' }}>
          <PdfCanvas
            pdf={pdfProxy}
            docPath={activeDoc.path}
            page={page}
            zoom={zoom}
            rotationDelta={rotDelta}
            filterMode={filterMode}
            activeTool={activeTool}
            annotations={annotations}
            onAddAnnotation={onAddAnnotation}
            onDeleteAnnotation={onDeleteAnnotation}
            formFields={formFields}
            onUpdateFormField={onUpdateFormField}
            onAddFormField={onAddFormField}
            selectedSignature={signatures.find((s) => s.id === selectedSigId) || signatures[0] || null}
            selectedStamp={stamps.find((s) => s.id === selectedStampId) || stamps[0] || null}
            authorName={settings.authorName}
            measureUnit={settings.defaultUnit}
            showLayerGrid={showGrid}
          />
        </div>
      </div>
    </div>
  );
};
