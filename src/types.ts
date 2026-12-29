export type NavRoute =
  | 'home'
  | 'workspace'
  | 'create'
  | 'edit'
  | 'organize'
  | 'forms'
  | 'review'
  | 'protect'
  | 'settings';

export type ScanFilterMode = 'original' | 'clean' | 'sharp' | 'night';

export type ViewerTool =
  | 'select'
  | 'hand'
  | 'text_edit'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'note'
  | 'callout'
  | 'ink'
  | 'redact'
  | 'sign'
  | 'stamp'
  | 'link'
  | 'measure'
  | 'crop'
  | 'form_text'
  | 'form_check'
  | 'form_radio'
  | 'form_dropdown'
  | 'form_date';

export interface OpenDocument {
  id: string;
  name: string;
  path: string;
  bytesBase64: string;
  pageCount: number;
  sizeBytes: number;
  modified: boolean;
  openedAt: number;
  encrypted?: boolean;
  pdfVersion?: string;
}

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  pageCount: number;
  fileSize: number;
  pdfVersion: string;
  isEncrypted: boolean;
  hasForms: boolean;
  hasAttachments: boolean;
  hasOutlines: boolean;
  hasLayers: boolean;
  layers: string[];
  attachments: { name: string; size: number }[];
  bookmarks: BookmarkNode[];
  pageSizes: { page: number; width: number; height: number; rotation: number }[];
}

export interface BookmarkNode {
  id: string;
  title: string;
  page: number;
  children: BookmarkNode[];
}

export interface AnnotationItem {
  id: string;
  docPath: string;
  page: number;
  kind: 'highlight' | 'underline' | 'strikethrough' | 'note' | 'callout' | 'ink' | 'text' | 'stamp' | 'signature' | 'link' | 'audio' | 'redact' | 'media' | 'measure';
  x: number; // normalized 0..1
  y: number;
  w: number;
  h: number;
  color: string;
  text?: string;
  author: string;
  createdAt: string;
  resolved?: boolean;
  points?: { x: number; y: number }[];
  replies?: { id: string; author: string; text: string; createdAt: string }[];
  meta?: Record<string, any>;
}

export interface FormFieldItem {
  id: string;
  page: number;
  name: string;
  kind: 'text' | 'checkbox' | 'radio' | 'dropdown' | 'date' | 'button' | 'signature';
  x: number;
  y: number;
  w: number;
  h: number;
  value: string;
  options?: string[];
  required?: boolean;
  formula?: string;
  validation?: 'none' | 'email' | 'number' | 'phone' | 'currency' | 'date';
  group?: string;
}

export interface SignatureAsset {
  id: string;
  label: string;
  kind: 'draw' | 'type' | 'upload' | 'initials';
  dataUrl: string;
  createdAt: string;
}

export interface StampPreset {
  id: string;
  label: string;
  color: string;
  dynamic?: boolean;
  subtitle?: string;
}

export interface DigitalCertificate {
  id: string;
  commonName: string;
  email: string;
  organization: string;
  publicKeyHex: string;
  fingerprint: string;
  createdAt: string;
  expiresAt: string;
  algorithm: string;
}

export interface SignatureVerification {
  valid: boolean;
  signer: string;
  fingerprint: string;
  signedAt: string;
  algorithm: string;
  pdfSha256: string;
  message: string;
}

export interface ESignEnvelope {
  id: string;
  docName: string;
  docPath: string;
  status: 'draft' | 'sent' | 'signed' | 'completed';
  recipients: { name: string; email: string; order: number; status: 'pending' | 'sent' | 'signed'; signedAt?: string }[];
  reminderDays: number;
  createdAt: string;
  message: string;
}

export interface PdfSpace {
  id: string;
  name: string;
  description: string;
  documents: { name: string; path: string; pageCount: number }[];
  notes: string;
  links: { title: string; url: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface ActionStep {
  id: string;
  type:
    | 'ocr'
    | 'watermark'
    | 'header_footer'
    | 'bates'
    | 'compress'
    | 'sanitize'
    | 'encrypt'
    | 'rotate'
    | 'pdfa_tag';
  label: string;
  params: Record<string, any>;
}

export interface ActionWizardPreset {
  id: string;
  name: string;
  description: string;
  steps: ActionStep[];
  createdAt: string;
}

export interface GoogleAccount {
  connected: boolean;
  email: string;
  name: string;
  picture?: string;
  clientId?: string;
  lastSyncAt?: string;
  driveFolderId?: string;
  mode: 'google_oauth' | 'local_only';
  syncedFilesCount: number;
}

export interface RecentFile {
  name: string;
  path: string;
  sizeBytes: number;
  pageCount: number;
  lastOpened: string;
  starred?: boolean;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  aiProvider: 'offline' | 'ollama' | 'openai' | 'gemini';
  aiApiKey: string;
  aiModel: string;
  ollamaUrl: string;
  googleClientId: string;
  googleClientSecret: string;
  authorName: string;
  autoSave: boolean;
  defaultUnit: 'pt' | 'mm' | 'cm' | 'in';
  privacyBlur: boolean;
}

export interface PreflightIssue {
  severity: 'pass' | 'warning' | 'error';
  category: string;
  code: string;
  message: string;
  page?: number;
  fixable?: boolean;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  kind: 'info' | 'success' | 'warning' | 'error';
}

export interface GlintStore {
  recents: RecentFile[];
  signatures: SignatureAsset[];
  stamps: StampPreset[];
  annotations: AnnotationItem[];
  forms: Record<string, FormFieldItem[]>;
  envelopes: ESignEnvelope[];
  spaces: PdfSpace[];
  actions: ActionWizardPreset[];
  certificates: DigitalCertificate[];
  google: GoogleAccount;
  settings: AppSettings;
}
