import * as pdfjsLib from 'pdfjs-dist';
// Bundle pdf.js worker offline via Vite asset URL
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { base64ToUint8Array } from './api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPdfHandle {
  pdf: pdfjsLib.PDFDocumentProxy;
  numPages: number;
}

const cache = new Map<string, pdfjsLib.PDFDocumentProxy>();
const activeRenders = new WeakMap<HTMLCanvasElement, pdfjsLib.RenderTask>();

export async function loadPdfFromBase64(docId: string, base64: string): Promise<pdfjsLib.PDFDocumentProxy> {
  const prev = cache.get(docId);
  if (prev) {
    prev.destroy().catch(() => {});
    cache.delete(docId);
  }
  const data = base64ToUint8Array(base64);
  const loadingTask = pdfjsLib.getDocument({ data, useSystemFonts: true });
  const pdf = await loadingTask.promise;
  cache.set(docId, pdf);
  return pdf;
}

export function evictPdfCache(docId: string) {
  const existing = cache.get(docId);
  if (existing) {
    existing.destroy().catch(() => {});
    cache.delete(docId);
  }
}

export async function getPageBaseSize(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  rotationDelta = 0,
): Promise<{ width: number; height: number }> {
  const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
  const page = await pdf.getPage(safePage);
  const vp = page.getViewport({
    scale: 1,
    rotation: (((page.rotate || 0) + rotationDelta) % 360 + 360) % 360,
  });
  return { width: vp.width, height: vp.height };
}

export async function renderPageToCanvas(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale = 1.4,
  rotationDelta = 0,
): Promise<{ width: number; height: number; cancelled?: boolean }> {
  const prior = activeRenders.get(canvas);
  if (prior) {
    try {
      prior.cancel();
    } catch {}
    activeRenders.delete(canvas);
  }

  const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
  const page = await pdf.getPage(safePage);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({
    scale: scale * dpr,
    rotation: (((page.rotate || 0) + rotationDelta) % 360 + 360) % 360,
  });
  const cssW = Math.max(1, Math.floor(viewport.width / dpr));
  const cssH = Math.max(1, Math.floor(viewport.height / dpr));
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return { width: cssW, height: cssH };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({ canvasContext: ctx, viewport });
  activeRenders.set(canvas, renderTask);
  try {
    await renderTask.promise;
    if (activeRenders.get(canvas) === renderTask) activeRenders.delete(canvas);
    return { width: cssW, height: cssH };
  } catch (err: any) {
    if (activeRenders.get(canvas) === renderTask) activeRenders.delete(canvas);
    if (err?.name === 'RenderingCancelledException') {
      return { width: cssW, height: cssH, cancelled: true };
    }
    throw err;
  }
}

export async function renderThumbnailDataUrl(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  targetWidth = 180,
): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = targetWidth / Math.max(vp1.width, 1);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return canvas.toDataURL('image/jpeg', 0.72);
}

export async function extractPdfPagesText(pdf: pdfjsLib.PDFDocumentProxy): Promise<{ page: number; text: string }[]> {
  const results: { page: number; text: string }[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    const lines = tc.items
      .map((item: any) => (typeof item.str === 'string' ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    results.push({ page: i, text: lines });
  }
  return results;
}

export interface DiffSegment {
  kind: 'equal' | 'added' | 'removed';
  text: string;
}

/** Word-level LCS/diff comparison between two text strings */
export function diffTextWords(oldText: string, newText: string): DiffSegment[] {
  const a = oldText.split(/\s+/).filter(Boolean);
  const b = newText.split(/\s+/).filter(Boolean);
  const segments: DiffSegment[] = [];
  let i = 0;
  let j = 0;

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      segments.push({ kind: 'equal', text: a[i] });
      i++;
      j++;
    } else {
      // Lookahead up to 8 tokens
      let foundB = -1;
      let foundA = -1;
      for (let k = 1; k <= 8; k++) {
        if (foundB === -1 && j + k < b.length && a[i] === b[j + k]) foundB = k;
        if (foundA === -1 && i + k < a.length && a[i + k] === b[j]) foundA = k;
      }
      if (foundB !== -1 && (foundA === -1 || foundB <= foundA)) {
        for (let k = 0; k < foundB; k++) segments.push({ kind: 'added', text: b[j + k] });
        j += foundB;
      } else if (foundA !== -1) {
        for (let k = 0; k < foundA; k++) segments.push({ kind: 'removed', text: a[i + k] });
        i += foundA;
      } else {
        segments.push({ kind: 'removed', text: a[i] });
        segments.push({ kind: 'added', text: b[j] });
        i++;
        j++;
      }
    }
  }
  while (i < a.length) segments.push({ kind: 'removed', text: a[i++] });
  while (j < b.length) segments.push({ kind: 'added', text: b[j++] });
  return segments;
}

