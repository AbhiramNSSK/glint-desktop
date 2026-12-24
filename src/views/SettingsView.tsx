import React, { useEffect, useState } from 'react';
import { Cloud, Moon, Sun, Sparkles, FileCheck2, ExternalLink } from 'lucide-react';
import { api, isTauri } from '../lib/api';
import type { AppSettings, GoogleAccount } from '../types';

interface SettingsViewProps {
  settings: AppSettings;
  google: GoogleAccount;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenGoogle: () => void;
  notify?: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ settings, google, onUpdateSettings, onOpenGoogle, notify }) => {
  const [pdfStatus, setPdfStatus] = useState<{ registered: boolean; isDefault: boolean }>({ registered: false, isDefault: false });
  const [regBusy, setRegBusy] = useState(false);

  useEffect(() => {
    if (isTauri()) {
      api.pdfDefaultStatus().then(setPdfStatus).catch(() => {});
    }
  }, []);

  const handleSetDefault = async () => {
    setRegBusy(true);
    try {
      const msg = await api.registerDefaultPdf();
      const status = await api.pdfDefaultStatus().catch(() => ({ registered: true, isDefault: false }));
      setPdfStatus(status);
      notify?.('Glint registered as PDF handler', msg, 'success');
    } catch (e: any) {
      notify?.('Registration failed', String(e), 'error');
    } finally {
      setRegBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-3xl mx-auto space-y-6 pb-10">
        <div>
          <span className="glint-badge glint-badge-gold mb-2">Preferences & Identity</span>
          <h1 className="text-2xl font-extrabold m-0">Settings & About Glint</h1>
        </div>

        <section className="surface-card p-6 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: pdfStatus.isDefault ? 'rgba(5,150,105,0.12)' : 'var(--blue-soft)', color: pdfStatus.isDefault ? 'var(--accent-emerald)' : 'var(--accent-primary)' }}>
              <FileCheck2 size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-[14px]">Default Windows PDF App</span>
                <span className={`glint-badge text-[10px] ${pdfStatus.isDefault ? 'glint-badge-green' : pdfStatus.registered ? 'glint-badge-blue' : ''}`}>
                  {pdfStatus.isDefault ? 'Default' : pdfStatus.registered ? 'Registered' : 'Not Registered'}
                </span>
              </div>
              <div className="text-[12px]" style={{ color: 'var(--text-subtle)' }}>
                Register Glint for .pdf files and double-click opening from File Explorer
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleSetDefault} disabled={regBusy} className="btn-pill btn-pill-primary text-[12px]">
              {regBusy ? 'Registering…' : pdfStatus.registered ? 'Re-register & Open Settings' : 'Set as Default PDF App'}
            </button>
            {pdfStatus.registered && (
              <button onClick={() => api.openDefaultApps().catch(() => {})} className="btn-pill text-[12px]">
                <ExternalLink size={12} /> Windows Settings
              </button>
            )}
          </div>
        </section>

        <section className="surface-card p-6 space-y-4">
          <h2 className="text-[15px] font-bold m-0">Appearance & Workspace</h2>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`btn-pill py-3 ${settings.theme === 'light' ? 'btn-pill-primary' : ''}`}
            >
              <Sun size={15} /> Frosted Parchment (Light)
            </button>
            <button
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`btn-pill py-3 ${settings.theme === 'dark' ? 'btn-pill-primary' : ''}`}
            >
              <Moon size={15} /> Obsidian Dark
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="glint-label">Author / Reviewer Name</label>
              <input className="glint-input" value={settings.authorName} onChange={(e) => onUpdateSettings({ authorName: e.target.value })} />
            </div>
            <div>
              <label className="glint-label">Measurement Unit</label>
              <select className="glint-input" value={settings.defaultUnit} onChange={(e) => onUpdateSettings({ defaultUnit: e.target.value as any })}>
                <option value="mm">Millimeters (mm)</option>
                <option value="cm">Centimeters (cm)</option>
                <option value="in">Inches (in)</option>
                <option value="pt">PDF Points (pt)</option>
              </select>
            </div>
          </div>
        </section>

        <section className="surface-card p-6 space-y-4">
          <h2 className="text-[15px] font-bold m-0 flex items-center gap-2"><Sparkles size={16} className="text-amber-500" /> AI Assistant Provider</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="glint-label">Engine</label>
              <select className="glint-input" value={settings.aiProvider} onChange={(e) => onUpdateSettings({ aiProvider: e.target.value as any })}>
                <option value="offline">Glint Local Engine (100% Offline & Free)</option>
                <option value="ollama">Ollama (Local LLM Server)</option>
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI API</option>
              </select>
            </div>
            <div>
              <label className="glint-label">Model Name</label>
              <input className="glint-input" value={settings.aiModel} onChange={(e) => onUpdateSettings({ aiModel: e.target.value })} />
            </div>
          </div>
          {settings.aiProvider === 'ollama' && (
            <div>
              <label className="glint-label">Ollama URL</label>
              <input className="glint-input" value={settings.ollamaUrl} onChange={(e) => onUpdateSettings({ ollamaUrl: e.target.value })} />
            </div>
          )}
          {(settings.aiProvider === 'gemini' || settings.aiProvider === 'openai') && (
            <div>
              <label className="glint-label">API Key (stored only locally on your PC)</label>
              <input className="glint-input" type="password" value={settings.aiApiKey} onChange={(e) => onUpdateSettings({ aiApiKey: e.target.value })} />
            </div>
          )}
        </section>

        <section className="surface-card p-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Cloud size={22} style={{ color: 'var(--accent-primary)' }} />
            <div>
              <div className="font-bold text-[14px]">Google Sign-In & Drive Sync</div>
              <div className="text-[12px]" style={{ color: 'var(--text-subtle)' }}>
                {google.connected ? `Connected as ${google.email}` : 'Not connected (Local-First Vault active)'}
              </div>
            </div>
          </div>
          <button onClick={onOpenGoogle} className="btn-pill btn-pill-primary">Manage Sync</button>
        </section>

        <section className="surface-card p-6 flex items-center gap-5">
          <img src="/glint-logo.png" alt="Glint" className="w-16 h-16 rounded-2xl border shrink-0" style={{ borderColor: 'var(--border)' }} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-extrabold m-0">Glint Desktop Studio</h2>
              <span className="glint-badge glint-badge-gold text-[10px]">v1.0.0 MIT</span>
            </div>
            <p className="text-[12.5px] m-0 mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Inspired by <strong>Hemvar · Glint</strong> (hemvar.pages.dev). Rebuilt for desktop with Rust, Tauri v2, lopdf, Ed25519 cryptography, Windows WinRT OCR, Three.js, and bundled pdf.js — 100% open source and free forever.
            </p>
          </div>
          <img src="/hemvar-logo.png" alt="Hemvar" className="w-14 h-14 rounded-xl border shrink-0 hidden sm:block" style={{ borderColor: 'var(--border)' }} />
        </section>
      </div>
    </div>
  );
};
