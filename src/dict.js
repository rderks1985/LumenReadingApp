// English → Dutch dictionary, separate from the LLM.
// Uses the free MyMemory translation API (no key). Only the single selected
// word is sent. Results are cached in localStorage.
const CACHE_KEY = "lumen.dict.v1";
const cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");

function baseForms(w) {
  const k = w.toLowerCase();
  const out = [k];
  if (k.endsWith("ies")) out.push(k.slice(0, -3) + "y");
  if (k.endsWith("es")) out.push(k.slice(0, -2));
  if (k.endsWith("s") && !k.endsWith("ss")) out.push(k.slice(0, -1));
  if (k.endsWith("ed")) { out.push(k.slice(0, -2)); out.push(k.slice(0, -1)); }
  if (k.endsWith("ing")) { out.push(k.slice(0, -3)); out.push(k.slice(0, -3) + "e"); }
  return [...new Set(out)];
}

async function query(word) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|nl`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Dictionary unavailable (${r.status})`);
  const d = await r.json();
  const seen = new Set();
  const list = [];
  const add = (t) => {
    if (!t) return;
    t = String(t).trim().replace(/[.!?]+$/, "");
    const k = t.toLowerCase();
    if (!t || k === word.toLowerCase() || seen.has(k) || t.split(" ").length > 4) return;
    seen.add(k); list.push(t);
  };
  add(d?.responseData?.translatedText);
  for (const m of (d?.matches || []).sort((a, b) => (b.quality || 0) - (a.quality || 0))) {
    if (String(m.segment || "").toLowerCase() === word.toLowerCase()) add(m.translation);
  }
  return list.slice(0, 5);
}

export async function lookup(rawWord) {
  const word = rawWord.replace(/[^\p{L}'’-]/gu, "");
  if (!word) return { word: rawWord, translations: [] };
  const key = word.toLowerCase();
  if (cache[key]) return cache[key];
  let translations = await query(word);
  let base = null;
  if (!translations.length) {
    for (const f of baseForms(word).slice(1)) {
      translations = await query(f);
      if (translations.length) { base = f; break; }
    }
  }
  const res = { word, base, translations };
  cache[key] = res;
  localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  return res;
}
