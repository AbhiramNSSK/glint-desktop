import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  FormInput,
  PenTool,
  Send,
  ShieldCheck,
  Sparkles,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Globe,
} from 'lucide-react';
import { api, pickSaveFile } from '../lib/api';
import { autoDetectFormFields } from '../lib/pdfEngine';
import { generateWebFormHtml } from '../lib/webFormGen';
import type {
  DigitalCertificate,
  ESignEnvelope,
  FormFieldItem,
  OpenDocument,
  SignatureAsset,
  SignatureVerification,
} from '../types';

interface FormsSignViewProps {
  activeDoc: OpenDocument | null;
  pdfProxy: PDFDocumentProxy | null;
  formFields: FormFieldItem[];
  onSetFormFields: (fields: FormFieldItem[]) => void;
  signatures: SignatureAsset[];
  onAddSignature: (s: SignatureAsset) => void;
  onDeleteSignature: (id: string) => void;
  envelopes: ESignEnvelope[];
  onAddEnvelope: (e: ESignEnvelope) => void;
  certificates: DigitalCertificate[];
  onRefreshCerts: () => void;
  onOpenPath: (path: string) => void;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type Tab = 'prepare' | 'sign' | 'request' | 'certs';

export const FormsSignView: React.FC<FormsSignViewProps> = ({
  activeDoc,
  pdfProxy,
  formFields,
  onSetFormFields,
  signatures,
  onAddSignature,
  onDeleteSignature,
  envelopes,
  onAddEnvelope,
  certificates,
  onRefreshCerts,
  onOpenPath,
  notify,
}) => {
  const [tab, setTab] = useState<Tab>('prepare');

  // Signature pad
  const padRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [sigLabel, setSigLabel] = useState('My Signature');
  const [typedSig, setTypedSig] = useState('Abhiram Nujella');

  // E-Sign Request / Bulk
  const [recipName, setRecipName] = useState('');
  const [recipEmail, setRecipEmail] = useState('');
  const [bulkCsv, setBulkCsv] = useState('Alice,alice@example.com\nBob,bob@example.com');

  // Digital Certs
  const [certName, setCertName] = useState('Abhiram Nujella');
  const [certEmail, setCertEmail] = useState('abhiram@hemvar.dev');
  const [certOrg, setCertOrg] = useState('Hemvar');
  const [selectedCert, setSelectedCert] = useState<string>('');
  const [verifyResult, setVerifyResult] = useState<SignatureVerification | null>(null);

  useEffect(() => {
    if (certificates.length > 0 && !selectedCert) setSelectedCert(certificates[0].id);
  }, [certificates, selectedCert]);

  const handleAutoDetect = async () => {
    if (!pdfProxy) { notify('Open a PDF first', undefined, 'warning'); return; }
    const detected = await autoDetectFormFields(pdfProxy, 1);
    onSetFormFields([...formFields, ...detected]);
    notify('Auto-detect complete', `Detected ${detected.length} interactive form field(s) on Page 1.`, 'success');
  };

  const handleBakeFields = async () => {
    if (!activeDoc) { notify('Open a PDF first', undefined, 'warning'); return; }
    const out = await pickSaveFile(`form_${activeDoc.name}`);
    if (!out) return;
    const count = await api.addFormFields(
      activeDoc.path,
      out,
      formFields.map((f) => ({
        page: f.page,
        name: f.name,
        kind: f.kind,
        x: f.x,
        y: f.y,
        w: f.w,
        h: f.h,
        value: f.value,
        required: f.required,
      })),
    );
    notify('AcroForm saved', `Embedded ${count} interactive form field(s) directly inside PDF.`, 'success');
    onOpenPath(out);
  };

  const handleExportWebForm = async () => {
    const html = generateWebFormHtml(activeDoc?.name || 'Glint Agreement', formFields.length ? formFields : [
      { id: '1', page: 1, name: 'Full Name', kind: 'text', x: 0, y: 0, w: 0.3, h: 0.04, value: '', required: true },
      { id: '2', page: 1, name: 'Email', kind: 'text', x: 0, y: 0, w: 0.3, h: 0.04, value: '', required: true, validation: 'email' },
    ]);
    const out = await pickSaveFile('glint-web-form.html', ['html']);
    if (!out) return;
    const blob = new Blob([html], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'glint-web-form.html';
    a.click();
    notify('Web Form exported', 'Anyone can open, fill, and e-sign this standalone HTML form.', 'success');
  };

  // Signature Pad drawing handlers
  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = padRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const padDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = padRef.current?.getContext('2d');
    if (!ctx) return;
    setDrawing(true);
    const p = getPos(e);
    ctx.strokeStyle = '#111625';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const padMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const ctx = padRef.current?.getContext('2d');
    if (!ctx) return;
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const padSave = () => {
    if (!padRef.current) return;
    const url = padRef.current.toDataURL('image/png');
    onAddSignature({ id: `sig-${Date.now()}`, label: sigLabel || 'Drawn', kind: 'draw', dataUrl: url, createdAt: new Date().toISOString() });
    notify('Signature saved', 'Select Signature tool inside Studio Viewer to place it.', 'success');
  };
  const padClear = () => {
    const ctx = padRef.current?.getContext('2d');
    if (ctx && padRef.current) ctx.clearRect(0, 0, padRef.current.width, padRef.current.height);
  };

  const saveTypedSig = () => {
    const c = document.createElement('canvas');
    c.width = 420;
    c.height = 120;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#111625';
    ctx.font = 'italic 46px "Instrument Serif", Georgia, serif';
    ctx.fillText(typedSig, 20, 74);
    onAddSignature({ id: `sig-${Date.now()}`, label: `${typedSig} (Typed)`, kind: 'type', dataUrl: c.toDataURL('image/png'), createdAt: new Date().toISOString() });
    notify('Typed signature created', 'Ready to stamp in Studio Viewer.', 'success');
  };

  const handleCreateCert = async () => {
    try {
      const cert = await api.createDigitalId(certName, certEmail, certOrg);
      onRefreshCerts();
      setSelectedCert(cert.id);
      notify('Digital ID created', `Fingerprint: ${cert.fingerprint}`, 'success');
    } catch (e: any) {
      notify('Cert creation failed', String(e), 'error');
    }
  };

  const handleSignWithCert = async () => {
    if (!activeDoc || !selectedCert) { notify('Select a PDF & Digital ID', undefined, 'warning'); return; }
    const out = await pickSaveFile(`signed_${activeDoc.name}`);
    if (!out) return;
    try {
      const res = await api.signPdfCert(activeDoc.path, out, selectedCert, 'Approved & Certified', 'Glint Desktop');
      setVerifyResult(res);
      notify('Document cryptographically signed', 'Ed25519 + SHA-256 seal embedded.', 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('Signing failed', String(e), 'error');
    }
  };

  const handleVerifyPdf = async () => {
    if (!activeDoc) return;
    try {
      const res = await api.verifyPdfSig(activeDoc.path);
      setVerifyResult(res);
      notify(res.valid ? 'Signature VALID' : 'Verification alert', res.message, res.valid ? 'success' : 'warning');
    } catch (e: any) {
      notify('Verification error', String(e), 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        <div>
          <span className="glint-badge glint-badge-blue mb-2">Suite 04 · Forms & E-Signatures</span>
          <h1 className="text-2xl font-extrabold m-0">
            Forms, Signing &{' '}
            <span className="font-editorial italic font-normal text-[1.18em]" style={{ color: '#7c3aed' }}>
              Certificates
            </span>
          </h1>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'prepare', label: 'Prepare Form', icon: FormInput },
            { id: 'sign', label: 'Fill & Sign Library', icon: PenTool },
            { id: 'request', label: 'E-Sign & Bulk Send', icon: Send },
            { id: 'certs', label: 'Digital Certificates', icon: ShieldCheck },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => setTab(t.id as Tab)} className={`btn-pill ${tab === t.id ? 'btn-pill-primary' : ''}`}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'prepare' && (
          <div className="surface-card p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-[15px] font-bold m-0">Interactive & Calculated Form Fields</h2>
              <div className="flex flex-wrap gap-2">
                <button onClick={handleAutoDetect} className="btn-pill btn-pill-accent text-[12px]">
                  <Sparkles size={13} /> Auto-Detect Fields
                </button>
                <button
                  onClick={() => onSetFormFields([...formFields, { id: `fld-${Date.now()}`, page: 1, name: `Field_${formFields.length + 1}`, kind: 'text', x: 0.22, y: 0.2 + formFields.length * 0.055, w: 0.3, h: 0.036, value: '' }])}
                  className="btn-pill text-[12px]"
                >
                  + Add Field
                </button>
                <button onClick={handleExportWebForm} className="btn-pill btn-pill-blue text-[12px]">
                  <Globe size={13} /> Export Web Form
                </button>
                <button onClick={handleBakeFields} className="btn-pill btn-pill-primary text-[12px]">
                  <Download size={13} /> Save into PDF
                </button>
              </div>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {formFields.length === 0 ? (
                <div className="py-10 text-center rounded-xl border border-dashed text-[13px]" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-subtle)' }}>
                  Click "Auto-Detect Fields" on an open PDF or add custom fields with formulas (e.g. <code>=Price*Qty</code>).
                </div>
              ) : (
                formFields.map((f) => (
                  <div key={f.id} className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                    <input
                      className="glint-input col-span-3 py-1.5 text-[12px]"
                      value={f.name}
                      onChange={(e) => onSetFormFields(formFields.map((x) => (x.id === f.id ? { ...x, name: e.target.value } : x)))}
                    />
                    <select
                      className="glint-input col-span-2 py-1.5 text-[12px]"
                      value={f.kind}
                      onChange={(e) => onSetFormFields(formFields.map((x) => (x.id === f.id ? { ...x, kind: e.target.value as any } : x)))}
                    >
                      <option value="text">Text</option>
                      <option value="checkbox">Checkbox</option>
                      <option value="radio">Radio</option>
                      <option value="dropdown">Dropdown</option>
                      <option value="date">Date</option>
                    </select>
                    <input
                      className="glint-input col-span-3 py-1.5 text-[12px]"
                      placeholder="Formula e.g. =A+B"
                      value={f.formula || ''}
                      onChange={(e) => onSetFormFields(formFields.map((x) => (x.id === f.id ? { ...x, formula: e.target.value } : x)))}
                    />
                    <label className="col-span-2 text-[11px] flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!f.required}
                        onChange={(e) => onSetFormFields(formFields.map((x) => (x.id === f.id ? { ...x, required: e.target.checked } : x)))}
                      />
                      Required
                    </label>
                    <div className="col-span-2 flex justify-end items-center gap-2">
                      <span className="glint-badge text-[10px]">p.{f.page}</span>
                      <button onClick={() => onSetFormFields(formFields.filter((x) => x.id !== f.id))} className="text-red-500 bg-transparent border-0 cursor-pointer"><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'sign' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Draw Signature Pad</h2>
              <input className="glint-input" value={sigLabel} onChange={(e) => setSigLabel(e.target.value)} placeholder="Signature label" />
              <canvas
                ref={padRef}
                width={440}
                height={150}
                onPointerDown={padDown}
                onPointerMove={padMove}
                onPointerUp={() => setDrawing(false)}
                onPointerLeave={() => setDrawing(false)}
                className="w-full h-36 rounded-xl border border-dashed touch-none cursor-crosshair bg-white"
                style={{ borderColor: 'var(--border-strong)' }}
              />
              <div className="flex gap-2">
                <button onClick={padSave} className="btn-pill btn-pill-primary">Save Signature</button>
                <button onClick={padClear} className="btn-pill">Clear</button>
              </div>
              <div className="border-t pt-4 space-y-2" style={{ borderColor: 'var(--border)' }}>
                <label className="glint-label">Or Create Cursive Typed Signature</label>
                <div className="flex gap-2">
                  <input className="glint-input" value={typedSig} onChange={(e) => setTypedSig(e.target.value)} />
                  <button onClick={saveTypedSig} className="btn-pill btn-pill-blue">Create</button>
                </div>
              </div>
            </div>

            <div className="surface-card p-6 space-y-3">
              <h2 className="text-[15px] font-bold m-0">Saved Signature Vault ({signatures.length})</h2>
              <p className="text-[12px] m-0" style={{ color: 'var(--text-subtle)' }}>Pick the Signature tool inside Studio Viewer to stamp any saved signature onto a PDF.</p>
              <div className="space-y-2.5 max-h-72 overflow-y-auto">
                {signatures.map((s) => (
                  <div key={s.id} className="p-3 rounded-xl border flex items-center justify-between gap-3 bg-white" style={{ borderColor: 'var(--border)' }}>
                    <img src={s.dataUrl} alt={s.label} className="h-12 object-contain" />
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-slate-600">{s.label}</span>
                      <button onClick={() => onDeleteSignature(s.id)} className="text-red-500 bg-transparent border-0 cursor-pointer"><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'request' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Request E-Signatures / Bulk Send</h2>
              <div><label className="glint-label">Recipient Name</label><input className="glint-input" value={recipName} onChange={(e) => setRecipName(e.target.value)} /></div>
              <div><label className="glint-label">Recipient Email</label><input className="glint-input" value={recipEmail} onChange={(e) => setRecipEmail(e.target.value)} /></div>
              <button
                onClick={() => {
                  if (!recipEmail.trim()) return;
                  onAddEnvelope({
                    id: `env-${Date.now()}`,
                    docName: activeDoc?.name || 'Agreement.pdf',
                    docPath: activeDoc?.path || '',
                    status: 'sent',
                    recipients: [{ name: recipName || 'Signer', email: recipEmail, order: 1, status: 'sent' }],
                    reminderDays: 3,
                    createdAt: new Date().toISOString(),
                    message: 'Please review and sign.',
                  });
                  setRecipName(''); setRecipEmail('');
                  notify('Envelope queued', 'E-signature envelope logged with reminder schedule.', 'success');
                }}
                className="btn-pill btn-pill-primary w-full"
              >
                <Send size={14} /> Create Signing Envelope
              </button>
              <div className="border-t pt-4 space-y-2" style={{ borderColor: 'var(--border)' }}>
                <label className="glint-label">Bulk Send Recipients (Name,Email per line)</label>
                <textarea className="glint-input min-h-[84px]" value={bulkCsv} onChange={(e) => setBulkCsv(e.target.value)} />
                <button
                  onClick={() => {
                    const rows = bulkCsv.split('\n').map((l) => l.split(',').map((x) => x.trim())).filter((r) => r.length >= 2);
                    rows.forEach(([n, em], idx) => onAddEnvelope({
                      id: `bulk-${Date.now()}-${idx}`,
                      docName: activeDoc?.name || 'Bulk Agreement.pdf',
                      docPath: activeDoc?.path || '',
                      status: 'sent',
                      recipients: [{ name: n, email: em, order: 1, status: 'sent' }],
                      reminderDays: 3,
                      createdAt: new Date().toISOString(),
                      message: 'Bulk send agreement.',
                    }));
                    notify('Bulk Send queued', `Created ${rows.length} individual signing envelopes.`, 'success');
                  }}
                  className="btn-pill btn-pill-blue w-full"
                >
                  Generate Bulk Envelopes
                </button>
              </div>
            </div>

            <div className="surface-card p-6 space-y-3">
              <h2 className="text-[15px] font-bold m-0">Tracking Dashboard ({envelopes.length})</h2>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {envelopes.length === 0 ? (
                  <p className="text-[12.5px] opacity-60 text-center py-8">No e-signature envelopes yet.</p>
                ) : (
                  envelopes.map((ev) => (
                    <div key={ev.id} className="p-3 rounded-xl border" style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)' }}>
                      <div className="flex items-center justify-between text-[12.5px] font-bold">
                        <span>{ev.docName}</span>
                        <span className="glint-badge glint-badge-gold uppercase text-[9.5px]">{ev.status}</span>
                      </div>
                      <div className="text-[11px] mt-1" style={{ color: 'var(--text-subtle)' }}>
                        {ev.recipients.map((r) => `${r.name} <${r.email}>`).join(', ')}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'certs' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-3">
              <h2 className="text-[15px] font-bold m-0">Create Cryptographic Digital ID (Ed25519)</h2>
              <div><label className="glint-label">Full Name (CN)</label><input className="glint-input" value={certName} onChange={(e) => setCertName(e.target.value)} /></div>
              <div><label className="glint-label">Email</label><input className="glint-input" value={certEmail} onChange={(e) => setCertEmail(e.target.value)} /></div>
              <div><label className="glint-label">Organization</label><input className="glint-input" value={certOrg} onChange={(e) => setCertOrg(e.target.value)} /></div>
              <button onClick={handleCreateCert} className="btn-pill btn-pill-primary w-full">Generate Ed25519 Keypair & ID</button>
            </div>

            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Certify & Verify Active PDF</h2>
              <select className="glint-input" value={selectedCert} onChange={(e) => setSelectedCert(e.target.value)}>
                <option value="">Select Digital ID…</option>
                {certificates.map((c) => (
                  <option key={c.id} value={c.id}>{c.commonName} ({c.fingerprint.slice(0, 14)}…)</option>
                ))}
              </select>
              <div className="flex gap-2">
                <button onClick={handleSignWithCert} className="btn-pill btn-pill-primary flex-1"><ShieldCheck size={14} /> Certify & Sign PDF</button>
                <button onClick={handleVerifyPdf} className="btn-pill btn-pill-blue flex-1">Verify Integrity</button>
              </div>
              {verifyResult && (
                <div
                  className="p-4 rounded-xl border text-[12px] space-y-1"
                  style={{
                    background: verifyResult.valid ? 'rgba(5,150,105,0.08)' : 'rgba(220,38,38,0.08)',
                    borderColor: verifyResult.valid ? 'rgba(5,150,105,0.3)' : 'rgba(220,38,38,0.3)',
                  }}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    {verifyResult.valid ? <CheckCircle2 size={15} className="text-emerald-600" /> : <AlertTriangle size={15} className="text-red-600" />}
                    {verifyResult.valid ? 'VALID SIGNATURE SEAL' : 'NOT VALID / UNSIGNED'}
                  </div>
                  <div>{verifyResult.message}</div>
                  <div className="opacity-70 text-[11px] font-mono break-all">SHA-256: {verifyResult.pdfSha256}</div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
