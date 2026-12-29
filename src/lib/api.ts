import { invoke } from '@tauri-apps/api/core';
import { open as dialogOpen, save as dialogSave } from '@tauri-apps/plugin-dialog';
import type {
  ActionWizardPreset,
  DigitalCertificate,
  GlintStore,
  PdfMetadata,
  PreflightIssue,
  SignatureVerification,
  StampPreset,
} from '../types';

export const DEFAULT_STAMPS: StampPreset[] = [
  { id: 'approved', label: 'APPROVED', color: '#059669', dynamic: true, subtitle: 'Glint Verified' },
  { id: 'reviewed', label: 'REVIEWED', color: '#2563eb', dynamic: true, subtitle: 'Checked & Logged' },
  { id: 'confidential', label: 'CONFIDENTIAL', color: '#dc2626', dynamic: false, subtitle: 'Restricted Access' },
  { id: 'draft', label: 'DRAFT', color: '#d97706', dynamic: true, subtitle: 'Not Final' },
  { id: 'void', label: 'VOID', color: '#475569', dynamic: false, subtitle: 'Superseded' },
  { id: 'final', label: 'FINAL COPY', color: '#0d9488', dynamic: true, subtitle: 'Release Ready' },
];

export const DEFAULT_ACTIONS: ActionWizardPreset[] = [
  {
    id: 'act-legal-pack',
    name: 'Legal Archival Bundle',
    description: 'Watermark, Bates-number, sanitize metadata, and compress a folder of PDFs.',
    createdAt: new Date().toISOString(),
    steps: [
      { id: 's1', type: 'watermark', label: 'Add Confidential Watermark', params: { text: 'CONFIDENTIAL', opacity: 0.16, angle: 40 } },
      { id: 's2', type: 'bates', label: 'Apply Bates Numbering', params: { prefix: 'CASE-', digits: 6 } },
      { id: 's3', type: 'sanitize', label: 'Scrub Hidden Metadata', params: {} },
      { id: 's4', type: 'compress', label: 'Balanced Optimize', params: { level: 'balanced' } },
    ],
  },
  {
    id: 'act-print-ready',
    name: 'Print & PDF/A Standardize',
    description: 'Add page footers, apply PDF/A-2b + accessibility tags, and optimize streams.',
    createdAt: new Date().toISOString(),
    steps: [
      { id: 's1', type: 'header_footer', label: 'Add Footer Page Numbers', params: { headerLeft: '', footerCenter: 'Page <<page>> of <<total>>' } },
      { id: 's2', type: 'pdfa_tag', label: 'Tag for PDF/A & WCAG', params: {} },
      { id: 's3', type: 'compress', label: 'Lossless Compression', params: { level: 'lossless' } },
    ],
  },
];

