import React, { useCallback, useEffect, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { GoogleSyncModal } from './components/GoogleSyncModal';
import { CommandPalette } from './components/CommandPalette';
import { ToastHost } from './components/ToastHost';
import { HomeView } from './views/HomeView';
import { WorkspaceView } from './views/WorkspaceView';
import { CreateConvertView } from './views/CreateConvertView';
import { EditDesignView } from './views/EditDesignView';
import { OrganizeView } from './views/OrganizeView';
import { FormsSignView } from './views/FormsSignView';
import { ReviewAiView } from './views/ReviewAiView';
import { ProtectAutoView } from './views/ProtectAutoView';
import { SettingsView } from './views/SettingsView';
import { api, createDefaultStore, isTauri, loadStore, pickFiles, pickSaveFile, saveStore } from './lib/api';
import { evictPdfCache, loadPdfFromBase64 } from './lib/pdfEngine';
import { parsePromptEditCommand } from './lib/aiLocal';
import type {
  AnnotationItem,
  AppSettings,
  DigitalCertificate,
  FormFieldItem,
  GlintStore,
  NavRoute,
  OpenDocument,
  PdfMetadata,
  ToastItem,
} from './types';

export default function App() {
  const [store, setStore] = useState<GlintStore>(createDefaultStore());
  const [storeLoaded, setStoreLoaded] = useState(false);
  const [route, setRoute] = useState<NavRoute>('home');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('glint.sidebarWidth'));
      if (Number.isFinite(saved) && saved >= 176 && saved <= 360) return saved;
    } catch {}
    return 232;
  });
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(false);
  const [pdfFocusLock, setPdfFocusLock] = useState(false);
  const [winWidth, setWinWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1380));
  const [docs, setDocs] = useState<OpenDocument[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [pdfProxy, setPdfProxy] = useState<PDFDocumentProxy | null>(null);
  const [meta, setMeta] = useState<PdfMetadata | null>(null);
  const [certs, setCerts] = useState<DigitalCertificate[]>([]);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback(
    (title: string, description?: string, kind: ToastItem['kind'] = 'info') => {
      const id = `t-${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev.slice(-4), { id, title, description, kind }]);
      setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 4500);
    },
    [],
  );

  // Load persisted store & Google status on startup
  useEffect(() => {
    (async () => {
      const loaded = await loadStore();
      setStore(loaded);
      document.documentElement.setAttribute('data-theme', loaded.settings.theme);
      setStoreLoaded(true);
      if (isTauri()) {
        api.listDigitalIds().then(setCerts).catch(() => {});
        api.getStartupPdf().then((p) => {
          if (p) openPdfPath(p);
        }).catch(() => {});
        api
          .fbStatus()
          .then((g) => {
            if (g.connected) {
              setStore((prev) => ({
                ...prev,
                google: {
                  ...prev.google,
                  connected: true,
                  email: g.email,
                  name: g.name,
                  picture: g.picture,
                  mode: 'google_oauth',
                },
              }));
            }
          })
          .catch(() => {});
      }
    })();
  }, []);

  // Save store whenever modified
  useEffect(() => {
    if (!storeLoaded) return;
    document.documentElement.setAttribute('data-theme', store.settings.theme);
    const timer = setTimeout(() => {
      saveStore(store).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [store, storeLoaded]);

  const activeDoc = docs.find((d) => d.id === activeDocId) || null;

  // Load pdf.js document when activeDoc changes
  useEffect(() => {
    if (!activeDoc) {
      setPdfProxy(null);
      setMeta(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const proxy = await loadPdfFromBase64(activeDoc.id, activeDoc.bytesBase64);
        if (!cancelled) setPdfProxy(proxy);
        if (isTauri() && activeDoc.path) {
          const m = await api.inspectPdf(activeDoc.path).catch(() => null);
          if (!cancelled && m) setMeta(m);
        }
      } catch (e: any) {
        notify('PDF Render Error', String(e), 'error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeDoc?.id, activeDoc?.bytesBase64]);

  const openPdfPath = useCallback(
    async (path: string) => {
      if (!isTauri()) return;
      setBusy(true);
      try {
        const b64 = await api.readPdfBase64(path);
        const m = await api.inspectPdf(path).catch(() => null);
        const name = path.split(/[\\/]/).pop() || 'document.pdf';
        const existing = docs.find((d) => d.path === path);
        const doc: OpenDocument = existing
          ? { ...existing, bytesBase64: b64, pageCount: m?.pageCount || existing.pageCount, sizeBytes: m?.fileSize || existing.sizeBytes }
          : {
              id: `doc-${Date.now()}`,
              name,
              path,
              bytesBase64: b64,
              pageCount: m?.pageCount || 1,
              sizeBytes: m?.fileSize || Math.round((b64.length * 3) / 4),
              modified: false,
              openedAt: Date.now(),
              encrypted: m?.isEncrypted,
              pdfVersion: m?.pdfVersion,
            };
        setDocs((prev) => (existing ? prev.map((x) => (x.path === path ? doc : x)) : [...prev, doc]));
        setActiveDocId(doc.id);
        setRoute('workspace');
        setStore((prev) => ({
          ...prev,
          recents: [
            { name, path, sizeBytes: doc.sizeBytes, pageCount: doc.pageCount, lastOpened: new Date().toISOString() },
            ...prev.recents.filter((r) => r.path !== path),
          ].slice(0, 20),
        }));
      } catch (e: any) {
        notify('Failed to open PDF', String(e), 'error');
      } finally {
        setBusy(false);
      }
    },
    [docs, notify],
  );

  const handleOpenDialog = useCallback(async () => {
    const files = await pickFiles({ multiple: false, filters: [{ name: 'PDF Documents', extensions: ['pdf'] }] });
    if (files?.[0]) await openPdfPath(files[0]);
  }, [openPdfPath]);

  const handleNewBlank = useCallback(async () => {
    const out = await pickSaveFile('Untitled.pdf');
    if (!out) return;
    await api.createPdf({
      outPath: out,
      title: 'Untitled Document',
      bodyText: 'Created in Glint Open-Source PDF Studio.',
      widthPt: 595,
      heightPt: 842,
      pagesCount: 1,
    });
    await openPdfPath(out);
    notify('New PDF created', out, 'success');
  }, [openPdfPath, notify]);

  const handleCloseDoc = (id: string) => {
    evictPdfCache(id);
    setDocs((prev) => {
      const next = prev.filter((d) => d.id !== id);
      if (activeDocId === id) setActiveDocId(next[0]?.id ?? null);
      return next;
    });
  };

  // Persist outer sidebar width & track viewport width for multitasking PDF-primary lock
  useEffect(() => {
    try {
      localStorage.setItem('glint.sidebarWidth', String(Math.round(sidebarWidth)));
    } catch {}
  }, [sidebarWidth]);

  useEffect(() => {
    const onResize = () => setWinWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Global guard: stop WebView2 from zooming the entire app chrome on accidental trackpad pinch outside PDF viewport
  useEffect(() => {
    const onGlobalWheel = (e: WheelEvent) => {
      if ((e.ctrlKey || e.metaKey) && !(e.target instanceof Element && e.target.closest('.glint-pdf-viewport'))) {
        e.preventDefault();
      }
    };
    window.addEventListener('wheel', onGlobalWheel, { passive: false });
    return () => window.removeEventListener('wheel', onGlobalWheel);
  }, []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleOpenDialog();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setPdfFocusLock((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleOpenDialog]);

  const handleApplyTrueRedactions = async () => {
    if (!activeDoc) return;
    const boxes = store.annotations.filter((a) => a.docPath === activeDoc.path && a.kind === 'redact');
    if (!boxes.length) return;
    const out = await pickSaveFile(`redacted_${activeDoc.name}`);
    if (!out) return;
    try {
      await api.redactSanitize({
        pdfPath: activeDoc.path,
        outPath: out,
        rects: boxes.map((b) => ({ page: b.page, x: b.x, y: b.y, w: b.w, h: b.h })),
        terms: [],
        sanitizeMetadata: true,
        removeAnnotations: false,
      });
      setStore((prev) => ({
        ...prev,
        annotations: prev.annotations.filter((a) => !(a.docPath === activeDoc.path && a.kind === 'redact')),
      }));
      notify('True Redactions burned in', `Applied ${boxes.length} permanent redaction(s) & scrubbed metadata.`, 'success');
      await openPdfPath(out);
    } catch (e: any) {
      notify('Redaction failed', String(e), 'error');
    }
  };

  const handleExecuteAiCommand = async (prompt: string) => {
    if (!activeDoc) {
      notify('Open a PDF first', 'Open a document to run prompt-based edits.', 'warning');
      return;
    }
    const cmd = parsePromptEditCommand(prompt);
    if (cmd.action === 'summarize') {
      setRoute('review');
      return;
    }
    const out = await pickSaveFile(`ai_${activeDoc.name}`);
    if (!out) return;
    try {
      if (cmd.action === 'watermark') {
        await api.applyWatermark({ pdfPath: activeDoc.path, outPath: out, text: cmd.params.text, opacity: cmd.params.opacity, angle: cmd.params.angle, fontSize: 54, r: 0.7, g: 0.42, b: 0.08, pages: null });
      } else if (cmd.action === 'rotate') {
        await api.rotatePages(activeDoc.path, out, Array.from({ length: activeDoc.pageCount }, (_, i) => i + 1), cmd.params.degrees);
      } else if (cmd.action === 'header_footer') {
        await api.applyHeaderFooter({ pdfPath: activeDoc.path, outPath: out, headerLeft: cmd.params.headerLeft, headerCenter: '', headerRight: '', footerLeft: '', footerCenter: cmd.params.footerCenter, footerRight: cmd.params.footerRight, fontSize: 9.5 });
      } else if (cmd.action === 'bates') {
        await api.applyBates({ pdfPath: activeDoc.path, outPath: out, prefix: cmd.params.prefix, suffix: '', startNumber: 1, digits: 6, position: 'bottom-right' });
      } else if (cmd.action === 'compress') {
        await api.compressPdf(activeDoc.path, out, cmd.params.level);
      } else if (cmd.action === 'redact_text') {
        await api.redactSanitize({ pdfPath: activeDoc.path, outPath: out, rects: [], terms: cmd.params.term ? [cmd.params.term] : [], sanitizeMetadata: true, removeAnnotations: false });
      }
      notify('AI Edit Complete', cmd.summary, 'success');
      await openPdfPath(out);
    } catch (e: any) {
      notify('AI Edit Error', String(e), 'error');
    }
  };

  const docFormFields: FormFieldItem[] = activeDoc ? store.forms[activeDoc.path] || [] : [];

  const updateSettings = (patch: Partial<AppSettings>) =>
    setStore((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));

  const isNarrowWindow = winWidth < 960;
  const isCompactWindow = winWidth < 1140;
  const hideMainSidebar = (route === 'workspace' && (pdfFocusLock || isNarrowWindow)) || winWidth < 740;
  const effectiveSidebarCollapsed = !isNarrowWindow && isCompactWindow ? true : sidebarCollapsed;

  // Close floating nav drawer when returning to wide mode
  useEffect(() => {
    if (!hideMainSidebar) setSidebarDrawerOpen(false);
  }, [hideMainSidebar]);

  return (
    <div className="h-screen w-screen flex overflow-hidden glint-ambient-bg relative">
      {!hideMainSidebar && (
        <Sidebar
          route={route}
          setRoute={setRoute}
          collapsed={effectiveSidebarCollapsed}
          setCollapsed={setSidebarCollapsed}
          width={sidebarWidth}
          setWidth={setSidebarWidth}
          google={store.google}
          onOpenGoogle={() => setGoogleOpen(true)}
          hasActiveDoc={!!activeDoc}
        />
      )}

      {hideMainSidebar && sidebarDrawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/35 backdrop-blur-[1px]" onClick={() => setSidebarDrawerOpen(false)} />
          <div className="relative z-10 h-full shadow-2xl">
            <Sidebar
              route={route}
              setRoute={(r) => {
                setRoute(r);
                setSidebarDrawerOpen(false);
              }}
              collapsed={false}
              setCollapsed={setSidebarCollapsed}
              width={248}
              setWidth={setSidebarWidth}
              overlayMode
              onCloseOverlay={() => setSidebarDrawerOpen(false)}
              google={store.google}
              onOpenGoogle={() => {
                setSidebarDrawerOpen(false);
                setGoogleOpen(true);
              }}
              hasActiveDoc={!!activeDoc}
            />
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <TopBar
          docs={docs}
          activeDocId={activeDocId}
          onSelectDoc={(id) => {
            setActiveDocId(id);
            setRoute('workspace');
          }}
          onCloseDoc={handleCloseDoc}
          onOpenFile={handleOpenDialog}
          onNewBlank={handleNewBlank}
          theme={store.settings.theme}
          onToggleTheme={() => updateSettings({ theme: store.settings.theme === 'light' ? 'dark' : 'light' })}
          onOpenCommand={() => setCmdOpen(true)}
          google={store.google}
          onOpenGoogle={() => setGoogleOpen(true)}
          showMenuButton={hideMainSidebar}
          onToggleSidebarDrawer={() => setSidebarDrawerOpen((v) => !v)}
          busy={busy}
        />

        <main className="flex-1 min-h-0 overflow-hidden">
          {route === 'home' && (
            <HomeView
              recents={store.recents}
              google={store.google}
              onOpenFile={handleOpenDialog}
              onOpenRecent={openPdfPath}
              onNewBlank={handleNewBlank}
              onNavigate={setRoute}
              onOpenGoogle={() => setGoogleOpen(true)}
            />
          )}
          {route === 'workspace' && (
            <WorkspaceView
              activeDoc={activeDoc}
              pdfProxy={pdfProxy}
              meta={meta}
              annotations={store.annotations}
              formFields={docFormFields}
              signatures={store.signatures}
              stamps={store.stamps}
              settings={store.settings}
              onAddAnnotation={(ann: AnnotationItem) =>
                setStore((prev) => ({ ...prev, annotations: [...prev.annotations, ann] }))
              }
              onDeleteAnnotation={(id) =>
                setStore((prev) => ({ ...prev, annotations: prev.annotations.filter((a) => a.id !== id) }))
              }
              onUpdateFormField={(id, value) => {
                if (!activeDoc) return;
                setStore((prev) => ({
                  ...prev,
                  forms: {
                    ...prev.forms,
                    [activeDoc.path]: (prev.forms[activeDoc.path] || []).map((f) =>
                      f.id === id ? { ...f, value } : f,
                    ),
                  },
                }));
              }}
              onAddFormField={(f) => {
                if (!activeDoc) return;
                setStore((prev) => ({
                  ...prev,
                  forms: { ...prev.forms, [activeDoc.path]: [...(prev.forms[activeDoc.path] || []), f] },
                }));
              }}
              onOpenFile={handleOpenDialog}
              onOpenPath={openPdfPath}
              onApplyTrueRedactions={handleApplyTrueRedactions}
              pdfFocusLock={pdfFocusLock}
              onToggleFocusLock={() => setPdfFocusLock((v) => !v)}
              narrowMode={isNarrowWindow}
              notify={notify}
            />
          )}
          {route === 'create' && <CreateConvertView activeDoc={activeDoc} onOpenPath={openPdfPath} notify={notify} />}
          {route === 'edit' && <EditDesignView activeDoc={activeDoc} onOpenPath={openPdfPath} notify={notify} />}
          {route === 'organize' && <OrganizeView activeDoc={activeDoc} onOpenPath={openPdfPath} notify={notify} />}
          {route === 'forms' && (
            <FormsSignView
              activeDoc={activeDoc}
              pdfProxy={pdfProxy}
              formFields={docFormFields}
              onSetFormFields={(fields) => {
                if (!activeDoc) return;
                setStore((prev) => ({ ...prev, forms: { ...prev.forms, [activeDoc.path]: fields } }));
              }}
              signatures={store.signatures}
              onAddSignature={(s) => setStore((prev) => ({ ...prev, signatures: [s, ...prev.signatures] }))}
              onDeleteSignature={(id) =>
                setStore((prev) => ({ ...prev, signatures: prev.signatures.filter((s) => s.id !== id) }))
              }
              envelopes={store.envelopes}
              onAddEnvelope={(e) => setStore((prev) => ({ ...prev, envelopes: [e, ...prev.envelopes] }))}
              certificates={certs}
              onRefreshCerts={() => api.listDigitalIds().then(setCerts).catch(() => {})}
              onOpenPath={openPdfPath}
              notify={notify}
            />
          )}
          {route === 'review' && (
            <ReviewAiView
              activeDoc={activeDoc}
              pdfProxy={pdfProxy}
              settings={store.settings}
              spaces={store.spaces}
              onSaveSpaces={(spaces) => setStore((prev) => ({ ...prev, spaces }))}
              stamps={store.stamps}
              onAddStamp={(st) => setStore((prev) => ({ ...prev, stamps: [...prev.stamps, st] }))}
              notify={notify}
            />
          )}
          {route === 'protect' && (
            <ProtectAutoView activeDoc={activeDoc} actions={store.actions} onOpenPath={openPdfPath} notify={notify} />
          )}
          {route === 'settings' && (
            <SettingsView
              settings={store.settings}
              google={store.google}
              onUpdateSettings={updateSettings}
              onOpenGoogle={() => setGoogleOpen(true)}
              notify={notify}
            />
          )}
        </main>
      </div>

      <GoogleSyncModal
        open={googleOpen}
        onClose={() => setGoogleOpen(false)}
        google={store.google}
        settings={store.settings}
        activeDoc={activeDoc}
        store={store}
        onRestoreStore={(remote) =>
          setStore((prev) => ({
            ...prev,
            ...remote,
            google: prev.google,
            settings: { ...prev.settings, ...(remote.settings || {}) },
          }))
        }
        onUpdateGoogle={(g) => setStore((prev) => ({ ...prev, google: g }))}
        onUpdateSettings={updateSettings}
        notify={notify}
      />

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={setRoute}
        onExecuteAiCommand={handleExecuteAiCommand}
      />

      <ToastHost toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
    </div>
  );
}
