import React from 'react';
import {
  FilePlus2,
  FolderOpen,
  Layers,
  MessageSquareText,
  PenTool,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  Clock,
  FileText,
  Cloud,
  Star,
} from 'lucide-react';
import { formatBytes } from '../lib/api';
import type { GoogleAccount, NavRoute, RecentFile } from '../types';

interface HomeViewProps {
  recents: RecentFile[];
  google: GoogleAccount;
  onOpenFile: () => void;
  onOpenRecent: (path: string) => void;
  onNewBlank: () => void;
  onNavigate: (r: NavRoute) => void;
  onOpenGoogle: () => void;
}

const SUITES: {
  route: NavRoute;
  eyebrow: string;
  title: string;
  desc: string;
  icon: React.ComponentType<any>;
  color: string;
}[] = [
  {
    route: 'create',
    eyebrow: 'Suite 01',
    title: 'Create & Convert',
    desc: 'Office & image to PDF, Scan & OCR, Web Capture, Export to DOCX/XLSX/PPTX/PS, Portfolios & Distiller.',
    icon: FilePlus2,
    color: '#2563eb',
  },
  {
    route: 'edit',
    eyebrow: 'Suite 02',
    title: 'Edit & Design',
    desc: 'Text & image edits, Prompt-based AI editing, headers, watermarks, links, 3D CAD viewer & Express studio.',
    icon: Sparkles,
    color: '#d97706',
  },
  {
    route: 'organize',
    eyebrow: 'Suite 03',
    title: 'Organize Pages',
    desc: 'Merge, split by count/size/bookmarks, insert/extract/replace/delete, rotate, crop & outline trees.',
    icon: Layers,
    color: '#0d9488',
  },
  {
    route: 'forms',
    eyebrow: 'Suite 04',
    title: 'Forms & E-Sign',
    desc: 'Auto-detect forms, formulas, Fill & Sign, bulk send, web form export & Ed25519 digital certificates.',
    icon: PenTool,
    color: '#7c3aed',
  },
  {
    route: 'review',
    eyebrow: 'Suite 05',
    title: 'Review, Spaces & AI',
    desc: 'Cited PDF chat, PDF Spaces, Audio Overviews, markups, live LAN shared review, stamps & file diff.',
    icon: MessageSquareText,
    color: '#059669',
  },
  {
    route: 'protect',
    eyebrow: 'Suite 06',
    title: 'Protect & Automate',
    desc: 'True permanent redaction, metadata wipe, Bates numbering, optimize, WCAG/PDF-A, Action Wizard & GIS.',
    icon: ShieldCheck,
    color: '#dc2626',
  },
];

