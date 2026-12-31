import fs from "node:fs";
import { defineConfig, loadEnv } from "vite";
import { answerQuestion, cutToPrefix } from "./supabase/functions/_shared/answer.js";
import { describeFromBook, drawPortrait, cleanDescription, gatherMentions } from "./supabase/functions/_shared/portrait.js";

// Local-mode AI: during `npm run dev` only, /api/ask implements the same
// contract as the Supabase Edge Function, using GEMINI_API_KEY from .env.
// The key stays in this Node process — it is never bundled into the client
// (only VITE_* variables are exposed to the browser).
function localAsk(env) {
  return {
    name: "lumen-local-ask",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/ask", async (req, res) => {
        const send = (code, body) => {
          res.statusCode = code;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(body));
        };
        if (req.method !== "POST") return send(405, { error: "POST only" });
        let raw = "";
        for await (const chunk of req) raw += chunk;
        let body;
        try { body = JSON.parse(raw); } catch { return send(400, { error: "Bad JSON" }); }
        const { question, selection, mode, cutoff, bookTitle, sections, quality } = body;

        if (!env.GEMINI_API_KEY) {
          if (env.LUMEN_MOCK_AI === "1") return send(200, mockAnswer(sections, cutoff, selection));
          return send(500, { error: "GEMINI_API_KEY is not set in .env (or set LUMEN_MOCK_AI=1 to test the UI)" });
        }
        try {
          const result = await answerQuestion({
            question, selection, mode, cutoff, bookTitle, cutoffLabel: cutoff?.label,
            sections: sections || [], apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined, quality,
          });
          send(200, result);
        } catch (e) {
          send(502, { error: String(e.message || e) });
        }
      });

      // Character portraits (same contract as the "portrait" Edge Function, minus saving:
      // in local mode the browser stores the result in IndexedDB).
      server.middlewares.use("/api/portrait", async (req, res) => {
        const send = (code, body) => { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
        if (req.method !== "POST") return send(405, { error: "POST only" });
        let raw = "";
        for await (const chunk of req) raw += chunk;
        let body;
        try { body = JSON.parse(raw); } catch { return send(400, { error: "Bad JSON" }); }
        const { step = "describe", name, scope = "book", cutoff, bookTitle, sections = [], description } = body;
        if (!name?.trim()) return send(400, { error: "name is required" });
        const secs = scope === "cutoff" && cutoff ? cutToPrefix(sections, cutoff) : sections;
        if (!env.GEMINI_API_KEY) {
          if (env.LUMEN_MOCK_AI === "1") return send(200, mockPortrait(step, name.trim(), secs));
          return send(500, { error: "GEMINI_API_KEY is not set in .env (or set LUMEN_MOCK_AI=1 to test the UI)" });
        }
        try {
          if (step === "draw") {
            const image = await drawPortrait({ apiKey: env.GEMINI_API_KEY, imageModel: env.GEMINI_IMAGE_MODEL || undefined, bookTitle, description: cleanDescription(description) });
            return send(200, { status: "drawn", image });
          }
          send(200, await describeFromBook({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined, bookTitle, name: name.trim(), sections: secs }));
        } catch (e) {
          send(502, { error: String(e.message || e) });
        }
      });
    },
  };
}

