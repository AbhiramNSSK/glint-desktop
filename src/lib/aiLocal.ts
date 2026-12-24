import type { AppSettings } from '../types';

export interface AiCitation {
  page: number;
  snippet: string;
  score: number;
}

export interface AiResponse {
  answer: string;
  citations: AiCitation[];
  providerUsed: string;
}

export interface ParsedEditCommand {
  action: 'rotate' | 'watermark' | 'header_footer' | 'compress' | 'bates' | 'summarize' | 'redact_text' | 'unknown';
  summary: string;
  params: Record<string, any>;
}

/** Local extractive RAG engine (zero cloud cost, 100% private & offline) */
export function queryLocalPdfAi(question: string, pages: { page: number; text: string }[]): AiResponse {
  const qWords = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));

  const ranked: { page: number; sentence: string; score: number }[] = [];
  for (const p of pages) {
    const sentences = p.text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 24);
    for (const s of sentences) {
      const low = s.toLowerCase();
      let score = 0;
      for (const qw of qWords) {
        if (low.includes(qw)) score += 2.2;
      }
      if (score > 0) {
        ranked.push({ page: p.page, sentence: s, score });
      }
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  const top = ranked.slice(0, 4);

  if (top.length === 0) {
    const preview = pages.find((p) => p.text.length > 40);
    return {
      answer: preview
        ? `I scanned ${pages.length} page(s) locally. I didn't find exact keyword matches for "${question}", though the document begins with: "${preview.text.slice(0, 260)}..."`
        : `No selectable text was found in this document. Run Scan & OCR first to make scanned pages searchable.`,
      citations: preview ? [{ page: preview.page, snippet: preview.text.slice(0, 160), score: 0.4 }] : [],
      providerUsed: 'Glint Local Engine (Offline)',
    };
  }

  const answer =
    `Based on your document, here is what I found:\n\n` +
    top.map((t, i) => `${i + 1}. ${t.sentence} [Page ${t.page}]`).join('\n\n');

  return {
    answer,
    citations: top.map((t) => ({ page: t.page, snippet: t.sentence.slice(0, 160), score: t.score })),
    providerUsed: 'Glint Local Engine (Offline)',
  };
}

export function buildExecutiveSummary(pages: { page: number; text: string }[]): {
  summary: string;
  actionItems: string[];
  keyTerms: string[];
} {
  const full = pages.map((p) => p.text).join(' ');
  const sentences = full
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 32 && s.length < 320);

  const summary =
    sentences.slice(0, 4).join(' ') ||
    'This document contains limited extractable text. Try running OCR for image-based pages.';

  const actionItems = sentences
    .filter((s) => /(must|shall|should|required|deadline|action|submit|approve|review|complete|sign|pay)/i.test(s))
    .slice(0, 6);

  const freq = new Map<string, number>();
  for (const w of full.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)) {
    if (w.length >= 5 && !STOP_WORDS.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
  }
  const keyTerms = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([w]) => w);

  return {
    summary,
    actionItems: actionItems.length ? actionItems : ['Review document contents and verify key dates and signatures.'],
    keyTerms,
  };
}

