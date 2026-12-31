// LOCAL mode: everything lives in this browser's IndexedDB.
// AI questions go to the dev server's /api/ask (which holds the key).
import * as idb from "./idb.js";

const uuid = () => crypto.randomUUID();
async function postJson(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok || data.error) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

export const local = {
  mode: "local",
  async needsSignIn() { return false; },
  async signIn() {},
  async signOut() {},

  async listBooks() {
    const books = await idb.all("books");
    const prog = await idb.all("reading_progress");
    const pm = new Map(prog.map((p) => [p.book_id, p]));
    return books.map((b) => ({ ...b, progress: pm.get(b.id) || null }))
      .sort((a, b) => (b.progress?.updated_at || b.added_at).localeCompare(a.progress?.updated_at || a.added_at));
  },
  async getBook(id) { return idb.get("books", id); },
  async findByHash(hash) { return (await idb.all("books")).find((b) => b.file_hash === hash) || null; },

  async addBook(meta, file, sections) {
    const book = { id: uuid(), added_at: new Date().toISOString(), status: "ready", ...meta };
    await idb.put("files", { id: book.id, blob: file });
    await idb.putMany("book_text", sections.map((s) => ({ key: `${book.id}:${s.spine_index}`, book_id: book.id, ...s })));
    await idb.put("books", book);
    return book;
  },
  async updateBook(id, patch) {
    const b = await idb.get("books", id);
    if (b) await idb.put("books", { ...b, ...patch });
  },
  async deleteBook(id) {
    const secs = await idb.byIndex("book_text", "book_id", id);
    for (const s of secs) await idb.del("book_text", s.key);
    for (const m of (await idb.all("bookmarks")).filter((x) => x.book_id === id)) await idb.del("bookmarks", m.id);
    for (const p of (await idb.all("portraits")).filter((x) => x.book_id === id)) await idb.del("portraits", p.id);
    for (const a of (await idb.all("ai_answers")).filter((x) => x.book_id === id)) await idb.del("ai_answers", a.id);
    await idb.del("files", id);
    await idb.del("reading_progress", id);
    await idb.del("books", id);
  },
  async getEpub(id) {
    const f = await idb.get("files", id);
    return f ? f.blob.arrayBuffer() : null;
  },
  async getSections(id) {
    return (await idb.byIndex("book_text", "book_id", id)).sort((a, b) => a.spine_index - b.spine_index);
  },

  async getProgress(id) { return idb.get("reading_progress", id); },
  async deleteProgress(id) { return idb.del("reading_progress", id); },
  async setProgress(id, p) { return idb.put("reading_progress", { book_id: id, ...p, updated_at: new Date().toISOString() }); },

  async addBookmark(book_id, location, note) { return idb.put("bookmarks", { id: uuid(), book_id, location, note, created_at: new Date().toISOString() }); },
  async listBookmarks(book_id) { return (await idb.all("bookmarks")).filter((b) => b.book_id === book_id); },
  async deleteBookmark(id) { return idb.del("bookmarks", id); },

  async listFinished() { return idb.all("finished_books"); },
  async addFinished(rec) { return idb.put("finished_books", { id: uuid(), source: "epub", is_reread: false, ...rec }); },
  async updateFinished(id, patch) { const r = await idb.get("finished_books", id); if (r) await idb.put("finished_books", { ...r, ...patch }); },
  async deleteFinished(id) { return idb.del("finished_books", id); },

  async startSession(book_id) { return idb.put("reading_sessions", { id: uuid(), book_id, started_at: new Date().toISOString(), ended_at: null, locations_read: 0, chars_read: 0 }); },
  async updateSession(id, patch) { const r = await idb.get("reading_sessions", id); if (r) await idb.put("reading_sessions", { ...r, ...patch }); },
  // optional [from, to) ISO range, so stats only load the period they show
  async listSessions(from, to) { return (await idb.all("reading_sessions")).filter((s) => (!from || s.started_at >= from) && (!to || s.started_at < to)); },

  async getGoals() { return idb.all("goals"); },
  // year 0 = the default for any year; a real year overrides it for that year
  async setGoal(period, metric, target, year = 0) { return idb.put("goals", { key: `${period}:${metric}:${year}`, period, metric, target, year }); },

  async addVocab(rec) { return idb.put("vocab", { id: uuid(), lang_from: "en", lang_to: "nl", created_at: new Date().toISOString(), ...rec }); },
  async listVocab() { return idb.all("vocab"); },

  // Portraits: the dev server draws them; this browser keeps them.
  async describeCharacter({ book, name, scope, cutoff }) {
    const sections = await this.getSections(book.id);
    return postJson("/api/portrait", { step: "describe", name, scope, cutoff, bookTitle: book.title, sections });
  },
  async drawPortrait({ book, name, scope, cutoff, description }) {
    const data = await postJson("/api/portrait", { step: "draw", name, scope, bookTitle: book.title, description });
    const d = description;
    const portrait = {
      id: uuid(), book_id: book.id, name: d.name, query: name, summary: d.summary, appearance: d.appearance,
      assumed: d.assumed, evidence: d.evidence, scope, cutoff_label: scope === "cutoff" ? cutoff?.label ?? null : null,
      image_url: `data:${data.image.mime};base64,${data.image.base64}`, model: data.image.model, created_at: new Date().toISOString(),
    };
    await idb.put("portraits", portrait);
    return { status: "ok", portrait };
  },
  async listPortraits(book_id) {
    return (await idb.all("portraits")).filter((p) => !book_id || p.book_id === book_id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
  async deletePortrait(id) { return idb.del("portraits", id); },

  async listTbr() { return idb.all("tbr_items"); },
  async saveTbr(rows) {
    const out = rows.map((r) => ({ added_at: new Date().toISOString(), ...r, id: r.id || uuid() }));
    await idb.putMany("tbr_items", out);
    return out;
  },
  async updateTbr(id, patch) { const r = await idb.get("tbr_items", id); if (r) await idb.put("tbr_items", { ...r, ...patch }); },
  async deleteTbr(id) { return idb.del("tbr_items", id); },

  // Same contract as the Edge Function. In local mode the dev server has no
  // database, so we pass the sections up to the cutoff section along.
  async saveAnswer(row) { const r = { id: uuid(), created_at: new Date().toISOString(), ...row }; await idb.put("ai_answers", r); return r; },
  async listAnswers(book_id) { return (await idb.all("ai_answers")).filter((a) => a.book_id === book_id).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
  async deleteAnswer(id) { return idb.del("ai_answers", id); },

  async ask({ book, question, selection, mode, cutoff, quality }) {
    const sections = (await this.getSections(book.id)).filter((s) => s.spine_index <= cutoff.spine_index);
    const r = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, selection, mode, cutoff, quality, bookTitle: book.title, sections }),
    });
    const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    if (!r.ok || data.error) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  },
};
