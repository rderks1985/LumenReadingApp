// Character portraits: find every passage that mentions a character, ask Gemini
// for a physical description grounded in quotes, then draw a portrait from it.
// Shared by the "portrait" Edge Function and the local dev server.
import { callGemini, generateImage } from "./gemini.js";

const MAX_MENTION_CHARS = 200_000; // ~50k tokens of passages about the character: fast, and plenty for a description

/** Name variants to search for: the full name plus each capitalised part ("Paul Atreides" -> Paul, Atreides). */
export function nameVariants(name) {
  const full = String(name || "").replace(/[“”"']/g, "").trim();
  const parts = full.split(/\s+/).filter((p) => p.length >= 3 && /^[A-ZÀ-Ý]/.test(p) && !/^(The|Lady|Lord|Sir|Mrs?|Miss|Doctor|Dr)$/.test(p));
  return [...new Set([full, ...parts])].filter(Boolean);
}

/**
 * Collect the paragraphs that mention the character (plus one paragraph either side,
 * where descriptions often sit). Returns { text, mentions }.
 */
export function gatherMentions(sections, name) {
  const variants = nameVariants(name);
  if (!variants.length) return { text: "", mentions: 0 };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^\\p{L}])(${variants.map(esc).join("|")})(?![\\p{L}])`, "u");
  const blocks = [];
  let mentions = 0;
  for (const s of sections) {
    const paras = s.text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const keep = new Set();
    paras.forEach((p, i) => { if (re.test(p)) { mentions++; keep.add(i - 1); keep.add(i); keep.add(i + 1); } });
    const picked = [...keep].filter((i) => i >= 0 && i < paras.length).sort((a, b) => a - b);
    if (!picked.length) continue;
    let out = "", prev = -2;
    for (const i of picked) { out += (i !== prev + 1 && out ? "\n[…]\n" : out ? "\n" : "") + paras[i]; prev = i; }
    blocks.push({ spine_index: s.spine_index, title: s.title, text: out });
  }
  // Too long? Keep the first appearances in full (introductions carry most description),
  // then spread the rest evenly through the book.
  let total = blocks.reduce((n, b) => n + b.text.length, 0);
  let chosen = blocks;
  if (total > MAX_MENTION_CHARS) {
    chosen = [];
    let budget = MAX_MENTION_CHARS * 0.4;
    let i = 0;
    for (; i < blocks.length && budget > 0; i++) { chosen.push(blocks[i]); budget -= blocks[i].text.length; }
    const rest = blocks.slice(i);
    const room = MAX_MENTION_CHARS * 0.6;
    const restTotal = rest.reduce((n, b) => n + b.text.length, 0);
    const step = Math.max(1, Math.ceil(restTotal / room));
    rest.forEach((b, k) => { if (k % step === 0) chosen.push(b); });
  }
  const text = chosen.map((b) => `=== [S${b.spine_index}] ${b.title || "Section " + (b.spine_index + 1)} ===\n${b.text}`).join("\n\n");
  return { text, mentions };
}

const DESCRIBE_SYSTEM = `You read passages from ONE novel and describe how a character LOOKS, so an illustrator can paint them.
Set "found" to false only if the passages never mention or describe this character.
Use only what the passages say. Where the text is silent, choose something plausible for the book's setting and era
and say so in "assumed". Do not invent backstory. Ignore characters other than the one asked about.

Reply with ONLY a JSON object, no code fences:
{
  "found": true | false,
  "name": "Full name as the book uses it",
  "summary": "one sentence: who they are (no plot spoilers beyond what is needed)",
  "appearance": "3-5 sentences: age, build, face, hair, eyes, skin, clothing, posture, distinguishing marks",
  "evidence": [{ "trait": "e.g. eyes", "quote": "exact words copied from the passages, 4-30 words" }],
  "assumed": "short list of details you had to assume",
  "setting": "the book's world/era in a few words, for the background and clothing",
  "image_prompt": "one paragraph for an image model: a head-and-shoulders portrait of this character, grounded in the appearance above"
}`;

/** Ask Gemini for a grounded physical description. Quotes not found in the passages are dropped. */
export async function describeCharacter({ apiKey, model, bookTitle, name, passages }) {
  const raw = await callGemini({
    apiKey, model, temperature: 0.3,
    messages: [
      { role: "system", content: DESCRIBE_SYSTEM },
      { role: "user", content: `Book: ${bookTitle || "Untitled"}\nCharacter: ${name}\n\n<passages>\n${passages}\n</passages>` },
    ],
  });
  let obj;
  try { const m = raw.match(/\{[\s\S]*\}/); obj = JSON.parse(m ? m[0] : raw); } catch { obj = { found: false }; }
  const norm = (t) => String(t).replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
  const hay = norm(passages);
  const evidence = (Array.isArray(obj.evidence) ? obj.evidence : [])
    .filter((e) => e && e.quote && hay.includes(norm(e.quote)))
    .slice(0, 8)
    .map((e) => ({ trait: String(e.trait || "").slice(0, 40), quote: String(e.quote).trim() }));
  return {
    found: obj.found !== false && !!obj.appearance,
    name: String(obj.name || name).trim(),
    summary: String(obj.summary || "").trim(),
    appearance: String(obj.appearance || "").trim(),
    assumed: String(obj.assumed || "").trim(),
    setting: String(obj.setting || "").trim(),
    image_prompt: String(obj.image_prompt || "").trim(),
    evidence,
  };
}

export function buildImagePrompt(d, bookTitle) {
  return [
    `A painterly illustrated portrait of a fictional character from the novel "${bookTitle || "a novel"}": ${d.name}.`,
    d.image_prompt || d.appearance,
    `Appearance: ${d.appearance}`,
    d.setting ? `Setting and era for clothing and background: ${d.setting}.` : "",
    "Head-and-shoulders, three-quarter view, soft natural light, muted background, book-illustration style.",
    "An original interpretation, not a likeness of any actor or film. No text, letters, captions or watermarks.",
  ].filter(Boolean).join("\n");
}

/**
 * Step 1: read the book. Returns { status: "described", description, mentions } or { status: "not_found", message }.
 * Kept separate from drawing so each request stays well inside server time limits.
 */
export async function describeFromBook({ apiKey, model, bookTitle, name, sections }) {
  const { text, mentions } = gatherMentions(sections, name);
  if (!mentions) return { status: "not_found", message: `“${name}” isn't mentioned in the part of the book that was searched.` };
  const d = await describeCharacter({ apiKey, model, bookTitle, name, passages: text });
  if (!d.found) return { status: "not_found", message: `The book doesn't describe what ${name} looks like.` };
  return { status: "described", description: d, mentions };
}

/** Step 2: paint from a description. Returns { mime, base64, model }. */
export function drawPortrait({ apiKey, imageModel, bookTitle, description }) {
  return generateImage({ apiKey, model: imageModel, prompt: buildImagePrompt(description, bookTitle) });
}

/** Sanitise a description coming back from the client for step 2. */
export function cleanDescription(d) {
  const s = (v, n) => String(v ?? "").slice(0, n).trim();
  return {
    name: s(d?.name, 120), summary: s(d?.summary, 600), appearance: s(d?.appearance, 2000),
    assumed: s(d?.assumed, 600), setting: s(d?.setting, 200), image_prompt: s(d?.image_prompt, 2000),
    evidence: (Array.isArray(d?.evidence) ? d.evidence : []).slice(0, 8).map((e) => ({ trait: s(e?.trait, 40), quote: s(e?.quote, 400) })),
  };
}
