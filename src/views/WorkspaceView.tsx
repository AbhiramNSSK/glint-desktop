import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Crop,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelLeftClose,
  X,
  RotateCcw,
} from 'lucide-react';
import { PdfCanvas, type CropRectNorm } from '../components/PdfCanvas';
import { extractPdfPagesText, getPageBaseSize, renderThumbnailDataUrl } from '../lib/pdfEngine';
import { api, pickSaveFile } from '../lib/api';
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
  onOpenPath: (path: string) => void;
  onApplyTrueRedactions: () => void;
  pdfFocusLock: boolean;
  onToggleFocusLock: () => void;
  narrowMode: boolean;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type LeftTab = 'thumbs' | 'bookmarks' | 'comments' | 'attachments' | 'layers' | 'ai';
type FitMode = 'width' | 'page' | 'custom';

const INSPECTOR_WIDTH_KEY = 'glint.inspectorWidth';
const INSPECTOR_OPEN_KEY = 'glint.inspectorOpen';
const DEFAULT_INSPECTOR_W = 248;
const MIN_INSPECTOR_W = 180;
const MAX_INSPECTOR_W = 460;
const DEFAULT_CROP_RECT: CropRectNorm = { x: 0.06, y: 0.06, w: 0.88, h: 0.88 };

function clampZoom(z: number): number {
  return Math.max(0.3, Math.min(5, Number(z.toFixed(3))));
}

function readStoredWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key));
    if (Number.isFinite(raw) && raw >= min && raw <= max) return raw;
  } catch {}
  return fallback;
}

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
  onOpenPath,
  onApplyTrueRedactions,
  pdfFocusLock,
  onToggleFocusLock,
  narrowMode,
  notify,
}) => {
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1.1);
  const [previewScale, setPreviewScale] = useState(1);
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [rotDelta, setRotDelta] = useState(0);
  const [filterMode, setFilterMode] = useState<ScanFilterMode>('original');
  const [activeTool, setActiveTool] = useState<ViewerTool>('select');
  const [leftTab, setLeftTab] = useState<LeftTab>('thumbs');
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [showGrid, setShowGrid] = useState(false);
  const [selectedSigId, setSelectedSigId] = useState<string | null>(signatures[0]?.id ?? null);
  const [selectedStampId, setSelectedStampId] = useState<string | null>(stamps[0]?.id ?? null);

  // Interactive crop state
  const [cropRect, setCropRect] = useState<CropRectNorm | null>(DEFAULT_CROP_RECT);
  const [cropOverwrite, setCropOverwrite] = useState(false);
  const [cropBusy, setCropBusy] = useState(false);

  // Resizable & collapsible inspector ribbon state
  const [inspectorWidth, setInspectorWidth] = useState(() =>
    readStoredWidth(INSPECTOR_WIDTH_KEY, DEFAULT_INSPECTOR_W, MIN_INSPECTOR_W, MAX_INSPECTOR_W),
  );
  const [inspectorOpenPref, setInspectorOpenPref] = useState(() => {
    try {
      const saved = localStorage.getItem(INSPECTOR_OPEN_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isResizing, setIsResizing] = useState(false);

  // Hand / Space / Middle-click panning state
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  // Quick inline AI chat
  const [aiInput, setAiInput] = useState('');
  const [aiMessages, setAiMessages] = useState<{ role: 'user' | 'ai'; text: string }[]>([]);
  const [aiBusy, setAiBusy] = useState(false);

  // Refs for gesture/resize math (avoid stale closures on high-freq trackpad wheel events)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pageDimsRef = useRef<{ widthPt: number; heightPt: number; cssWidth: number; cssHeight: number }>({
    widthPt: 595,
    heightPt: 842,
    cssWidth: 595,
    cssHeight: 842,
  });
  const lastDocPathRef = useRef<string | null>(null);
  const committedZoomRef = useRef(zoom);
  const fitModeRef = useRef<FitMode>(fitMode);
  const pageRef = useRef(page);
  const numPagesRef = useRef(pdfProxy?.numPages ?? 1);
  const pinchStateRef = useRef<{
    active: boolean;
    targetZoom: number;
    anchorClientX: number;
    anchorClientY: number;
    anchorDocX: number;
    anchorDocY: number;
    timer: number | null;
  }>({
    active: false,
    targetZoom: zoom,
    anchorClientX: 0,
    anchorClientY: 0,
    anchorDocX: 0,
    anchorDocY: 0,
    timer: null,
  });
  const swipeRef = useRef<{
    xAccum: number;
    yAccum: number;
    lastTime: number;
    lastTurnAt: number;
  }>({ xAccum: 0, yAccum: 0, lastTime: 0, lastTurnAt: 0 });
  const touchPtsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const touchPinchDistRef = useRef<number | null>(null);
  const panRef = useRef<{
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);

  useEffect(() => {
    committedZoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    fitModeRef.current = fitMode;
  }, [fitMode]);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  useEffect(() => {
    numPagesRef.current = pdfProxy?.numPages ?? 1;
  }, [pdfProxy]);

  // Locked PDF-primary mode engages automatically in narrow windows or when user enables Focus Lock
  const lockedToPdf = narrowMode || pdfFocusLock;
  const showInlineRibbon = !lockedToPdf && inspectorOpenPref;
  const showOverlayDrawer = lockedToPdf && drawerOpen;

  // Reset drawer when returning to wide mode
  useEffect(() => {
    if (!lockedToPdf) setDrawerOpen(false);
  }, [lockedToPdf]);

  // Persist inspector width/open preference
  useEffect(() => {
    try {
      localStorage.setItem(INSPECTOR_WIDTH_KEY, String(Math.round(inspectorWidth)));
    } catch {}
  }, [inspectorWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(INSPECTOR_OPEN_KEY, String(inspectorOpenPref));
    } catch {}
  }, [inspectorOpenPref]);

  // Keep page number stable when reloading the same doc (e.g. after cropping), reset only on new doc
  useEffect(() => {
    if (!pdfProxy || !activeDoc) {
      setThumbs([]);
      return;
    }
    const isSameDoc = lastDocPathRef.current === activeDoc.path;
    lastDocPathRef.current = activeDoc.path;
    if (isSameDoc) {
      setPage((prev) => Math.max(1, Math.min(pdfProxy.numPages, prev)));
    } else {
      setPage(1);
      setRotDelta(0);
      setFitMode('width');
      setCropRect(DEFAULT_CROP_RECT);
    }

    setThumbs([]);
    let cancelled = false;
    (async () => {
      const limit = Math.min(pdfProxy.numPages, 24);
      const urls: string[] = [];
      for (let i = 1; i <= limit; i++) {
        if (cancelled) return;
        try {
          urls.push(await renderThumbnailDataUrl(pdfProxy, i, 150));
        } catch {
          urls.push('');
        }
      }
      if (!cancelled) setThumbs(urls);
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfProxy, activeDoc?.path]);

  // Compute Fit Width / Fit Page zoom
  const computeFitZoom = useCallback(
    async (mode: FitMode) => {
      if (mode === 'custom' || !pdfProxy || !viewportRef.current) return;
      const vp = viewportRef.current;
      const padX = vp.clientWidth < 520 ? 20 : 44;
      const padY = vp.clientHeight < 520 ? 20 : 44;
      const availW = Math.max(180, vp.clientWidth - padX);
      const availH = Math.max(180, vp.clientHeight - padY);
      const base = await getPageBaseSize(pdfProxy, pageRef.current, rotDelta);
      pageDimsRef.current = {
        ...pageDimsRef.current,
        widthPt: base.width,
        heightPt: base.height,
      };
      const z =
        mode === 'width'
          ? availW / Math.max(base.width, 1)
          : Math.min(availW / Math.max(base.width, 1), availH / Math.max(base.height, 1));
      setPreviewScale(1);
      setZoom(clampZoom(z));
    },
    [pdfProxy, rotDelta],
  );

  // Recompute fit zoom when document, page, rotation, or fitMode changes
  useEffect(() => {
    if (fitMode !== 'custom') {
      computeFitZoom(fitMode).catch(() => {});
    }
  }, [pdfProxy, page, rotDelta, fitMode, computeFitZoom]);

  // Observe viewport size so resizing window/ribbons automatically adapts PDF fit with zero clipping
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (fitModeRef.current === 'custom') return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        computeFitZoom(fitModeRef.current).catch(() => {});
      });
    });
    ro.observe(vp);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [computeFitZoom, pdfProxy]);

  // Commit buffered pinch zoom and anchor scroll position so cursor point stays pinned
  const commitPinchZoom = useCallback(() => {
    const st = pinchStateRef.current;
    const vp = viewportRef.current;
    if (st.timer !== null) {
      window.clearTimeout(st.timer);
      st.timer = null;
    }
    const nextZoom = clampZoom(st.targetZoom);
    const prevZoom = committedZoomRef.current;
    st.active = false;
    setPreviewScale(1);
    if (Math.abs(nextZoom - prevZoom) < 0.002) return;

    setZoom(nextZoom);
    committedZoomRef.current = nextZoom;

    if (vp) {
      const vpRect = vp.getBoundingClientRect();
      const relX = st.anchorClientX - vpRect.left;
      const relY = st.anchorClientY - vpRect.top;
      requestAnimationFrame(() => {
        if (!viewportRef.current) return;
        const ratio = nextZoom / Math.max(prevZoom, 0.01);
        viewportRef.current.scrollLeft = Math.max(0, st.anchorDocX * ratio - relX);
        viewportRef.current.scrollTop = Math.max(0, st.anchorDocY * ratio - relY);
      });
    }
  }, []);

  // Apply one incremental pinch zoom step anchored at (clientX, clientY)
  const applyPinchStep = useCallback(
    (factor: number, clientX: number, clientY: number) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const st = pinchStateRef.current;
      if (fitModeRef.current !== 'custom') {
        fitModeRef.current = 'custom';
        setFitMode('custom');
      }
      if (!st.active) {
        const vpRect = vp.getBoundingClientRect();
        st.active = true;
        st.targetZoom = committedZoomRef.current;
        st.anchorClientX = clientX;
        st.anchorClientY = clientY;
        st.anchorDocX = vp.scrollLeft + (clientX - vpRect.left);
        st.anchorDocY = vp.scrollTop + (clientY - vpRect.top);
      }
      st.targetZoom = clampZoom(st.targetZoom * factor);
      setPreviewScale(st.targetZoom / Math.max(committedZoomRef.current, 0.01));
      if (st.timer !== null) window.clearTimeout(st.timer);
      st.timer = window.setTimeout(commitPinchZoom, 110);
    },
    [commitPinchZoom],
  );

  // Native non-passive wheel listener for ALL Windows Precision Trackpad gestures
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const onWheel = (e: WheelEvent) => {
      // Normalize delta to CSS pixels
      const unitScale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vp.clientHeight : 1;
      const dx = e.deltaX * unitScale;
      const dy = e.deltaY * unitScale;

      // 1) Pinch-to-zoom (Windows Precision Trackpad emits wheel + ctrlKey) or Ctrl+Scroll
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        const clampedDy = Math.max(-140, Math.min(140, dy));
        const factor = Math.exp(-clampedDy * 0.0065);
        applyPinchStep(factor, e.clientX, e.clientY);
        return;
      }

      // 2) Shift + Wheel => horizontal scroll
      if (e.shiftKey && Math.abs(dy) > 0 && Math.abs(dx) < 1) {
        e.preventDefault();
        vp.scrollLeft += dy;
        return;
      }

      const now = performance.now();
      const sw = swipeRef.current;
      if (now - sw.lastTime > 260) {
        sw.xAccum = 0;
        sw.yAccum = 0;
      }
      sw.lastTime = now;

      const maxScrollX = Math.max(0, vp.scrollWidth - vp.clientWidth);
      const maxScrollY = Math.max(0, vp.scrollHeight - vp.clientHeight);
      const atLeft = vp.scrollLeft <= 1;
      const atRight = vp.scrollLeft >= maxScrollX - 2;
      const atTop = vp.scrollTop <= 1;
      const atBottom = vp.scrollTop >= maxScrollY - 2;

      // 3) Two-finger horizontal swipe -> Previous / Next page (only when at edge / page fits horizontally)
      if (Math.abs(dx) > Math.abs(dy) * 1.35 && Math.abs(dx) > 4) {
        const shouldPageSwipe = maxScrollX <= 4 || (dx > 0 && atRight) || (dx < 0 && atLeft);
        if (shouldPageSwipe) {
          e.preventDefault();
          if (now - sw.lastTurnAt < 460) return;
          sw.xAccum += dx;
          if (sw.xAccum >= 85 && pageRef.current < numPagesRef.current) {
            sw.xAccum = 0;
            sw.lastTurnAt = now;
            setPage((p) => Math.min(numPagesRef.current, p + 1));
            vp.scrollTop = 0;
          } else if (sw.xAccum <= -85 && pageRef.current > 1) {
            sw.xAccum = 0;
            sw.lastTurnAt = now;
            setPage((p) => Math.max(1, p - 1));
            vp.scrollTop = 0;
          }
          return;
        }
      }

      // 4) Deliberate two-finger vertical overscroll at top/bottom edge -> turn page cleanly
      if (Math.abs(dy) > Math.abs(dx) * 1.3 && Math.abs(dy) > 3) {
        if (atBottom && dy > 0 && pageRef.current < numPagesRef.current) {
          if (now - sw.lastTurnAt < 540) return;
          sw.yAccum += dy;
          if (sw.yAccum >= 110) {
            sw.yAccum = 0;
            sw.lastTurnAt = now;
            setPage((p) => Math.min(numPagesRef.current, p + 1));
            requestAnimationFrame(() => {
              if (viewportRef.current) viewportRef.current.scrollTop = 0;
            });
          }
          return;
        }
        if (atTop && dy < 0 && pageRef.current > 1) {
          if (now - sw.lastTurnAt < 540) return;
          sw.yAccum += dy;
          if (sw.yAccum <= -110) {
            sw.yAccum = 0;
            sw.lastTurnAt = now;
            setPage((p) => Math.max(1, p - 1));
            requestAnimationFrame(() => {
              if (viewportRef.current) {
                viewportRef.current.scrollTop = Math.max(0, viewportRef.current.scrollHeight - viewportRef.current.clientHeight);
              }
            });
          }
          return;
        }
      }
      // Otherwise let native smooth two-finger scroll pan vp.scrollLeft / vp.scrollTop!
    };

    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      vp.removeEventListener('wheel', onWheel);
      if (pinchStateRef.current.timer !== null) {
        window.clearTimeout(pinchStateRef.current.timer);
      }
    };
  }, [applyPinchStep, pdfProxy]);

  // Touchscreen two-finger pinch fallback via Pointer Events
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPtsRef.current.size === 2) {
        const [a, b] = Array.from(touchPtsRef.current.values());
        touchPinchDistRef.current = Math.hypot(b.x - a.x, b.y - a.y);
      }
      return;
    }

    // Middle mouse button, Space + left-click, or Hand tool drags the viewport smoothly
    const vp = viewportRef.current;
    if (!vp) return;
    const isMiddle = e.button === 1;
    const isHandDrag = e.button === 0 && (activeTool === 'hand' || spaceHeld);
    if (isMiddle || isHandDrag) {
      e.preventDefault();
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startScrollLeft: vp.scrollLeft,
        startScrollTop: vp.scrollTop,
      };
      setIsPanning(true);
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' && touchPtsRef.current.has(e.pointerId)) {
      touchPtsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPtsRef.current.size === 2) {
        const [a, b] = Array.from(touchPtsRef.current.values());
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (touchPinchDistRef.current && dist > 8) {
          const factor = dist / touchPinchDistRef.current;
          applyPinchStep(factor, (a.x + b.x) / 2, (a.y + b.y) / 2);
        }
        touchPinchDistRef.current = dist;
      }
      return;
    }

    const pan = panRef.current;
    const vp = viewportRef.current;
    if (pan && vp) {
      vp.scrollLeft = pan.startScrollLeft - (e.clientX - pan.startX);
      vp.scrollTop = pan.startScrollTop - (e.clientY - pan.startY);
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      touchPtsRef.current.delete(e.pointerId);
      if (touchPtsRef.current.size < 2) {
        touchPinchDistRef.current = null;
        if (pinchStateRef.current.active) commitPinchZoom();
      }
    }
    if (panRef.current) {
      panRef.current = null;
      setIsPanning(false);
    }
  };

  // Keyboard shortcuts (zoom, fit, page turn, Space-pan, focus lock, cancel crop)
  useEffect(() => {
    const isInput = (el: EventTarget | null) =>
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLElement && el.isContentEditable);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isInput(e.target)) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpaceHeld(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setFitMode('custom');
        setZoom((z) => clampZoom(z * 1.15));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        setFitMode('custom');
        setZoom((z) => clampZoom(z / 1.15));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        setFitMode('page');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '1') {
        e.preventDefault();
        setFitMode('custom');
        setZoom(1);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '2') {
        e.preventDefault();
        setFitMode('width');
        return;
      }
      if (e.key === 'Escape' && activeTool === 'crop') {
        setActiveTool('select');
        return;
      }
      if (e.key === 'PageDown' || e.key === 'ArrowRight') {
        if (pdfProxy && pageRef.current < pdfProxy.numPages) {
          e.preventDefault();
          setPage((p) => Math.min(pdfProxy.numPages, p + 1));
        }
      } else if (e.key === 'PageUp' || e.key === 'ArrowLeft') {
        if (pageRef.current > 1) {
          e.preventDefault();
          setPage((p) => Math.max(1, p - 1));
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpaceHeld(false);
        setIsPanning(false);
        panRef.current = null;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [activeTool, pdfProxy]);

  // Resizer drag logic for inner side tools ribbon
  const startInspectorResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = inspectorWidth;
    setIsResizing(true);
    document.body.classList.add('glint-is-resizing');

    const onMove = (ev: PointerEvent) => {
      const next = startW + (ev.clientX - startX);
      if (next < 108) {
        setInspectorOpenPref(false);
        return;
      }
      setInspectorOpenPref(true);
      setInspectorWidth(Math.max(MIN_INSPECTOR_W, Math.min(MAX_INSPECTOR_W, next)));
    };

    const onUp = () => {
      setIsResizing(false);
      document.body.classList.remove('glint-is-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleToggleRibbon = () => {
    if (lockedToPdf) {
      setDrawerOpen((v) => !v);
    } else {
      setInspectorOpenPref((v) => !v);
    }
  };

  const handleApplyCrop = async (scope: 'current' | 'all') => {
    if (!activeDoc || !cropRect) return;
    const out = cropOverwrite
      ? activeDoc.path
      : await pickSaveFile(`cropped_${activeDoc.name}`);
    if (!out) return;
    setCropBusy(true);
    try {
      await api.cropPagesNorm(
        activeDoc.path,
        out,
        cropRect.x,
        cropRect.y,
        cropRect.w,
        cropRect.h,
        rotDelta,
        scope === 'current' ? [page] : null,
      );
      notify(
        'PDF Cropped',
        scope === 'current' ? `Cropped page ${page}.` : `Cropped all ${activeDoc.pageCount} pages.`,
        'success',
      );
      setActiveTool('select');
      setCropRect(DEFAULT_CROP_RECT);
      onOpenPath(out);
    } catch (e: any) {
      notify('Crop failed', String(e), 'error');
    } finally {
      setCropBusy(false);
    }
  };

  const handleResetCrop = async () => {
    if (!activeDoc) return;
    const out = cropOverwrite
      ? activeDoc.path
      : await pickSaveFile(`uncropped_${activeDoc.name}`);
    if (!out) return;
    setCropBusy(true);
    try {
      await api.resetCrop(activeDoc.path, out, null);
      notify('Crop Reset', 'Restored full MediaBox on all pages.', 'success');
      setActiveTool('select');
      setCropRect(DEFAULT_CROP_RECT);
      onOpenPath(out);
    } catch (e: any) {
      notify('Reset failed', String(e), 'error');
    } finally {
      setCropBusy(false);
    }
  };

  if (!activeDoc || !pdfProxy) {
    return (
      <div className="h-full flex items-center justify-center p-8">
        <div className="surface-card p-10 text-center max-w-md">
          <img src="/glint-logo.png" alt="" className="w-16 h-16 rounded-2xl mx-auto mb-4 border" style={{ borderColor: 'var(--border)' }} />
          <h2 className="text-xl font-bold m-0">No Document Open</h2>
          <p className="text-[13px] mt-2 mb-5" style={{ color: 'var(--text-muted)' }}>
            Open a PDF from your PC to read, annotate, crop, measure, sign, redact, or chat with Glint's AI assistant.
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
    { id: 'hand', label: 'Pan (or Space + Drag)', icon: Hand },
    { id: 'crop', label: 'Crop Page', icon: Crop },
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

  const ribbonIsVisible = showInlineRibbon || showOverlayDrawer;
  const displayZoomPct = Math.round(zoom * previewScale * 100);

  const renderInspectorContent = () => (
    <>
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
        <button
          onClick={() => (lockedToPdf ? setDrawerOpen(false) : setInspectorOpenPref(false))}
          title="Hide tools ribbon"
          className="p-1.5 rounded-lg flex items-center justify-center border-0 cursor-pointer transition hover:bg-black/5 dark:hover:bg-white/10"
          style={{ color: 'var(--text-subtle)' }}
        >
          {lockedToPdf ? <X size={14} /> : <PanelLeftClose size={14} />}
        </button>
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
                  onClick={() => {
                    setPage(pnum);
                    if (lockedToPdf) setDrawerOpen(false);
                  }}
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
                  onClick={() => {
                    setPage(bm.page);
                    if (lockedToPdf) setDrawerOpen(false);
                  }}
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
    </>
  );

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Contextual Studio Toolbar */}
      <div
        className="px-2.5 sm:px-4 py-1.5 border-b flex items-center justify-between gap-2 overflow-x-auto shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        {/* Left: Ribbon toggle + tool buttons */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={handleToggleRibbon}
            title={ribbonIsVisible ? 'Hide pages/tools ribbon' : 'Show pages/tools ribbon'}
            className="w-8 h-8 rounded-lg flex items-center justify-center border cursor-pointer transition shrink-0"
            style={{
              background: ribbonIsVisible ? 'var(--blue-soft)' : 'transparent',
              color: ribbonIsVisible ? 'var(--accent-primary)' : 'var(--text-muted)',
              borderColor: ribbonIsVisible ? 'rgba(37,99,235,0.28)' : 'var(--border)',
            }}
          >
            {ribbonIsVisible && !lockedToPdf ? <PanelLeftClose size={14.5} /> : <PanelLeft size={14.5} />}
          </button>

          <div className="w-px h-5 mx-0.5 shrink-0" style={{ background: 'var(--border)' }} />

          {tools.map((t) => {
            const Icon = t.icon;
            const active = activeTool === t.id;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setActiveTool(t.id);
                  if (t.id === 'crop' && !cropRect) setCropRect(DEFAULT_CROP_RECT);
                }}
                title={t.label}
                className="w-8 h-8 rounded-lg flex items-center justify-center border cursor-pointer transition shrink-0"
                style={{
                  background: active
                    ? t.id === 'redact'
                      ? '#dc2626'
                      : t.id === 'crop'
                      ? '#2563eb'
                      : 'var(--pill-active-bg)'
                    : 'transparent',
                  color: active ? '#fff' : t.id === 'redact' ? '#dc2626' : t.id === 'crop' ? 'var(--accent-primary)' : 'var(--text-muted)',
                  borderColor: 'transparent',
                }}
              >
                <Icon size={14.5} />
              </button>
            );
          })}
        </div>

        {/* Apply redactions shortcut when boxes exist */}
        {redactCount > 0 && (
          <button onClick={onApplyTrueRedactions} className="btn-pill btn-pill-danger text-[11.5px] py-1 px-3 min-h-[30px] shrink-0">
            <ShieldAlert size={13} /> Apply {redactCount} Redaction{redactCount > 1 ? 's' : ''}
          </button>
        )}

        {/* Right view controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Scan/Reader lighting filters (hide on ultra-narrow to keep PDF controls accessible) */}
          <div className="hidden lg:flex items-center rounded-full p-0.5 border" style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)' }}>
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
          <div className="flex items-center gap-0.5 text-[12px] font-semibold">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Previous Page">
              <ChevronLeft size={15} />
            </button>
            <span className="min-w-[46px] text-center tabular-nums">{page}/{pdfProxy.numPages}</span>
            <button onClick={() => setPage((p) => Math.min(pdfProxy.numPages, p + 1))} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Next Page">
              <ChevronRight size={15} />
            </button>
          </div>

          {/* Fit modes */}
          <div className="hidden sm:flex items-center rounded-full p-0.5 border" style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)' }}>
            <button
              onClick={() => setFitMode('width')}
              title="Fit Width (Ctrl+2)"
              className="px-2 py-0.5 rounded-full text-[10.5px] font-bold border-0 cursor-pointer transition"
              style={{
                background: fitMode === 'width' ? 'var(--pill-active-bg)' : 'transparent',
                color: fitMode === 'width' ? 'var(--pill-active-text)' : 'var(--text-muted)',
              }}
            >
              Fit W
            </button>
            <button
              onClick={() => setFitMode('page')}
              title="Fit Page (Ctrl+0)"
              className="px-2 py-0.5 rounded-full text-[10.5px] font-bold border-0 cursor-pointer transition"
              style={{
                background: fitMode === 'page' ? 'var(--pill-active-bg)' : 'transparent',
                color: fitMode === 'page' ? 'var(--pill-active-text)' : 'var(--text-muted)',
              }}
            >
              Fit P
            </button>
          </div>

          {/* Zoom */}
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => {
                setFitMode('custom');
                setZoom((z) => clampZoom(z / 1.15));
              }}
              className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer"
              style={{ color: 'var(--text)' }}
              title="Zoom out (Ctrl+-)"
            >
              <ZoomOut size={14} />
            </button>
            <span className="text-[11.5px] font-semibold w-10 text-center tabular-nums">{displayZoomPct}%</span>
            <button
              onClick={() => {
                setFitMode('custom');
                setZoom((z) => clampZoom(z * 1.15));
              }}
              className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer"
              style={{ color: 'var(--text)' }}
              title="Zoom in (Ctrl++)"
            >
              <ZoomIn size={14} />
            </button>
            <button onClick={() => setRotDelta((r) => (r + 90) % 360)} className="p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Rotate view">
              <RotateCw size={14} />
            </button>
            <button onClick={handleReadAloud} className="hidden md:inline-flex p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Read Aloud (TTS)">
              <Volume2 size={14} />
            </button>
            <button onClick={() => window.print()} className="hidden md:inline-flex p-1.5 rounded-lg hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text)' }} title="Print">
              <Printer size={14} />
            </button>
            <button
              onClick={onToggleFocusLock}
              title={pdfFocusLock ? 'Exit PDF Focus Lock (Ctrl+\\)' : 'Lock PDF-Primary Focus Mode (Ctrl+\\)'}
              className="w-8 h-8 rounded-lg flex items-center justify-center border cursor-pointer transition shrink-0 ml-0.5"
              style={{
                background: pdfFocusLock ? 'var(--accent-primary)' : 'transparent',
                color: pdfFocusLock ? '#fff' : 'var(--text-muted)',
                borderColor: pdfFocusLock ? 'transparent' : 'var(--border)',
              }}
            >
              {pdfFocusLock ? <Minimize2 size={13.5} /> : <Maximize2 size={13.5} />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="relative flex-1 flex min-h-0 overflow-hidden">
        {/* Inline Resizable Left Inspector Ribbon (wide screens when not locked) */}
        {showInlineRibbon && (
          <>
            <aside
              className="shrink-0 border-r flex flex-col min-h-0"
              style={{
                width: inspectorWidth,
                background: 'var(--sidebar-bg)',
                borderColor: 'var(--border)',
              }}
            >
              {renderInspectorContent()}
            </aside>
            <div
              className="glint-resizer"
              data-dragging={isResizing ? 'true' : undefined}
              title="Drag to resize · Double-click to reset · Drag far left to hide"
              onPointerDown={startInspectorResize}
              onDoubleClick={() => setInspectorWidth(DEFAULT_INSPECTOR_W)}
            />
          </>
        )}

        {/* Overlay Drawer Ribbon (narrow / multitasking PDF-primary lock) */}
        {showOverlayDrawer && (
          <>
            <div
              className="absolute inset-0 z-30 bg-black/25 backdrop-blur-[1px]"
              onClick={() => setDrawerOpen(false)}
            />
            <aside
              className="absolute left-0 top-0 bottom-0 z-40 border-r flex flex-col min-h-0 shadow-2xl"
              style={{
                width: Math.min(inspectorWidth, 300),
                maxWidth: '82vw',
                background: 'var(--surface-solid)',
                borderColor: 'var(--border-strong)',
              }}
            >
              {renderInspectorContent()}
            </aside>
          </>
        )}

        {/* Scrollable PDF Canvas Stage (supports Windows Precision Trackpad pinch, scroll, swipe, and drag-pan) */}
        <div
          ref={viewportRef}
          className="relative flex-1 overflow-auto glint-pdf-viewport"
          style={{
            background: 'var(--canvas-bg)',
            cursor: isPanning ? 'grabbing' : activeTool === 'hand' || spaceHeld ? 'grab' : undefined,
          }}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={handleViewportPointerUp}
        >
          <div className="min-w-full min-h-full w-fit flex items-start justify-center p-4 sm:p-6">
            <PdfCanvas
              pdf={pdfProxy}
              docPath={activeDoc.path}
              page={page}
              zoom={zoom}
              previewScale={previewScale}
              rotationDelta={rotDelta}
              filterMode={filterMode}
              activeTool={activeTool}
              panActive={isPanning || spaceHeld}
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
              cropRect={cropRect}
              onCropRectChange={setCropRect}
              onPageDims={(d) => {
                pageDimsRef.current = d;
              }}
            />
          </div>
        </div>

        {/* Floating Interactive Crop Action Bar */}
        {activeTool === 'crop' && (
          <div
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-full border shadow-2xl max-w-[95%]"
            style={{
              background: 'var(--surface-solid)',
              borderColor: 'var(--border-strong)',
              backdropFilter: 'blur(18px)',
            }}
          >
            <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer pr-1" style={{ color: 'var(--text-muted)' }}>
              <input
                type="checkbox"
                checked={cropOverwrite}
                onChange={(e) => setCropOverwrite(e.target.checked)}
                className="accent-blue-600"
              />
              Overwrite file
            </label>
            <button
              disabled={cropBusy}
              onClick={() => handleApplyCrop('current')}
              className="btn-pill btn-pill-primary min-h-[30px] py-1 px-3 text-[11.5px]"
            >
              <Crop size={12.5} /> This Page
            </button>
            <button
              disabled={cropBusy}
              onClick={() => handleApplyCrop('all')}
              className="btn-pill btn-pill-blue min-h-[30px] py-1 px-3 text-[11.5px]"
            >
              All Pages
            </button>
            <button
              disabled={cropBusy}
              onClick={handleResetCrop}
              className="btn-pill min-h-[30px] py-1 px-3 text-[11.5px]"
              title="Restore full uncropped MediaBox"
            >
              <RotateCcw size={12} /> Reset
            </button>
            <button
              disabled={cropBusy}
              onClick={() => setActiveTool('select')}
              className="btn-pill min-h-[30px] py-1 px-2.5 text-[11.5px]"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
