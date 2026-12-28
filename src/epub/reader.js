// Real EPUB rendering via epub.js in paginated (columns) mode, with swipe
// paging, tap-a-word, long-press selection, themes, a CFI-based spoiler
// cutoff and temporary citation visits that never move your place.
import ePub from "epubjs";
import { offsetOf, findQuote } from "./text.js";
import { normalizeLayout, applyJustify } from "./layout.js";

export const THEMES = {
  light: { bg: "#fbfaf7", ink: "#201d19", sel: "#dfe7cf", link: "#216b50", cite: "#f4ecd7" },
  sepia: { bg: "#f6ecd6", ink: "#3f3528", sel: "#d9d8ae", link: "#2c6747", cite: "#efe1bf" },
  dark:  { bg: "#161513", ink: "#ece7df", sel: "#3a4a2a", link: "#86e4ba", cite: "#4a3e1e" },
};
export const FONTS = {
  serif: "Georgia, 'Iowan Old Style', 'Palatino Linotype', Palatino, serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  book: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif",
};
export const SIZES = [85, 95, 105, 115, 128, 142]; // old 6-step sizes (percent), kept to read old settings
export const FONT = { min: 80, max: 170, step: 5, def: 105 };      // text size in percent
export const LINE = { min: 1.2, max: 2.2, step: 0.1, def: 1.6 };   // line spacing

export class Reader {
  constructor(el, record, cb) {
    this.el = el;
    this.record = record;            // book row (needs chapters.spine, total_chars)
    this.cb = cb;                    // { onRelocated, onTapMiddle, onWord, onSelect, onDismiss }
    this.visiting = false;
    this.citeCfi = null;
    this.selCfi = null;
    this.loc = null;
  }

  async open(buf, startCfi, prefs) {
    this.book = ePub(buf);
    await this.book.ready;
    this.rendition = this.book.renderTo(this.el, {
      width: "100%", height: "100%", flow: "paginated", spread: "none",
      manager: "default", allowScriptedContent: false,
    });
    unfreezeQueues(this.rendition);
    for (const [name, t] of Object.entries(THEMES)) {
      this.rendition.themes.register(name, {
        "html, body": { background: `${t.bg} !important`, color: `${t.ink} !important` },
        "body *": { color: "inherit !important", "background-color": "transparent !important" },
        "a, a *": { color: `${t.link} !important` },
        "::selection": { background: t.sel },
        img: { "max-width": "100% !important", "max-height": "95vh !important", "object-fit": "contain" },
        "svg, table, pre": { "max-width": "100% !important" },
        pre: { "white-space": "pre-wrap !important" },
      });
    }
    this.applyPrefs(prefs);
    this.rendition.hooks.content.register((contents) => this._wire(contents));
    this.rendition.on("relocated", (loc) => this._relocated(loc));
    this.rendition.on("selected", (cfiRange, contents) => this._selected(cfiRange, contents));
    this.rendition.on("keyup", (e) => this._key(e));
    this.rendition.on("displayError", (e) => console.error("[lumen] epub display error", e));
    this._keyHandler = (e) => this._key(e);
    window.addEventListener("keyup", this._keyHandler);
    // epub.js's display() promise sometimes never settles even though the
    // page rendered, so "opened" = the first relocation (or display resolving).
    const firstLoc = new Promise((res) => this.rendition.once("relocated", res));
    const shown = this.rendition.display(startCfi || undefined).catch(() => this.rendition.display());
    await Promise.race([firstLoc, shown]);
    this._sync();
  }

  _relocated(loc) {
    if (!loc?.start || (this.loc && this.loc.start.cfi === loc.start.cfi && this.loc.end.cfi === loc.end.cfi)) return;
    this.loc = loc;
    this.cb.onRelocated?.(this.describe(loc), this.visiting);
  }
  // epub.js reports "relocated" from a paint frame; if frames are paused
  // (backgrounded page) read the location directly so progress stays right.
  _sync() {
    setTimeout(() => { try { this._relocated(this.rendition.currentLocation()); } catch {} }, 60);
  }

  destroy() {
    window.removeEventListener("keyup", this._keyHandler);
    try { this.rendition?.destroy(); } catch {}
    try { this.book?.destroy(); } catch {}
  }

