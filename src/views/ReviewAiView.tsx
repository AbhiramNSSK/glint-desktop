import React, { useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  Sparkles,
  FolderKanban,
  Headphones,
  Share2,
  Stamp,
  GitCompareArrows,
  Send,
  Plus,
  Play,
  Square,
  RefreshCw,
} from 'lucide-react';
import { api, pickFiles } from '../lib/api';
import { askPdfAi, buildExecutiveSummary } from '../lib/aiLocal';
import { diffTextWords, extractPdfPagesText, loadPdfFromBase64 } from '../lib/pdfEngine';
import type { AppSettings, OpenDocument, PdfSpace, StampPreset } from '../types';

interface ReviewAiViewProps {
  activeDoc: OpenDocument | null;
  pdfProxy: PDFDocumentProxy | null;
  settings: AppSettings;
  spaces: PdfSpace[];
  onSaveSpaces: (s: PdfSpace[]) => void;
  stamps: StampPreset[];
  onAddStamp: (s: StampPreset) => void;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type Tab = 'ai' | 'spaces' | 'share' | 'stamps' | 'compare';

export const ReviewAiView: React.FC<ReviewAiViewProps> = ({
  activeDoc,
  pdfProxy,
  settings,
  spaces,
  onSaveSpaces,
  stamps,
  onAddStamp,
  notify,
}) => {
  const [tab, setTab] = useState<Tab>('ai');

  // AI Assistant
  const [question, setQuestion] = useState('');
  const [chat, setChat] = useState<{ role: 'user' | 'ai'; text: string; provider?: string }[]>([]);
  const [summaryData, setSummaryData] = useState<{ summary: string; actionItems: string[]; keyTerms: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  // Spaces & Audio Overview
  const [newSpaceName, setNewSpaceName] = useState('');
  const [speaking, setSpeaking] = useState(false);

  // Shared Review LAN server
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareComments, setShareComments] = useState<{ id: string; author: string; page: number; text: string; created_at: string }[]>([]);

  // Stamps
  const [stampLabel, setStampLabel] = useState('APPROVED BY ME');
  const [stampColor, setStampColor] = useState('#059669');

  // Compare Files
  const [diffResult, setDiffResult] = useState<{ kind: 'equal' | 'added' | 'removed'; text: string }[]>([]);
  const [compareInfo, setCompareInfo] = useState('');

  const handleAsk = async () => {
    if (!pdfProxy || !question.trim()) return;
    const q = question.trim();
    setQuestion('');
    setChat((p) => [...p, { role: 'user', text: q }]);
    setBusy(true);
    try {
      const pages = await extractPdfPagesText(pdfProxy);
      const res = await askPdfAi(q, pages, settings);
      setChat((p) => [...p, { role: 'ai', text: res.answer, provider: res.providerUsed }]);
    } finally {
      setBusy(false);
    }
  };

  const handleSummarize = async () => {
    if (!pdfProxy) { notify('Open a PDF first', undefined, 'warning'); return; }
    const pages = await extractPdfPagesText(pdfProxy);
    setSummaryData(buildExecutiveSummary(pages));
    notify('Summary generated', 'Executive summary, action items & key terms ready.', 'success');
  };

  const handlePlayAudioOverview = async (space: PdfSpace) => {
    if (!('speechSynthesis' in window)) {
      notify('Audio unavailable', 'Speech synthesis is not supported.', 'warning');
      return;
    }
    window.speechSynthesis.cancel();
    let sourceText = `${space.name}. ${space.description}. Notes: ${space.notes}.`;
    if (pdfProxy) {
      const pages = await extractPdfPagesText(pdfProxy);
      const exec = buildExecutiveSummary(pages);
      sourceText += ` Welcome to your Glint Audio Overview of ${activeDoc?.name || 'your document'}. Here is the executive summary: ${exec.summary}. Key action items include: ${exec.actionItems.slice(0, 3).join('. ')}.`;
    }
    const utter = new SpeechSynthesisUtterance(sourceText.slice(0, 2200));
    utter.rate = 1.02;
    utter.onend = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
    notify('Playing Audio Overview', 'Podcast-style spoken summary started.', 'info');
  };

  const handleStartShare = async () => {
    try {
      const url = await api.startShareServer(activeDoc?.name || 'Glint Review Document', 4815);
      setShareUrl(url);
      notify('Shared Review Live', `Teammates can comment at ${url}`, 'success');
    } catch (e: any) {
      notify('Server error', String(e), 'error');
    }
  };

  const handleCompare = async () => {
    if (!pdfProxy || !activeDoc) { notify('Open the first PDF first', undefined, 'warning'); return; }
    const files = await pickFiles({ multiple: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!files?.[0]) return;
    setBusy(true);
    try {
      const b64 = await api.readPdfBase64(files[0]);
      const otherPdf = await loadPdfFromBase64(`cmp-${Date.now()}`, b64);
      const pagesA = await extractPdfPagesText(pdfProxy);
      const pagesB = await extractPdfPagesText(otherPdf);
      const txtA = pagesA.map((p) => p.text).join(' ');
      const txtB = pagesB.map((p) => p.text).join(' ');
      const segs = diffTextWords(txtA, txtB);
      setDiffResult(segs);
      const added = segs.filter((s) => s.kind === 'added').length;
      const removed = segs.filter((s) => s.kind === 'removed').length;
      setCompareInfo(`Compared "${activeDoc.name}" vs "${files[0].split(/[\\/]/).pop()}" — ${added} words added, ${removed} words removed.`);
      notify('Comparison complete', `+${added} / -${removed} word changes highlighted.`, 'success');
    } catch (e: any) {
      notify('Compare failed', String(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        <div>
          <span className="glint-badge glint-badge-green mb-2">Suite 05 · Share, Review & AI Productivity</span>
          <h1 className="text-2xl font-extrabold m-0">
            Collaborate, Synthesize &{' '}
            <span className="font-editorial italic font-normal text-[1.18em]" style={{ color: 'var(--accent-emerald)' }}>
              Compare
            </span>
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'ai', label: 'AI Assistant', icon: Sparkles },
            { id: 'spaces', label: 'PDF Spaces & Audio', icon: FolderKanban },
            { id: 'share', label: 'Shared Review Server', icon: Share2 },
            { id: 'stamps', label: 'Custom Stamps', icon: Stamp },
            { id: 'compare', label: 'Compare Files (Diff)', icon: GitCompareArrows },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => setTab(t.id as Tab)} className={`btn-pill ${tab === t.id ? 'btn-pill-primary' : ''}`}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'ai' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 surface-card p-6 flex flex-col gap-3 min-h-[420px]">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold m-0">Chat with Your PDF</h2>
                <button onClick={handleSummarize} className="btn-pill btn-pill-accent text-[11.5px]">
                  <Sparkles size={13} /> One-Click Executive Summary
                </button>
              </div>
              <div className="flex-1 space-y-2.5 overflow-y-auto max-h-80">
                {chat.length === 0 && (
                  <p className="text-[12.5px] opacity-60 p-4 rounded-xl border border-dashed" style={{ borderColor: 'var(--border-strong)' }}>
                    Ask questions about <strong>{activeDoc?.name || 'your PDF'}</strong>. Works 100% offline with Glint Local Engine, or connect Ollama / Gemini / OpenAI in Settings.
                  </p>
                )}
                {chat.map((m, i) => (
                  <div
                    key={i}
                    className="p-3.5 rounded-xl border text-[12.5px] whitespace-pre-wrap leading-relaxed"
                    style={{ background: m.role === 'user' ? 'var(--blue-soft)' : 'var(--surface-solid)', borderColor: 'var(--border)' }}
                  >
                    {m.text}
                    {m.provider && <div className="text-[10px] opacity-55 mt-1.5 font-semibold">{m.provider}</div>}
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  className="glint-input flex-1"
                  placeholder="Ask for key deadlines, clauses, totals, or explanations…"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAsk()}
                />
                <button onClick={handleAsk} disabled={busy} className="btn-pill btn-pill-primary"><Send size={14} /></button>
              </div>
            </div>

            <div className="surface-card p-6 space-y-3">
              <h2 className="text-[15px] font-bold m-0">Insights & Action Items</h2>
              {summaryData ? (
                <div className="space-y-3 text-[12.5px]">
                  <div>
                    <div className="glint-label">Executive Summary</div>
                    <p className="m-0 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{summaryData.summary}</p>
                  </div>
                  <div>
                    <div className="glint-label">Action Items</div>
                    <ul className="pl-4 m-0 space-y-1">
                      {summaryData.actionItems.map((a, i) => <li key={i}>{a}</li>)}
                    </ul>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {summaryData.keyTerms.map((k) => <span key={k} className="glint-badge text-[10px]">{k}</span>)}
                  </div>
                </div>
              ) : (
                <p className="text-[12.5px] opacity-60">Click "One-Click Executive Summary" to extract key insights offline.</p>
              )}
            </div>
          </div>
        )}

        {tab === 'spaces' && (
          <div className="space-y-4">
            <div className="flex gap-2 max-w-lg">
              <input className="glint-input" placeholder="New PDF Space name…" value={newSpaceName} onChange={(e) => setNewSpaceName(e.target.value)} />
              <button
                onClick={() => {
                  if (!newSpaceName.trim()) return;
                  onSaveSpaces([
                    {
                      id: `sp-${Date.now()}`,
                      name: newSpaceName.trim(),
                      description: 'Shared workspace for documents, notes, and audio briefings.',
                      documents: activeDoc ? [{ name: activeDoc.name, path: activeDoc.path, pageCount: activeDoc.pageCount }] : [],
                      notes: '',
                      links: [],
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString(),
                    },
                    ...spaces,
                  ]);
                  setNewSpaceName('');
                }}
                className="btn-pill btn-pill-primary"
              >
                <Plus size={14} /> Create Space
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {spaces.map((sp) => (
                <div key={sp.id} className="surface-card p-6 space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-[16px] font-bold m-0">{sp.name}</h3>
                      <p className="text-[12px] m-0 mt-0.5" style={{ color: 'var(--text-subtle)' }}>{sp.description}</p>
                    </div>
                    <span className="glint-badge glint-badge-blue text-[10px]">{sp.documents.length} PDFs</span>
                  </div>
                  <p className="text-[12.5px] p-3 rounded-xl border m-0" style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)' }}>{sp.notes || 'No notes yet.'}</p>
                  <div className="flex gap-2">
                    <button onClick={() => handlePlayAudioOverview(sp)} className="btn-pill btn-pill-accent text-[12px]">
                      <Headphones size={13} /> Audio Overview
                    </button>
                    {speaking && (
                      <button onClick={() => { window.speechSynthesis.cancel(); setSpeaking(false); }} className="btn-pill btn-pill-danger text-[12px]">
                        <Square size={12} /> Stop
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'share' && (
          <div className="surface-card p-6 max-w-2xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Live Shared Review (Rust Local Server)</h2>
            <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
              Starts a lightweight local review link powered by Rust so multiple reviewers can post and resolve threaded comments simultaneously.
            </p>
            <div className="flex gap-2">
              {!shareUrl ? (
                <button onClick={handleStartShare} className="btn-pill btn-pill-primary"><Play size={14} /> Start Review Link</button>
              ) : (
                <>
                  <button onClick={() => { api.stopShareServer(); setShareUrl(null); }} className="btn-pill btn-pill-danger"><Square size={13} /> Stop Server</button>
                  <button onClick={() => api.getShareComments().then(setShareComments)} className="btn-pill btn-pill-blue"><RefreshCw size={13} /> Refresh Comments</button>
                </>
              )}
            </div>
            {shareUrl && (
              <div className="p-3.5 rounded-xl border font-mono text-[13px]" style={{ background: 'rgba(5,150,105,0.08)', borderColor: 'rgba(5,150,105,0.3)' }}>
                Review Link Active: <a href={shareUrl} target="_blank" rel="noreferrer" className="font-bold text-emerald-700">{shareUrl}</a>
              </div>
            )}
            <div className="space-y-2">
              {shareComments.map((c) => (
                <div key={c.id} className="p-3 rounded-xl border text-[12px]" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                  <strong>{c.author}</strong> · Page {c.page}: {c.text}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'stamps' && (
          <div className="surface-card p-6 space-y-4">
            <h2 className="text-[15px] font-bold m-0">Built-In & Custom Dynamic Stamps</h2>
            <div className="flex flex-wrap gap-2">
              <input className="glint-input w-64" value={stampLabel} onChange={(e) => setStampLabel(e.target.value)} />
              <input type="color" value={stampColor} onChange={(e) => setStampColor(e.target.value)} className="h-10 w-14 rounded-xl border cursor-pointer" />
              <button
                onClick={() => {
                  onAddStamp({ id: `st-${Date.now()}`, label: stampLabel.toUpperCase(), color: stampColor, dynamic: true });
                  notify('Custom stamp added', 'Available inside Studio Viewer Stamp tool.', 'success');
                }}
                className="btn-pill btn-pill-primary"
              >
                <Plus size={14} /> Add Dynamic Stamp
              </button>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              {stamps.map((s) => (
                <div
                  key={s.id}
                  className="px-4 py-2 rounded-xl font-extrabold text-[12px] uppercase tracking-wider bg-white shadow-sm"
                  style={{ border: `2.5px solid ${s.color}`, color: s.color }}
                >
                  {s.label} {s.dynamic && <span className="opacity-60 font-medium text-[10px]">· DATE</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'compare' && (
          <div className="surface-card p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-[15px] font-bold m-0">Compare Two PDF Versions</h2>
                <p className="text-[12px] m-0" style={{ color: 'var(--text-subtle)' }}>
                  Highlights every added and removed word between your active PDF and a second file.
                </p>
              </div>
              <button onClick={handleCompare} disabled={busy} className="btn-pill btn-pill-primary">
                <GitCompareArrows size={14} /> Choose Second PDF & Compare
              </button>
            </div>
            {compareInfo && <div className="glint-badge glint-badge-blue text-[11.5px] py-1 px-3">{compareInfo}</div>}
            {diffResult.length > 0 && (
              <div className="p-4 rounded-xl border leading-relaxed text-[13px] max-h-96 overflow-y-auto bg-white text-slate-900" style={{ borderColor: 'var(--border)' }}>
                {diffResult.slice(0, 600).map((seg, i) => (
                  <span
                    key={i}
                    className="mr-1 rounded px-0.5"
                    style={{
                      background: seg.kind === 'added' ? '#dcfce7' : seg.kind === 'removed' ? '#fee2e2' : 'transparent',
                      color: seg.kind === 'added' ? '#166534' : seg.kind === 'removed' ? '#991b1b' : '#111625',
                      textDecoration: seg.kind === 'removed' ? 'line-through' : 'none',
                    }}
                  >
                    {seg.text}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
