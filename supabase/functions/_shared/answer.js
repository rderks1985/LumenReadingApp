// Shared answer logic for the "ask" contract:
//   (question, book_id, cutoff) -> { status, answer, citations, options }
// Plain JS so it runs both in the Supabase Edge Function (Deno) and in the
// local Vite dev middleware (Node). The app never builds prompts itself.
//
// Prefix MVP: the context is the book's text up to the reader's cutoff.
// RAG later: swap gatherContext() for "top chunks up to the cutoff";
// nothing else (contract, app, reader, citation UI) changes.

import { callGemini, modelsFor } from "./gemini.js";
import { gatherMentions } from "./portrait.js";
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
- {LENGTH} Use **bold** for a character name or key term at most twice.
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
  recap: () => `Recap this chapter (the excerpt is the current chapter up to the reader's position).`,
};

const LENGTH = {
  short: "Be short: 2–5 sentences, plain prose.",
  recap: "Write a full recap: 2–4 short paragraphs (separated by a blank line) that follow the chapter in story order — who is there, what happens, what changes, and how it ends so far. Use 4–8 citations.",
};

// How much of the book each kind of question needs. Less text = a faster answer.
const RECENT_CHARS = 30_000;   // "what just happened"
const EXPLAIN_CHARS = 150_000; // "explain this"
const tail = (sections, max) => trimContext(sections, max).filter((s) => !s.text.startsWith("[earlier text omitted"));
const render = (sections) => sections
  .map((s) => `=== [S${s.spine_index}] ${s.title || "Section " + (s.spine_index + 1)} ===\n${s.text.trim()}`)
  .join("\n\n");

/**
 * Pick the excerpt for a question. Returns { text, length } or null when the
 * book has nothing on it yet (no need to ask the model).
 */
export function contextFor({ mode, selection, cutoff, prefix }) {
  if (mode === "recap") {
    const start = Number.isInteger(cutoff?.chapter_start) ? cutoff.chapter_start : cutoff.spine_index;
    const chapter = prefix.filter((s) => s.spine_index >= start);
    return { text: render(trimContext(chapter, 200_000)), length: "recap" };
  }
  if (mode === "recent") return { text: render(tail(prefix, RECENT_CHARS)), length: "short" };
  if ((mode === "name-who" || mode === "name-meet") && selection) {
    const m = gatherMentions(prefix, selection);
    if (!m.mentions) return null;
    // the mentions, plus the latest page or so for "where things stand now"
    return { text: m.text + "\n\n=== The reader's most recent page ===\n" + render(tail(prefix, 4_000)), length: "short" };
  }
  if (mode === "explain") return { text: render(tail(prefix, EXPLAIN_CHARS)), length: "short" };
  return { text: render(prefix), length: "short" };
}

export function buildMessages({ question, selection, mode, bookTitle, sections, context, length = "short", cutoffLabel }) {
  const ctx = context ?? render(sections);
  let q = question?.trim();
  if (mode && MODE_HINTS[mode]) q = MODE_HINTS[mode](selection) + (q && q !== selection ? `\nReader's words: ${q}` : "");
  else if (selection) q = `${q}\n(The reader selected: "${selection}")`;
  return [
    { role: "system", content: SYSTEM.replace("{LENGTH}", LENGTH[length] || LENGTH.short) },
    {
      role: "user",
      // The book text comes first and the changing parts last, so Gemini can
      // reuse (cache) the same opening between questions: faster and cheaper.
      content:
        `Book: ${bookTitle || "Untitled"}\n\n<excerpt>\n${ctx}\n</excerpt>\n\n` +
        `The reader is at: ${cutoffLabel || "the end of the excerpt"}\nQuestion: ${q}`,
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
export async function answerQuestion({ question, selection, mode, cutoff, bookTitle, cutoffLabel, sections, apiKey, model, quality = "quick", fetchImpl }) {
  const prefix = trimContext(cutToPrefix(sections, cutoff));
  if (!prefix.length) return { status: "insufficient", answer: "You haven't read any of this book yet.", citations: [], options: [] };
  const ctx = contextFor({ mode, selection, cutoff, prefix });
  if (!ctx) return { status: "insufficient", answer: `“${selection}” doesn't appear in the book up to your spot.`, citations: [], options: [] };
  const messages = buildMessages({ question, selection, mode, bookTitle, context: ctx.text, length: ctx.length, cutoffLabel });
  const raw = await callGemini({ apiKey, models: modelsFor(quality, model), messages, fetchImpl });
  return parseAnswer(raw, prefix);
}