  applyPrefs({ theme = "light", font = "serif", fontPct = FONT.def, lineHeight = LINE.def, justify = false } = {}) {
    if (!this.rendition) return;
    const justifyChanged = this.justify !== undefined && this.justify !== justify;
    const lineChanged = this.lineHeight !== undefined && this.lineHeight !== lineHeight;
    this.justify = justify;
    this.lineHeight = lineHeight;
    for (const c of this.rendition.getContents()) {
      if (justifyChanged) applyJustify(c.document, justify);
      if (lineChanged) applyLineHeight(c.document, lineHeight);
    }
    if ((justifyChanged || lineChanged) && this.loc) this.display(this.loc.start.cfi); // re-paginate, keep the place
    this.rendition.themes.select(theme);
    this.rendition.themes.font(FONTS[font] || FONTS.serif);
    this.rendition.themes.fontSize(fontPct + "%");
    this.theme = theme;
  }

  next() { if (!this.visiting) this.cb.onDismiss?.(); return this.rendition.next().then(() => this._sync()); }
  prev() { if (!this.visiting) this.cb.onDismiss?.(); return this.rendition.prev().then(() => this._sync()); }
  /** display() that can't hang: settles on display, the next relocation, or 2 s. */
  display(target) {
    return Promise.race([
      this.rendition.display(target).catch(() => {}),
      new Promise((res) => this.rendition.once("relocated", res)),
      new Promise((res) => setTimeout(res, 2000)),
    ]).then(() => this._sync());
  }

  get spine() { return this.record.chapters?.spine || []; }

  /** Location → UI facts: chapter, page within chapter, absolute % by characters. */
  describe(loc) {
    const idx = loc.start.index;
    const meta = this.spine.find((s) => s.i === idx) || { start: 0, len: 0, title: "" };
    let endOff = meta.len;
    const contents = this._contentsFor(idx);
    if (contents) {
      try {
        const r = contents.range(loc.end.cfi);
        endOff = offsetOf(contents.document.body, r.endContainer || r.startContainer, r.endOffset ?? r.startOffset);
      } catch {}
    }
    const abs = meta.start + endOff;
    const total = this.record.total_chars || 1;
    return {
      cfi: loc.start.cfi,
      endCfi: loc.end.cfi,
      spine_index: idx,
      offset: endOff,
      abs,
      percent: Math.min(1, abs / total),
      atEnd: !!loc.atEnd,
      chapter: meta.title,
      page: loc.start.displayed?.page || 1,
      pages: loc.start.displayed?.total || 1,
    };
  }

  /** The spoiler cutoff: the end of the page you are on. */
  cutoff() {
    const d = this.loc ? this.describe(this.loc) : { spine_index: 0, offset: 0, cfi: null, chapter: "" };
    return { spine_index: d.spine_index, offset: d.offset, cfi: d.endCfi || d.cfi, label: d.chapter };
  }

  // ---------------------------------------------------------------- citations
  async showCitation({ spine_index, quote }) {
    this.visiting = true;
    this.clearCitation();
    const sec = this.book.spine.get(spine_index);
    if (!sec) return false;
    await this.display(sec.href);
    const contents = this._contentsFor(spine_index);
    if (!contents) return false;
    const range = findQuote(contents.document.body, quote);
    if (!range) return true; // chapter shown, quote not pinpointed
    const cfi = contents.cfiFromRange(range);
    await this.display(cfi);
    this.citeCfi = cfi;
    this.rendition.annotations.highlight(cfi, {}, () => {}, "lumen-cite", {
      fill: "#d9a520", "fill-opacity": "0.28",
    });
    return true;
  }
  clearCitation() {
    if (this.citeCfi) { try { this.rendition.annotations.remove(this.citeCfi, "highlight"); } catch {} }
    this.citeCfi = null;
  }
  async returnTo(cfi) {
    this.clearCitation();
    await this.display(cfi);
    this.visiting = false;
  }

  // ---------------------------------------------------------------- selection
  clearSelection() {
    if (this.selCfi) { try { this.rendition.annotations.remove(this.selCfi, "highlight"); } catch {} }
    this.selCfi = null;
    for (const c of this.rendition?.getContents() || []) c.window.getSelection()?.removeAllRanges();
  }
  _mark(cfi) {
    this.clearSelection();
    this.selCfi = cfi;
    this.rendition.annotations.highlight(cfi, {}, () => {}, "lumen-sel", { fill: "#2e8b6a", "fill-opacity": "0.22" });
  }

