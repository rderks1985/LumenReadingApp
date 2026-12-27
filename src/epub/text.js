// One text model used everywhere: import-time extraction, the reader's
// cutoff offset, and locating citation quotes. Keeping them identical means a
// character offset computed in the reader matches the text the AI was given.

const BLOCK = new Set(["P","DIV","H1","H2","H3","H4","H5","H6","LI","BLOCKQUOTE","PRE","TR","SECTION","ARTICLE","BR","HR","DD","DT","FIGCAPTION","TABLE"]);
const SKIP = new Set(["SCRIPT","STYLE","NOSCRIPT","HEAD","TITLE"]);

/**
 * Walk the DOM under `root`, calling visit(textNode, startOffsetInModel) for
 * every text node; block elements add a single "\n". Returns the full text.
 */
export function walkText(root, visit) {
  let out = "";
  const rec = (node) => {
    if (node.nodeType === 3) {
      const t = node.data.replace(/\s+/g, " ");
      if (visit) visit(node, out.length, t);
      out += t;
      return;
    }
    if (node.nodeType !== 1 || SKIP.has(node.tagName.toUpperCase())) return;
    for (let c = node.firstChild; c; c = c.nextSibling) rec(c);
    if (BLOCK.has(node.tagName.toUpperCase()) && !out.endsWith("\n")) out += "\n";
  };
  rec(root);
  return out;
}

export function extractText(root) {
  return walkText(root).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
}

/** Character offset (in the walkText model) of a DOM position inside root. */
export function offsetOf(root, container, offset) {
  let found = -1;
  if (container.nodeType !== 3) {
    // position between children: use the first text node at/after it
    const child = container.childNodes[offset] || container;
    const tw = root.ownerDocument.createTreeWalker(child, NodeFilter.SHOW_TEXT);
    container = tw.nextNode() || container;
    offset = 0;
  }
  walkText(root, (node, start, t) => {
    if (found < 0 && node === container) {
      // map raw offset to collapsed-whitespace offset (approx: same up to collapsed runs)
      const raw = node.data.slice(0, offset).replace(/\s+/g, " ");
      found = start + Math.min(raw.length, t.length);
    }
  });
  return Math.max(0, found);
}

const norm = (s) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[—–]/g, "-").toLowerCase();

/**
 * Find `quote` inside root; returns a DOM Range or null.
 * Matching ignores case, curly quotes and whitespace differences.
 */
export function findQuote(root, quote) {
  const nodes = [];
  let text = "";
  walkText(root, (node, start, t) => { nodes.push({ node, start, t }); });
  // rebuild text purely from text nodes so indexes line up with nodes
  text = "";
  const map = [];
  for (const n of nodes) { n.start = text.length; text += n.t; map.push(n); }
  const hay = norm(text).replace(/\s/g, " ");
  const q = norm(quote).replace(/\s+/g, " ").trim();
  if (!q) return null;
  let idx = hay.indexOf(q);
  if (idx < 0) {
    // fall back to the first 8 words of the quote
    const head = q.split(" ").slice(0, 8).join(" ");
    idx = hay.indexOf(head);
    if (idx < 0) return null;
  }
  const end = Math.min(text.length, idx + q.length);
  // a start belongs to the node that contains it; an end may sit at a node's end
  const locate = (pos, isEnd) => {
    for (const n of map) {
      const stop = n.start + n.t.length;
      if (pos >= n.start && (isEnd ? pos <= stop && pos > n.start : pos < stop)) return { n, off: pos - n.start };
    }
    return null;
  };
  const a = locate(idx, false), b = locate(end, true);
  if (!a || !b) return null;
  const range = root.ownerDocument.createRange();
  range.setStart(a.n.node, rawOffset(a.n.node, a.off));
  range.setEnd(b.n.node, rawOffset(b.n.node, b.off));
  return range;
}

// collapsed-whitespace offset -> raw offset within a text node
function rawOffset(node, collapsedOff) {
  const d = node.data;
  let c = 0;
  for (let i = 0; i < d.length; i++) {
    if (c >= collapsedOff) return i;
    if (/\s/.test(d[i])) { while (i + 1 < d.length && /\s/.test(d[i + 1])) i++; }
    c++;
  }
  return d.length;
}