export const HomeView: React.FC<HomeViewProps> = ({
  recents,
  google,
  onOpenFile,
  onOpenRecent,
  onNewBlank,
  onNavigate,
  onOpenGoogle,
}) => {
  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-6xl mx-auto space-y-8 pb-10">
        {/* Hemvar-Glint Signature Hero Card */}
        <section className="surface-card p-7 md:p-9 relative overflow-hidden">
          <div
            className="absolute -right-24 -top-24 w-72 h-72 rounded-full pointer-events-none opacity-25 blur-3xl"
            style={{ background: 'radial-gradient(circle, #d97706, transparent 70%)' }}
          />
          <div className="relative flex flex-col lg:flex-row lg:items-center gap-7 justify-between">
            <div className="flex items-start gap-5 max-w-2xl">
              <img
                src="/glint-logo.png"
                alt="Glint Logo"
                className="w-16 h-16 md:w-20 md:h-20 rounded-2xl shadow-md shrink-0 border"
                style={{ borderColor: 'var(--border)' }}
              />
              <div>
                <div className="flex items-center gap-2 mb-2 flex-wrap">
                  <span className="glint-badge glint-badge-blue">Desktop PDF Studio · Rust Engine</span>
                  <span className="glint-badge glint-badge-gold">100% Open Source & Free</span>
                </div>
                <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight leading-[1.1] m-0">
                  Every PDF tool,{' '}
                  <span className="font-editorial italic font-normal text-[1.18em]" style={{ color: 'var(--accent-amber)' }}>
                    effortlessly smooth.
                  </span>
                </h1>
                <p className="text-[14px] leading-relaxed mt-3 mb-0" style={{ color: 'var(--text-muted)' }}>
                  Create, OCR, edit, organize, e-sign, compare, truly redact, automate, and sync your documents with
                  Google Drive — powered natively by Rust without bloat or subscriptions.
                </p>
                <div className="flex flex-wrap items-center gap-2.5 mt-5">
                  <button onClick={onOpenFile} className="btn-pill btn-pill-primary px-5">
                    <FolderOpen size={14} /> Open PDF
                  </button>
                  <button onClick={onNewBlank} className="btn-pill px-4">
                    <FilePlus2 size={14} /> New Document
                  </button>
                  <button onClick={onOpenGoogle} className="btn-pill btn-pill-accent px-4">
                    <Cloud size={14} /> {google.connected ? `Synced · ${google.name}` : 'Connect Google Sync'}
                  </button>
                </div>
              </div>
            </div>

            {/* Compact stats card */}
            <div className="grid grid-cols-2 gap-3 shrink-0 lg:w-64">
              {[
                { label: 'Core Engine', value: 'Rust 1.100' },
                { label: 'Recent Files', value: String(recents.length) },
                { label: 'Tool Suites', value: '6 Complete' },
                { label: 'Privacy', value: 'Local-First' },
              ].map((s) => (
                <div
                  key={s.label}
                  className="p-3.5 rounded-2xl border"
                  style={{ background: 'var(--surface-muted)', borderColor: 'var(--border)' }}
                >
                  <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-subtle)' }}>
                    {s.label}
                  </div>
                  <div className="text-[15px] font-extrabold mt-1" style={{ color: 'var(--text)' }}>
                    {s.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* All 6 Tool Suites Grid */}
        <section>
          <div className="flex items-end justify-between mb-4">
            <div>
              <h2 className="text-[18px] font-bold m-0">All-in-One Studio Suites</h2>
              <p className="text-[12.5px] m-0 mt-0.5" style={{ color: 'var(--text-subtle)' }}>
                Full Acrobat Pro & Studio parity, cleanly organized for fast daily work
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {SUITES.map((s) => {
              const Icon = s.icon;
              return (
                <button
                  key={s.route}
                  onClick={() => onNavigate(s.route)}
                  className="surface-card surface-card-interactive p-5 text-left flex flex-col gap-3 cursor-pointer"
                >
                  <div className="flex items-center justify-between w-full">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center"
                      style={{ background: `${s.color}16`, color: s.color }}
                    >
                      <Icon size={19} strokeWidth={2.1} />
                    </div>
                    <span className="glint-badge text-[10px]">{s.eyebrow}</span>
                  </div>
                  <div>
                    <div className="text-[15px] font-bold" style={{ color: 'var(--text)' }}>
                      {s.title}
                    </div>
                    <div className="text-[12.5px] leading-relaxed mt-1" style={{ color: 'var(--text-muted)' }}>
                      {s.desc}
                    </div>
                  </div>
                  <div className="mt-auto pt-1 flex items-center gap-1.5 text-[12px] font-bold" style={{ color: s.color }}>
                    Open Suite <ArrowRight size={13} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Recent Documents */}
        <section className="surface-card p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <Clock size={16} style={{ color: 'var(--accent-primary)' }} />
              <h2 className="text-[15px] font-bold m-0">Recent Documents</h2>
            </div>
            <button onClick={onOpenFile} className="btn-pill text-[11.5px] px-3">
              Browse PC
            </button>
          </div>
          {recents.length === 0 ? (
            <div
              onClick={onOpenFile}
              className="border border-dashed rounded-2xl py-10 text-center cursor-pointer transition hover:border-blue-500"
              style={{ borderColor: 'var(--border-strong)', background: 'var(--surface-muted)' }}
            >
              <FileText size={28} className="mx-auto mb-2 opacity-50" style={{ color: 'var(--accent-primary)' }} />
              <div className="text-[13.5px] font-semibold">No recent documents yet</div>
              <div className="text-[12px] mt-0.5" style={{ color: 'var(--text-subtle)' }}>
                Click here to open a PDF, or create a fresh one from the Create & Convert suite.
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {recents.slice(0, 8).map((r) => (
                <button
                  key={r.path}
                  onClick={() => onOpenRecent(r.path)}
                  className="flex items-center justify-between p-3.5 rounded-xl border text-left cursor-pointer transition hover:border-blue-500"
                  style={{ background: 'var(--surface-solid)', borderColor: 'var(--border)', color: 'var(--text)' }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'var(--blue-soft)', color: 'var(--accent-primary)' }}>
                      <FileText size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-bold truncate flex items-center gap-1.5">
                        {r.name}
                        {r.starred && <Star size={11} className="fill-amber-400 text-amber-400 shrink-0" />}
                      </div>
                      <div className="text-[11px] truncate" style={{ color: 'var(--text-subtle)' }}>
                        {r.pageCount} pages · {formatBytes(r.sizeBytes)} · {new Date(r.lastOpened).toLocaleDateString()}
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={14} style={{ color: 'var(--text-subtle)' }} className="shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