  _contentsFor(idx) { return (this.rendition?.getContents() || []).find((c) => c.sectionIndex === idx); }

  _toPage(rect, contents) {
    const fr = contents.document.defaultView.frameElement.getBoundingClientRect();
    return { left: fr.left + rect.left, top: fr.top + rect.top, width: rect.width, height: rect.height, bottom: fr.top + rect.bottom, right: fr.left + rect.right };
  }

  _selected(cfiRange, contents) {
    const sel = contents.window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const text = sel.toString().trim();
    if (!text) return;
    this.selCfi = null;
    this.cb.onSelect?.({ text, cfi: cfiRange, rect: this._toPage(range.getBoundingClientRect(), contents), spine_index: contents.sectionIndex });
  }

  _key(e) {
    if (e.key === "ArrowRight") this.next();
    if (e.key === "ArrowLeft") this.prev();
  }

  _wire(contents) {
    const doc = contents.document;
    try { normalizeLayout(doc, { justify: !!this.justify }); } catch (e) { console.warn("[lumen] layout normalize failed", e); }
    applyLineHeight(doc, this.lineHeight || LINE.def);
    gestures(doc, {
      selecting: () => { const sel = contents.window.getSelection(); return sel && !sel.isCollapsed; },
      swipe: (dir) => this._swipe(dir),
      tap: (x, y, target, hold) => this._tap(x, y, contents, target, hold),
    });
    // links inside the book: follow them inside the reader
    doc.addEventListener("click", (e) => {
      const a = e.target.closest?.("a[href]");
      if (a) { e.preventDefault(); }
    });
  }

  _swipe(dir) {
    if (dir === "left") this.next();
    else if (dir === "right") this.prev();
    else if (dir === "up") this.cb.onSwipeUp?.();
    else this.cb.onSwipeDown?.();
  }

  // A quick tap turns the page (left 30% back, the rest forward); holding a
  // word briefly (hold) looks it up. A longer press is the phone's own text
  // selection, handled by _selected().
  _tap(x, y, contents, target, hold) {
    const a = target?.closest?.("a[href]");
    if (a && !hold) {
      const href = a.getAttribute("href");
      if (!/^https?:/i.test(href)) {
        try { this.rendition.display(contents.section.canonical ? new URL(href, "http://x/" + contents.section.href).pathname.slice(1) : href); } catch {}
        return;
      }
    }
    // with the controls or a toolbar open, a tap just closes them
    if (this.cb.chromeOpen?.()) { this.cb.onTapMiddle?.(); return; }
    if (this.selCfi) { this.clearSelection(); this.cb.onDismiss?.(); return; }
    if (hold) {
      const w = wordAt(contents.document, x, y);
      if (!w) return;
      const cfi = contents.cfiFromRange(w.range);
      this._mark(cfi);
      this.cb.onWord?.({ word: w.word, cfi, rect: this._toPage(w.range.getBoundingClientRect(), contents), spine_index: contents.sectionIndex, context: w.context });
      return;
    }
    const fr = contents.document.defaultView.frameElement.getBoundingClientRect();
    this._turnAt(fr.left + x);
  }

  // page turn for a tap at viewport x
  _turnAt(vx) {
    const er = this.el.getBoundingClientRect();
    (vx - er.left < er.width * 0.3) ? this.prev() : this.next();
  }

  // Taps and swipes in the margins around the page (outside the book frame)
  // count too, so the whole reading area is one big gesture surface.
  wireMargins(stage) {
    stage._lumenReader = this;
    if (stage._lumenWired) return;
    stage._lumenWired = true;
    gestures(stage, {
      selecting: () => false,
      swipe: (dir) => stage._lumenReader?._swipe(dir),
      tap: (x, y, target, hold) => {
        const r = stage._lumenReader;
        if (!r || hold || target.closest?.("#epubView iframe")) return;
        if (r.cb.chromeOpen?.()) { r.cb.onTapMiddle?.(); return; }
        if (r.selCfi) { r.clearSelection(); r.cb.onDismiss?.(); return; }
        r._turnAt(x);
      },
    });
  }
}

const HOLD_MS = 300;

