import React, { useState } from 'react';
import {
  Combine,
  Scissors,
  Trash2,
  RotateCw,
  Crop,
  Bookmark,
  ArrowUp,
  ArrowDown,
  Plus,
  FileOutput,
} from 'lucide-react';
import { api, pickFiles, pickSaveFile } from '../lib/api';
import type { OpenDocument } from '../types';

interface OrganizeViewProps {
  activeDoc: OpenDocument | null;
  onOpenPath: (path: string) => void;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type Tab = 'merge' | 'split' | 'pages' | 'crop' | 'bookmarks';

export const OrganizeView: React.FC<OrganizeViewProps> = ({ activeDoc, onOpenPath, notify }) => {
  const [tab, setTab] = useState<Tab>('merge');

  // Merge queue
  const [mergeQueue, setMergeQueue] = useState<string[]>(activeDoc ? [activeDoc.path] : []);

  // Split
  const [pagesPerFile, setPagesPerFile] = useState(2);

  // Extract / Delete / Rotate
  const [pageListStr, setPageListStr] = useState('1');
  const [rotateDeg, setRotateDeg] = useState(90);

  // Crop margins (pt)
  const [cropTop, setCropTop] = useState(24);
  const [cropRight, setCropRight] = useState(24);
  const [cropBottom, setCropBottom] = useState(24);
  const [cropLeft, setCropLeft] = useState(24);
  const [cropPageScope, setCropPageScope] = useState<'all' | 'range'>('all');

  // Bookmarks
  const [bookmarks, setBookmarks] = useState<{ title: string; page: number }[]>([
    { title: 'Cover / Overview', page: 1 },
  ]);
  const [newBmTitle, setNewBmTitle] = useState('');
  const [newBmPage, setNewBmPage] = useState(1);

  const parsePages = (raw: string): number[] => {
    const out = new Set<number>();
    raw.split(',').forEach((part) => {
      const p = part.trim();
      if (p.includes('-')) {
        const [a, b] = p.split('-').map(Number);
        if (a && b) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
      } else {
        const n = Number(p);
        if (n > 0) out.add(n);
      }
    });
    return [...out].sort((a, b) => a - b);
  };

  const handleAddMergeFiles = async () => {
    const files = await pickFiles({ multiple: true, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (files) setMergeQueue((prev) => [...prev, ...files]);
  };

  const handleMerge = async () => {
    if (mergeQueue.length < 2) {
      notify('Add at least 2 PDFs', 'Pick two or more files to merge together.', 'warning');
      return;
    }
    const out = await pickSaveFile('merged.pdf');
    if (!out) return;
    try {
      const total = await api.mergePdfs(mergeQueue, out);
      notify('Merged successfully', `Combined ${mergeQueue.length} files into ${total} pages.`, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Merge failed', String(e), 'error');
    }
  };

  const handleSplit = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const dirs = await pickFiles({ directory: true });
    if (!dirs?.[0]) return;
    try {
      const files = await api.splitPdf(activeDoc.path, dirs[0], pagesPerFile);
      notify('Split complete', `Created ${files.length} PDF files in ${dirs[0]}`, 'success');
    } catch (e: any) {
      notify('Split failed', String(e), 'error');
    }
  };

  const handleExtract = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const pages = parsePages(pageListStr);
    if (!pages.length) return;
    const out = await pickSaveFile(`extracted_${activeDoc.name}`);
    if (!out) return;
    await api.extractPages(activeDoc.path, out, pages);
    notify('Pages extracted', `Saved pages [${pages.join(', ')}]`, 'success');
    onOpenPath(out);
  };

  const handleDelete = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const pages = parsePages(pageListStr);
    if (!pages.length) return;
    const out = await pickSaveFile(`trimmed_${activeDoc.name}`);
    if (!out) return;
    try {
      const left = await api.deletePages(activeDoc.path, out, pages);
      notify('Pages deleted', `${left} page(s) remaining.`, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Delete failed', String(e), 'error');
    }
  };

  const handleRotate = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const pages = parsePages(pageListStr);
    const out = await pickSaveFile(`rotated_${activeDoc.name}`);
    if (!out) return;
    await api.rotatePages(activeDoc.path, out, pages.length ? pages : Array.from({ length: activeDoc.pageCount }, (_, i) => i + 1), rotateDeg);
    notify('Pages rotated', `Rotated by ${rotateDeg}°`, 'success');
    onOpenPath(out);
  };

  const handleCrop = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const targetPages = cropPageScope === 'range' ? parsePages(pageListStr) : null;
    if (cropPageScope === 'range' && (!targetPages || !targetPages.length)) {
      notify('Enter page numbers', 'Provide valid pages like 1,3,5-8 or switch to All Pages.', 'warning');
      return;
    }
    const out = await pickSaveFile(`cropped_${activeDoc.name}`);
    if (!out) return;
    try {
      await api.cropPages(activeDoc.path, out, cropTop, cropRight, cropBottom, cropLeft, targetPages);
      notify(
        'Margins cropped',
        `Applied rotation-aware CropBox trim to ${targetPages ? `pages [${targetPages.join(', ')}]` : 'all pages'}.`,
        'success',
      );
      onOpenPath(out);
    } catch (e: any) {
      notify('Crop failed', String(e), 'error');
    }
  };

