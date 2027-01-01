// SUPABASE mode: Postgres tables (RLS, owner = auth.uid()), private "epubs"
// Storage bucket, and the "ask" Edge Function that holds the Gemini key.
import { createClient } from "@supabase/supabase-js";

export function createRemote(url, anonKey) {
  const sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const uid = async () => (await sb.auth.getUser()).data.user?.id;
  const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  // Call an Edge Function and surface its own error message (not just "non-2xx status code").
  const invoke = async (fn, body) => {
    const { data, error } = await sb.functions.invoke(fn, { body });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch {}
      if (/non-2xx|Failed to send|timed? ?out/i.test(msg)) msg = "The server took too long or stopped. Please try again.";
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  };

  return {
    mode: "supabase",
    sb,
    async needsSignIn() { return !(await sb.auth.getSession()).data.session; },
    async signIn(email, password) { must(await sb.auth.signInWithPassword({ email, password })); },
    async signOut() { await sb.auth.signOut(); },

    async listBooks() {
      // no chapters here: the full table of contents is only loaded when a book is opened
      const books = must(await sb.from("books").select("id,title,author,cover,status,total_locations,total_chars,file_hash,added_at,up_next").eq("status", "ready"));
      const prog = must(await sb.from("reading_progress").select("*"));
      const pm = new Map(prog.map((p) => [p.book_id, p]));
      return books.map((b) => ({ ...b, progress: pm.get(b.id) || null }))
        .sort((a, b) => (b.progress?.updated_at || b.added_at).localeCompare(a.progress?.updated_at || a.added_at));
    },
    async getBook(id) { return must(await sb.from("books").select("*").eq("id", id).single()); },
    async findByHash(hash) { return must(await sb.from("books").select("id,title").eq("file_hash", hash).eq("status", "ready").maybeSingle()); },

    async addBook(meta, file, sections) {
      const owner = await uid();
      // an earlier import of this file that failed halfway: clear it first
      const stale = must(await sb.from("books").select("id,epub_path").eq("file_hash", meta.file_hash).neq("status", "ready"));
      for (const s of stale) await this._purge(s);
      const book = must(await sb.from("books").insert({ ...meta, status: "uploading" }).select("*").single());
      const path = `${owner}/${book.id}.epub`;
      try {
        must(await sb.storage.from("epubs").upload(path, file, { contentType: "application/epub+zip", upsert: true }));
        must(await sb.from("books").update({ status: "processing", epub_path: path }).eq("id", book.id));
        // insert text in batches so one huge request doesn't fail
        for (let i = 0; i < sections.length; i += 20) {
          must(await sb.from("book_text").insert(sections.slice(i, i + 20).map((s) => ({ book_id: book.id, ...s }))));
        }
        return must(await sb.from("books").update({ status: "ready" }).eq("id", book.id).select("*").single());
      } catch (e) {
        await this._purge({ id: book.id, epub_path: path }).catch(() => {}); // leave nothing half-saved
        throw e;
      }
    },
    async updateBook(id, patch) { must(await sb.from("books").update(patch).eq("id", id)); },
    async deleteBook(id) {
      const b = must(await sb.from("books").select("id,epub_path").eq("id", id).maybeSingle());
      if (b) await this._purge(b);
    },
    // Remove a book with its files: the EPUB and any portrait images. Rows that
    // belong to it (text, progress, portraits…) go with it via "on delete cascade".
    async _purge(b) {
      const pics = must(await sb.from("portraits").select("image_path").eq("book_id", b.id)).map((p) => p.image_path).filter(Boolean);
      if (pics.length) must(await sb.storage.from("portraits").remove(pics));
      if (b.epub_path) must(await sb.storage.from("epubs").remove([b.epub_path]));
      must(await sb.from("books").delete().eq("id", b.id));
    },
    async getEpub(id) {
      const b = await this.getBook(id);
      const blob = must(await sb.storage.from("epubs").download(b.epub_path));
      return blob.arrayBuffer();
    },
    async getSections(id) {
      return must(await sb.from("book_text").select("spine_index,href,title,start_pos").eq("book_id", id).order("spine_index"));
    },

    async getProgress(id) { return must(await sb.from("reading_progress").select("*").eq("book_id", id).maybeSingle()); },
    async deleteProgress(id) { must(await sb.from("reading_progress").delete().eq("book_id", id)); },
    async setProgress(id, p) {
      must(await sb.from("reading_progress").upsert({ book_id: id, ...p, updated_at: new Date().toISOString() }));
    },

    async addBookmark(book_id, location, note) { return must(await sb.from("bookmarks").insert({ book_id, location, note }).select().single()); },
    async listBookmarks(book_id) { return must(await sb.from("bookmarks").select("*").eq("book_id", book_id)); },
    async deleteBookmark(id) { must(await sb.from("bookmarks").delete().eq("id", id)); },

    async listFinished() { return must(await sb.from("finished_books").select("*")); },
    async addFinished(rec) { return must(await sb.from("finished_books").insert(rec).select().single()); },
    async updateFinished(id, patch) { must(await sb.from("finished_books").update(patch).eq("id", id)); },
    async deleteFinished(id) { must(await sb.from("finished_books").delete().eq("id", id)); },

    async startSession(book_id) { return must(await sb.from("reading_sessions").insert({ book_id }).select().single()); },
    async updateSession(id, patch) { must(await sb.from("reading_sessions").update(patch).eq("id", id)); },
    async listSessions(from, to) {
      let q = sb.from("reading_sessions").select("started_at,chars_read");
      if (from) q = q.gte("started_at", from);
      if (to) q = q.lt("started_at", to);
      return must(await q);
    },

    async getGoals() { return must(await sb.from("goals").select("*")); },
    async setGoal(period, metric, target, year = 0) { must(await sb.from("goals").upsert({ period, metric, target, year }, { onConflict: "owner,period,metric,year" })); },

    async addVocab(rec) { return must(await sb.from("vocab").insert(rec).select().single()); },
    async listVocab() { return must(await sb.from("vocab").select("*")); },

    async describeCharacter({ book, name, scope, cutoff }) {
      return invoke("portrait", { step: "describe", book_id: book.id, name, scope, cutoff });
    },
    async drawPortrait({ book, name, scope, cutoff, description }) {
      return invoke("portrait", { step: "draw", book_id: book.id, name, scope, cutoff, description });
    },
    async listPortraits(book_id) {
      let q = sb.from("portraits").select("*").order("created_at", { ascending: false });
      if (book_id) q = q.eq("book_id", book_id);
      const rows = must(await q);
      if (!rows.length) return rows;
      const signed = must(await sb.storage.from("portraits").createSignedUrls(rows.map((r) => r.image_path), 60 * 60));
      const byPath = new Map(signed.map((s) => [s.path, s.signedUrl]));
      return rows.map((r) => ({ ...r, image_url: byPath.get(r.image_path) || null }));
    },
    async deletePortrait(id) {
      const row = must(await sb.from("portraits").select("image_path").eq("id", id).single());
      await sb.storage.from("portraits").remove([row.image_path]);
      must(await sb.from("portraits").delete().eq("id", id));
    },

    async listTbr() { return must(await sb.from("tbr_items").select("*")); },
    async saveTbr(rows) {
      const fresh = rows.filter((r) => !r.id), known = rows.filter((r) => r.id);
      const out = [];
      if (known.length) out.push(...must(await sb.from("tbr_items").upsert(known.map(({ owner, ...r }) => r)).select()));
      for (let i = 0; i < fresh.length; i += 50) out.push(...must(await sb.from("tbr_items").insert(fresh.slice(i, i + 50)).select()));
      return out;
    },
    async updateTbr(id, patch) { must(await sb.from("tbr_items").update(patch).eq("id", id)); },
    async deleteTbr(id) { must(await sb.from("tbr_items").delete().eq("id", id)); },

    async saveAnswer(row) { return must(await sb.from("ai_answers").insert(row).select("*").single()); },
    async listAnswers(book_id) { return must(await sb.from("ai_answers").select("*").eq("book_id", book_id).order("created_at", { ascending: false })); },
    async deleteAnswer(id) { must(await sb.from("ai_answers").delete().eq("id", id)); },

    async ask({ book, question, selection, mode, cutoff, quality }) {
      const { data, error } = await sb.functions.invoke("ask", {
        body: { question, selection, mode, cutoff, quality, book_id: book.id },
      });
      if (error) {
        let msg = error.message;
        try { msg = (await error.context.json()).error || msg; } catch {}
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
  };
}
