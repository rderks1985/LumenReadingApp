// To-read lists imported from a saved Goodreads shelf page (.mhtml or .html),
// plus the matching that crosses books off when you finish them in Lumen.

/** Read a File and return { listName, items: [{ gr_id, title, series, author, pages, cover, position }] }. */
export async function parseShelfFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const head = latin1(bytes.subarray(0, 4000));
  let html, images = new Map();
  if (/^MIME-Version:/im.test(head) && /multipart\/related/i.test(head)) {
    ({ html, images } = readMhtml(latin1(bytes)));
  } else {
    html = new TextDecoder("utf-8").decode(bytes);
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows = [...doc.querySelectorAll("tr.bookalike, tr[id^='review_']")];
  if (!rows.length) throw new Error("No books found. Save your Goodreads shelf page (the list view) and pick that file.");
  const items = rows.map((tr, i) => {
    const titleA = tr.querySelector("td.title a");
    const series = clean(titleA?.querySelector("span")?.textContent || "").replace(/^\(|\)$/g, "");
    const fullTitle = clean(titleA?.getAttribute("title") || titleA?.textContent || "");
    const title = series ? clean(fullTitle.split(`(${series})`).join("")) || fullTitle : fullTitle;
    const href = titleA?.getAttribute("href") || "";
    const gr_id = (href.match(/book\/show\/(\d+)/) || [])[1] || tr.id || `${title}|${i}`;
    const authorRaw = clean(tr.querySelector("td.author a")?.textContent || "");
    const pagesTxt = clean(tr.querySelector("td.num_pages .value")?.textContent || "");
    const pages = parseInt(pagesTxt.replace(/[^\d]/g, ""), 10) || null;
    const imgSrc = tr.querySelector("td.cover img")?.getAttribute("src") || "";
    const cover = images.get(imgSrc) || (imgSrc.startsWith("http") ? imgSrc.replace(/\._S[XY]\d+_\./, ".") : null);
    return { gr_id: String(gr_id), title, series: series || null, author: flipName(authorRaw), pages, cover, position: i };
  }).filter((x) => x.title);
  const t = clean(doc.querySelector("title")?.textContent || "");
  const listName = (t.match(/[‘'"]([^’'"]+)[’'"]\s+books/) || [])[1] || file.name.replace(/\.(m?html?)$/i, "");
  // Link back to the shelf on Goodreads: https://www.goodreads.com/review/list/<user>?shelf=<name>
  const userId = ([...doc.querySelectorAll("a[href*='/review/list/']")].map((a) => (a.getAttribute("href").match(/review\/list\/(\d+)/) || [])[1]).find(Boolean));
  const shelfUrl = userId ? `https://www.goodreads.com/review/list/${userId}?shelf=${encodeURIComponent(listName)}` : null;
  return { listName, items: items.map((it) => ({ ...it, shelf_url: shelfUrl })) };
}

/** Goodreads page for an imported book (gr_id is the Goodreads book id). */
export const goodreadsBookUrl = (it) => /^\d+$/.test(it.gr_id || "") ? `https://www.goodreads.com/book/show/${it.gr_id}` : null;

const clean = (s) => String(s).replace(/\s+/g, " ").trim();
// "Akhtar, Zamil" -> "Zamil Akhtar"
const flipName = (a) => { const m = a.match(/^([^,]+),\s*(.+)$/); return m ? `${m[2]} ${m[1]}` : a; };
function latin1(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
}

/** Split an MHTML archive into its main HTML and a map of image URL -> data URL. */
function readMhtml(raw) {
  const boundary = (raw.match(/boundary="?([^"\r\n;]+)"?/i) || [])[1];
  if (!boundary) throw new Error("This .mhtml file looks damaged.");
  const parts = raw.split("--" + boundary).slice(1);
  let html = "";
  const images = new Map();
  for (const p of parts) {
    const split = p.search(/\r?\n\r?\n/);
    if (split < 0) continue;
    const headers = p.slice(0, split), body = p.slice(split).replace(/^\r?\n\r?\n/, "");
    const type = (headers.match(/Content-Type:\s*([^;\r\n]+)/i) || [])[1]?.trim().toLowerCase() || "";
    const enc = (headers.match(/Content-Transfer-Encoding:\s*(\S+)/i) || [])[1]?.toLowerCase() || "";
    const loc = (headers.match(/Content-Location:\s*(\S+)/i) || [])[1] || "";
    if (type === "text/html" && !html) {
      const bin = enc === "quoted-printable" ? body.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        : enc === "base64" ? atob(body.replace(/\s+/g, "")) : body;
      html = new TextDecoder("utf-8").decode(Uint8Array.from(bin, (c) => c.charCodeAt(0) & 255));
    } else if (type.startsWith("image/") && enc === "base64" && loc) {
      images.set(loc, `data:${type};base64,${body.replace(/\s+/g, "")}`);
    }
  }
  if (!html) throw new Error("No page found inside this .mhtml file.");
  return { html, images };
}

/* ---------------- matching to books you finished / are reading in Lumen ---------------- */
export const normTitle = (t) => String(t || "").toLowerCase()
  .replace(/\(.*?\)/g, " ").split(/[:–—]/)[0]
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim()
  .replace(/^(the|a|an) /, "");
const lastName = (a) => String(a || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z\s-]/g, " ").trim().split(/\s+/).pop() || "";

/** Does a Lumen book / finished record (title, author) refer to this to-read item? */
export function sameBook(item, other) {
  const a = normTitle(item.title), b = normTitle(other.title);
  if (!a || !b) return false;
  const titleOk = a === b || (a.length > 6 && b.startsWith(a + " ")) || (b.length > 6 && a.startsWith(b + " "));
  if (!titleOk) return false;
  if (!other.author || !item.author) return true;
  const ln = lastName(item.author);
  return !ln || String(other.author).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes(ln);
}

/** Merge a fresh import into the stored items: keeps crossed-off state and hand-typed page counts. */
export function mergeImport(existing, listName, items) {
  const byId = new Map(existing.filter((e) => e.list === listName).map((e) => [e.gr_id, e]));
  const out = [];
  let added = 0;
  for (const it of items) {
    const old = byId.get(it.gr_id);
    if (old) out.push({ ...old, shelf_url: it.shelf_url || old.shelf_url, title: it.title, series: it.series, author: it.author, position: it.position, cover: it.cover || old.cover, pages: it.pages ?? old.pages });
    else { out.push({ ...it, list: listName, done_on: null }); added++; }
  }
  return { rows: out, added, updated: out.length - added };
}