/** Optional live AI query (Ollama local, Gemini, or OpenAI) with automatic offline fallback */
export async function askPdfAi(
  question: string,
  pages: { page: number; text: string }[],
  settings: AppSettings,
): Promise<AiResponse> {
  const local = queryLocalPdfAi(question, pages);
  if (settings.aiProvider === 'offline') return local;

  const context = pages
    .slice(0, 12)
    .map((p) => `[Page ${p.page}] ${p.text.slice(0, 900)}`)
    .join('\n\n');

  try {
    if (settings.aiProvider === 'ollama') {
      const res = await fetch(`${settings.ollamaUrl.replace(/\/$/, '')}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: settings.aiModel || 'llama3.2',
          prompt: `Answer concisely with [Page N] citations using this PDF excerpt.\n\n${context}\n\nQuestion: ${question}`,
          stream: false,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        return { answer: data.response || local.answer, citations: local.citations, providerUsed: `Ollama (${settings.aiModel || 'llama3.2'})` };
      }
    } else if (settings.aiProvider === 'gemini' && settings.aiApiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${settings.aiModel || 'gemini-2.0-flash'}:generateContent?key=${settings.aiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `Answer concisely with [Page N] citations:\n\n${context}\n\nQuestion: ${question}` }] }],
          }),
        },
      );
      if (res.ok) {
        const data = await res.json();
        const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (txt) return { answer: txt, citations: local.citations, providerUsed: 'Google Gemini' };
      }
    } else if (settings.aiProvider === 'openai' && settings.aiApiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.aiApiKey}`,
        },
        body: JSON.stringify({
          model: settings.aiModel || 'gpt-4o-mini',
          messages: [
            { role: 'system', content: 'Answer concisely with [Page N] citations based only on the provided PDF.' },
            { role: 'user', content: `${context}\n\nQuestion: ${question}` },
          ],
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const txt = data?.choices?.[0]?.message?.content;
        if (txt) return { answer: txt, citations: local.citations, providerUsed: 'OpenAI' };
      }
    }
  } catch {
    // Graceful fallback to offline engine
  }
  return local;
}

/** Prompt-Based AI Editing command parser */
export function parsePromptEditCommand(prompt: string): ParsedEditCommand {
  const low = prompt.toLowerCase();

  if (low.includes('rotate')) {
    const deg = low.includes('180') ? 180 : low.includes('270') || low.includes('left') || low.includes('counter') ? -90 : 90;
    return { action: 'rotate', summary: `Rotate pages by ${deg}°`, params: { degrees: deg } };
  }
  if (low.includes('watermark') || low.includes('stamp') || low.includes('confidential') || low.includes('draft')) {
    const quoted = prompt.match(/["']([^"']+)["']/)?.[1];
    const text = quoted || (low.includes('draft') ? 'DRAFT' : low.includes('approved') ? 'APPROVED' : 'CONFIDENTIAL');
    return { action: 'watermark', summary: `Apply diagonal watermark "${text}"`, params: { text, opacity: 0.2, angle: 40 } };
  }
  if (low.includes('header') || low.includes('footer') || low.includes('page number')) {
    return {
      action: 'header_footer',
      summary: 'Add dynamic header/footer with "Page <<page>> of <<total>>" and date',
      params: { headerLeft: 'Glint Document', footerCenter: 'Page <<page>> of <<total>>', footerRight: '<<date>>' },
    };
  }
  if (low.includes('bates')) {
    const prefix = prompt.match(/prefix\s+([A-Z0-9-]+)/i)?.[1] || 'GLINT-';
    return { action: 'bates', summary: `Apply Bates numbering (${prefix}000001...)`, params: { prefix, digits: 6 } };
  }
  if (low.includes('compress') || low.includes('shrink') || low.includes('optimize') || low.includes('smaller')) {
    const level = low.includes('ultra') || low.includes('max') ? 'ultra' : low.includes('lossless') ? 'lossless' : 'balanced';
    return { action: 'compress', summary: `Optimize PDF using "${level}" preset`, params: { level } };
  }
  if (low.includes('redact') || low.includes('remove') || low.includes('scrub')) {
    const term = prompt.match(/["']([^"']+)["']/)?.[1] || '';
    return { action: 'redact_text', summary: term ? `Permanently redact term "${term}"` : 'Sanitize metadata & hidden layers', params: { term } };
  }
  if (low.includes('summar')) {
    return { action: 'summarize', summary: 'Generate executive summary and action items', params: {} };
  }
  return { action: 'unknown', summary: 'Try: "watermark DRAFT", "rotate 90", "add page numbers", "bates CASE-", "compress ultra", or "redact \\"secret\\""', params: {} };
}

const STOP_WORDS = new Set([
  'the','and','for','that','this','with','from','your','have','will','what','when','where','which','their','about','would','could','should','into','also','been','were','they','them','then','than','there','these','those','does','did','just','only','more','some','such','each','very','most','page','document',
]);
