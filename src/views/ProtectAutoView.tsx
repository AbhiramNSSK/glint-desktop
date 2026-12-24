import React, { useState } from 'react';
import {
  ShieldAlert,
  Hash,
  Minimize2,
  Accessibility,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Workflow,
  Map as MapIcon,
  Play,
  Volume2,
} from 'lucide-react';
import { api, formatBytes, pickFiles, pickSaveFile } from '../lib/api';
import type { ActionWizardPreset, OpenDocument, PreflightIssue } from '../types';

interface ProtectAutoViewProps {
  activeDoc: OpenDocument | null;
  actions: ActionWizardPreset[];
  onOpenPath: (path: string) => void;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type Tab = 'redact' | 'bates' | 'compress' | 'preflight' | 'wizard' | 'gis';

export const ProtectAutoView: React.FC<ProtectAutoViewProps> = ({ activeDoc, actions, onOpenPath, notify }) => {
  const [tab, setTab] = useState<Tab>('redact');

  // Redact & Sanitize (Hemvar-Glint signature compare slider!)
  const [comparePct, setComparePct] = useState(55);
  const [scrubTerms, setScrubTerms] = useState('');
  const [scrubMeta, setScrubMeta] = useState(true);
  const [scrubAnnots, setScrubAnnots] = useState(false);

  // Bates
  const [batesPrefix, setBatesPrefix] = useState('GLINT-');
  const [batesSuffix, setBatesSuffix] = useState('');
  const [batesStart, setBatesStart] = useState(1);
  const [batesDigits, setBatesDigits] = useState(6);
  const [batesPos, setBatesPos] = useState('bottom-right');

  // Compress
  const [compLevel, setCompLevel] = useState<'lossless' | 'balanced' | 'ultra'>('balanced');
  const [compReport, setCompReport] = useState<{ before: number; after: number } | null>(null);

  // Preflight / WCAG
  const [issues, setIssues] = useState<PreflightIssue[]>([]);

  // Action Wizard
  const [selectedAction, setSelectedAction] = useState<string>(actions[0]?.id || '');
  const [batchLog, setBatchLog] = useState<string[]>([]);

  // Geospatial
  const [geoFeatures, setGeoFeatures] = useState<{ kind: string; label: string; coords: [number, number][] }[]>([]);

  const handleTrueRedact = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const out = await pickSaveFile(`redacted_${activeDoc.name}`);
    if (!out) return;
    const terms = scrubTerms.split(',').map((s) => s.trim()).filter(Boolean);
    const count = await api.redactSanitize({
      pdfPath: activeDoc.path,
      outPath: out,
      rects: [],
      terms,
      sanitizeMetadata: scrubMeta,
      removeAnnotations: scrubAnnots,
    });
    notify('True Redaction complete', `Permanently scrubbed ${count} token(s) & sanitized metadata.`, 'success');
    onOpenPath(out);
  };

