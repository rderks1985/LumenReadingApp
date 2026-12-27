// Supabase Edge Function: POST /functions/v1/portrait
// Two steps, each a separate request so neither runs into the server's time limit:
//   { step: "describe", book_id, name, scope: "book" | "cutoff", cutoff? }  -> { status: "described", description }
//   { step: "draw", book_id, name, scope, cutoff?, description }            -> { status: "ok", portrait }
// "describe" reads the book's text (whole book, or up to the reader's place); "draw" paints and saves.
import { createClient } from "npm:@supabase/supabase-js@2";
import { cutToPrefix } from "../_shared/answer.js";
import { describeFromBook, drawPortrait, cleanDescription } from "../_shared/portrait.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return json({ error: "GEMINI_API_KEY is not set on the function" }, 500);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await anon.auth.getUser();
  if (!user) return json({ error: "Not signed in" }, 401);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const { step = "describe", book_id, name, scope = "book", cutoff } = body ?? {};
  if (!book_id || !name?.trim()) return json({ error: "book_id and name are required" }, 400);
  if (scope === "cutoff" && typeof cutoff?.spine_index !== "number") return json({ error: "cutoff is required" }, 400);

  const { data: book } = await admin.from("books").select("id,title").eq("id", book_id).eq("owner", user.id).single();
  if (!book) return json({ error: "Book not found" }, 404);

  try {
    if (step === "describe") {
      let q = admin.from("book_text").select("spine_index,title,text").eq("book_id", book_id).eq("owner", user.id).order("spine_index");
      if (scope === "cutoff") q = q.lte("spine_index", cutoff.spine_index);
      const { data: rows, error } = await q;
      if (error) return json({ error: error.message }, 500);
      const sections = scope === "cutoff" ? cutToPrefix(rows ?? [], cutoff) : rows ?? [];
      return json(await describeFromBook({
        apiKey, bookTitle: book.title, name: name.trim(), sections, model: Deno.env.get("GEMINI_MODEL") || undefined,
      }));
    }

    if (step !== "draw") return json({ error: "Unknown step" }, 400);
    const d = cleanDescription(body.description);
    if (!d.appearance) return json({ error: "description is required" }, 400);
    const image = await drawPortrait({ apiKey, bookTitle: book.title, description: d, imageModel: Deno.env.get("GEMINI_IMAGE_MODEL") || undefined });

    const id = crypto.randomUUID();
    const ext = image.mime.includes("jpeg") ? "jpg" : "png";
    const path = `${user.id}/${book_id}/${id}.${ext}`;
    const bytes = Uint8Array.from(atob(image.base64), (c) => c.charCodeAt(0));
    const up = await admin.storage.from("portraits").upload(path, bytes, { contentType: image.mime });
    if (up.error) return json({ error: "Couldn't save the image: " + up.error.message }, 500);

    const { data: row, error: insErr } = await admin.from("portraits").insert({
      id, owner: user.id, book_id, name: d.name || name.trim(), query: name.trim(), summary: d.summary,
      appearance: d.appearance, assumed: d.assumed, evidence: d.evidence,
      scope, cutoff_label: scope === "cutoff" ? cutoff?.label ?? null : null,
      image_path: path, model: image.model,
    }).select().single();
    if (insErr) return json({ error: insErr.message }, 500);

    const { data: signed } = await admin.storage.from("portraits").createSignedUrl(path, 60 * 60);
    return json({ status: "ok", portrait: { ...row, image_url: signed?.signedUrl ?? null } });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 502);
  }
});
