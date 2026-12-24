import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { renderPageToCanvas } from '../lib/pdfEngine';
import type {
  AnnotationItem,
  FormFieldItem,
  ScanFilterMode,
  SignatureAsset,
  StampPreset,
  ViewerTool,
} from '../types';
import { MessageSquare, Trash2, Volume2, Link as LinkIcon, Ruler } from 'lucide-react';

interface PdfCanvasProps {
  pdf: PDFDocumentProxy;
  docPath: string;
  page: number;
  zoom: number;
  rotationDelta: number;
  filterMode: ScanFilterMode;
  activeTool: ViewerTool;
  annotations: AnnotationItem[];
  onAddAnnotation: (ann: AnnotationItem) => void;
  onDeleteAnnotation: (id: string) => void;
  formFields: FormFieldItem[];
  onUpdateFormField: (id: string, value: string) => void;
  onAddFormField: (f: FormFieldItem) => void;
  selectedSignature?: SignatureAsset | null;
  selectedStamp?: StampPreset | null;
  authorName: string;
  measureUnit: 'pt' | 'mm' | 'cm' | 'in';
  overlayGeoFeatures?: { kind: string; label: string; coords: [number, number][] }[];
  showLayerGrid?: boolean;
  onJumpPage?: (p: number) => void;
}

