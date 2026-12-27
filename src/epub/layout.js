// Make publisher/converter layout readable on a phone-sized page.
// Many EPUBs (especially PDF→EPUB conversions) assume a wide desktop page:
// deeply nested blockquotes, fixed widths, forced justification. We keep the
// book's own styling but clamp what breaks a narrow column:
//   - total left indent of nested blocks is capped (≈2.5em), right ≈1em
//   - oversized text-indent is capped
//   - text-align: justify becomes left unless the reader turned justify on
//   - nothing may be wider than the column
const SKIP = new Set(["IMG", "SVG", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "HR", "FIGURE", "VIDEO", "AUDIO", "BR", "SCRIPT", "STYLE"]);

export function normalizeLayout(doc, { justify = false } = {}) {
  const body = doc.body;
  if (!body) return;
  const win = doc.defaultView;
  const fs = parseFloat(win.getComputedStyle(body).fontSize) || 16;
  const MAX_L = fs * 2.5, MAX_R = fs * 1, MAX_TI = fs * 2.5;
  const indent = new Map([[body, { l: 0, r: 0 }]]);

  if (!body.dataset.lumenNorm) {
    for (const el of body.querySelectorAll("*")) {
      if (SKIP.has(el.tagName.toUpperCase())) continue;
      const cs = win.getComputedStyle(el);
      if (cs.display.startsWith("inline") || cs.display === "none") continue;
      // first pass only: remember what the publisher asked for
      if (cs.textAlign === "justify") el.dataset.lumenJustify = "1";
      const parent = indent.get(el.parentElement) || { l: 0, r: 0 };
      const ml = Math.max(0, parseFloat(cs.marginLeft) || 0), pl = Math.max(0, parseFloat(cs.paddingLeft) || 0);
      const mr = Math.max(0, parseFloat(cs.marginRight) || 0), pr = Math.max(0, parseFloat(cs.paddingRight) || 0);
      const centered = ml > 0 && Math.abs(ml - mr) < 1 && pl === 0; // margin:auto-ish blocks
      let l = parent.l + ml + pl, r = parent.r + mr + pr;
      if (!centered && l > MAX_L) {
        const room = Math.max(0, MAX_L - parent.l);
        el.style.setProperty("margin-left", Math.min(ml, room) + "px", "important");
        el.style.setProperty("padding-left", Math.max(0, Math.min(pl, room - Math.min(ml, room))) + "px", "important");
        l = parent.l + room;
      }
      if (!centered && r > MAX_R) {
        const room = Math.max(0, MAX_R - parent.r);
        el.style.setProperty("margin-right", Math.min(mr, room) + "px", "important");
        el.style.setProperty("padding-right", "0px", "important");
        r = parent.r + room;
      }
      if (Math.abs(parseFloat(cs.textIndent) || 0) > MAX_TI) el.style.setProperty("text-indent", "1.2em", "important");
      if (cs.width.endsWith("px") && parseFloat(cs.width) > 0) el.style.setProperty("max-width", "100%", "important");
      indent.set(el, { l, r });
    }
    body.dataset.lumenNorm = "1";
  }
  applyJustify(doc, justify);
}

export function applyJustify(doc, justify) {
  for (const el of doc.querySelectorAll("[data-lumen-justify]")) {
    el.style.setProperty("text-align", justify ? "justify" : "left", "important");
  }
  doc.body.style.setProperty("hyphens", justify ? "auto" : "manual");
  doc.body.style.setProperty("-webkit-hyphens", justify ? "auto" : "manual");
}