// Fake portrait for UI testing: a placeholder image and a description quoting a real mention.
function mockPortrait(step, name, sections) {
  if (step === "draw") {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b3a52"/><stop offset="1" stop-color="#2e1f2e"/></linearGradient></defs><rect width="600" height="800" fill="url(#g)"/><circle cx="300" cy="300" r="120" fill="#d9b99b"/><path d="M110 800c0-150 85-260 190-260s190 110 190 260z" fill="#3c875c"/><text x="300" y="720" fill="#fff" font-family="Georgia" font-size="34" text-anchor="middle">Mock portrait</text></svg>`;
    return { status: "drawn", image: { mime: "image/svg+xml", base64: Buffer.from(svg).toString("base64"), model: "mock" } };
  }
  const { text, mentions } = gatherMentions(sections, name);
  if (!mentions) return { status: "not_found", message: `“${name}” isn't mentioned in the part of the book that was searched.` };
  const first = name.split(" ")[0];
  const line = text.split("\n").find((l) => l.includes(first) && l.length > 30) || "";
  const quote = line.split(/(?<=[.!?])\s+/).find((s) => s.includes(first)) || line.slice(0, 120);
  return {
    status: "described", mentions,
    description: {
      name, summary: `(Mock — no API key configured.) A character mentioned ${mentions} times.`,
      appearance: "This is a placeholder description used to test the portrait screen without calling Gemini.",
      assumed: "everything (mock)", setting: "", image_prompt: "",
      evidence: quote ? [{ trait: "mention", quote: quote.trim() }] : [],
    },
  };
}

// Deterministic fake answer that still cites real text before the cutoff.
function mockAnswer(sections = [], cutoff = {}, selection) {
  const before = sections.filter((s) => s.spine_index <= (cutoff.spine_index ?? 0) && s.text.trim().length > 200);
  if (!before.length) return { status: "insufficient", answer: "Not enough of the book has been read yet.", citations: [], options: [] };
  const pick = (s) => {
    const sentences = s.text.split(/(?<=[.!?])\s+/).filter((x) => x.split(" ").length > 8 && x.length < 220);
    return sentences[Math.floor(sentences.length / 3)] || s.text.slice(0, 120);
  };
  const a = before[0], b = before[before.length - 1];
  return {
    status: "answer",
    answer: `(Mock answer — no API key configured.) ${selection ? `**${selection}** ` : "This "}is grounded in the text you have read so far [1], up to your current spot [2].`,
    citations: [
      { n: 1, spine_index: a.spine_index, section_title: a.title, quote: pick(a).trim() },
      { n: 2, spine_index: b.spine_index, section_title: b.title, quote: pick(b).trim() },
    ],
    options: [],
  };
}

// Every build gets its own service-worker cache name, so a new deploy
// replaces the old cached app instead of piling up next to it.
function versionedServiceWorker() {
  return {
    name: "lumen-sw-version",
    apply: "build",
    generateBundle() {
      const src = fs.readFileSync("public/sw.js", "utf8").replace("lumen-shell-dev", `lumen-shell-${Date.now().toString(36)}`);
      this.emitFile({ type: "asset", fileName: "sw.js", source: src });
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // Only these two Supabase values are built into the app (both are public by
  // design; access is protected by row-level security). They are read from
  // SUPABASE_URL / SUPABASE_ANON_KEY (e.g. Vercel's environment variables),
  // falling back to the older VITE_ names. No other SUPABASE_* variable, such
  // as a service key, can reach the browser this way.
  const supaUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL || "";
  const supaKey = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "";
  // A production build without the Supabase settings would quietly become a
  // browser-only app (empty library, no sync), so stop the build instead.
  // LUMEN_ALLOW_LOCAL=1 (or VITE_LUMEN_LOCAL=1) builds the local version on purpose.
  if (command === "build" && (!supaUrl || !supaKey) && env.LUMEN_ALLOW_LOCAL !== "1" && env.VITE_LUMEN_LOCAL !== "1") {
    throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY must be set for a production build (in Vercel: Settings → Environment Variables). Set LUMEN_ALLOW_LOCAL=1 to build the browser-only version on purpose.");
  }
  return {
    plugins: [localAsk(env), versionedServiceWorker()],
    define: {
      __SUPABASE_URL__: JSON.stringify(supaUrl),
      __SUPABASE_ANON_KEY__: JSON.stringify(supaKey),
    },
    server: { port: 5173 },
    build: { target: "es2020", chunkSizeWarningLimit: 1500 },
  };
});