  const handleResetCrop = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const targetPages = cropPageScope === 'range' ? parsePages(pageListStr) : null;
    const out = await pickSaveFile(`uncropped_${activeDoc.name}`);
    if (!out) return;
    try {
      await api.resetCrop(activeDoc.path, out, targetPages);
      notify('Crop reset', 'Restored full MediaBox dimensions.', 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Reset crop failed', String(e), 'error');
    }
  };

  const handleSaveBookmarks = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const out = await pickSaveFile(`bookmarked_${activeDoc.name}`);
    if (!out) return;
    await api.setBookmarks(activeDoc.path, out, bookmarks.map((b) => [b.title, b.page]));
    notify('Bookmarks embedded', `Saved ${bookmarks.length} outline entries inside PDF.`, 'success');
    onOpenPath(out);
  };

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= mergeQueue.length) return;
    setMergeQueue((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        <div>
          <span className="glint-badge glint-badge-blue mb-2">Suite 03 · Organize Pages</span>
          <h1 className="text-2xl font-extrabold m-0">
            Merge, Split &{' '}
            <span className="font-editorial italic font-normal text-[1.18em]" style={{ color: 'var(--accent-teal)' }}>
              Restructure
            </span>
          </h1>
          <p className="text-[13px] mt-1 mb-0" style={{ color: 'var(--text-muted)' }}>
            Active: <strong>{activeDoc?.name || 'None'}</strong> ({activeDoc?.pageCount || 0} pages)
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'merge', label: 'Merge / Combine', icon: Combine },
            { id: 'split', label: 'Split PDF', icon: Scissors },
            { id: 'pages', label: 'Extract / Delete / Rotate', icon: FileOutput },
            { id: 'crop', label: 'Crop Margins', icon: Crop },
            { id: 'bookmarks', label: 'Bookmarks Tree', icon: Bookmark },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => setTab(t.id as Tab)} className={`btn-pill ${tab === t.id ? 'btn-pill-primary' : ''}`}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'merge' && (
          <div className="surface-card p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-[15px] font-bold m-0">Combine Multiple PDFs</h2>
              <button onClick={handleAddMergeFiles} className="btn-pill btn-pill-blue">
                <Plus size={14} /> Add PDFs
              </button>
            </div>
            {mergeQueue.length === 0 ? (
              <div className="py-10 text-center rounded-xl border border-dashed text-[13px]" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-subtle)' }}>
                Click "Add PDFs" to build your merge queue and reorder files.
              </div>
            ) : (
              <div className="space-y-2">
                {mergeQueue.map((path, i) => (
                  <div key={i} className="flex items-center justify-between px-4 py-2.5 rounded-xl border" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="glint-badge text-[10px]">{i + 1}</span>
                      <span className="text-[12.5px] font-semibold truncate">{path}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => move(i, -1)} className="p-1.5 rounded hover:bg-black/5 bg-transparent border-0 cursor-pointer"><ArrowUp size={13} /></button>
                      <button onClick={() => move(i, 1)} className="p-1.5 rounded hover:bg-black/5 bg-transparent border-0 cursor-pointer"><ArrowDown size={13} /></button>
                      <button onClick={() => setMergeQueue((p) => p.filter((_, idx) => idx !== i))} className="p-1.5 rounded hover:bg-red-500/10 text-red-600 bg-transparent border-0 cursor-pointer"><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <button onClick={handleMerge} className="btn-pill btn-pill-primary">
              <Combine size={14} /> Merge {mergeQueue.length} Files into One PDF
            </button>
          </div>
        )}

        {tab === 'split' && (
          <div className="surface-card p-6 max-w-xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Split PDF into Multiple Files</h2>
            <div>
              <label className="glint-label">Pages per Output File</label>
              <input className="glint-input" type="number" min={1} value={pagesPerFile} onChange={(e) => setPagesPerFile(Math.max(1, Number(e.target.value)))} />
            </div>
            <button onClick={handleSplit} className="btn-pill btn-pill-primary">
              <Scissors size={14} /> Choose Output Folder & Split
            </button>
          </div>
        )}

        {tab === 'pages' && (
          <div className="surface-card p-6 max-w-2xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Extract, Delete & Rotate Pages</h2>
            <div>
              <label className="glint-label">Page Numbers / Ranges (e.g. 1,3,5-8)</label>
              <input className="glint-input" value={pageListStr} onChange={(e) => setPageListStr(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button onClick={handleExtract} className="btn-pill btn-pill-primary"><FileOutput size={14} /> Extract Selected</button>
              <button onClick={handleDelete} className="btn-pill btn-pill-danger"><Trash2 size={14} /> Delete Selected</button>
              <select className="glint-input w-28" value={rotateDeg} onChange={(e) => setRotateDeg(Number(e.target.value))}>
                <option value={90}>+90° CW</option>
                <option value={180}>180°</option>
                <option value={270}>-90° CCW</option>
              </select>
              <button onClick={handleRotate} className="btn-pill btn-pill-blue"><RotateCw size={14} /> Rotate</button>
            </div>
          </div>
        )}

        {tab === 'crop' && (
          <div className="surface-card p-6 max-w-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <h2 className="text-[15px] font-bold m-0">Crop Page Margins (CropBox in points)</h2>
                <p className="text-[12px] mt-1 mb-0" style={{ color: 'var(--text-muted)' }}>
                  Rotation-aware & additive from the current visible CropBox. For drag-to-crop visual editing, use the <strong>Crop</strong> tool inside Studio Viewer.
                </p>
              </div>
              <div className="flex items-center rounded-full p-0.5 border" style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)' }}>
                {(['all', 'range'] as const).map((sc) => (
                  <button
                    key={sc}
                    onClick={() => setCropPageScope(sc)}
                    className="px-3 py-1 rounded-full text-[11px] font-bold border-0 cursor-pointer transition"
                    style={{
                      background: cropPageScope === sc ? 'var(--accent-primary)' : 'transparent',
                      color: cropPageScope === sc ? '#fff' : 'var(--text-muted)',
                    }}
                  >
                    {sc === 'all' ? 'All Pages' : 'Page Range'}
                  </button>
                ))}
              </div>
            </div>

            {cropPageScope === 'range' && (
              <div>
                <label className="glint-label">Target Pages (e.g. 1,3,5-8)</label>
                <input className="glint-input" value={pageListStr} onChange={(e) => setPageListStr(e.target.value)} />
              </div>
            )}

            <div className="grid sm:grid-cols-[1fr_180px] gap-5 items-center">
              <div className="grid grid-cols-2 gap-3">
                <div><label className="glint-label">Top (pt)</label><input className="glint-input" type="number" min={0} value={cropTop} onChange={(e) => setCropTop(Math.max(0, Number(e.target.value)))} /></div>
                <div><label className="glint-label">Bottom (pt)</label><input className="glint-input" type="number" min={0} value={cropBottom} onChange={(e) => setCropBottom(Math.max(0, Number(e.target.value)))} /></div>
                <div><label className="glint-label">Left (pt)</label><input className="glint-input" type="number" min={0} value={cropLeft} onChange={(e) => setCropLeft(Math.max(0, Number(e.target.value)))} /></div>
                <div><label className="glint-label">Right (pt)</label><input className="glint-input" type="number" min={0} value={cropRight} onChange={(e) => setCropRight(Math.max(0, Number(e.target.value)))} /></div>
              </div>

              {/* Scaled visual preview of crop box */}
              <div className="mx-auto flex flex-col items-center gap-1.5">
                <div
                  className="relative w-32 h-44 rounded-md border overflow-hidden shadow-inner"
                  style={{ background: '#fff', borderColor: 'var(--border-strong)' }}
                >
                  <div
                    className="absolute inset-0"
                    style={{
                      background: 'rgba(15,23,42,0.18)',
                      paddingTop: `${Math.min(42, (cropTop / 792) * 100)}%`,
                      paddingBottom: `${Math.min(42, (cropBottom / 792) * 100)}%`,
                      paddingLeft: `${Math.min(42, (cropLeft / 612) * 100)}%`,
                      paddingRight: `${Math.min(42, (cropRight / 612) * 100)}%`,
                    }}
                  >
                    <div className="w-full h-full bg-white border-2 border-blue-600 rounded-[2px] flex items-center justify-center text-[9px] font-bold text-blue-600">
                      Kept
                    </div>
                  </div>
                </div>
                <span className="text-[10.5px]" style={{ color: 'var(--text-subtle)' }}>Approximate trim preview</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button onClick={handleCrop} className="btn-pill btn-pill-primary">
                <Crop size={14} /> Apply Crop {cropPageScope === 'all' ? 'to All Pages' : 'to Range'}
              </button>
              <button onClick={handleResetCrop} className="btn-pill">
                Reset to Full MediaBox
              </button>
            </div>
          </div>
        )}

        {tab === 'bookmarks' && (
          <div className="surface-card p-6 max-w-2xl space-y-4">
            <h2 className="text-[15px] font-bold m-0">Bookmarks & Outline Navigation Builder</h2>
            <div className="flex gap-2">
              <input className="glint-input flex-1" placeholder="Bookmark title" value={newBmTitle} onChange={(e) => setNewBmTitle(e.target.value)} />
              <input className="glint-input w-24" type="number" min={1} value={newBmPage} onChange={(e) => setNewBmPage(Number(e.target.value))} />
              <button
                onClick={() => {
                  if (!newBmTitle.trim()) return;
                  setBookmarks((prev) => [...prev, { title: newBmTitle.trim(), page: newBmPage }]);
                  setNewBmTitle('');
                }}
                className="btn-pill btn-pill-blue"
              >
                <Plus size={14} /> Add
              </button>
            </div>
            <div className="space-y-1.5">
              {bookmarks.map((b, i) => (
                <div key={i} className="flex items-center justify-between px-3.5 py-2 rounded-xl border text-[12.5px]" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                  <span className="font-semibold">{b.title}</span>
                  <div className="flex items-center gap-3">
                    <span className="glint-badge text-[10px]">Page {b.page}</span>
                    <button onClick={() => setBookmarks((p) => p.filter((_, idx) => idx !== i))} className="text-red-500 bg-transparent border-0 cursor-pointer"><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
            <button onClick={handleSaveBookmarks} className="btn-pill btn-pill-primary">Embed Bookmarks in PDF</button>
          </div>
        )}
      </div>
    </div>
  );
};
