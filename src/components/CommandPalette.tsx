import React, { useEffect, useState } from 'react';
import { Command, Sparkles, ArrowRight, X } from 'lucide-react';
import { parsePromptEditCommand } from '../lib/aiLocal';
import type { NavRoute } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (r: NavRoute) => void;
  onExecuteAiCommand: (prompt: string) => void;
}

const QUICK_ACTIONS: { label: string; desc: string; route: NavRoute }[] = [
  { label: 'Create / Convert PDF', desc: 'Office, images, OCR, Web Capture, Portfolios', route: 'create' },
  { label: 'Edit & Design Studio', desc: 'Text/image edit, AI assistant, watermarks, 3D viewer, Express', route: 'edit' },
  { label: 'Organize Pages', desc: 'Merge, split, rotate, crop, reorder, bookmarks', route: 'organize' },
  { label: 'Forms & E-Signatures', desc: 'Auto-detect forms, calculated fields, Fill & Sign, Ed25519 certs', route: 'forms' },
  { label: 'Review, Spaces & Compare', desc: 'AI chat, Audio Overview, LAN shared review, side-by-side diff', route: 'review' },
  { label: 'Protect, Redact & Batch', desc: 'True redaction, Bates numbering, compress, PDF/A, Action Wizard', route: 'protect' },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose, onNavigate, onExecuteAiCommand }) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  if (!open) return null;

  const parsed = query.trim().length > 2 ? parsePromptEditCommand(query) : null;
  const filtered = QUICK_ACTIONS.filter(
    (a) =>
      a.label.toLowerCase().includes(query.toLowerCase()) ||
      a.desc.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 p-4 bg-black/45 backdrop-blur-sm" onClick={onClose}>
      <div
        className="surface-card w-full max-w-xl overflow-hidden"
        style={{ background: 'var(--surface-solid)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
          <Command size={16} style={{ color: 'var(--accent-primary)' }} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && parsed && parsed.action !== 'unknown') {
                onExecuteAiCommand(query);
                onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder='Type an AI edit ("watermark DRAFT", "rotate 90", "compress ultra") or jump…'
            className="flex-1 bg-transparent border-0 outline-none text-[14px]"
            style={{ color: 'var(--text)' }}
          />
          <button onClick={onClose} className="p-1 bg-transparent border-0 cursor-pointer" style={{ color: 'var(--text-subtle)' }}>
            <X size={15} />
          </button>
        </div>

        <div className="p-2 max-h-96 overflow-y-auto space-y-1">
          {parsed && parsed.action !== 'unknown' && (
            <button
              onClick={() => {
                onExecuteAiCommand(query);
                onClose();
              }}
              className="w-full flex items-center justify-between px-3.5 py-3 rounded-xl border text-left cursor-pointer transition"
              style={{ background: 'var(--amber-soft)', borderColor: 'rgba(180,107,21,0.3)', color: 'var(--amber-ink)' }}
            >
              <div className="flex items-center gap-3">
                <Sparkles size={16} />
                <div>
                  <div className="text-[13px] font-bold">Run AI Edit on Active PDF</div>
                  <div className="text-[11.5px] opacity-90">{parsed.summary}</div>
                </div>
              </div>
              <ArrowRight size={14} />
            </button>
          )}

          {filtered.map((item) => (
            <button
              key={item.route}
              onClick={() => {
                onNavigate(item.route);
                onClose();
              }}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-transparent border-0 text-left cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition"
              style={{ color: 'var(--text)' }}
            >
              <div>
                <div className="text-[13px] font-semibold">{item.label}</div>
                <div className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>{item.desc}</div>
              </div>
              <ArrowRight size={13} style={{ color: 'var(--text-subtle)' }} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
