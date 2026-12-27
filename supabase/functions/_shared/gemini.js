// Gemini calls shared by the Edge Functions (Deno) and the local dev server (Node).
// Busy/overloaded responses (429, 5xx) are retried with a short backoff, then a
// lighter fallback model is tried, so a demand spike rarely reaches the reader.

export const GEMINI_CHAT_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
export const GEMINI_NATIVE_URL = "https://generativelanguage.googleapis.com/v1beta/models";
export const DEFAULT_MODEL = "gemini-flash-latest";
export const FALLBACK_MODELS = ["gemini-flash-lite-latest"];
export const DEFAULT_IMAGE_MODEL = "gemini-3.1-flash-image";
export const FALLBACK_IMAGE_MODELS = ["gemini-3.1-flash-lite-image", "gemini-2.5-flash-image"];

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const DELAYS = [1500, 4000]; // two retries per model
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

/** Try each model in turn, retrying busy responses. `call(model)` returns a Response. */
async function withFallback(models, call) {
  let last;
  for (const model of [...new Set(models.filter(Boolean))]) {
    for (let attempt = 0; attempt <= DELAYS.length; attempt++) {
      const r = await call(model);
      if (r.ok) return { r, model };
      const body = await r.text().catch(() => "");
      last = new GeminiError(r.status, body);
      if (r.status === 404 || noQuota(r.status, body)) break; // model missing / not in plan: next model
      if (!RETRY_STATUS.has(r.status)) throw last;  // real error: stop
      if (attempt < DELAYS.length) await sleep(DELAYS[attempt]);
    }
  }
  throw last;
}

/** Chat completion (OpenAI-compatible endpoint). Returns the reply text. */
export async function callGemini({ apiKey, model, messages, temperature = 0.2, fetchImpl = fetch }) {
  const { r } = await withFallback([model || DEFAULT_MODEL, ...FALLBACK_MODELS], (m) =>
    fetchImpl(GEMINI_CHAT_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: m, messages, temperature }),
    }));
  const data = await r.json();
  return data?.choices?.[0]?.message?.content ?? "";
}

/** Image generation (native endpoint). Returns { mime, base64, model }. */
export async function generateImage({ apiKey, model, prompt, fetchImpl = fetch }) {
  const { r, model: used } = await withFallback([model || DEFAULT_IMAGE_MODEL, ...FALLBACK_IMAGE_MODELS], (m) =>
    fetchImpl(`${GEMINI_NATIVE_URL}/${encodeURIComponent(m)}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "3:4" } },
      }),
    }));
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
