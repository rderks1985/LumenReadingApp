// Process an EPUB once on import: metadata, cover, table of contents and the
// plain text of every spine section (for spoiler-safe answering).
import ePub from "epubjs";
import { extractText } from "./text.js";

export async function sha256(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const stripHash = (href) => (href || "").split("#")[0];

export async function processEpub(file, onStage = () => {}) {
  const buf = await file.arrayBuffer();
  const file_hash = await sha256(buf);
  onStage("processing");

  let book;
  try {
    book = ePub(buf);
    await book.ready;
  } catch (e) {
    throw new Error("File isn’t a valid EPUB");
  }
  try {
    const md = book.packaging.metadata || {};
    const nav = await book.loaded.navigation;
    const toc = flattenToc(nav.toc || []);

    // map each toc entry to its spine index
    const tocBySpine = new Map();
    for (const t of toc) {
      const sec = book.spine.get(stripHash(t.href));
      if (sec && !tocBySpine.has(sec.index)) tocBySpine.set(sec.index, t.label.trim());
    }

    const sections = [];
    const spine = [];
    let pos = 0, lastTitle = "";
    const items = [];
    book.spine.each((s) => items.push(s));
    for (const s of items) {
      if (s.linear === false || s.linear === "no") { /* still include; footnotes can matter */ }
      let text = "";
      try {
        const doc = await s.load(book.load.bind(book));
        const body = doc.body || doc.querySelector("body") || doc.documentElement;
        text = extractText(body);
        s.unload();
      } catch { text = ""; }
      if (tocBySpine.has(s.index)) lastTitle = tocBySpine.get(s.index);
      const title = lastTitle || `Section ${s.index + 1}`;
      sections.push({ spine_index: s.index, href: s.href, title, text, start_pos: pos });
      spine.push({ i: s.index, href: s.href, start: pos, len: text.length, title });
      pos += text.length;
    }
    if (pos < 50) throw new Error("This EPUB has no readable text");

    const cover = await coverDataUrl(book).catch(() => null);
    const tocOut = toc.map((t) => ({ label: t.label.trim(), href: t.href, spine_index: book.spine.get(stripHash(t.href))?.index ?? null }));
    book.destroy();

    return {
      file_hash,
      meta: {
        title: (md.title || file.name.replace(/\.epub$/i, "")).trim(),
        author: (md.creator || "").trim() || "Unknown author",
        cover,
        file_hash,
        total_chars: pos,
        chapters: { toc: tocOut, spine },
      },
      sections,
    };
  } catch (e) {
    try { book.destroy(); } catch {}
    throw e;
  }
}

function flattenToc(items, depth = 0, out = []) {
  for (const it of items) {
    out.push({ label: it.label || "", href: it.href, depth });
    if (it.subitems?.length) flattenToc(it.subitems, depth + 1, out);
  }
  return out;
}

async function coverDataUrl(book) {
  const url = await book.coverUrl();
  if (!url) return null;
  const img = new Image();
  img.src = url;
  await img.decode();
  const w = 240, h = Math.round(w * (img.naturalHeight / img.naturalWidth || 1.43));
  const c = document.createElement("canvas");
  c.width = w; c.height = Math.min(h, 400);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.78);
}