  const handleBates = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const out = await pickSaveFile(`bates_${activeDoc.name}`);
    if (!out) return;
    const next = await api.applyBates({
      pdfPath: activeDoc.path,
      outPath: out,
      prefix: batesPrefix,
      suffix: batesSuffix,
      startNumber: batesStart,
      digits: batesDigits,
      position: batesPos,
    });
    notify('Bates numbering applied', `Stamped sequentially through ${batesPrefix}${String(next - 1).padStart(batesDigits, '0')}`, 'success');
    onOpenPath(out);
  };

  const handleCompress = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const out = await pickSaveFile(`optimized_${activeDoc.name}`);
    if (!out) return;
    const [before, after] = await api.compressPdf(activeDoc.path, out, compLevel);
    setCompReport({ before, after });
    notify('Optimization complete', `${formatBytes(before)} → ${formatBytes(after)}`, 'success');
    onOpenPath(out);
  };

  const handlePreflight = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const res = await api.preflightAudit(activeDoc.path);
    setIssues(res);
    notify('Audit complete', `Found ${res.length} accessibility & print checks.`, 'info');
  };

  const handleAutoFix = async () => {
    if (!activeDoc) return;
    const out = await pickSaveFile(`pdfa_${activeDoc.name}`);
    if (!out) return;
    await api.fixA11yPdfa(activeDoc.path, out, activeDoc.name.replace(/\.pdf$/i, ''), 'en-US');
    notify('Fixed for PDF/A-2b & WCAG', 'Added XMP Metadata, /Lang, and /StructTreeRoot.', 'success');
    onOpenPath(out);
  };

  const handleRunWizard = async () => {
    const preset = actions.find((a) => a.id === selectedAction);
    if (!preset) return;
    const inputs = await pickFiles({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!inputs?.length) return;
    const outDirs = await pickFiles({ directory: true });
    if (!outDirs?.[0]) return;
    try {
      const report = await api.runActionBatch(inputs, outDirs[0], preset.steps);
      setBatchLog(report.logs);
      notify('Action Wizard finished', `${report.succeeded}/${report.processed} PDFs processed cleanly.`, 'success');
    } catch (e: any) {
      notify('Batch failed', String(e), 'error');
    }
  };

  const handleLoadGeoJson = async () => {
    const files = await pickFiles({ multiple: false, filters: [{ name: 'GeoJSON', extensions: ['geojson', 'json'] }] });
    if (!files?.[0]) return;
    const feats = await api.parseGeojson(files[0]);
    setGeoFeatures(feats);
    notify('Geospatial layer loaded', `Parsed ${feats.length} geographic feature(s).`, 'success');
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        <div>
          <span className="glint-badge glint-badge-red mb-2">Suite 06 · Protect, Standardize & Automate</span>
          <h1 className="text-2xl font-extrabold m-0">
            True Privacy &{' '}
            <span className="font-editorial italic font-normal text-[1.18em]" style={{ color: '#dc2626' }}>
              Automation
            </span>
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'redact', label: 'True Redact & Sanitize', icon: ShieldAlert },
            { id: 'bates', label: 'Bates Numbering', icon: Hash },
            { id: 'compress', label: 'Compress / Optimize', icon: Minimize2 },
            { id: 'preflight', label: 'Accessibility & PDF/A', icon: Accessibility },
            { id: 'wizard', label: 'Action Wizard', icon: Workflow },
            { id: 'gis', label: 'Layers & Geospatial', icon: MapIcon },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => setTab(t.id as Tab)} className={`btn-pill ${tab === t.id ? 'btn-pill-primary' : ''}`}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'redact' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Permanent Text Removal & Metadata Scrub</h2>
              <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
                Removes matching words directly from PDF content streams and scrubs hidden XMP metadata, PieceInfo, and OpenAction scripts.
              </p>
              <div>
                <label className="glint-label">Terms to Permanently Scrub (comma-separated)</label>
                <input className="glint-input" placeholder="e.g. SSN-123, Confidential Ref, Account 9981" value={scrubTerms} onChange={(e) => setScrubTerms(e.target.value)} />
              </div>
              <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input type="checkbox" checked={scrubMeta} onChange={(e) => setScrubMeta(e.target.checked)} className="accent-red-600" />
                Scrub hidden metadata, XMP, and scripts
              </label>
              <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
                <input type="checkbox" checked={scrubAnnots} onChange={(e) => setScrubAnnots(e.target.checked)} className="accent-red-600" />
                Remove all annotations & comments
              </label>
              <button onClick={handleTrueRedact} className="btn-pill btn-pill-danger w-full">
                <ShieldAlert size={14} /> Execute True Redaction & Sanitize
              </button>
            </div>

            {/* Signature hemvar.pages.dev True Redaction Interactive Check */}
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Why Glint Redaction Is True</h2>
              <div className="relative h-44 rounded-2xl overflow-hidden bg-slate-950 text-white p-5 flex items-center">
                <div className="w-full space-y-2 text-[12.5px]">
                  <div className="text-amber-400 font-bold text-[11px] uppercase">Basic Black Highlighter Box:</div>
                  <div>ID Number: <span className="bg-black px-2 py-0.5 select-all text-slate-300">Still selectable underneath</span></div>
                  <div>Account Ref: <span className="bg-black px-2 py-0.5 select-all text-slate-300">Anyone can copy-paste hidden data</span></div>
                </div>
                <div
                  className="absolute inset-y-0 left-0 overflow-hidden bg-emerald-950/95 border-r-2 border-blue-400 flex items-center"
                  style={{ width: `${comparePct}%` }}
                >
                  <div className="p-5 min-w-[340px] space-y-2 text-[12.5px]">
                    <div className="text-emerald-400 font-bold text-[11px] uppercase">Glint Permanent Redaction:</div>
                    <div>Selected details removed from the file completely.</div>
                    <div>Nothing hidden can be copied, searched, or recovered.</div>
                  </div>
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11.5px] font-semibold">
                  <span>Compare ({comparePct}%)</span>
                  <div className="flex gap-1.5">
                    <button onClick={() => setComparePct(0)} className="btn-pill text-[10.5px] py-0.5 px-2.5 min-h-[26px]">Before</button>
                    <button onClick={() => setComparePct(55)} className="btn-pill btn-pill-blue text-[10.5px] py-0.5 px-2.5 min-h-[26px]">Split</button>
                    <button onClick={() => setComparePct(100)} className="btn-pill text-[10.5px] py-0.5 px-2.5 min-h-[26px]">Redacted</button>
                  </div>
                </div>
                <input type="range" min="0" max="100" value={comparePct} onChange={(e) => setComparePct(Number(e.target.value))} className="w-full" />
              </div>
            </div>
          </div>
        )}

        {tab === 'bates' && (
          <div className="surface-card p-6 max-w-xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Bates Numbering (Legal / Medical Indexing)</h2>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="glint-label">Prefix</label><input className="glint-input" value={batesPrefix} onChange={(e) => setBatesPrefix(e.target.value)} /></div>
              <div><label className="glint-label">Suffix</label><input className="glint-input" value={batesSuffix} onChange={(e) => setBatesSuffix(e.target.value)} /></div>
              <div><label className="glint-label">Start Number</label><input className="glint-input" type="number" value={batesStart} onChange={(e) => setBatesStart(Number(e.target.value))} /></div>
              <div><label className="glint-label">Zero-Pad Digits</label><input className="glint-input" type="number" min={2} max={10} value={batesDigits} onChange={(e) => setBatesDigits(Number(e.target.value))} /></div>
            </div>
            <div>
              <label className="glint-label">Position</label>
              <select className="glint-input" value={batesPos} onChange={(e) => setBatesPos(e.target.value)}>
                <option value="bottom-right">Bottom Right</option>
                <option value="bottom-left">Bottom Left</option>
                <option value="top-right">Top Right</option>
                <option value="top-left">Top Left</option>
              </select>
            </div>
            <div className="text-[12px] font-mono p-3 rounded-xl border" style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)' }}>
              Preview: <strong>{batesPrefix}{String(batesStart).padStart(batesDigits, '0')}{batesSuffix}</strong>
            </div>
            <button onClick={handleBates} className="btn-pill btn-pill-primary"><Hash size={14} /> Apply Bates Numbers</button>
          </div>
        )}

        {tab === 'compress' && (
          <div className="surface-card p-6 max-w-2xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Smart Size Shrink & Stream Optimization</h2>
            <div className="grid grid-cols-3 gap-3">
              {([
                { id: 'lossless', label: 'Lossless', desc: 'Fast flate optimization, zero quality drop' },
                { id: 'balanced', label: 'Balanced', desc: 'Best size-to-sharpness ratio' },
                { id: 'ultra', label: 'Ultra-Compact', desc: 'Max compression + strips unused metadata' },
              ] as const).map((p) => (
                <button
                  key={p.id}
                  onClick={() => setCompLevel(p.id)}
                  className="p-4 rounded-xl border text-left cursor-pointer"
                  style={{
                    background: compLevel === p.id ? 'var(--blue-soft)' : 'var(--surface-solid)',
                    borderColor: compLevel === p.id ? 'var(--accent-primary)' : 'var(--border)',
                  }}
                >
                  <div className="font-bold text-[13px]">{p.label}</div>
                  <div className="text-[11px] mt-1" style={{ color: 'var(--text-subtle)' }}>{p.desc}</div>
                </button>
              ))}
            </div>
            <button onClick={handleCompress} className="btn-pill btn-pill-primary"><Minimize2 size={14} /> Compress Active PDF</button>
            {compReport && (
              <div className="p-4 rounded-xl border text-[13px] font-semibold" style={{ background: 'rgba(5,150,105,0.08)', borderColor: 'rgba(5,150,105,0.3)' }}>
                {formatBytes(compReport.before)} → {formatBytes(compReport.after)}{' '}
                ({compReport.before > 0 ? Math.max(0, Math.round((1 - compReport.after / compReport.before) * 100)) : 0}% smaller)
              </div>
            )}
          </div>
        )}

        {tab === 'preflight' && (
          <div className="surface-card p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-[15px] font-bold m-0">WCAG / PDF-UA Accessibility & ISO Preflight</h2>
              <div className="flex gap-2">
                <button onClick={handlePreflight} className="btn-pill btn-pill-blue">Run Full Audit</button>
                <button onClick={handleAutoFix} className="btn-pill btn-pill-primary">Auto-Fix for PDF/A & WCAG</button>
              </div>
            </div>
            <div className="space-y-2">
              {issues.length === 0 ? (
                <p className="text-[12.5px] opacity-60 py-6 text-center">Click "Run Full Audit" to inspect metadata, tags, XMP archival state, and page geometry.</p>
              ) : (
                issues.map((iss, i) => (
                  <div key={i} className="flex items-start gap-3 p-3.5 rounded-xl border" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                    {iss.severity === 'pass' ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" /> : iss.severity === 'error' ? <XCircle size={16} className="text-red-600 shrink-0 mt-0.5" /> : <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />}
                    <div className="flex-1 min-w-0">
                      <div className="text-[12.5px] font-bold">{iss.category} <span className="font-mono text-[10px] opacity-60 ml-1">{iss.code}</span></div>
                      <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{iss.message}</div>
                    </div>
                    {iss.fixable && <span className="glint-badge glint-badge-gold text-[10px]">Auto-Fixable</span>}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'wizard' && (
          <div className="surface-card p-6 space-y-4">
            <h2 className="text-[15px] font-bold m-0">Action Wizard — Multi-Step Folder Batch Runner</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {actions.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setSelectedAction(a.id)}
                  className="p-4 rounded-xl border text-left cursor-pointer"
                  style={{
                    background: selectedAction === a.id ? 'var(--blue-soft)' : 'var(--surface-solid)',
                    borderColor: selectedAction === a.id ? 'var(--accent-primary)' : 'var(--border)',
                  }}
                >
                  <div className="font-bold text-[13.5px]">{a.name}</div>
                  <div className="text-[11.5px] mt-1" style={{ color: 'var(--text-subtle)' }}>{a.description}</div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {a.steps.map((s) => <span key={s.id} className="glint-badge text-[9.5px]">{s.label}</span>)}
                  </div>
                </button>
              ))}
            </div>
            <button onClick={handleRunWizard} className="btn-pill btn-pill-primary"><Play size={14} /> Select PDFs & Run Batch</button>
            {batchLog.length > 0 && (
              <div className="space-y-1 p-3 rounded-xl border font-mono text-[11.5px]" style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)' }}>
                {batchLog.map((l, i) => <div key={i}>{l}</div>)}
              </div>
            )}
          </div>
        )}

        {tab === 'gis' && (
          <div className="surface-card p-6 space-y-4 max-w-2xl">
            <h2 className="text-[15px] font-bold m-0">Layers, Calibrated Measurement & Geospatial Import</h2>
            <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
              Import GeoJSON map layers to inspect spatial features. Use the <strong>Measure</strong> tool inside Studio Viewer for calibrated distances in mm/cm/in/pt.
            </p>
            <button onClick={handleLoadGeoJson} className="btn-pill btn-pill-blue"><MapIcon size={14} /> Import GeoJSON File</button>
            {geoFeatures.length > 0 && (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {geoFeatures.map((f, i) => (
                  <div key={i} className="flex items-center justify-between px-3 py-2 rounded-xl border text-[12px]" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                    <span className="font-semibold">{f.label}</span>
                    <span className="glint-badge text-[10px]">{f.kind} · {f.coords.length} pts</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