// Line spacing for the whole book text, set through our own style element so
// it can change without reloading the book (wins over the book's own CSS).
function applyLineHeight(doc, lh) {
  let s = doc.getElementById("lumen-line");
  if (!s) { s = doc.createElement("style"); s.id = "lumen-line"; (doc.head || doc.documentElement).appendChild(s); }
  s.textContent = `html body, html body p, html body div, html body li, html body blockquote, html body span { line-height: ${lh} !important; }`;
}

// Shared touch/mouse gesture reader: horizontal swipe, vertical swipe, tap or
// short hold. Android follows every touch with emulated mouse events; those
// are ignored so a tap is never handled twice.
function gestures(target, { selecting, swipe, tap }) {
  let sx = 0, sy = 0, st = 0, down = false, lastTouch = 0;
  const emulated = () => Date.now() - lastTouch < 800;
  const start = (x, y) => { sx = x; sy = y; st = Date.now(); down = true; };
  const end = (x, y, el) => {
    if (!down) return;
    down = false;
    if (selecting()) return; // the phone's own selection is in progress
    const dx = x - sx, dy = y - sy, dt = Date.now() - st;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax > 30 && ax > ay * 1.2) return swipe(dx < 0 ? "left" : "right");
    if (ay > 50 && ay > ax * 1.4 && dt < 900) return swipe(dy < 0 ? "up" : "down");
    if (ax + ay < 14) tap(x, y, el, dt >= HOLD_MS);
  };
  target.addEventListener("touchstart", (e) => { lastTouch = Date.now(); const t = e.changedTouches[0]; start(t.clientX, t.clientY); }, { passive: true });
  target.addEventListener("touchend", (e) => { lastTouch = Date.now(); const t = e.changedTouches[0]; end(t.clientX, t.clientY, e.target); });
  target.addEventListener("touchcancel", () => { lastTouch = Date.now(); down = false; });
  target.addEventListener("mousedown", (e) => { if (e.button === 0 && !emulated()) start(e.clientX, e.clientY); });
  target.addEventListener("mouseup", (e) => { if (e.button === 0 && !emulated()) end(e.clientX, e.clientY, e.target); });
}

// epub.js runs its task queues on requestAnimationFrame, which browsers pause
// for background pages — the reader would then freeze until it is shown
// again, and a display() can stay pending forever. Re-drive the queues with
// setTimeout instead: same order, no dependency on paint frames.
function unfreezeQueues(rendition) {
  const tick = (fn) => setTimeout(fn, 0);
  const old = rendition.q;
  const Queue = old.constructor;
  const q = new Queue(rendition);
  q.tick = tick;
  q._q = old._q;       // keep the already-queued tasks (and their promises)
  old._q = [];         // the old queue's pending frame callback now finds nothing
  rendition.q = q;
  if (q._q.length) q.run();
  rendition.started.then(() => { if (rendition.manager?.q) rendition.manager.q.tick = tick; });
}

function wordAt(doc, x, y) {
  let r = doc.caretRangeFromPoint ? doc.caretRangeFromPoint(x, y) : null;
  if (!r && doc.caretPositionFromPoint) {
    const cp = doc.caretPositionFromPoint(x, y);
    if (cp) { r = doc.createRange(); r.setStart(cp.offsetNode, cp.offset); }
  }
  if (!r || r.startContainer.nodeType !== 3) return null;
  const node = r.startContainer, text = node.data;
  const isW = (c) => /[\p{L}'’-]/u.test(c || "");
  let i = Math.min(r.startOffset, text.length - 1);
  if (!isW(text[i])) { if (isW(text[i - 1])) i--; else return null; }
  let s = i, e = i;
  while (s > 0 && isW(text[s - 1])) s--;
  while (e < text.length - 1 && isW(text[e + 1])) e++;
  const raw = text.slice(s, e + 1);
  const lead = raw.match(/^['’-]*/)[0].length, trail = raw.match(/['’-]*$/)[0].length;
  const word = raw.slice(lead, raw.length - trail);
  if (!word) return null;
  const range = doc.createRange();
  range.setStart(node, s + lead);
  range.setEnd(node, e + 1 - trail);
  // make sure the tap was really on the word, not beside the line
  const rect = range.getBoundingClientRect();
  if (x < rect.left - 6 || x > rect.right + 6 || y < rect.top - 6 || y > rect.bottom + 6) return null;
  const para = node.parentElement?.closest("p,div,li,blockquote") || node.parentElement;
  return { word, range, context: (para?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400) };
}
