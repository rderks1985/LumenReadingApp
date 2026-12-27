// Shared answer logic for the "ask" contract:
//   (question, book_id, cutoff) -> { status, answer, citations, options }
// Plain JS so it runs both in the Supabase Edge Function (Deno) and in the
// local Vite dev middleware (Node). The app never builds prompts itself.
//
// Prefix MVP: the context is the book's text up to the reader's cutoff.
// RAG later: swap gatherContext() for "top chunks up to the cutoff";
// nothing else (contract, app, reader, citation UI) changes.

import { callGemini } from "./gemini.js";
export { callGemini };

// Roughly 120k tokens of book text. If the prefix is longer we keep the most
// recent part (closest to the reader) plus every section heading.
export const MAX_CONTEXT_CHARS = 480_000;

/**
 * sections: [{ spine_index, title, text, start_pos }] ordered by spine_index
 * cutoff:   { spine_index, offset }  — offset = characters into that section
 * Returns   [{ spine_index, title, text }] limited to text before the cutoff.
 */
export function cutToPrefix(sections, cutoff) {
  const out = [];
  for (const s of sections) {
    if (s.spine_index < cutoff.spine_index) out.push(s);
    else if (s.spine_index === cutoff.spine_index) {
      // the app sends the end of the page on screen; never include more
      const end = Math.min(s.text.length, Math.max(0, cutoff.offset ?? 0));
      out.push({ ...s, text: s.text.slice(0, end) });
    }
  }
  return out;
}

export function trimContext(sections, max = MAX_CONTEXT_CHARS) {
  let total = sections.reduce((n, s) => n + s.text.length, 0);
  if (total <= max) return sections;
  const kept = [];
  for (let i = sections.length - 1; i >= 0; i--) {
    const s = sections[i];
    if (max <= 0) { kept.unshift({ ...s, text: "[earlier text omitted for length]" }); continue; }
    if (s.text.length > max) { kept.unshift({ ...s, text: "…" + s.text.slice(-max) }); max = 0; }
    else { kept.unshift(s); max -= s.text.length; }
  }
  return kept;
}

const SYSTEM = `You are Lumen, a reading companion inside a private e-book reader.
You answer questions about ONE book using ONLY the excerpt provided, which is the book from the
beginning up to the reader's current position. The reader has not read beyond it.

Rules:
- Never use outside knowledge of this book, its sequels, adaptations, or its author's other work. If
  you recognise the book, pretend you do not. Never hint at anything that happens later.
- Be short: 2–5 sentences, plain prose. Use **bold** for a character name or key term at most twice.
- Support each factual claim with a citation marker like [1], [2] that refers to a verbatim quote you
  copy from the excerpt. Quotes must be exact substrings of the excerpt, 6–30 words, no ellipses.
- If the excerpt does not contain enough to answer confidently, say so with status "insufficient".
- If a selected name could refer to more than one character in the excerpt, return status
  "ambiguous" with the options.

Reply with ONLY a JSON object, no code fences:
{
  "status": "answer" | "insufficient" | "ambiguous",
  "answer": "text with [1] markers (status answer) or a one-sentence explanation",
  "citations": [{ "n": 1, "section": <the S number of the section the quote is from>, "quote": "exact words" }],
  "options": [{ "name": "Full Name", "description": "who they are, where first seen" }]
}`;

const MODE_HINTS = {
  "name-who": (s) => `Who is "${s}"? Describe them only as far as the excerpt has revealed.`,
  "name-meet": (s) => `Where and when does "${s}" first appear in the book? Point to that first appearance.`,
  explain: (s) => s
    ? `Explain this, in the context of the story so far: "${s}"`
    : `Explain what is going on in the most recent passage.`,
  recent: () => `What just happened? Summarise the last few pages before the reader's position.`,
  recap: () => `Recap the current chapter so far, up to the reader's position.`,
};

export function buildMessages({ question, selection, mode, bookTitle, sections, cutoffLabel }) {
  const ctx = sections
    .map((s) => `=== [S${s.spine_index}] ${s.title || "Section " + (s.spine_index + 1)} ===\n${s.text.trim()}`)
    .join("\n\n");
  let q = question?.trim();
  if (mode && MODE_HINTS[mode]) q = MODE_HINTS[mode](selection) + (q && q !== selection ? `\nReader's words: ${q}` : "");
  else if (selection) q = `${q}\n(The reader selected: "${selection}")`;
  return [
    { role: "system", content: SYSTEM },
    {
      role: "user",
      content:
        `Book: ${bookTitle || "Untitled"}\nThe reader is at: ${cutoffLabel || "the end of the excerpt"}\n\n` +
        `<excerpt>\n${ctx}\n</excerpt>\n\nQuestion: ${q}`,
    },
  ];
}

/** Parse the model output leniently and verify each quote really is in the excerpt. */
export function parseAnswer(raw, sections) {
  let obj;
  try {
    const m = raw.match(/\{[\s\S]*\}/);
    obj = JSON.parse(m ? m[0] : raw);
  } catch {
    obj = { status: "answer", answer: raw.trim(), citations: [] };
  }
  const bySpine = new Map(sections.map((s) => [s.spine_index, s]));
  const norm = (t) => t.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
  const citations = [];
  for (const c of Array.isArray(obj.citations) ? obj.citations : []) {
    if (!c || !c.quote) continue;
    const q = norm(String(c.quote));
    let sec = bySpine.get(Number(c.section));
    if (!sec || !norm(sec.text).includes(q)) sec = sections.find((s) => norm(s.text).includes(q));
    if (!sec) continue; // drop quotes we cannot find — never cite what is not there
    citations.push({ n: Number(c.n) || citations.length + 1, spine_index: sec.spine_index, section_title: sec.title || "", quote: String(c.quote).trim() });
  }
  const status = ["answer", "insufficient", "ambiguous"].includes(obj.status) ? obj.status : "answer";
  return {
    status,
    answer: String(obj.answer || "").trim(),
    citations,
    options: Array.isArray(obj.options) ? obj.options.slice(0, 4) : [],
  };
}

/** Full pipeline, given a way to load the book's sections. */
export async function answerQuestion({ question, selection, mode, cutoff, bookTitle, cutoffLabel, sections, apiKey, model, fetchImpl }) {
  const prefix = trimContext(cutToPrefix(sections, cutoff));
  if (!prefix.length) return { status: "insufficient", answer: "You haven't read any of this book yet.", citations: [], options: [] };
  const messages = buildMessages({ question, selection, mode, bookTitle, sections: prefix, cutoffLabel });
  const raw = await callGemini({ apiKey, model, messages, fetchImpl });
  return parseAnswer(raw, prefix);
}