export function createDefaultStore(): GlintStore {
  return {
    recents: [],
    signatures: [],
    stamps: DEFAULT_STAMPS,
    annotations: [],
    forms: {},
    envelopes: [],
    spaces: [
      {
        id: 'space-welcome',
        name: 'Research & Contracts',
        description: 'Group PDFs, notes, and links for cited AI synthesis and Audio Overviews.',
        documents: [],
        notes: 'Drop PDFs into this Space to summarize key obligations, compare clauses, and generate spoken audio briefings.',
        links: [{ title: 'Hemvar Studio', url: 'https://hemvar.pages.dev' }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    actions: DEFAULT_ACTIONS,
    certificates: [],
    google: {
      connected: false,
      email: '',
      name: '',
      mode: 'local_only',
      syncedFilesCount: 0,
    },
    settings: {
      theme: 'light',
      aiProvider: 'offline',
      aiApiKey: '',
      aiModel: 'gemini-2.0-flash',
      ollamaUrl: 'http://127.0.0.1:11434',
      googleClientId: '',
      googleClientSecret: '',
      authorName: 'Abhiram',
      autoSave: true,
      defaultUnit: 'mm',
      privacyBlur: false,
    },
  };
}

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function loadStore(): Promise<GlintStore> {
  if (!isTauri()) {
    try {
      const raw = localStorage.getItem('glint-store');
      if (raw) return { ...createDefaultStore(), ...JSON.parse(raw) };
    } catch {}
    return createDefaultStore();
  }
  try {
    const val = await invoke<GlintStore | null>('cmd_load_store');
    if (!val) return createDefaultStore();
    return {
      ...createDefaultStore(),
      ...val,
      settings: { ...createDefaultStore().settings, ...(val.settings || {}) },
    };
  } catch {
    return createDefaultStore();
  }
}

export async function saveStore(store: GlintStore): Promise<void> {
  if (!isTauri()) {
    localStorage.setItem('glint-store', JSON.stringify(store));
    return;
  }
  await invoke('cmd_save_store', { data: store });
}

export async function pickFiles(options: {
  multiple?: boolean;
  directory?: boolean;
  filters?: { name: string; extensions: string[] }[];
}): Promise<string[] | null> {
  if (!isTauri()) return null;
  const res = await dialogOpen({
    multiple: options.multiple ?? false,
    directory: options.directory ?? false,
    filters: options.filters,
  });
  if (!res) return null;
  return Array.isArray(res) ? res : [res];
}

export async function pickSaveFile(defaultName: string, extensions: string[] = ['pdf']): Promise<string | null> {
  if (!isTauri()) return null;
  const res = await dialogSave({
    defaultPath: defaultName,
    filters: [{ name: extensions[0].toUpperCase(), extensions }],
  });
  return res ?? null;
}

export const api = {
  dataDir: () => invoke<string>('cmd_data_dir'),
  readPdfBase64: (path: string) => invoke<string>('cmd_read_pdf_base64', { path }),
  writePdfBase64: (path: string, dataB64: string) => invoke<number>('cmd_write_pdf_base64', { path, dataB64 }),
  inspectPdf: (path: string) => invoke<PdfMetadata>('cmd_inspect_pdf', { path }),
  createPdf: (args: {
    outPath: string;
    title: string;
    bodyText: string;
    widthPt: number;
    heightPt: number;
    pagesCount: number;
  }) => invoke<number>('cmd_create_pdf', args),
  mergePdfs: (inputPaths: string[], outPath: string) => invoke<number>('cmd_merge_pdfs', { inputPaths, outPath }),
  splitPdf: (pdfPath: string, outDir: string, pagesPerFile: number) =>
    invoke<string[]>('cmd_split_pdf', { pdfPath, outDir, pagesPerFile }),
  extractPages: (pdfPath: string, outPath: string, pages: number[]) =>
    invoke<number>('cmd_extract_pages', { pdfPath, outPath, pages }),
  deletePages: (pdfPath: string, outPath: string, pages: number[]) =>
    invoke<number>('cmd_delete_pages', { pdfPath, outPath, pages }),
  rotatePages: (pdfPath: string, outPath: string, pages: number[], degrees: number) =>
    invoke<void>('cmd_rotate_pages', { pdfPath, outPath, pages, degrees }),
  cropPages: (
    pdfPath: string,
    outPath: string,
    top: number,
    right: number,
    bottom: number,
    left: number,
    pages?: number[] | null,
  ) => invoke<void>('cmd_crop_pages', { pdfPath, outPath, top, right, bottom, left, pages: pages ?? null }),
  cropPagesNorm: (
    pdfPath: string,
    outPath: string,
    x: number,
    y: number,
    w: number,
    h: number,
    viewRotDelta = 0,
    pages?: number[] | null,
  ) =>
    invoke<void>('cmd_crop_pages_norm', {
      pdfPath,
      outPath,
      x,
      y,
      w,
      h,
      viewRotDelta,
      pages: pages ?? null,
    }),
  resetCrop: (pdfPath: string, outPath: string, pages?: number[] | null) =>
    invoke<void>('cmd_reset_crop', { pdfPath, outPath, pages: pages ?? null }),
  applyWatermark: (args: {
    pdfPath: string;
    outPath: string;
    text: string;
    opacity: number;
    angle: number;
    fontSize: number;
    r: number;
    g: number;
    b: number;
    pages: number[] | null;
  }) => invoke<void>('cmd_apply_watermark', args),
  applyHeaderFooter: (args: {
    pdfPath: string;
    outPath: string;
    headerLeft: string;
    headerCenter: string;
    headerRight: string;
    footerLeft: string;
    footerCenter: string;
    footerRight: string;
    fontSize: number;
  }) => invoke<void>('cmd_apply_header_footer', args),
  applyBates: (args: {
    pdfPath: string;
    outPath: string;
    prefix: string;
    suffix: string;
    startNumber: number;
    digits: number;
    position: string;
  }) => invoke<number>('cmd_apply_bates', args),
  setMetadata: (args: {
    pdfPath: string;
    outPath: string;
    title: string;
    author: string;
    subject: string;
    keywords: string;
  }) => invoke<void>('cmd_set_metadata', args),
  setBookmarks: (pdfPath: string, outPath: string, items: [string, number][]) =>
    invoke<void>('cmd_set_bookmarks', { pdfPath, outPath, items }),
  embedAttachment: (pdfPath: string, outPath: string, attachmentPath: string) =>
    invoke<string>('cmd_embed_attachment', { pdfPath, outPath, attachmentPath }),
  compressPdf: (pdfPath: string, outPath: string, level: 'lossless' | 'balanced' | 'ultra') =>
    invoke<[number, number]>('cmd_compress_pdf', { pdfPath, outPath, level }),
  redactSanitize: (args: {
    pdfPath: string;
    outPath: string;
    rects: { page: number; x: number; y: number; w: number; h: number }[];
    terms: string[];
    sanitizeMetadata: boolean;
    removeAnnotations: boolean;
  }) => invoke<number>('cmd_redact_sanitize', args),
  addFormFields: (
    pdfPath: string,
    outPath: string,
    fields: { page: number; name: string; kind: string; x: number; y: number; w: number; h: number; value: string; required?: boolean }[],
  ) => invoke<number>('cmd_add_form_fields', { pdfPath, outPath, fields }),
  preflightAudit: (pdfPath: string) => invoke<PreflightIssue[]>('cmd_preflight_audit', { pdfPath }),
  fixA11yPdfa: (pdfPath: string, outPath: string, title: string, lang: string) =>
    invoke<void>('cmd_fix_a11y_pdfa', { pdfPath, outPath, title, lang }),
  extractText: (pdfPath: string) => invoke<[number, string][]>('cmd_extract_text', { pdfPath }),
  imagesToPdf: (imagePaths: string[], outPath: string, filterMode: string) =>
    invoke<number>('cmd_images_to_pdf', { imagePaths, outPath, filterMode }),
  convertToPdf: (inputPath: string, outPath: string) =>
    invoke<number>('cmd_convert_to_pdf', { inputPath, outPath }),
  webCapture: (url: string, outPath: string, title?: string) =>
    invoke<number>('cmd_web_capture', { url, outPath, title: title ?? null }),
  exportPdf: (pdfPath: string, outPath: string, format: string) =>
    invoke<string>('cmd_export_pdf', { pdfPath, outPath, format }),
  createPortfolio: (name: string, filePaths: string[], outPath: string) =>
    invoke<number>('cmd_create_portfolio', { name, filePaths, outPath }),
  parseGeojson: (path: string) =>
    invoke<{ kind: string; label: string; coords: [number, number][] }[]>('cmd_parse_geojson', { path }),
  runOcr: (imagePath: string) => invoke<string>('cmd_run_ocr', { imagePath }),
  createDigitalId: (commonName: string, email: string, organization: string) =>
    invoke<DigitalCertificate>('cmd_create_digital_id', { commonName, email, organization }),
  listDigitalIds: () => invoke<DigitalCertificate[]>('cmd_list_digital_ids'),
  signPdfCert: (pdfPath: string, outPath: string, certId: string, reason: string, location: string) =>
    invoke<SignatureVerification>('cmd_sign_pdf_cert', { pdfPath, outPath, certId, reason, location }),
  verifyPdfSig: (pdfPath: string) => invoke<SignatureVerification>('cmd_verify_pdf_sig', { pdfPath }),
  googleSignIn: (clientId: string, clientSecret: string) =>
    invoke<{ connected: boolean; email: string; name: string; picture?: string; driveFolderId?: string; message: string }>(
      'cmd_google_sign_in',
      { clientId, clientSecret },
    ),
  googleSignOut: () => invoke<void>('cmd_google_sign_out'),
  googleStatus: () =>
    invoke<{ connected: boolean; email: string; name: string; picture?: string; driveFolderId?: string; message: string }>(
      'cmd_google_status',
    ),
  driveListFiles: () =>
    invoke<{ id: string; name: string; mimeType: string; modifiedTime?: string; size?: string }[]>('cmd_drive_list_files'),
  driveUploadFile: (localPath: string) =>
    invoke<{ id: string; name: string; mimeType: string }>('cmd_drive_upload_file', { localPath }),
  startShareServer: (docName: string, port: number) =>
    invoke<string>('cmd_start_share_server', { docName, port }),
  stopShareServer: () => invoke<void>('cmd_stop_share_server'),
  getShareComments: () =>
    invoke<{ id: string; author: string; page: number; text: string; created_at: string; resolved: boolean }[]>(
      'cmd_get_share_comments',
    ),
  runActionBatch: (inputPaths: string[], outDir: string, steps: any[]) =>
    invoke<{ processed: number; succeeded: number; failed: number; outputs: string[]; logs: string[] }>(
      'cmd_run_action_batch',
      { inputPaths, outDir, steps },
    ),
  openPath: (path: string) => invoke<void>('cmd_open_path', { path }),
  getStartupPdf: () => invoke<string | null>('cmd_get_startup_pdf'),
  registerDefaultPdf: () => invoke<string>('cmd_register_default_pdf'),
  pdfDefaultStatus: () => invoke<{ registered: boolean; isDefault: boolean }>('cmd_pdf_default_status'),
  openDefaultApps: () => invoke<void>('cmd_open_default_apps'),
  fbSignIn: (authBridgeUrl: string) =>
    invoke<{ connected: boolean; uid: string; email: string; name: string; picture?: string; projectId: string; message: string }>(
      'cmd_fb_google_sign_in',
      { authBridgeUrl },
    ),
  fbSignOut: () => invoke<void>('cmd_fb_sign_out'),
  fbStatus: () =>
    invoke<{ connected: boolean; uid: string; email: string; name: string; picture?: string; projectId: string; message: string }>(
      'cmd_fb_status',
    ),
  fbPushVault: (vault: any) => invoke<string>('cmd_fb_push_vault', { vault }),
  fbPullVault: () => invoke<any | null>('cmd_fb_pull_vault'),
  fbUploadPdf: (localPath: string) => invoke<any>('cmd_fb_upload_pdf', { localPath }),
  fbListPdfs: () => invoke<{ id: string; name: string; size: string; updated: string }[]>('cmd_fb_list_pdfs'),
};

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function hexToRgbNorm(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2) || '11', 16) / 255;
  const g = parseInt(clean.slice(2, 4) || '16', 16) / 255;
  const b = parseInt(clean.slice(4, 6) || '25', 16) / 255;
  return [r, g, b];
}