export const PdfCanvas: React.FC<PdfCanvasProps> = ({
  pdf,
  docPath,
  page,
  zoom,
  rotationDelta,
  filterMode,
  activeTool,
  annotations,
  onAddAnnotation,
  onDeleteAnnotation,
  formFields,
  onUpdateFormField,
  onAddFormField,
  selectedSignature,
  selectedStamp,
  authorName,
  measureUnit,
  overlayGeoFeatures,
  showLayerGrid,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [dims, setDims] = useState({ width: 595, height: 842 });
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurr, setDragCurr] = useState<{ x: number; y: number } | null>(null);
  const [inkPoints, setInkPoints] = useState<{ x: number; y: number }[]>([]);
  const [activeNote, setActiveNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!canvasRef.current) return;
      const res = await renderPageToCanvas(pdf, page, canvasRef.current, zoom, rotationDelta);
      if (!cancelled) setDims(res);
    })();
    return () => {
      cancelled = true;
    };
  }, [pdf, page, zoom, rotationDelta]);

  const pageAnns = annotations.filter((a) => a.docPath === docPath && a.page === page);
  const pageFields = formFields.filter((f) => f.page === page);

  const getNorm = (e: React.MouseEvent) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (activeTool === 'select' || activeTool === 'hand') return;
    const p = getNorm(e);

    if (activeTool === 'note' || activeTool === 'callout') {
      const txt = window.prompt(activeTool === 'note' ? 'Sticky note text:' : 'Callout text:');
      if (txt?.trim()) {
        onAddAnnotation({
          id: `ann-${Date.now()}`,
          docPath,
          page,
          kind: activeTool,
          x: p.x,
          y: p.y,
          w: activeTool === 'callout' ? 0.24 : 0.04,
          h: activeTool === 'callout' ? 0.08 : 0.04,
          color: activeTool === 'callout' ? '#2563eb' : '#f59e0b',
          text: txt.trim(),
          author: authorName,
          createdAt: new Date().toISOString(),
        });
      }
      return;
    }

    if (activeTool === 'text_edit') {
      const txt = window.prompt('Insert or edit text overlay:');
      if (txt?.trim()) {
        onAddAnnotation({
          id: `ann-${Date.now()}`,
          docPath,
          page,
          kind: 'text',
          x: p.x,
          y: p.y,
          w: 0.34,
          h: 0.05,
          color: '#111625',
          text: txt.trim(),
          author: authorName,
          createdAt: new Date().toISOString(),
        });
      }
      return;
    }

    if (activeTool === 'sign' && selectedSignature) {
      onAddAnnotation({
        id: `sig-${Date.now()}`,
        docPath,
        page,
        kind: 'signature',
        x: Math.max(0, p.x - 0.1),
        y: Math.max(0, p.y - 0.04),
        w: 0.22,
        h: 0.075,
        color: '#111625',
        text: selectedSignature.dataUrl,
        author: authorName,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (activeTool === 'stamp' && selectedStamp) {
      onAddAnnotation({
        id: `stp-${Date.now()}`,
        docPath,
        page,
        kind: 'stamp',
        x: Math.max(0, p.x - 0.1),
        y: Math.max(0, p.y - 0.03),
        w: 0.21,
        h: 0.068,
        color: selectedStamp.color,
        text: selectedStamp.dynamic
          ? `${selectedStamp.label} · ${authorName} · ${new Date().toLocaleDateString()}`
          : selectedStamp.label,
        author: authorName,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (activeTool === 'link') {
      const url = window.prompt('Target URL (https://...) or page number:');
      if (url?.trim()) {
        onAddAnnotation({
          id: `lnk-${Date.now()}`,
          docPath,
          page,
          kind: 'link',
          x: p.x,
          y: p.y,
          w: 0.2,
          h: 0.038,
          color: '#2563eb',
          text: url.trim(),
          author: authorName,
          createdAt: new Date().toISOString(),
        });
      }
      return;
    }

    if (activeTool.startsWith('form_')) {
      const kindMap: Record<string, FormFieldItem['kind']> = {
        form_text: 'text',
        form_check: 'checkbox',
        form_radio: 'radio',
        form_dropdown: 'dropdown',
        form_date: 'date',
      };
      const kind = kindMap[activeTool] || 'text';
      onAddFormField({
        id: `fld-${Date.now()}`,
        page,
        name: `${kind}_${pageFields.length + 1}`,
        kind,
        x: p.x,
        y: p.y,
        w: kind === 'checkbox' || kind === 'radio' ? 0.03 : 0.22,
        h: 0.036,
        value: '',
        options: kind === 'dropdown' ? ['Option A', 'Option B', 'Option C'] : undefined,
      });
      return;
    }

    if (activeTool === 'ink') {
      setInkPoints([p]);
      return;
    }

    setDragStart(p);
    setDragCurr(p);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (activeTool === 'ink' && inkPoints.length > 0) {
      const p = getNorm(e);
      setInkPoints((prev) => [...prev, p]);
      return;
    }
    if (dragStart) setDragCurr(getNorm(e));
  };

  const handleMouseUp = () => {
    if (activeTool === 'ink' && inkPoints.length > 2) {
      onAddAnnotation({
        id: `ink-${Date.now()}`,
        docPath,
        page,
        kind: 'ink',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        color: '#2563eb',
        points: inkPoints,
        author: authorName,
        createdAt: new Date().toISOString(),
      });
      setInkPoints([]);
      return;
    }

    if (dragStart && dragCurr) {
      const x = Math.min(dragStart.x, dragCurr.x);
      const y = Math.min(dragStart.y, dragCurr.y);
      const w = Math.abs(dragCurr.x - dragStart.x);
      const h = Math.abs(dragCurr.y - dragStart.y);
      if (w > 0.015 || h > 0.012) {
        if (activeTool === 'measure') {
          const dxPt = Math.abs(dragCurr.x - dragStart.x) * (dims.width / zoom);
          const dyPt = Math.abs(dragCurr.y - dragStart.y) * (dims.height / zoom);
          const distPt = Math.hypot(dxPt, dyPt);
          const factor = measureUnit === 'mm' ? 0.3528 : measureUnit === 'cm' ? 0.03528 : measureUnit === 'in' ? 1 / 72 : 1;
          const formatted = `${(distPt * factor).toFixed(2)} ${measureUnit}`;
          onAddAnnotation({
            id: `msr-${Date.now()}`,
            docPath,
            page,
            kind: 'measure',
            x: dragStart.x,
            y: dragStart.y,
            w: dragCurr.x - dragStart.x,
            h: dragCurr.y - dragStart.y,
            color: '#0d9488',
            text: formatted,
            author: authorName,
            createdAt: new Date().toISOString(),
          });
        } else {
          const kind =
            activeTool === 'redact'
              ? 'redact'
              : activeTool === 'underline'
              ? 'underline'
              : activeTool === 'strikethrough'
              ? 'strikethrough'
              : 'highlight';
          const color =
            kind === 'redact' ? '#000000' : kind === 'underline' ? '#2563eb' : kind === 'strikethrough' ? '#dc2626' : '#facc15';
          onAddAnnotation({
            id: `ann-${Date.now()}`,
            docPath,
            page,
            kind,
            x,
            y,
            w: Math.max(w, 0.02),
            h: Math.max(h, 0.015),
            color,
            author: authorName,
            createdAt: new Date().toISOString(),
          });
        }
      }
      setDragStart(null);
      setDragCurr(null);
    }
  };

  // Evaluate simple formula fields live (e.g. =Field1+Field2)
  const evalFormula = (formula?: string) => {
    if (!formula || !formula.startsWith('=')) return null;
    try {
      let expr = formula.slice(1);
      for (const f of formFields) {
        const val = Number(f.value || 0);
        expr = expr.replaceAll(f.name, String(Number.isFinite(val) ? val : 0));
      }
      if (!/^[0-9+\-*/().\s]+$/.test(expr)) return 'ERR';
      // eslint-disable-next-line no-new-func
      const out = Function(`"use strict"; return (${expr})`)();
      return Number.isFinite(out) ? Number(out).toFixed(2) : 'ERR';
    } catch {
      return 'ERR';
    }
  };

  const filterClass =
    filterMode === 'night'
      ? 'pdf-filter-night'
      : filterMode === 'clean'
      ? 'pdf-filter-clean'
      : filterMode === 'sharp'
      ? 'pdf-filter-sharp'
      : '';

  const cursorStyle =
    activeTool === 'hand' ? 'grab' : activeTool === 'select' ? 'default' : 'crosshair';

  return (
    <div
      className="relative mx-auto my-6 rounded-md overflow-hidden shadow-2xl border select-none"
      style={{
        width: dims.width,
        height: dims.height,
        borderColor: 'var(--border-strong)',
        background: '#fff',
      }}
    >
      <canvas ref={canvasRef} className={`block ${filterClass}`} />

      {/* CAD / Geospatial grid overlay if enabled */}
      {showLayerGrid && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(13,148,136,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(13,148,136,0.18) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />
      )}

      {/* Geospatial GeoJSON Overlay */}
      {overlayGeoFeatures && overlayGeoFeatures.length > 0 && (
        <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
          {overlayGeoFeatures.map((feat, idx) => {
            if (!feat.coords.length) return null;
            const lons = overlayGeoFeatures.flatMap((f) => f.coords.map((c) => c[0]));
            const lats = overlayGeoFeatures.flatMap((f) => f.coords.map((c) => c[1]));
            const minX = Math.min(...lons), maxX = Math.max(...lons) + 0.0001;
            const minY = Math.min(...lats), maxY = Math.max(...lats) + 0.0001;
            const pts = feat.coords
              .map(([x, y]) => `${((x - minX) / (maxX - minX)) * 84 + 8},${(1 - (y - minY) / (maxY - minY)) * 84 + 8}`)
              .join(' ');
            return feat.coords.length === 1 ? (
              <circle
                key={idx}
                cx={((feat.coords[0][0] - minX) / (maxX - minX)) * 84 + 8}
                cy={(1 - (feat.coords[0][1] - minY) / (maxY - minY)) * 84 + 8}
                r="1.4"
                fill="#0d9488"
              />
            ) : (
              <polyline key={idx} points={pts} fill="rgba(13,148,136,0.15)" stroke="#0d9488" strokeWidth="0.6" />
            );
          })}
        </svg>
      )}

      {/* Interactive annotation & form layer */}
      <div
        ref={overlayRef}
        className="absolute inset-0"
        style={{ cursor: cursorStyle }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
        {/* Render existing annotations */}
        {pageAnns.map((ann) => {
          if (ann.kind === 'ink' && ann.points) {
            const pts = ann.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');
            return (
              <svg key={ann.id} className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                <polyline points={pts} fill="none" stroke={ann.color} strokeWidth="0.45" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            );
          }
          if (ann.kind === 'measure') {
            const x1 = ann.x * 100, y1 = ann.y * 100;
            const x2 = (ann.x + ann.w) * 100, y2 = (ann.y + ann.h) * 100;
            return (
              <div key={ann.id} className="absolute inset-0 pointer-events-none">
                <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#0d9488" strokeWidth="0.4" strokeDasharray="1.2 0.8" />
                </svg>
                <div
                  className="absolute px-2 py-0.5 rounded-full text-[10px] font-bold text-white flex items-center gap-1 shadow"
                  style={{ left: `${(x1 + x2) / 2}%`, top: `${(y1 + y2) / 2}%`, background: '#0d9488', transform: 'translate(-50%, -50%)' }}
                >
                  <Ruler size={10} /> {ann.text}
                </div>
              </div>
            );
          }
          if (ann.kind === 'highlight') {
            return (
              <div
                key={ann.id}
                className="group absolute"
                style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%`, width: `${ann.w * 100}%`, height: `${ann.h * 100}%`, background: 'rgba(250, 204, 21, 0.36)', mixBlendMode: 'multiply' }}
              >
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteAnnotation(ann.id); }}
                  className="opacity-0 group-hover:opacity-100 absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center border-0 cursor-pointer"
                >
                  <Trash2 size={8} />
                </button>
              </div>
            );
          }
          if (ann.kind === 'underline' || ann.kind === 'strikethrough') {
            return (
              <div
                key={ann.id}
                className="group absolute"
                style={{
                  left: `${ann.x * 100}%`,
                  top: `${(ann.y + (ann.kind === 'underline' ? ann.h : ann.h * 0.5)) * 100}%`,
                  width: `${ann.w * 100}%`,
                  height: 2.5,
                  background: ann.color,
                }}
              />
            );
          }
          if (ann.kind === 'redact') {
            return (
              <div
                key={ann.id}
                className="group absolute flex items-center justify-center text-[9px] font-bold tracking-widest text-white/80"
                style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%`, width: `${ann.w * 100}%`, height: `${ann.h * 100}%`, background: '#000', border: '1px dashed #ef4444' }}
              >
                REDACTED
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteAnnotation(ann.id); }}
                  className="opacity-0 group-hover:opacity-100 absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center border-0 cursor-pointer"
                >
                  <Trash2 size={8} />
                </button>
              </div>
            );
          }
          if (ann.kind === 'note' || ann.kind === 'audio') {
            return (
              <div key={ann.id} className="absolute" style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%` }}>
                <button
                  onClick={(e) => { e.stopPropagation(); setActiveNote(activeNote === ann.id ? null : ann.id); }}
                  className="w-7 h-7 rounded-lg shadow-md flex items-center justify-center text-white border-0 cursor-pointer"
                  style={{ background: ann.kind === 'audio' ? '#0d9488' : '#f59e0b' }}
                >
                  {ann.kind === 'audio' ? <Volume2 size={14} /> : <MessageSquare size={14} />}
                </button>
                {activeNote === ann.id && (
                  <div className="absolute left-8 top-0 w-56 rounded-xl p-3 shadow-xl border z-20" style={{ background: '#fffbeb', borderColor: '#f59e0b', color: '#111625' }}>
                    <div className="flex items-center justify-between text-[10px] font-bold opacity-70 mb-1">
                      <span>{ann.author}</span>
                      <button onClick={() => onDeleteAnnotation(ann.id)} className="text-red-600 bg-transparent border-0 cursor-pointer text-[10px]">Delete</button>
                    </div>
                    <div className="text-[12px] leading-snug">{ann.text}</div>
                  </div>
                )}
              </div>
            );
          }
          if (ann.kind === 'callout' || ann.kind === 'text') {
            return (
              <div
                key={ann.id}
                className="group absolute px-2.5 py-1.5 rounded-lg text-[12px] font-medium"
                style={{
                  left: `${ann.x * 100}%`,
                  top: `${ann.y * 100}%`,
                  maxWidth: '40%',
                  background: ann.kind === 'callout' ? 'rgba(239,246,255,0.96)' : 'rgba(255,255,255,0.9)',
                  border: ann.kind === 'callout' ? '1.5px solid #2563eb' : '1px dashed rgba(17,22,37,0.35)',
                  color: '#111625',
                }}
              >
                {ann.text}
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteAnnotation(ann.id); }}
                  className="opacity-0 group-hover:opacity-100 ml-2 text-red-600 bg-transparent border-0 cursor-pointer text-[10px]"
                >
                  ×
                </button>
              </div>
            );
          }
          if (ann.kind === 'signature' && ann.text) {
            return (
              <div key={ann.id} className="group absolute" style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%`, width: `${ann.w * 100}%`, height: `${ann.h * 100}%` }}>
                <img src={ann.text} alt="Signature" className="w-full h-full object-contain pointer-events-none" />
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteAnnotation(ann.id); }}
                  className="opacity-0 group-hover:opacity-100 absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center border-0 cursor-pointer"
                >
                  <Trash2 size={8} />
                </button>
              </div>
            );
          }
          if (ann.kind === 'stamp') {
            return (
              <div
                key={ann.id}
                className="group absolute flex items-center justify-center px-3 py-1 rounded-lg font-extrabold tracking-wider text-[11px] uppercase -rotate-6 shadow-sm"
                style={{
                  left: `${ann.x * 100}%`,
                  top: `${ann.y * 100}%`,
                  border: `2.5px solid ${ann.color}`,
                  color: ann.color,
                  background: 'rgba(255,255,255,0.88)',
                }}
              >
                {ann.text}
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteAnnotation(ann.id); }}
                  className="opacity-0 group-hover:opacity-100 ml-2 text-red-600 bg-transparent border-0 cursor-pointer text-[10px]"
                >
                  ×
                </button>
              </div>
            );
          }
          if (ann.kind === 'link') {
            return (
              <a
                key={ann.id}
                href={ann.text}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="absolute inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600/15 border border-blue-500/50 text-blue-700 text-[11px] font-semibold"
                style={{ left: `${ann.x * 100}%`, top: `${ann.y * 100}%` }}
              >
                <LinkIcon size={10} /> {ann.text?.slice(0, 26)}
              </a>
            );
          }
          return null;
        })}

        {/* Render interactive Form Fields */}
        {pageFields.map((f) => {
          const calc = evalFormula(f.formula);
          return (
            <div
              key={f.id}
              onClick={(e) => e.stopPropagation()}
              className="absolute"
              style={{
                left: `${f.x * 100}%`,
                top: `${f.y * 100}%`,
                width: `${f.w * 100}%`,
                height: `${f.h * 100}%`,
              }}
            >
              {f.kind === 'checkbox' || f.kind === 'radio' ? (
                <input
                  type={f.kind}
                  checked={f.value === 'true'}
                  onChange={(e) => onUpdateFormField(f.id, e.target.checked ? 'true' : '')}
                  className="w-full h-full accent-blue-600 cursor-pointer"
                />
              ) : f.kind === 'dropdown' ? (
                <select
                  value={f.value}
                  onChange={(e) => onUpdateFormField(f.id, e.target.value)}
                  className="w-full h-full text-[11px] px-1 rounded border border-blue-500/60 bg-blue-50/90 text-slate-900"
                >
                  {(f.options || ['Option A', 'Option B']).map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              ) : (
                <input
                  type={f.kind === 'date' ? 'date' : 'text'}
                  value={calc ?? f.value}
                  readOnly={calc !== null}
                  placeholder={f.name}
                  onChange={(e) => onUpdateFormField(f.id, e.target.value)}
                  className="w-full h-full text-[11px] px-2 rounded border border-blue-500/60 bg-blue-50/85 text-slate-900 outline-none focus:bg-white focus:border-blue-600"
                />
              )}
            </div>
          );
        })}

        {/* Active drag preview */}
        {dragStart && dragCurr && (
          <div
            className="absolute pointer-events-none"
            style={{
              left: `${Math.min(dragStart.x, dragCurr.x) * 100}%`,
              top: `${Math.min(dragStart.y, dragCurr.y) * 100}%`,
              width: `${Math.abs(dragCurr.x - dragStart.x) * 100}%`,
              height: `${Math.abs(dragCurr.y - dragStart.y) * 100}%`,
              background: activeTool === 'redact' ? 'rgba(0,0,0,0.65)' : activeTool === 'measure' ? 'transparent' : 'rgba(37,99,235,0.2)',
              border: activeTool === 'redact' ? '1.5px dashed #ef4444' : '1.5px solid #2563eb',
            }}
          />
        )}

        {/* Active ink preview */}
        {inkPoints.length > 1 && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
            <polyline
              points={inkPoints.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
              fill="none"
              stroke="#2563eb"
              strokeWidth="0.45"
            />
          </svg>
        )}
      </div>
    </div>
  );
};
