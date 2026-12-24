import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Sparkles,
  Droplets,
  Heading,
  Paperclip,
  Box,
  LayoutTemplate,
  Type,
  Wand2,
} from 'lucide-react';
import { api, hexToRgbNorm, pickFiles, pickSaveFile } from '../lib/api';
import { parsePromptEditCommand } from '../lib/aiLocal';
import type { OpenDocument } from '../types';

interface EditDesignViewProps {
  activeDoc: OpenDocument | null;
  onOpenPath: (path: string) => void;
  notify: (t: string, d?: string, k?: 'info' | 'success' | 'warning' | 'error') => void;
}

type Tab = 'ai' | 'watermark' | 'hf' | 'attach' | '3d' | 'express';

export const EditDesignView: React.FC<EditDesignViewProps> = ({ activeDoc, onOpenPath, notify }) => {
  const [tab, setTab] = useState<Tab>('ai');

  // Prompt AI Edit
  const [prompt, setPrompt] = useState('Add diagonal watermark "CONFIDENTIAL"');
  const [aiLog, setAiLog] = useState<string[]>([]);

  // Watermark
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmOpacity, setWmOpacity] = useState(0.22);
  const [wmAngle, setWmAngle] = useState(40);
  const [wmSize, setWmSize] = useState(56);
  const [wmColor, setWmColor] = useState('#b46b15');

  // Header/Footer
  const [hLeft, setHLeft] = useState('');
  const [hCenter, setHCenter] = useState('Glint Document');
  const [hRight, setHRight] = useState('<<date>>');
  const [fLeft, setFLeft] = useState('Confidential');
  const [fCenter, setFCenter] = useState('Page <<page>> of <<total>>');
  const [fRight, setFRight] = useState('');

  // Metadata
  const [metaTitle, setMetaTitle] = useState('');
  const [metaAuthor, setMetaAuthor] = useState('');
  const [metaSubject, setMetaSubject] = useState('');

  // 3D CAD viewer
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [meshType, setMeshType] = useState<'torus' | 'cube' | 'cylinder' | 'sphere'>('torus');

  // Express Design Studio
  const [expressTemplate, setExpressTemplate] = useState<'deck' | 'flyer' | 'social' | 'report'>('deck');
  const [expressHeadline, setExpressHeadline] = useState('Quarterly Strategy Report');
  const [expressSub, setExpressSub] = useState('Designed directly from your PDF inside Glint Studio');
  const [expressAccent, setExpressAccent] = useState('#2563eb');

  useEffect(() => {
    if (tab !== '3d' || !mountRef.current) return;
    const el = mountRef.current;
    el.innerHTML = '';
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a');
    const camera = new THREE.PerspectiveCamera(45, el.clientWidth / Math.max(el.clientHeight, 1), 0.1, 100);
    camera.position.set(0, 1.4, 4.2);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);

    const light = new THREE.DirectionalLight('#ffffff', 1.8);
    light.position.set(3, 5, 4);
    scene.add(light);
    scene.add(new THREE.AmbientLight('#fef3c7', 0.6));
    scene.add(new THREE.GridHelper(10, 10, '#334155', '#1e293b'));

    const geo =
      meshType === 'cube'
        ? new THREE.BoxGeometry(1.6, 1.6, 1.6)
        : meshType === 'cylinder'
        ? new THREE.CylinderGeometry(0.9, 0.9, 1.8, 32)
        : meshType === 'sphere'
        ? new THREE.SphereGeometry(1.15, 32, 32)
        : new THREE.TorusKnotGeometry(0.85, 0.28, 128, 24);

    const mat = new THREE.MeshStandardMaterial({ color: '#d97706', metalness: 0.45, roughness: 0.28 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.6;
    scene.add(mesh);

    let raf = 0;
    const tick = () => {
      mesh.rotation.y += 0.008;
      mesh.rotation.x += 0.003;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
    };
  }, [tab, meshType]);

  const needDoc = () => {
    if (!activeDoc) {
      notify('No PDF open', 'Open a PDF first in Studio Viewer.', 'warning');
      return false;
    }
    return true;
  };

  const handleRunPrompt = async () => {
    if (!needDoc() || !activeDoc) return;
    const cmd = parsePromptEditCommand(prompt);
    const out = await pickSaveFile(`edited_${activeDoc.name}`);
    if (!out) return;
    try {
      if (cmd.action === 'watermark') {
        const [r, g, b] = hexToRgbNorm(wmColor);
        await api.applyWatermark({ pdfPath: activeDoc.path, outPath: out, text: cmd.params.text, opacity: cmd.params.opacity, angle: cmd.params.angle, fontSize: 54, r, g, b, pages: null });
      } else if (cmd.action === 'rotate') {
        const pages = Array.from({ length: activeDoc.pageCount }, (_, i) => i + 1);
        await api.rotatePages(activeDoc.path, out, pages, cmd.params.degrees);
      } else if (cmd.action === 'header_footer') {
        await api.applyHeaderFooter({ pdfPath: activeDoc.path, outPath: out, headerLeft: cmd.params.headerLeft, headerCenter: '', headerRight: '', footerLeft: '', footerCenter: cmd.params.footerCenter, footerRight: cmd.params.footerRight, fontSize: 9.5 });
      } else if (cmd.action === 'bates') {
        await api.applyBates({ pdfPath: activeDoc.path, outPath: out, prefix: cmd.params.prefix, suffix: '', startNumber: 1, digits: 6, position: 'bottom-right' });
      } else if (cmd.action === 'compress') {
        await api.compressPdf(activeDoc.path, out, cmd.params.level);
      } else if (cmd.action === 'redact_text') {
        await api.redactSanitize({ pdfPath: activeDoc.path, outPath: out, rects: [], terms: cmd.params.term ? [cmd.params.term] : [], sanitizeMetadata: true, removeAnnotations: false });
      } else {
        notify('Command not recognized', cmd.summary, 'info');
        return;
      }
      setAiLog((prev) => [`✓ ${cmd.summary} -> ${out}`, ...prev]);
      notify('AI Edit applied', cmd.summary, 'success');
      onOpenPath(out);
    } catch (e: any) {
      notify('AI Edit failed', String(e), 'error');
    }
  };

  const handleApplyWatermark = async () => {
    if (!needDoc() || !activeDoc) return;
    const out = await pickSaveFile(`wm_${activeDoc.name}`);
    if (!out) return;
    const [r, g, b] = hexToRgbNorm(wmColor);
    await api.applyWatermark({ pdfPath: activeDoc.path, outPath: out, text: wmText, opacity: wmOpacity, angle: wmAngle, fontSize: wmSize, r, g, b, pages: null });
    notify('Watermark applied', `Stamped "${wmText}" across all pages.`, 'success');
    onOpenPath(out);
  };

  const handleApplyHF = async () => {
    if (!needDoc() || !activeDoc) return;
    const out = await pickSaveFile(`hf_${activeDoc.name}`);
    if (!out) return;
    await api.applyHeaderFooter({ pdfPath: activeDoc.path, outPath: out, headerLeft: hLeft, headerCenter: hCenter, headerRight: hRight, footerLeft: fLeft, footerCenter: fCenter, footerRight: fRight, fontSize: 9.5 });
    notify('Headers & Footers added', 'Dynamic page numbers and date applied.', 'success');
    onOpenPath(out);
  };

  const handleEmbedAttachment = async () => {
    if (!needDoc() || !activeDoc) return;
    const files = await pickFiles({ multiple: false });
    if (!files?.[0]) return;
    const out = await pickSaveFile(`attached_${activeDoc.name}`);
    if (!out) return;
    const name = await api.embedAttachment(activeDoc.path, out, files[0]);
    notify('File embedded', `"${name}" attached directly inside the PDF.`, 'success');
    onOpenPath(out);
  };

  const handleUpdateMeta = async () => {
    if (!needDoc() || !activeDoc) return;
    const out = await pickSaveFile(`meta_${activeDoc.name}`);
    if (!out) return;
    await api.setMetadata({ pdfPath: activeDoc.path, outPath: out, title: metaTitle, author: metaAuthor, subject: metaSubject, keywords: 'glint' });
    notify('Metadata saved', 'Updated PDF document properties.', 'success');
    onOpenPath(out);
  };

  const tabs: { id: Tab; label: string; icon: React.ComponentType<any> }[] = [
    { id: 'ai', label: 'Prompt AI Edit', icon: Wand2 },
    { id: 'watermark', label: 'Watermarks', icon: Droplets },
    { id: 'hf', label: 'Headers & Footers', icon: Heading },
    { id: 'attach', label: 'Metadata & Files', icon: Paperclip },
    { id: '3d', label: 'Rich Media & 3D', icon: Box },
    { id: 'express', label: 'Express Studio', icon: LayoutTemplate },
  ];

  return (
    <div className="h-full overflow-y-auto px-6 md:px-10 py-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-10">
        <div>
          <span className="glint-badge glint-badge-gold mb-2">Suite 02 · Edit & Design</span>
          <h1 className="text-2xl font-extrabold m-0">
            Design, Stamp &{' '}
            <span className="font-editorial italic font-normal text-[1.18em]" style={{ color: 'var(--accent-amber)' }}>
              Prompt-Edit
            </span>
          </h1>
          <p className="text-[13px] mt-1 mb-0" style={{ color: 'var(--text-muted)' }}>
            Active document: <strong>{activeDoc?.name || 'None open'}</strong> · For inline text/ink/link overlays use Studio Viewer.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} onClick={() => setTab(t.id)} className={`btn-pill ${tab === t.id ? 'btn-pill-primary' : ''}`}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'ai' && (
          <div className="surface-card p-6 space-y-4">
            <h2 className="text-[15px] font-bold m-0 flex items-center gap-2"><Sparkles size={16} className="text-amber-500" /> Prompt-Based AI Document Editing</h2>
            <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
              Describe the change you want in plain English. Examples: <code>watermark "DRAFT"</code>, <code>rotate 90</code>, <code>add page numbers</code>, <code>bates DOC-</code>, <code>compress ultra</code>, <code>redact "account"</code>.
            </p>
            <div className="flex gap-2">
              <input className="glint-input flex-1" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleRunPrompt()} />
              <button onClick={handleRunPrompt} className="btn-pill btn-pill-primary px-5">Execute</button>
            </div>
            {aiLog.length > 0 && (
              <div className="space-y-1.5 pt-2">
                {aiLog.map((l, i) => (
                  <div key={i} className="text-[12px] px-3 py-2 rounded-xl border" style={{ background: 'rgba(5,150,105,0.08)', borderColor: 'rgba(5,150,105,0.25)' }}>{l}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'watermark' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Add Text Watermark</h2>
              <div>
                <label className="glint-label">Watermark Text</label>
                <input className="glint-input" value={wmText} onChange={(e) => setWmText(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="glint-label">Opacity ({Math.round(wmOpacity * 100)}%)</label>
                  <input type="range" min="0.05" max="0.9" step="0.05" value={wmOpacity} onChange={(e) => setWmOpacity(Number(e.target.value))} className="w-full" />
                </div>
                <div>
                  <label className="glint-label">Angle ({wmAngle}°)</label>
                  <input type="range" min="-90" max="90" value={wmAngle} onChange={(e) => setWmAngle(Number(e.target.value))} className="w-full" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="glint-label">Font Size (pt)</label>
                  <input className="glint-input" type="number" value={wmSize} onChange={(e) => setWmSize(Number(e.target.value))} />
                </div>
                <div>
                  <label className="glint-label">Color</label>
                  <input type="color" value={wmColor} onChange={(e) => setWmColor(e.target.value)} className="w-full h-10 rounded-xl border cursor-pointer" style={{ borderColor: 'var(--border-strong)' }} />
                </div>
              </div>
              <button onClick={handleApplyWatermark} className="btn-pill btn-pill-primary w-full">Apply Watermark to PDF</button>
            </div>
            <div className="surface-card p-6 flex items-center justify-center min-h-[280px]" style={{ background: '#ffffff' }}>
              <div
                className="font-extrabold tracking-widest uppercase select-none text-center"
                style={{ color: wmColor, opacity: wmOpacity, transform: `rotate(${-wmAngle}deg)`, fontSize: Math.min(wmSize * 0.72, 46) }}
              >
                {wmText || 'WATERMARK'}
              </div>
            </div>
          </div>
        )}

        {tab === 'hf' && (
          <div className="surface-card p-6 space-y-4">
            <h2 className="text-[15px] font-bold m-0">Headers, Footers & Dynamic Page Numbers</h2>
            <p className="text-[12px] m-0" style={{ color: 'var(--text-subtle)' }}>
              Tokens: <code>&lt;&lt;page&gt;&gt;</code>, <code>&lt;&lt;total&gt;&gt;</code>, <code>&lt;&lt;date&gt;&gt;</code>
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div><label className="glint-label">Header Left</label><input className="glint-input" value={hLeft} onChange={(e) => setHLeft(e.target.value)} /></div>
              <div><label className="glint-label">Header Center</label><input className="glint-input" value={hCenter} onChange={(e) => setHCenter(e.target.value)} /></div>
              <div><label className="glint-label">Header Right</label><input className="glint-input" value={hRight} onChange={(e) => setHRight(e.target.value)} /></div>
              <div><label className="glint-label">Footer Left</label><input className="glint-input" value={fLeft} onChange={(e) => setFLeft(e.target.value)} /></div>
              <div><label className="glint-label">Footer Center</label><input className="glint-input" value={fCenter} onChange={(e) => setFCenter(e.target.value)} /></div>
              <div><label className="glint-label">Footer Right</label><input className="glint-input" value={fRight} onChange={(e) => setFRight(e.target.value)} /></div>
            </div>
            <button onClick={handleApplyHF} className="btn-pill btn-pill-primary">Apply Headers & Footers</button>
          </div>
        )}

        {tab === 'attach' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-3">
              <h2 className="text-[15px] font-bold m-0 flex items-center gap-2"><Type size={15} /> Edit Document Properties</h2>
              <div><label className="glint-label">Title</label><input className="glint-input" value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} /></div>
              <div><label className="glint-label">Author</label><input className="glint-input" value={metaAuthor} onChange={(e) => setMetaAuthor(e.target.value)} /></div>
              <div><label className="glint-label">Subject</label><input className="glint-input" value={metaSubject} onChange={(e) => setMetaSubject(e.target.value)} /></div>
              <button onClick={handleUpdateMeta} className="btn-pill btn-pill-primary">Save Metadata</button>
            </div>
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0 flex items-center gap-2"><Paperclip size={15} /> Embed Supporting Attachment</h2>
              <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
                Embed spreadsheets, audio notes, videos, CAD drawings, or supporting documents inside your PDF file.
              </p>
              <button onClick={handleEmbedAttachment} className="btn-pill btn-pill-blue w-full">Choose File & Embed in PDF</button>
            </div>
          </div>
        )}

        {tab === '3d' && (
          <div className="surface-card p-6 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-[15px] font-bold m-0">Interactive 3D CAD & Rich Media Preview</h2>
                <p className="text-[12px] m-0" style={{ color: 'var(--text-subtle)' }}>Powered by bundled Three.js WebGL — inspect models before embedding into PDFs</p>
              </div>
              <div className="flex gap-1.5">
                {(['torus', 'cube', 'cylinder', 'sphere'] as const).map((m) => (
                  <button key={m} onClick={() => setMeshType(m)} className={`btn-pill text-[11.5px] py-1 px-3 ${meshType === m ? 'btn-pill-primary' : ''}`}>
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div ref={mountRef} className="w-full h-80 rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--border)' }} />
          </div>
        )}

        {tab === 'express' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="surface-card p-6 space-y-4">
              <h2 className="text-[15px] font-bold m-0">Express Template Studio</h2>
              <p className="text-[12.5px] m-0" style={{ color: 'var(--text-muted)' }}>
                Turn PDFs into redesigned presentation decks, flyers, social posts, or modern reports without leaving Glint.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(['deck', 'flyer', 'social', 'report'] as const).map((tpl) => (
                  <button
                    key={tpl}
                    onClick={() => setExpressTemplate(tpl)}
                    className={`btn-pill ${expressTemplate === tpl ? 'btn-pill-primary' : ''}`}
                  >
                    {tpl === 'deck' ? 'Slide Deck' : tpl === 'flyer' ? 'Event Flyer' : tpl === 'social' ? 'Social Post' : 'Executive Report'}
                  </button>
                ))}
              </div>
              <div><label className="glint-label">Headline</label><input className="glint-input" value={expressHeadline} onChange={(e) => setExpressHeadline(e.target.value)} /></div>
              <div><label className="glint-label">Subtitle</label><input className="glint-input" value={expressSub} onChange={(e) => setExpressSub(e.target.value)} /></div>
              <div><label className="glint-label">Accent Color</label><input type="color" value={expressAccent} onChange={(e) => setExpressAccent(e.target.value)} className="w-full h-10 rounded-xl border cursor-pointer" /></div>
              <button
                onClick={async () => {
                  const out = await pickSaveFile(`glint-${expressTemplate}.pdf`);
                  if (!out) return;
                  await api.createPdf({ outPath: out, title: expressHeadline, bodyText: `${expressSub}\n\nTemplate: ${expressTemplate.toUpperCase()}`, widthPt: expressTemplate === 'deck' ? 842 : 595, heightPt: expressTemplate === 'deck' ? 595 : expressTemplate === 'social' ? 595 : 842, pagesCount: 1 });
                  notify('Design exported', `Saved redesigned ${expressTemplate} PDF.`, 'success');
                  onOpenPath(out);
                }}
                className="btn-pill btn-pill-primary w-full"
              >
                Export Redesigned PDF
              </button>
            </div>
            <div className="surface-card p-6 flex items-center justify-center" style={{ background: 'var(--surface-muted)' }}>
              <div
                className="w-full rounded-2xl p-8 shadow-xl text-white flex flex-col justify-between transition-all"
                style={{
                  aspectRatio: expressTemplate === 'deck' ? '16/9' : expressTemplate === 'social' ? '1/1' : '3/4',
                  maxHeight: 340,
                  background: `linear-gradient(135deg, #111625 0%, ${expressAccent} 100%)`,
                }}
              >
                <span className="text-[10px] font-bold uppercase tracking-widest opacity-80">Glint Express · {expressTemplate}</span>
                <div>
                  <h3 className="text-2xl font-extrabold m-0 leading-tight">{expressHeadline}</h3>
                  <p className="text-[13px] opacity-85 mt-2 mb-0">{expressSub}</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
