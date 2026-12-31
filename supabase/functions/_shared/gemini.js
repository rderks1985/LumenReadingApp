// Gemini calls shared by the Edge Functions (Deno) and the local dev server (Node).
// Each model gets a time limit. A busy, overloaded or slow model is not retried:
// the next model in the list is tried at once (the big Flash models can hang for
// a minute and then answer "503 busy"). Only the last model is retried with a
// short backoff, so a demand spike rarely reaches the reader.

export const GEMINI_CHAT_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
export const GEMINI_NATIVE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
export const DEFAULT_MODEL = "gemini-flash-latest";
export const QUICK_MODEL = "gemini-flash-lite-latest";
export const FALLBACK_MODELS = [QUICK_MODEL];
// models to try, in order: "quick" answers start with Flash-Lite, "thorough" with Flash
export function modelsFor(quality, model) {
  const flash = model || DEFAULT_MODEL;
  return quality === "thorough" ? [flash, QUICK_MODEL] : [QUICK_MODEL, flash];
}
export const DEFAULT_IMAGE_MODEL = "gemini-3.1-flash-image";
export const FALLBACK_IMAGE_MODELS = ["gemini-3.1-flash-lite-image", "gemini-2.5-flash-image"];

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const DELAYS = [1500, 4000]; // retries for the last model in the list
const TIMEOUT = 25_000;      // per attempt; a slower model is skipped
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class GeminiError extends Error {
  constructor(status, body) {
    super(friendly(status, body));
    this.status = status;
  }
}
// A 429 with "limit: 0" is not "busy": the key's plan doesn't include this model at all
// (e.g. image generation on the free tier). Retrying can't help.
const noQuota = (status, body) => status === 429 && /limit:\s*0\b/.test(body);
function friendly(status, body) {
  if (noQuota(status, body)) return /image/i.test(body)
    ? "Your Gemini key is on the free tier, which doesn't include image generation. Turn on billing for the key's project in Google AI Studio (aistudio.google.com) to draw portraits."
    : "Your Gemini key has no quota for this model. Check your plan in Google AI Studio.";
  if (status === 429) return "Gemini's rate limit was reached. Please try again in a minute.";
  if (status === 503) return "Gemini is very busy right now. Please try again in a minute.";
  if (status === 400 && /API key/i.test(body)) return "The Gemini API key was rejected. Check GEMINI_API_KEY.";
  if (status === 404) return "That Gemini model isn't available to your key. Check GEMINI_MODEL / GEMINI_IMAGE_MODEL.";
  return `Gemini ${status}: ${String(body).slice(0, 300)}`;
}

/** Try each model in turn. `call(model, signal)` returns a Response. */
async function withFallback(models, call, timeout = TIMEOUT) {
  let last;
  const list = [...new Set(models.filter(Boolean))];
  for (const [k, model] of list.entries()) {
    const isLast = k === list.length - 1;
    for (let attempt = 0; attempt <= (isLast ? DELAYS.length : 0); attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeout);
      let r;
      try { r = await call(model, ctl.signal); }
      catch (e) { r = null; last = new GeminiError(504, ctl.signal.aborted ? "timed out" : String(e?.message || e)); }
      finally { clearTimeout(timer); }
      if (r?.ok) return { r, model };
      if (r) {
        const body = await r.text().catch(() => "");
        last = new GeminiError(r.status, body);
        if (r.status === 404 || noQuota(r.status, body)) break; // model missing / not in plan: next model
        if (!RETRY_STATUS.has(r.status)) throw last;  // real error: stop
      }
      if (!isLast) break; // busy or slow: go to the next model right away
      if (attempt < DELAYS.length) await sleep(DELAYS[attempt]);
    }
  }
  throw last;
}

/** Chat completion (OpenAI-compatible endpoint). Returns the reply text. */
// `models` overrides the default order (e.g. modelsFor("quick")).
export async function callGemini({ apiKey, model, models, messages, temperature = 0.2, fetchImpl = fetch, timeout }) {
  const { r } = await withFallback(models || [model || DEFAULT_MODEL, ...FALLBACK_MODELS], (m, signal) =>
    fetchImpl(GEMINI_CHAT_URL, {
      method: "POST", signal,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: m, messages, temperature }),
    }), timeout);
  const data = await r.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

/** Image generation (native endpoint). Returns { mime, base64, model }. */
export async function generateImage({ apiKey, model, prompt, fetchImpl = fetch }) {
  const { r, model: used } = await withFallback([model || DEFAULT_IMAGE_MODEL, ...FALLBACK_IMAGE_MODELS], (m, signal) =>
    fetchImpl(`${GEMINI_NATIVE_URL}/${encodeURIComponent(m)}:generateContent`, {
      method: "POST", signal,
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "3:4" } },
      }),
    }), 90_000); // pictures take longer than text
  const data = await r.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const img = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
  if (!img) {
    const why = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || "";
    const text = parts.map((p) => p.text).filter(Boolean).join(" ").slice(0, 200);
    throw new Error(`Gemini returned no image${why ? ` (${why})` : ""}${text ? `: ${text}` : ""}`);
  }
  const d = img.inlineData || img.inline_data;
  return { mime: d.mimeType || d.mime_type || "image/png", base64: d.data, model: used };
}
