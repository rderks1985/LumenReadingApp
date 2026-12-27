// Supabase Edge Function: POST /functions/v1/ask
// Body: { question, book_id, cutoff: { spine_index, offset, cfi, label }, selection?, mode? }
// Holds GEMINI_API_KEY as a secret; the app never sees it or builds prompts.
import { createClient } from "npm:@supabase/supabase-js@2";
import { answerQuestion } from "../_shared/answer.js";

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

  // Identify the caller from their JWT, then read with the service role,
  // filtering on that owner explicitly.
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await anon.auth.getUser();
  if (!user) return json({ error: "Not signed in" }, 401);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const { question, book_id, cutoff, selection, mode } = body ?? {};
  if (!book_id || !cutoff || typeof cutoff.spine_index !== "number") return json({ error: "book_id and cutoff are required" }, 400);

  const { data: book } = await admin.from("books").select("id,title").eq("id", book_id).eq("owner", user.id).single();
  if (!book) return json({ error: "Book not found" }, 404);

  // Prefix MVP: only sections up to (and including) the cutoff section.
  const { data: sections, error } = await admin
    .from("book_text")
    .select("spine_index,title,text,start_pos")
    .eq("book_id", book_id).eq("owner", user.id)
    .lte("spine_index", cutoff.spine_index)
    .order("spine_index");
  if (error) return json({ error: error.message }, 500);

  try {
    const result = await answerQuestion({
      question, selection, mode, cutoff,
      bookTitle: book.title, cutoffLabel: cutoff.label,
      sections: sections ?? [], apiKey, model: Deno.env.get("GEMINI_MODEL") || undefined,
    });

    // History (best effort; never blocks the answer).
    const { data: thread } = await admin.from("ai_threads")
      .insert({ owner: user.id, book_id, cutoff_location: cutoff.cfi ?? null }).select("id").single();
    if (thread) {
      await admin.from("ai_messages").insert([
        { owner: user.id, thread_id: thread.id, role: "user", text: question || mode || "" },
        { owner: user.id, thread_id: thread.id, role: "assistant", text: result.answer, citations: result.citations },
      ]);
    }
    return json(result);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 502);
  }
});
