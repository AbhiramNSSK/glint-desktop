import React from 'react';
import {
  FolderOpen,
  Moon,
  Plus,
  Search,
  Sun,
  X,
  FileText,
  Cloud,
  RefreshCw,
  Menu,
} from 'lucide-react';
import type { GoogleAccount, OpenDocument } from '../types';

interface TopBarProps {
  docs: OpenDocument[];
  activeDocId: string | null;
  onSelectDoc: (id: string) => void;
  onCloseDoc: (id: string) => void;
  onOpenFile: () => void;
  onNewBlank: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenCommand: () => void;
  google: GoogleAccount;
  onOpenGoogle: () => void;
  showMenuButton?: boolean;
  onToggleSidebarDrawer?: () => void;
  busy?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  docs,
  activeDocId,
  onSelectDoc,
  onCloseDoc,
  onOpenFile,
  onNewBlank,
  theme,
  onToggleTheme,
  onOpenCommand,
  google,
  onOpenGoogle,
  showMenuButton,
  onToggleSidebarDrawer,
  busy,
}) => {
  return (
    <header
      className="h-12 sm:h-14 shrink-0 flex items-center gap-1.5 sm:gap-2 px-2 sm:px-4 border-b select-none"
      style={{
        background: 'var(--topbar-bg)',
        backdropFilter: 'blur(20px) saturate(150%)',
        borderColor: 'var(--border)',
      }}
    >
      {showMenuButton && (
        <button
          onClick={onToggleSidebarDrawer}
          title="Open navigation menu"
          className="w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition shrink-0"
          style={{ background: 'var(--surface)', borderColor: 'var(--border)', color: 'var(--text)' }}
        >
          <Menu size={15} />
        </button>
      )}
      {/* Document Tabs */}
      <div className="flex-1 flex items-center gap-1.5 overflow-x-auto min-w-0 py-1">
        {docs.length === 0 ? (
          <div className="flex items-center gap-2 text-[12.5px] font-medium px-2" style={{ color: 'var(--text-subtle)' }}>
            <span>Ready</span>
            <span className="opacity-40">·</span>
            <span>Open or drop any PDF to begin</span>
          </div>
        ) : (
          docs.map((doc) => {
            const active = doc.id === activeDocId;
            return (
              <div
                key={doc.id}
                onClick={() => onSelectDoc(doc.id)}
                className="group flex items-center gap-2 rounded-full pl-3 pr-2 py-1 text-[12px] font-semibold cursor-pointer border transition max-w-[220px] shrink-0"
                style={{
                  background: active ? 'var(--surface-solid)' : 'var(--surface-muted)',
                  borderColor: active ? 'var(--accent-primary)' : 'var(--border)',
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                  boxShadow: active ? '0 4px 12px rgba(37,99,235,0.12)' : 'none',
                }}
              >
                <FileText size={12.5} style={{ color: active ? 'var(--accent-primary)' : 'var(--text-subtle)' }} className="shrink-0" />
                <span className="truncate">{doc.name}</span>
                {doc.modified && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseDoc(doc.id);
                  }}
                  className="p-0.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 bg-transparent border-0 cursor-pointer"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  <X size={11} />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-2 shrink-0">
        {busy && (
          <div className="glint-badge glint-badge-blue">
            <RefreshCw size={11} className="animate-spin" /> Processing…
          </div>
        )}
        <button
          onClick={onOpenCommand}
          className="btn-pill px-2.5 sm:px-3 text-[12px] min-h-[32px] py-1"
          title="Command Palette & AI Edit (Ctrl+K)"
        >
          <Search size={13} />
          <span className="hidden lg:inline">AI Command</span>
          <kbd className="hidden xl:inline text-[10px] px-1.5 py-0.5 rounded border ml-1 opacity-70" style={{ borderColor: 'var(--border-strong)' }}>
            Ctrl+K
          </kbd>
        </button>

        <button onClick={onNewBlank} className="hidden sm:inline-flex btn-pill px-2.5 sm:px-3 text-[12px] min-h-[32px] py-1" title="Create blank PDF">
          <Plus size={13} />
          <span className="hidden md:inline">New</span>
        </button>

        <button onClick={onOpenFile} className="btn-pill btn-pill-primary px-2.5 sm:px-3.5 text-[12px] min-h-[32px] py-1">
          <FolderOpen size={13} />
          <span className="hidden sm:inline">Open PDF</span>
        </button>

        <button
          onClick={onToggleTheme}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-full border flex items-center justify-center cursor-pointer transition"
          style={{ background: 'var(--surface)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
          title={`Switch to ${theme === 'light' ? 'Obsidian Dark' : 'Frosted Light'}`}
        >
          {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
        </button>

        <button
          onClick={onOpenGoogle}
          className="hidden sm:flex w-8 h-8 sm:w-9 sm:h-9 rounded-full border items-center justify-center cursor-pointer transition overflow-hidden"
          style={{
            background: google.connected ? 'rgba(5,150,105,0.12)' : 'var(--surface)',
            borderColor: google.connected ? 'rgba(5,150,105,0.35)' : 'var(--border-strong)',
            color: google.connected ? 'var(--accent-emerald)' : 'var(--text-muted)',
          }}
          title={google.connected ? `Synced as ${google.email}` : 'Sign in with Google'}
        >
          {google.picture ? (
            <img src={google.picture} alt="" className="w-full h-full object-cover" />
          ) : (
            <Cloud size={14} />
          )}
        </button>
      </div>
    </header>
  );
};
