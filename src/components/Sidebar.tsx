import React from 'react';
import {
  FilePlus2,
  Home,
  Layers,
  MessageSquareText,
  PenTool,
  Settings,
  ShieldCheck,
  Sparkles,
  FileText,
  Cloud,
  CloudOff,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { GoogleAccount, NavRoute } from '../types';

interface SidebarProps {
  route: NavRoute;
  setRoute: (r: NavRoute) => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  width: number;
  setWidth: (w: number) => void;
  overlayMode?: boolean;
  onCloseOverlay?: () => void;
  google: GoogleAccount;
  onOpenGoogle: () => void;
  hasActiveDoc: boolean;
}

const NAV_ITEMS: { id: NavRoute; label: string; sub?: string; icon: React.ComponentType<any>; accent?: string }[] = [
  { id: 'home', label: 'Home', sub: 'Library & recents', icon: Home },
  { id: 'workspace', label: 'Studio Viewer', sub: 'Read, markup & edit', icon: FileText },
  { id: 'create', label: 'Create & Convert', sub: 'OCR, Office, Web, Export', icon: FilePlus2, accent: '#2563eb' },
  { id: 'edit', label: 'Edit & Design', sub: 'AI edit, 3D, Express', icon: Sparkles, accent: '#d97706' },
  { id: 'organize', label: 'Organize Pages', sub: 'Merge, split, crop, tree', icon: Layers, accent: '#0d9488' },
  { id: 'forms', label: 'Forms & E-Sign', sub: 'Fields, bulk, certs', icon: PenTool, accent: '#7c3aed' },
  { id: 'review', label: 'Review & AI', sub: 'Chat, Spaces, diff', icon: MessageSquareText, accent: '#059669' },
  { id: 'protect', label: 'Protect & Auto', sub: 'Redact, Bates, batch', icon: ShieldCheck, accent: '#dc2626' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  route,
  setRoute,
  collapsed,
  setCollapsed,
  width,
  setWidth,
  overlayMode = false,
  onCloseOverlay,
  google,
  onOpenGoogle,
}) => {
  const [dragging, setDragging] = React.useState(false);

  const handleResizeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (overlayMode) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = collapsed ? 64 : width;
    setDragging(true);
    document.body.classList.add('glint-is-resizing');

    const onMove = (ev: PointerEvent) => {
      const next = startW + (ev.clientX - startX);
      if (next < 118) {
        setCollapsed(true);
      } else {
        setCollapsed(false);
        setWidth(Math.max(176, Math.min(360, next)));
      }
    };

    const onUp = () => {
      setDragging(false);
      document.body.classList.remove('glint-is-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div className="flex h-full shrink-0">
    <aside
      className={`flex flex-col h-full shrink-0 select-none border-r ${dragging ? '' : 'transition-[width] duration-150'}`}
      style={{
        width: overlayMode ? 248 : collapsed ? 64 : width,
        background: overlayMode ? 'var(--surface-solid)' : 'var(--sidebar-bg)',
        backdropFilter: 'blur(20px) saturate(150%)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Brand header with official Glint logo */}
      <div className="flex items-center justify-between px-4 h-16 shrink-0 border-b" style={{ borderColor: 'var(--border)' }}>
        <button
          onClick={() => setRoute('home')}
          className="flex items-center gap-3 text-left min-w-0 bg-transparent border-0 cursor-pointer p-0"
        >
          <img
            src="/glint-logo.png"
            alt="Glint logo"
            className="w-9 h-9 rounded-xl shadow-sm shrink-0 object-cover border"
            style={{ borderColor: 'var(--border)' }}
          />
          {!collapsed && (
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-[17px] tracking-tight leading-none" style={{ color: 'var(--text)' }}>
                  Glint
                </span>
                <span className="glint-badge glint-badge-gold text-[9px] py-0 px-1.5">PRO OSS</span>
              </div>
              <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-subtle)' }}>
                Rust PDF Studio
              </div>
            </div>
          )}
        </button>
        {(!collapsed || overlayMode) && (
          <button
            onClick={() => (overlayMode ? onCloseOverlay?.() : setCollapsed(true))}
            title={overlayMode ? 'Close navigation' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition bg-transparent border-0 cursor-pointer"
            style={{ color: 'var(--text-subtle)' }}
          >
            <ChevronLeft size={15} />
          </button>
        )}
      </div>

      {collapsed && !overlayMode && (
        <button
          onClick={() => setCollapsed(false)}
          title="Expand sidebar"
          className="mx-auto mt-2 p-1.5 rounded-lg hover:bg-black/5 transition bg-transparent border-0 cursor-pointer"
          style={{ color: 'var(--text-subtle)' }}
        >
          <ChevronRight size={15} />
        </button>
      )}

      {/* Main Nav */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {!collapsed && (
          <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: 'var(--text-subtle)' }}>
            Workspace
          </div>
        )}
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = route === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setRoute(item.id)}
              title={collapsed ? item.label : undefined}
              className="w-full flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-all text-left cursor-pointer border"
              style={{
                background: active ? 'var(--pill-active-bg)' : 'transparent',
                color: active ? 'var(--pill-active-text)' : 'var(--text)',
                borderColor: active ? 'transparent' : 'transparent',
              }}
            >
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition"
                style={{
                  background: active
                    ? 'rgba(255,255,255,0.14)'
                    : item.accent
                    ? `${item.accent}18`
                    : 'var(--surface-muted)',
                  color: active ? 'var(--pill-active-text)' : item.accent || 'var(--text-muted)',
                }}
              >
                <Icon size={15} strokeWidth={2.1} />
              </div>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold leading-tight truncate">{item.label}</div>
                  {item.sub && (
                    <div
                      className="text-[10.5px] truncate mt-0.5"
                      style={{ color: active ? 'rgba(255,255,255,0.68)' : 'var(--text-subtle)' }}
                    >
                      {item.sub}
                    </div>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom section: Google Sync + Settings */}
      <div className="p-2.5 border-t space-y-1.5 shrink-0" style={{ borderColor: 'var(--border)' }}>
        <button
          onClick={onOpenGoogle}
          className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 border text-left transition cursor-pointer"
          style={{
            background: google.connected ? 'rgba(5, 150, 105, 0.08)' : 'var(--surface-muted)',
            borderColor: google.connected ? 'rgba(5, 150, 105, 0.28)' : 'var(--border)',
            color: 'var(--text)',
          }}
        >
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ color: google.connected ? 'var(--accent-emerald)' : 'var(--text-subtle)' }}
          >
            {google.connected ? <Cloud size={15} /> : <CloudOff size={15} />}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-semibold truncate">
                {google.connected ? google.name || 'Google Synced' : 'Google Sync'}
              </div>
              <div className="text-[10px] truncate" style={{ color: 'var(--text-subtle)' }}>
                {google.connected ? google.email : 'Connect Drive OAuth'}
              </div>
            </div>
          )}
        </button>

        <button
          onClick={() => {
            setRoute('settings');
            if (overlayMode) onCloseOverlay?.();
          }}
          className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 border text-left transition cursor-pointer"
          style={{
            background: route === 'settings' ? 'var(--pill-active-bg)' : 'transparent',
            color: route === 'settings' ? 'var(--pill-active-text)' : 'var(--text-muted)',
            borderColor: 'transparent',
          }}
        >
          <Settings size={15} className="shrink-0 ml-1" />
          {!collapsed && <span className="text-[12.5px] font-semibold">Settings & About</span>}
        </button>
      </div>
    </aside>
    {!overlayMode && (
      <div
        className="glint-resizer"
        data-dragging={dragging ? 'true' : undefined}
        title="Drag to resize navigation · Double-click to reset"
        onPointerDown={handleResizeDown}
        onDoubleClick={() => {
          setCollapsed(false);
          setWidth(232);
        }}
      />
    )}
    </div>
  );
};