/** Pixel-level visual diff between two rendered canvases */
export function computeVisualDiffDataUrl(canvasA: HTMLCanvasElement, canvasB: HTMLCanvasElement): {
  dataUrl: string;
  changedPercent: number;
} {
  const w = Math.max(canvasA.width, canvasB.width);
  const h = Math.max(canvasA.height, canvasB.height);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  const ctxA = canvasA.getContext('2d')!;
  const ctxB = canvasB.getContext('2d')!;
  const imgA = ctxA.getImageData(0, 0, canvasA.width, canvasA.height);
  const imgB = ctxB.getImageData(0, 0, canvasB.width, canvasB.height);
  const diff = ctx.createImageData(w, h);
  let changed = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inA = x < imgA.width && y < imgA.height;
      const inB = x < imgB.width && y < imgB.height;
      const iA = inA ? (y * imgA.width + x) * 4 : -1;
      const iB = inB ? (y * imgB.width + x) * 4 : -1;
      const rA = inA ? imgA.data[iA] : 255;
      const gA = inA ? imgA.data[iA + 1] : 255;
      const bA = inA ? imgA.data[iA + 2] : 255;
      const rB = inB ? imgB.data[iB] : 255;
      const gB = inB ? imgB.data[iB + 1] : 255;
      const bB = inB ? imgB.data[iB + 2] : 255;
      const d = Math.abs(rA - rB) + Math.abs(gA - gB) + Math.abs(bA - bB);
      if (d > 42) {
        changed++;
        diff.data[idx] = 220;
        diff.data[idx + 1] = 38;
        diff.data[idx + 2] = 38;
        diff.data[idx + 3] = 220;
      } else {
        const gray = Math.round((rB + gB + bB) / 3);
        const faded = Math.round(gray * 0.35 + 255 * 0.65);
        diff.data[idx] = faded;
        diff.data[idx + 1] = faded;
        diff.data[idx + 2] = faded;
        diff.data[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(diff, 0, 0);
  return {
    dataUrl: out.toDataURL('image/png'),
    changedPercent: Number(((changed / Math.max(w * h, 1)) * 100).toFixed(2)),
  };
}

/** Auto-detect potential form labels & underscore/box fields from PDF text items */
export async function autoDetectFormFields(pdf: pdfjsLib.PDFDocumentProxy, pageNum: number) {
  const page = await pdf.getPage(pageNum);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const detected: {
    id: string;
    page: number;
    name: string;
    kind: 'text' | 'checkbox' | 'date';
    x: number;
    y: number;
    w: number;
    h: number;
    value: string;
    required: boolean;
  }[] = [];

  tc.items.forEach((item: any, idx: number) => {
    const str = String(item.str || '').trim();
    if (!str) return;
    const isFieldCue =
      /_{3,}/.test(str) ||
      /(name|email|date|signature|phone|address|company|title|amount|total)\s*[:_]/i.test(str) ||
      /\[\s?\]|☐/.test(str);
    if (!isFieldCue) return;
    const tx = item.transform[4];
    const ty = item.transform[5];
    const normX = Math.max(0.05, Math.min(0.68, (tx + (item.width || 60) + 6) / vp.width));
    const normY = Math.max(0.05, Math.min(0.92, 1 - (ty + 12) / vp.height));
    const kind = /date/i.test(str) ? 'date' : /\[\s?\]|☐/.test(str) ? 'checkbox' : 'text';
    detected.push({
      id: `auto-${pageNum}-${idx}`,
      page: pageNum,
      name: str.replace(/[:_\[\]☐]+/g, '').trim().slice(0, 28) || `field_${idx}`,
      kind,
      x: kind === 'checkbox' ? Math.max(0.04, tx / vp.width) : normX,
      y: normY,
      w: kind === 'checkbox' ? 0.032 : 0.24,
      h: 0.032,
      value: '',
      required: /name|email|signature/i.test(str),
    });
  });

  if (detected.length === 0) {
    detected.push(
      { id: `auto-def-1`, page: pageNum, name: 'Full Name', kind: 'text', x: 0.25, y: 0.28, w: 0.42, h: 0.036, value: '', required: true },
      { id: `auto-def-2`, page: pageNum, name: 'Email Address', kind: 'text', x: 0.25, y: 0.35, w: 0.42, h: 0.036, value: '', required: true },
      { id: `auto-def-3`, page: pageNum, name: 'Date Signed', kind: 'date', x: 0.25, y: 0.42, w: 0.24, h: 0.036, value: '', required: false },
      { id: `auto-def-4`, page: pageNum, name: 'Agree to Terms', kind: 'checkbox', x: 0.25, y: 0.49, w: 0.03, h: 0.032, value: '', required: true },
    );
  }
  return detected;
}
