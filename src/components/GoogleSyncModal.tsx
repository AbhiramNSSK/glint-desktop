import React, { useEffect, useState } from 'react';
import { Cloud, CloudOff, Download, RefreshCw, Upload, X, CheckCircle2, FileText } from 'lucide-react';
import { api, formatBytes } from '../lib/api';
import { AUTH_BRIDGE_URL } from '../lib/firebaseConfig';
import type { AppSettings, GlintStore, GoogleAccount, OpenDocument } from '../types';

interface GoogleSyncModalProps {
  open: boolean;
  onClose: () => void;
  google: GoogleAccount;
  settings: AppSettings;
  activeDoc: OpenDocument | null;
  store?: GlintStore;
  onRestoreStore?: (s: GlintStore) => void;
  onUpdateGoogle: (g: GoogleAccount) => void;
  onUpdateSettings: (s: Partial<AppSettings>) => void;
  notify: (title: string, description?: string, kind?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const GoogleSyncModal: React.FC<GoogleSyncModalProps> = ({
  open,
  onClose,
  google,
  activeDoc,
  store,
  onRestoreStore,
  onUpdateGoogle,
  notify,
}) => {
  const [loading, setLoading] = useState(false);
  const [cloudFiles, setCloudFiles] = useState<{ id: string; name: string; size?: string; updated?: string }[]>([]);

  useEffect(() => {
    if (open && google.connected) {
      api.fbListPdfs().then(setCloudFiles).catch(() => {});
    }
  }, [open, google.connected]);

  if (!open) return null;

  const handleOneClickSignIn = async () => {
    setLoading(true);
    try {
      const res = await api.fbSignIn(AUTH_BRIDGE_URL);
      onUpdateGoogle({
        connected: res.connected,
        email: res.email,
        name: res.name,
        picture: res.picture,
        lastSyncAt: new Date().toISOString(),
        mode: 'google_oauth',
        syncedFilesCount: 0,
      });
      notify('Signed in with Google', `Welcome back, ${res.name}! Cloud sync is active.`, 'success');
      // Pull existing synced vault if available
      const remote = await api.fbPullVault().catch(() => null);
      if (remote && onRestoreStore) {
        onRestoreStore(remote);
        notify('Cloud vault restored', 'Synced your notes, stamps, signatures, and Spaces.', 'info');
      }
      const files = await api.fbListPdfs().catch(() => []);
      setCloudFiles(files);
    } catch (e: any) {
      notify('Google Sign-In failed', String(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await api.fbSignOut().catch(() => {});
    onUpdateGoogle({
      connected: false,
      email: '',
      name: '',
      picture: undefined,
      mode: 'local_only',
      syncedFilesCount: 0,
    });
    setCloudFiles([]);
    notify('Signed out', 'Switched back to local offline vault.', 'info');
  };

  const handlePushVault = async () => {
    if (!store) return;
    setLoading(true);
    try {
      const ts = await api.fbPushVault(store);
      onUpdateGoogle({ ...google, lastSyncAt: ts });
      notify('Synced to Google Cloud', 'Recents, signatures, stamps, annotations, and Spaces backed up.', 'success');
    } catch (e: any) {
      notify('Sync failed', String(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePullVault = async () => {
    setLoading(true);
    try {
      const remote = await api.fbPullVault();
      if (remote && onRestoreStore) {
        onRestoreStore(remote);
        notify('Pulled from Cloud', 'Restored your latest synced Glint workspace.', 'success');
      } else {
        notify('No cloud backup yet', 'Click "Backup Vault" first to save your workspace.', 'info');
      }
    } catch (e: any) {
      notify('Pull failed', String(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleUploadActive = async () => {
    if (!activeDoc?.path) return;
    setLoading(true);
    try {
      await api.fbUploadPdf(activeDoc.path);
      notify('PDF synced to Cloud', `"${activeDoc.name}" uploaded to your private Glint Cloud vault.`, 'success');
      const files = await api.fbListPdfs().catch(() => []);
      setCloudFiles(files);
      onUpdateGoogle({ ...google, lastSyncAt: new Date().toISOString(), syncedFilesCount: files.length });
    } catch (e: any) {
      notify('Upload failed', String(e), 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm">
      <div className="surface-card w-full max-w-xl overflow-hidden" style={{ background: 'var(--surface-solid)' }}>
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-3">
            <img src="/glint-logo.png" alt="Glint" className="w-9 h-9 rounded-xl border" style={{ borderColor: 'var(--border)' }} />
            <div>
              <h2 className="text-[16px] font-bold m-0">Google Sign-In & Cloud Sync</h2>
              <p className="text-[12px] m-0" style={{ color: 'var(--text-subtle)' }}>
                One-click sign-in via Firebase — no setup or Client IDs needed
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-black/5 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text-muted)' }}>
            <X size={16} />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {google.connected ? (
            <>
              <div className="flex items-center justify-between p-4 rounded-2xl border" style={{ background: 'rgba(5,150,105,0.08)', borderColor: 'rgba(5,150,105,0.28)' }}>
                <div className="flex items-center gap-3">
                  {google.picture ? (
                    <img src={google.picture} alt="" className="w-11 h-11 rounded-full" />
                  ) : (
                    <CheckCircle2 size={28} style={{ color: 'var(--accent-emerald)' }} />
                  )}
                  <div>
                    <div className="font-bold text-[14px]">{google.name}</div>
                    <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>{google.email}</div>
                  </div>
                </div>
                <button onClick={handleSignOut} className="btn-pill btn-pill-danger text-[12px]">
                  <CloudOff size={13} /> Sign Out
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button onClick={handlePushVault} disabled={loading} className="btn-pill btn-pill-primary">
                  <Upload size={13} /> Backup Vault
                </button>
                <button onClick={handlePullVault} disabled={loading} className="btn-pill btn-pill-blue">
                  <Download size={13} /> Restore Vault
                </button>
              </div>

              <div className="flex items-center justify-between pt-1">
                <h3 className="text-[13px] font-bold m-0">Your Synced PDFs ({cloudFiles.length})</h3>
                <div className="flex gap-2">
                  <button
                    onClick={() => api.fbListPdfs().then(setCloudFiles).catch(() => {})}
                    className="btn-pill text-[11.5px] px-3"
                  >
                    <RefreshCw size={12} /> Refresh
                  </button>
                  {activeDoc && (
                    <button onClick={handleUploadActive} disabled={loading} className="btn-pill btn-pill-accent text-[11.5px] px-3">
                      <Upload size={12} /> Upload Active PDF
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                {cloudFiles.length === 0 ? (
                  <div className="text-center py-8 text-[12.5px] rounded-xl border border-dashed" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-subtle)' }}>
                    No PDFs uploaded yet. Click "Upload Active PDF" to sync to your private vault.
                  </div>
                ) : (
                  cloudFiles.map((f) => (
                    <div key={f.id} className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border" style={{ borderColor: 'var(--border)', background: 'var(--surface-muted)' }}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText size={14} style={{ color: 'var(--accent-primary)' }} />
                        <span className="text-[12.5px] font-semibold truncate">{f.name}</span>
                      </div>
                      <span className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                        {f.size ? formatBytes(Number(f.size)) : 'Synced'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="text-center py-6 space-y-5">
              <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center border" style={{ background: 'var(--blue-soft)', borderColor: 'rgba(37,99,235,0.2)', color: 'var(--accent-primary)' }}>
                <Cloud size={30} />
              </div>
              <div className="space-y-1.5 max-w-sm mx-auto">
                <h3 className="text-[18px] font-extrabold m-0">Sign in seamlessly with Google</h3>
                <p className="text-[13px] m-0 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  Sync your recent files, signatures, stamps, annotations, PDF Spaces, and documents across your devices — securely encrypted per user.
                </p>
              </div>
              <button
                onClick={handleOneClickSignIn}
                disabled={loading}
                className="btn-pill btn-pill-primary px-7 py-3 text-[14px] mx-auto"
              >
                {loading ? (
                  <RefreshCw size={16} className="animate-spin" />
                ) : (
                  <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z" />
                  </svg>
                )}
                {loading ? 'Finish sign-in in your browser…' : 'Continue with Google'}
              </button>
              <div className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Powered by Firebase Authentication · Private per-account rules · Works offline anytime
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
