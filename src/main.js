import "./styles.css";
import { store } from "./store/index.js";
import { processEpub } from "./epub/importer.js";
import { Reader, SIZES, FONT, LINE } from "./epub/reader.js";
import { lookup } from "./dict.js";
import { parseShelfFile, mergeImport, sameBook, goodreadsBookUrl } from "./tbr.js";

/* ============================================================ helpers */
const $ = (id) => document.getElementById(id);
const app = $("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const CHARS_PER_PAGE = 1800; // page estimates: characters per "page", never print pages
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (d) => new Date(d + (d.length === 10 ? "T12:00:00" : "")).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const ICON = {
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2zM22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.5-6 8-6s8 2 8 6"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-4.5-7-10a7 7 0 0114 0c0 5.5-7 10-7 10z"/><circle cx="12" cy="11" r="2.5"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 015 0c0 1.7-2.5 2-2.5 4M12 17h.01"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 00-9 9c0 1.5.4 2.9 1 4.1L3 21l5-1a9 9 0 10 4-17z"/></svg>',
  trans: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h7M9 3.5v1.5c0 4-2 6.5-5.5 8M5.5 9c0 2.5 2.5 4.5 6 4.5"/><path d="M13.5 20l4-9 4 9M15 17h5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L2 18a2 2 0 001.7 3h16.6A2 2 0 0022 18L13.7 3.9a2 2 0 00-3.4 0z"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 109-9 9.7 9.7 0 00-6.7 2.8L3 8"/><path d="M3 3v5h5"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>',
  portrait: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="12" cy="10" r="3.2"/><path d="M6.5 19c1-3 3-4.5 5.5-4.5s4.5 1.5 5.5 4.5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  spin: '<svg class="ring" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" stroke-width="1.6"><circle cx="12" cy="12" r="9" stroke="var(--line)"/><path d="M12 3a9 9 0 019 9" stroke-linecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="0.9s" repeatCount="indefinite"/></path></svg>',
};
const GRADS = ["#5b3a52,#2e1f2e","#2f4a44,#16241f","#6a5330,#2e2414","#394a68,#1d2436","#4a4a52,#232329","#5a4a30,#2c2414","#3a4668,#232a44","#4f3a2e,#241a14"];
const gradFor = (t) => { let h = 0; for (const c of t || "") h = (h * 31 + c.charCodeAt(0)) | 0; return `linear-gradient(150deg,${GRADS[Math.abs(h) % GRADS.length]})`; };
// Only real image addresses may go into a style attribute: a crafted value
// (e.g. from an imported Goodreads file) could otherwise break out of it.
const safeImg = (u) => (typeof u === "string" && /^(https:\/\/|data:image\/(png|jpe?g|gif|webp);base64,)[^'"()\\\s<>]*$/i.test(u) ? u : null);
const coverStyle = (b) => safeImg(b?.cover) ? `background-image:url('${safeImg(b.cover)}')` : `background:${gradFor(b?.title)}`;

let toastT;
// Any save or load that fails without its own error handling still tells you.
window.addEventListener("unhandledrejection", (e) => {
  const msg = e.reason?.message || String(e.reason || "");
  console.error(e.reason);
  toast(/fetch|network|Failed to/i.test(msg) ? "No connection — that didn’t save. Please try again." : "Something went wrong: " + msg);
});
let updateReady = false;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.remove("action"); t.onclick = null; t.classList.add("show");
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.remove("show"); if (updateReady) setTimeout(showUpdateNotice, 400); }, 2200);
}
function showUpdateNotice() {
  const t = $("toast");
  t.textContent = "A new version of Lumen is ready — tap here to update";
  t.classList.add("show", "action");
  clearTimeout(toastT);
  t.onclick = () => { flushProgress(); R.flushSession?.(true); location.reload(); };
}

/* ============================================================ sheets */
function scrim(on) { $("scrim").classList.toggle("show", on); }
function openSheet(name) {
  document.querySelectorAll(".sheet").forEach((s) => s.classList.toggle("show", s.id === "sheet-" + name));
  scrim(true);
  hideSelTool();
}
function closeSheets() { document.querySelectorAll(".sheet").forEach((s) => s.classList.remove("show")); scrim(false); }
$("scrim").onclick = closeSheets;
document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-close]"); if (c) closeSheets();
  const g = e.target.closest("[data-go]"); if (g) go(g.dataset.go);
  const s = e.target.closest("[data-sheet]"); if (s) showSheet(s.dataset.sheet);
  const p = e.target.closest("[data-pick]"); if (p) { closeSheets(); $("filePick").click(); }
});
function showSheet(name) {
  if (name === "chapters") renderChapters();
  if (name === "appearance") syncAppearance();
  if (name === "settings") syncAppSettings();
  if (name === "import") $("importNote").textContent = store.mode === "local"
    ? "Stored privately in this browser on this device. Nothing is uploaded."
    : "Uploaded to your private Supabase storage. Only you can read it.";
  openSheet(name);
}
// Android back button closes sheets / leaves the reader
window.addEventListener("popstate", () => {
  if (document.querySelector(".sheet.show")) { closeSheets(); history.pushState(null, ""); return; }
  if (S.screen === "reader" || S.screen === "stats" || S.screen === "tbr") { go("library"); history.pushState(null, ""); }
});

/* ============================================================ state + prefs */
const S = { screen: null, books: [], finished: [], filter: "all", query: "", sort: "recent", imports: [], period: "year", pm: new Date().getMonth(), py: new Date().getFullYear() };
const prefs = Object.assign({ theme: "light", appTheme: "light", font: "serif", size: 2, justify: false, brightness: 100 }, JSON.parse(localStorage.getItem("lumen.prefs") || "{}"));
// older versions stored the text size as one of 6 steps
if (prefs.fontPct == null) prefs.fontPct = SIZES[prefs.size ?? 2] ?? FONT.def;
if (prefs.lineHeight == null) prefs.lineHeight = LINE.def;
if (prefs.wpm == null) prefs.wpm = 250;
if (prefs.aiQuality == null) prefs.aiQuality = "quick";
const savePrefs = () => localStorage.setItem("lumen.prefs", JSON.stringify(prefs));
// Two themes: prefs.theme is the reader's page; prefs.appTheme is everything else
// (library, to-read, stats, lock). "system" follows the phone's dark mode.
const darkMQ = matchMedia("(prefers-color-scheme: dark)");
const resolvedAppTheme = () => prefs.appTheme === "system" ? (darkMQ.matches ? "dark" : "light") : prefs.appTheme;
function applyAppTheme() {
  app.dataset.theme = S.screen === "reader" ? prefs.theme : resolvedAppTheme();
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(app).getPropertyValue(S.screen === "reader" ? "--page" : "--bg").trim() || "#fbfaf7";
}
darkMQ.addEventListener?.("change", () => { if (prefs.appTheme === "system") applyAppTheme(); });
function setTheme(t) {
  prefs.theme = t; savePrefs();
  applyAppTheme();
  R.reader?.applyPrefs(prefs);
  syncAppearance();
}
function setAppTheme(t) {
  prefs.appTheme = t; savePrefs(); applyAppTheme(); syncAppSettings();
}
const WPM = { min: 100, max: 600, step: 10 };
function syncReadingSpeed() {
  $("wpmVal").textContent = prefs.wpm + " words/min";
  $("wpmKnob").style.left = ((prefs.wpm - WPM.min) / (WPM.max - WPM.min)) * 100 + "%";
}
document.querySelectorAll("[data-wpm]").forEach((b) => (b.onclick = () => {
  prefs.wpm = Math.max(WPM.min, Math.min(WPM.max, prefs.wpm + +b.dataset.wpm * WPM.step));
  savePrefs(); syncReadingSpeed();
  if (R.desc) updateFooter(R.desc);
}));
function syncAppSettings() {
  syncReadingSpeed();
  document.querySelectorAll("#aiQualitySeg button").forEach((b) => b.classList.toggle("on", b.dataset.quality === prefs.aiQuality));
  document.querySelectorAll("#appThemeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.apptheme === prefs.appTheme));
}
document.querySelectorAll("#appThemeSeg button").forEach((b) => (b.onclick = () => setAppTheme(b.dataset.apptheme)));
document.querySelectorAll("#aiQualitySeg button").forEach((b) => (b.onclick = () => { prefs.aiQuality = b.dataset.quality; savePrefs(); syncAppSettings(); }));

function go(screen) {
  closeSheets(); hideSelTool();
  if (S.screen === "reader" && screen !== "reader") closeReader();
  S.screen = screen;
  applyAppTheme();
  document.querySelectorAll(".view:not(.overlay)").forEach((v) => v.classList.toggle("active", v.id === "v-" + screen));
  if (screen === "library") renderLibrary();
  if (screen === "stats") renderStats().catch((e) => { $("statsContent").innerHTML = `<div class="stats-empty"><h3>Couldn’t load your stats</h3><p>${esc(e.message)}</p></div>`; });
  if (screen === "tbr") renderTbr();
}

/* ============================================================ passcode lock */
const LOCK_KEY = "lumen.pin";
const LOCK_AFTER_MS = 5 * 60 * 1000;
let pin = "", pinStage = "enter", firstPin = "", onUnlocked = null;
async function hashPin(p, salt) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + p));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function showLock(then) {
  onUnlocked = then;
  const has = !!localStorage.getItem(LOCK_KEY);
  pinStage = has ? "enter" : "create";
  pin = ""; paintPin();
  $("lockTitle").textContent = has ? "Welcome back" : "Create a passcode";
  setLockMsg(has ? "Your private library. Enter your passcode to continue reading." : "Choose a 4-digit passcode. It stays on this device.");
  $("lockFoot").textContent = store.mode === "local" ? "This device only · No account, no cloud sign-up" : "This device only · Synced to your private backend";
  $("v-lock").classList.add("active");
  $("v-lock").style.zIndex = 100;
}
function setLockMsg(t, err) { const p = $("lockMsg"); p.textContent = t; p.classList.toggle("err", !!err); }
function paintPin() { document.querySelectorAll("#pinDots b").forEach((d, i) => d.classList.toggle("f", i < pin.length)); }
function shake() { const p = $("pinDots"); p.classList.remove("shake"); void p.offsetWidth; p.classList.add("shake"); if (navigator.vibrate) navigator.vibrate(120); }
document.querySelectorAll("#keypad button").forEach((b) => (b.onclick = () => {
  if (b.dataset.fn === "del") { pin = pin.slice(0, -1); paintPin(); return; }
  if (b.classList.contains("blank")) return;
  if (pin.length < 4) { pin += b.textContent.trim(); paintPin(); if (pin.length === 4) setTimeout(submitPin, 180); }
}));
document.addEventListener("keydown", (e) => {
  if (!$("v-lock").classList.contains("active")) return;
  if (/^\d$/.test(e.key) && pin.length < 4) { pin += e.key; paintPin(); if (pin.length === 4) setTimeout(submitPin, 180); }
  if (e.key === "Backspace") { pin = pin.slice(0, -1); paintPin(); }
});
async function submitPin() {
  if (pinStage === "create") { firstPin = pin; pin = ""; paintPin(); pinStage = "confirm"; $("lockTitle").textContent = "Confirm passcode"; setLockMsg("Enter the same 4 digits again."); return; }
  if (pinStage === "confirm") {
    if (pin !== firstPin) { pin = ""; paintPin(); shake(); pinStage = "create"; $("lockTitle").textContent = "Create a passcode"; setLockMsg("Those didn’t match. Choose a passcode again.", true); return; }
    const salt = crypto.randomUUID();
    localStorage.setItem(LOCK_KEY, JSON.stringify({ salt, hash: await hashPin(pin, salt) }));
    return unlock();
  }
  const { salt, hash } = JSON.parse(localStorage.getItem(LOCK_KEY));
  if ((await hashPin(pin, salt)) === hash) return unlock();
  pin = ""; paintPin(); shake(); setLockMsg("Wrong passcode. Try again.", true);
}
function unlock() {
  pin = ""; paintPin();
  $("v-lock").classList.remove("active");
  sessionStorage.setItem("lumen.unlocked", "1");
  const f = onUnlocked; onUnlocked = null; f?.();
}
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); R.flushSession?.(); }
  else if (hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) showLock(() => {});
});

/* ============================================================ connect (Supabase) */
$("connectForm").onsubmit = async (e) => {
  e.preventDefault();
  $("connectMsg").textContent = "Signing in…";
  try {
    await store.signIn($("cEmail").value.trim(), $("cPass").value);
    $("v-connect").classList.remove("active");
    go("library");
  } catch (err) { $("connectMsg").textContent = err.message; }
};

/* ============================================================ library */
async function loadLibrary() {
  [S.books, S.finished] = await Promise.all([store.listBooks(), store.listFinished()]);
}
const isFinished = (b) => S.finished.some((f) => f.book_id === b.id);
const pct = (b) => Math.round((b.progress?.percent || 0) * 100);
const FILTERS = {
  all: { head: "All books", test: () => true },
  reading: { head: "Currently reading", test: (b) => pct(b) > 0 && !isFinished(b) },
  finished: { head: "Finished", test: (b) => isFinished(b) },
  unread: { head: "Not started", test: (b) => !b.progress && !isFinished(b) },
};
async function renderLibrary() {
  $("modePill").textContent = store.mode === "local" ? "Local" : "";
  $("modePill").style.display = store.mode === "local" ? "" : "none";
  await loadLibrary().catch((e) => toast("Couldn’t load library: " + e.message));
  if (S.screen !== "library") return;
  const empty = !S.books.length && !S.imports.length;
  $("libScroll").style.display = empty ? "none" : "";
  $("libEmpty").style.display = empty ? "flex" : "none";
  if (empty) return;
  // continue reading: most recently read book that isn't finished
  const cur = S.books.find((b) => b.progress && !isFinished(b) && pct(b) < 100);
  $("continueWrap").innerHTML = cur ? `
    <button class="continue" data-open="${cur.id}">
      <div class="cover" style="${coverStyle(cur)}">${cur.cover ? "" : `<span class="ct">${esc(cur.title)}</span>`}</div>
      <div class="cbody">
        <div class="ctag">Continue reading</div>
        <h3>${esc(cur.title)}</h3>
        <div class="auth">${esc(cur.author)}</div>
        <div class="progress"><i style="width:${pct(cur)}%"></i></div>
        <div class="pmeta"><span>${esc(cur.progress.chapter || "")}</span><span>${pct(cur)}%</span></div>
      </div>
      <div class="resume-chip">${ICON.play}</div>
    </button>` : "";
  renderUpNext();
  renderShelf();
}
const upNext = () => S.books.filter((b) => b.up_next != null && !isFinished(b)).sort((a, b) => a.up_next - b.up_next);
function renderUpNext() {
  const list = upNext();
  $("upNextWrap").innerHTML = list.length ? `
    <div class="sec-head"><h4>Up next <span class="count">${list.length}</span></h4></div>
    <div class="upnext-row">${list.map((b, i) => `<div class="bookcard">
      <button class="more" data-menu="${b.id}" aria-label="Book options">${ICON.dots}</button>
      <button style="width:100%;text-align:left" data-open="${b.id}">
        <div class="bc" style="${coverStyle(b)}"><span class="un-pos">${i + 1}</span>${b.cover ? "" : `<span class="bt">${esc(b.title)}</span>`}</div>
        <div class="bmeta"><div class="t">${esc(b.title)}</div><div class="a">${esc(b.author || "")}</div></div>
      </button></div>`).join("")}</div>` : "";
}
async function setUpNext(b, action) {
  const list = upNext();
  const val = action === "add" ? (list.length ? list[list.length - 1].up_next + 1 : 1)
    : action === "front" ? (list.length ? list[0].up_next - 1 : 1) : null;
  try { await store.updateBook(b.id, { up_next: val }); } catch (e) { return toast("Couldn’t save: " + e.message); }
  toast(action === "remove" ? "Removed from Up next" : action === "front" ? "Moved to the front of Up next" : "Added to Up next");
  renderLibrary();
}
function renderShelf() {
  const cfg = FILTERS[S.filter], q = S.query.toLowerCase();
  $("shelfHead").textContent = q ? `Results for “${S.query}”` : S.imports.length && S.filter === "all" ? "All books" : cfg.head;
  $("sortBtn").textContent = { recent: "Recent", title: "Title", author: "Author" }[S.sort];
  const sh = $("shelf");
  let html = "";
  if (S.filter === "all" && !q) {
    html += S.imports.map(importCard).join("");
  }
  let list = S.books.filter(cfg.test);
  if (q) list = list.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q));
  if (S.sort !== "recent") list = [...list].sort((a, b) => (a[S.sort] || "").localeCompare(b[S.sort] || ""));
  if (!list.length && !(S.filter === "all" && !q)) html += `<div class="filter-empty">${q ? `No books match “${esc(S.query)}”.` : "No books here yet."}</div>`;
  html += list.map((b) => {
    const fin = isFinished(b), p = pct(b);
    const badge = fin ? '<span class="cover-badge">Finished</span>' : !b.progress ? '<span class="cover-badge" style="background:rgba(0,0,0,.3)">New</span>' : "";
    return `<div class="bookcard">
      <button class="more" data-menu="${b.id}" aria-label="Book options">${ICON.dots}</button>
      <button style="width:100%;text-align:left" data-open="${b.id}">
        <div class="bc" style="${coverStyle(b)}">${badge}${b.cover ? "" : `<span class="bt">${esc(b.title)}</span>`}</div>
        <div class="bmeta"><div class="t">${esc(b.title)}</div><div class="a">${esc(b.author)}</div>
          <div class="mini"><i style="width:${fin ? 100 : p}%"></i></div></div>
      </button></div>`;
  }).join("");
  sh.innerHTML = html;
}
function importCard(im) {
  if (im.stage === "uploading" || im.stage === "processing") {
    return `<div class="state-card">${ICON.spin}<div class="lbl">${im.stage === "uploading" ? "Uploading…" : "Processing"}</div>
      <div class="sub2">${im.stage === "uploading" ? `${esc(im.name)} · ${(im.size / 1048576).toFixed(1)} MB` : "Building chapters & index"}</div><div class="bar-tiny"><i></i></div></div>`;
  }
  if (im.stage === "dup") {
    return `<div class="state-card"><svg class="ring" viewBox="0 0 24 24" fill="none" stroke="var(--cutoff)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>
      <div class="lbl">Already in library</div><div class="sub2">“${esc(im.dupTitle)}” is already here</div>
      <div class="mini-actions"><button class="chip-sm" data-open="${im.dupId}" data-dismiss="${im.id}">Open existing</button><button class="chip-sm" data-dismiss="${im.id}">Dismiss</button></div></div>`;
  }
  return `<div class="state-card fail"><svg class="ring" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>
    <div class="lbl">Import failed</div><div class="sub2">${esc(im.error)}</div>
    <div class="mini-actions"><button class="chip-sm" data-retry="${im.id}">Retry</button><button class="chip-sm danger" data-dismiss="${im.id}">Remove</button></div></div>`;
}
$("libScroll").addEventListener("click", (e) => {
  const d = e.target.closest("[data-dismiss]");
  if (d) { S.imports = S.imports.filter((i) => i.id !== d.dataset.dismiss); if (!d.dataset.open) { renderShelf(); return; } }
  const r = e.target.closest("[data-retry]");
  if (r) { const im = S.imports.find((i) => i.id === r.dataset.retry); if (im) runImport(im); return; }
  const m = e.target.closest("[data-menu]");
  if (m) { bookMenu(m.dataset.menu); return; }
  const o = e.target.closest("[data-open]");
  if (o) openBook(o.dataset.open);
});
$("libSearch").oninput = () => { S.query = $("libSearch").value.trim(); $("libSearchClr").classList.toggle("show", !!S.query); renderShelf(); };
$("libSearchClr").onclick = () => { $("libSearch").value = ""; S.query = ""; $("libSearchClr").classList.remove("show"); renderShelf(); };
document.querySelectorAll("#libFilter button").forEach((b) => (b.onclick = () => {
  S.filter = b.dataset.filter;
  document.querySelectorAll("#libFilter button").forEach((x) => x.classList.toggle("on", x === b));
  renderShelf();
}));
$("sortBtn").onclick = () => { S.sort = { recent: "title", title: "author", author: "recent" }[S.sort]; renderShelf(); };

function bookMenu(id) {
  const b = S.books.find((x) => x.id === id); if (!b) return;
  $("genericTitle").textContent = b.title;
  $("genericBody").innerHTML = `
    <button class="shortcut" data-act="open"><span class="sc-ic">${ICON.book}</span><span><span class="sc-t">Read</span><span class="sc-d">${b.progress ? `${pct(b)}% · ${esc(b.progress.chapter || "")}` : "Start from the beginning"}</span></span></button>
    <button class="shortcut" data-act="portraits"><span class="sc-ic">${ICON.portrait}</span><span><span class="sc-t">Character portraits</span><span class="sc-d">Draw and keep pictures of characters</span></span></button>
    ${isFinished(b) ? "" : b.up_next == null
      ? `<button class="shortcut" data-act="upnext-add"><span class="sc-ic">${ICON.plus}</span><span><span class="sc-t">Add to Up next</span><span class="sc-d">Line it up as one of your next reads</span></span></button>`
      : `${upNext()[0]?.id !== b.id ? `<button class="shortcut" data-act="upnext-front"><span class="sc-ic">${ICON.chev}</span><span><span class="sc-t">Read this next</span><span class="sc-d">Move it to the front of Up next</span></span></button>` : ""}
         <button class="shortcut" data-act="upnext-remove"><span class="sc-ic">✕</span><span><span class="sc-t">Remove from Up next</span><span class="sc-d">It stays in your library</span></span></button>`}
    <button class="shortcut" data-act="answers"><span class="sc-ic">${ICON.chat}</span><span><span class="sc-t">Saved answers</span><span class="sc-d">Read back what you asked about this book</span></span></button>
    <button class="shortcut" data-act="edit"><span class="sc-ic">${ICON.pen}</span><span><span class="sc-t">Edit title or author</span><span class="sc-d">${esc(b.author || "No author")}</span></span></button>
    <button class="shortcut" data-act="cover"><span class="sc-ic">${ICON.image}</span><span><span class="sc-t">Change cover</span><span class="sc-d">Pick a picture from your device</span></span></button>
    ${b.progress ? `<button class="shortcut" data-act="reset"><span class="sc-ic">${ICON.reset}</span><span><span class="sc-t">Remove reading progress</span><span class="sc-d">Start again from the beginning</span></span></button>` : ""}
    <button class="shortcut" data-act="finish"><span class="sc-ic">${ICON.check}</span><span><span class="sc-t">Mark as finished</span><span class="sc-d">${isFinished(b) ? "Already finished — this adds a reread" : "Add to your completions"}</span></span></button>
    <button class="shortcut" data-act="delete" style="color:var(--bad)"><span class="sc-ic" style="color:var(--bad)">✕</span><span><span class="sc-t">Remove from library</span><span class="sc-d">Deletes the EPUB and progress. Finished history is kept.</span></span></button>`;
  $("genericBody").onclick = async (e) => {
    const a = e.target.closest("[data-act]")?.dataset.act; if (!a) return;
    if (a === "open") openBook(id);
    if (a === "finish") openFinish({ mark: true, book: b });
    if (a === "portraits") openPortraits(b);
    if (a === "edit") editBookInfo(b);
    if (a.startsWith("upnext-")) { closeSheets(); setUpNext(b, a.slice(7)); }
    if (a === "answers") { await openBook(id); if (R.book?.id === id) openAnswers(); }
    if (a === "cover") pickCover(b);
    if (a === "reset") {
      const ok = await confirmSheet({ title: "Remove reading progress?", text: `Your place in “${b.title}” (${pct(b)}%) is cleared and the book starts from the beginning. Your stats and finished history are kept.`, ok: "Remove progress" });
      if (!ok) return;
      closeSheets();
      try { await store.deleteProgress(id); toast("Progress removed"); } catch (err) { toast("Couldn’t remove progress: " + err.message); }
      renderLibrary();
    }
    if (a === "delete") {
      if (!(await confirmSheet({ title: "Remove from library?", text: `“${b.title}” and your place in it are deleted from this app. Your finished history and stats are kept.`, ok: "Remove book" }))) return;
      closeSheets();
      await store.deleteBook(id);
      toast("Removed"); renderLibrary();
    }
  };
  openSheet("generic");
}

function editBookInfo(b) {
  $("genericTitle").textContent = "Edit book";
  $("genericBody").innerHTML = `<label class="field-label" for="biTitle">Title</label>
    <input class="field" id="biTitle" maxlength="300" value="${esc(b.title)}">
    <label class="field-label" for="biAuthor" style="margin-top:12px">Author</label>
    <input class="field" id="biAuthor" maxlength="300" value="${esc(b.author || "")}">
    <div class="ans-actions"><button class="btn btn-primary btn-block" id="biSave">Save</button></div>`;
  $("genericBody").onclick = null;
  openSheet("generic");
  $("biSave").onclick = async () => {
    const title = $("biTitle").value.trim(), author = $("biAuthor").value.trim();
    if (!title) return toast("The title can’t be empty");
    try { await store.updateBook(b.id, { title, author: author || null }); } catch (e) { return toast("Couldn’t save: " + e.message); }
    closeSheets(); toast("Saved"); renderLibrary();
  };
}
function pickCover(b) {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = "image/*";
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    closeSheets();
    try {
      await store.updateBook(b.id, { cover: await coverThumb(f) });
      toast("Cover updated"); renderLibrary();
    } catch (e) { toast("Couldn’t use that picture: " + e.message); }
  };
  inp.click();
}
// Same size as the covers made on import: 240 px wide JPEG, cropped to 2:3.
async function coverThumb(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const W = 240, H = 360, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    c.getContext("2d").drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    return c.toDataURL("image/jpeg", 0.8);
  } finally { URL.revokeObjectURL(url); }
}

/* ---------------- import ---------------- */
$("filePick").onchange = () => {
  const files = [...$("filePick").files];
  $("filePick").value = "";
  for (const f of files) runImport({ id: crypto.randomUUID(), file: f, name: f.name, size: f.size, stage: "uploading" });
};
async function runImport(im) {
  if (!S.imports.includes(im)) S.imports.unshift(im);
  im.stage = "uploading"; im.error = null;
  if (S.screen === "library") { await renderLibrary(); }
  try {
    if (!/\.epub$/i.test(im.name) && im.file.type !== "application/epub+zip") throw new Error("File isn’t an EPUB");
    const res = await processEpub(im.file, (st) => { im.stage = st; if (S.screen === "library") renderShelf(); });
    const dup = await store.findByHash(res.file_hash);
    if (dup) { Object.assign(im, { stage: "dup", dupId: dup.id, dupTitle: dup.title }); if (S.screen === "library") renderShelf(); return; }
    im.stage = "processing"; if (S.screen === "library") renderShelf();
    const book = await store.addBook(res.meta, im.file, res.sections);
    S.imports = S.imports.filter((x) => x !== im);
    toast(`“${book.title}” added`);
  } catch (e) {
    im.stage = "failed"; im.error = e.message || "Import failed";
  }
  if (S.screen === "library") renderLibrary();
}

/* ============================================================ reader */
const R = { reader: null, book: null, placeCfi: null, cutoff: null, desc: null, session: null, maxAbs: 0, sessionDirty: false, lastAnswer: null, sel: null };
if (import.meta.env.DEV) window.__lumen = R; // debugging aid in `npm run dev` only

async function openBook(id) {
  closeSheets();
  if (R.reader) closeReader(); // switching straight from one book to another
  go("reader");
  $("readerLoading").style.display = "grid";
  setControls(false);
  $("visitBanner").classList.remove("show");
  try {
    const book = await store.getBook(id);
    const [buf, progress] = await Promise.all([store.getEpub(id), store.getProgress(id)]);
    if (!buf) throw new Error("The EPUB file is missing");
    R.book = book;
    R.placeCfi = progress?.location || null;
    $("rtBook").textContent = `${book.title} · ${book.author}`;
    $("chapTitle").textContent = book.title;
    $("epubView").innerHTML = "";
    R.reader = new Reader($("epubView"), book, {
      onRelocated: onRelocated,
      onTapMiddle: () => { const open = $("selTool").classList.contains("show"); hideSelTool(); setControls(open ? false : !R.controls); },
      chromeOpen: () => R.controls,
      onSwipeUp: () => { hideSelTool(); setControls(true); },
      onSwipeDown: () => { hideSelTool(); setControls(false); },
      onWord: (w) => showWordTool(w),
      onSelect: (s) => showSelectionTool(s),
      onDismiss: () => hideSelTool(),
    });
    await R.reader.open(buf, R.placeCfi, prefs);
    R.reader.wireMargins($("readerStage"));
    // reading it now: it moves from Up next to "Continue reading"
    if (book.up_next != null) store.updateBook(book.id, { up_next: null }).catch(() => {});
    $("readerLoading").style.display = "none";
    R.session = await store.startSession(id).catch(() => null);
    R.maxAbs = R.desc?.abs || 0;
    if (!localStorage.getItem("lumen.hinted2")) { flashHint(); localStorage.setItem("lumen.hinted2", "1"); }
  } catch (e) {
    $("readerLoading").innerHTML = `<div class="notice err" style="padding:30px"><div class="ni">${ICON.warn}</div><div><h4>Couldn’t open this book</h4><p>${esc(e.message)}</p></div><button class="btn btn-ghost" data-go="library">Back to library</button></div>`;
  }
}
function closeReader() {
  flushProgress();
  R.flushSession?.(true);
  R.reader?.destroy();
  R.reader = null; R.book = null; R.session = null; R.desc = null;
  $("readerLoading").innerHTML = '<span style="display:flex;gap:10px;align-items:center"><span class="orb"></span>Opening book…</span>';
}
let saveT, sessT, pendingSave = null;
// Your place is saved shortly after each page turn; leaving the book or the
// app before that timer fires saves it right away instead of losing it.
function flushProgress() {
  clearTimeout(saveT);
  const p = pendingSave; pendingSave = null;
  if (p) store.setProgress(p.id, p.data).catch((e) => console.warn("progress save failed:", e.message));
}
function onRelocated(d, visiting) {
  updateFooter(d);
  if (visiting) return; // a citation visit never moves your place or adds to stats
  R.desc = d;
  R.placeCfi = d.cfi;
  R.cutoff = R.reader.cutoff();
  clearTimeout(saveT);
  pendingSave = { id: R.book.id, data: { location: d.cfi, percent: +d.percent.toFixed(4), chapter: d.chapter } };
  saveT = setTimeout(flushProgress, 400);
  if (R.session && d.abs > R.maxAbs) {
    if (R.maxAbs > 0) { R.session.chars_read += d.abs - R.maxAbs; R.session.locations_read += 1; R.sessionDirty = true; }
    R.maxAbs = d.abs;
    clearTimeout(sessT); sessT = setTimeout(() => R.flushSession(), 3000);
  }
  if (d.atEnd) askToFinish();
}
// On the last page: ask once per opening whether to mark the book finished.
// Skipped if it was already marked finished in the last week (a fresh finish);
// an older finish means this is a reread, so ask again.
function askToFinish() {
  const book = R.book;
  if (!book || R.endAskedFor === book.id) return;
  R.endAskedFor = book.id;
  const last = S.finished.filter((f) => f.book_id === book.id).map((f) => f.finished_on).sort().pop();
  if (last && Date.now() - new Date(last + "T12:00:00") < 7 * 864e5) return;
  setTimeout(async () => {
    if (R.book?.id !== book.id) return;
    const ok = await confirmSheet({ title: "You reached the end", text: `Mark “${book.title}” as finished? You can add a rating and the date next.`, ok: "Mark as finished", cancel: "Not now" });
    if (ok && R.book?.id === book.id) openFinish({ mark: true, book: S.books.find((b) => b.id === book.id) || book });
  }, 500);
}
R.flushSession = (end) => {
  if (!R.session || (!R.sessionDirty && !end)) return;
  R.sessionDirty = false;
  store.updateSession(R.session.id, { chars_read: R.session.chars_read, locations_read: R.session.locations_read, ended_at: new Date().toISOString() }).catch(() => {});
};
window.addEventListener("pagehide", () => { flushProgress(); R.flushSession?.(true); });
// on Android an app is often swiped away without "pagehide"; hiding comes first
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushProgress(); });

function updateFooter(d) {
  const p = Math.round(d.percent * 100);
  $("rbBar").style.width = p + "%";
  // chapter name may shorten with "…"; the page count is always shown in full
  $("fchap").textContent = d.chapter || "";
  $("fpage").textContent = `Page ${d.page} of ${d.pages}`;
  const total = R.book?.total_chars || 0;
  // whole-book pages are estimates (the same 1,800-character pages as the stats)
  const pages = Math.max(1, Math.ceil(total / CHARS_PER_PAGE));
  $("rbPct").textContent = p + "%";
  $("rbPage").textContent = total ? `Page ${Math.min(pages, Math.floor(d.percent * pages) + 1).toLocaleString()} of ${pages.toLocaleString()} in book` : "";
  // time left: characters left ÷ ~5.5 characters per word ÷ your reading speed
  const mins = Math.round(Math.max(0, total * (1 - d.percent)) / 5.5 / (prefs.wpm || 250));
  $("rbLeft").textContent = `${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : mins + " min"} left`;
  $("rtChap").textContent = d.chapter || "";
}
const trim = (s, n) => (s.length > n ? s.slice(0, n) + "…" : s);
function setControls(on) { R.controls = on; $("readerTop").classList.toggle("show", on); $("readerBottom").classList.toggle("show", on); }
let hintT;
function flashHint() { const h = $("tapHint"); h.classList.add("show"); clearTimeout(hintT); hintT = setTimeout(() => h.classList.remove("show"), 3200); }
$("fprev").onclick = () => R.reader?.prev();
// The whole middle of the footer (progress bar + page number) opens the menu,
// and so does swiping up on it: a big target that never lands on a word.
{
  const fm = $("fmenu");
  fm.onclick = () => { hideSelTool(); setControls(!R.controls); };
  let y0 = null;
  fm.addEventListener("touchstart", (e) => { y0 = e.changedTouches[0].clientY; }, { passive: true });
  fm.addEventListener("touchend", (e) => {
    if (y0 == null) return;
    const dy = e.changedTouches[0].clientY - y0; y0 = null;
    if (Math.abs(dy) > 30) { e.preventDefault(); hideSelTool(); setControls(dy < 0); }
  });
}
$("fnext").onclick = () => R.reader?.next();
$("readerBack").onclick = () => go("library");
$("bmBtn").onclick = async () => {
  if (!R.placeCfi) return;
  await store.addBookmark(R.book.id, R.placeCfi, R.desc?.chapter || "");
  toast("Bookmarked this spot");
};
$("askBtn").onclick = () => openAsk(null);

/* ---------------- selection toolbar ---------------- */
function placeTool(rect) {
  const tool = $("selTool"), vr = $("v-reader").getBoundingClientRect();
  tool.classList.add("show");
  const tw = tool.offsetWidth, th = tool.offsetHeight;
  let left = rect.left - vr.left + rect.width / 2 - tw / 2;
  left = Math.max(10, Math.min(left, vr.width - tw - 10));
  let top = rect.top - vr.top - th - 12;
  if (top < 10) top = rect.bottom - vr.top + 12;
  tool.style.left = left + "px"; tool.style.top = top + "px";
}
function hideSelTool() { $("selTool").classList.remove("show"); R.reader?.clearSelection(); }
const isName = (w) => /^\p{Lu}/u.test(w) && w.length > 1;
function showWordTool(w) {
  setControls(false);
  R.sel = { type: isName(w.word) ? "name" : "word", text: w.word, spine_index: w.spine_index, context: w.context };
  $("selTool").innerHTML = `
    <button data-t="dict">${ICON.trans}EN&nbsp;→&nbsp;NL</button>
    ${R.sel.type === "name" ? `<span class="sep"></span><button data-t="name-who">${ICON.person}Who’s this?</button><button data-t="name-meet">${ICON.pin}Where did I meet them?</button><button data-t="portrait">${ICON.portrait}Portrait</button>` : ""}
    <span class="sep"></span><button data-t="explain">${ICON.help}Explain</button>`;
  placeTool(w.rect);
}
function showSelectionTool(s) {
  setControls(false);
  const single = !/\s/.test(s.text);
  R.sel = { type: single ? (isName(s.text) ? "name" : "word") : "passage", text: s.text, spine_index: s.spine_index };
  $("selTool").innerHTML = `
    ${single ? `<button data-t="dict">${ICON.trans}EN&nbsp;→&nbsp;NL</button><span class="sep"></span>` : ""}
    ${R.sel.type === "name" ? `<button data-t="name-who">${ICON.person}Who’s this?</button><button data-t="portrait">${ICON.portrait}Portrait</button>` : `<button data-t="explain">${ICON.help}Explain this</button>`}
    <span class="sep"></span><button data-t="ask">${ICON.chat}Ask about this</button>`;
  placeTool(s.rect);
}
$("selTool").onclick = (e) => {
  const t = e.target.closest("[data-t]")?.dataset.t; if (!t) return;
  const sel = R.sel;
  $("selTool").classList.remove("show");
  if (t === "dict") return openDict(sel.text, sel.context);
  if (t === "ask") return openAsk(sel);
  if (t === "portrait") return openPortraits(R.book, { name: cleanName(sel.text), autostart: true });
  runAsk({ mode: t, selection: sel });
};

/* ---------------- ask drawer ---------------- */
function cutoffLabel(c = R.cutoff) { return `Using the book through ${c?.label ? "“" + trim(c.label, 34) + "”" : "your spot"} · up to your page`; }
function openAsk(sel) {
  R.sel = sel || null;
  $("askCutoff").innerHTML = ICON.book + esc(cutoffLabel());
  renderAskSel();
  $("askInput").value = ""; $("askSend").disabled = true;
  openSheet("ask");
}
function renderAskSel() {
  const s = R.sel, box = $("askSelected");
  if (!s) { box.innerHTML = ""; return; }
  box.innerHTML = s.type === "passage"
    ? `<div class="selected-tag psg-tag">“${esc(trim(s.text, 70))}”<span class="x" data-x style="font-style:normal">✕</span></div>`
    : `<div class="selected-tag">${s.type === "name" ? "Selected name" : "Selected word"}: <span class="q">${esc(s.text)}</span><span class="x" data-x>✕</span></div>`;
  box.querySelector("[data-x]").onclick = () => { R.sel = null; renderAskSel(); };
}
$("askInput").oninput = () => { $("askSend").disabled = !$("askInput").value.trim(); };
$("askForm").onsubmit = (e) => { e.preventDefault(); const q = $("askInput").value.trim(); if (q) runAsk({ question: q, selection: R.sel }); };
document.querySelectorAll("[data-ask]").forEach((b) => (b.onclick = () => runAsk({ mode: b.dataset.ask, selection: R.sel })));

const TITLES = { "name-who": (s) => `Who’s ${s}?`, "name-meet": (s) => `Where did I meet ${s}?`, explain: (s) => (s ? "Explain this" : "Explain"), recent: () => "What just happened?", recap: () => "Recap this chapter" };

// The chapter you're in starts at the last table-of-contents entry at or before
// your section; a recap only sends that part of the book.
function withChapterStart(c) {
  let start = null;
  for (const e of R.book?.chapters?.toc || []) {
    if (e.spine_index != null && e.spine_index <= c.spine_index && (start == null || e.spine_index > start)) start = e.spine_index;
  }
  return { ...c, chapter_start: start ?? c.spine_index };
}

async function runAsk(req, overrideCutoff) {
  if (!(overrideCutoff || R.cutoff)) { toast("Turn a page first so I know where you are"); return; }
  const cutoff = withChapterStart(overrideCutoff || R.cutoff);
  const sel = req.selection;
  // a selection past your reading spot (e.g. while visiting) would leak spoilers
  if (!overrideCutoff && sel?.spine_index != null && sel.spine_index > cutoff.spine_index) return beyondCutoff(req);
  const title = req.question || (TITLES[req.mode] || (() => "Answer"))(sel?.text);
  R.lastReq = req; R.lastCutoff = cutoff;
  const body = $("answerBody");
  body.innerHTML = `<div class="cutoff-row"><span class="cutoff">${ICON.book}${esc(cutoffLabel(cutoff))}</span></div>
    <div class="ans-q">${esc(title)}</div>
    <div class="ai-loading"><div class="thinking"><span class="orb"></span> Reading the book up to your spot…</div>
      <div class="sk" style="width:100%"></div><div class="sk" style="width:94%"></div><div class="sk" style="width:88%"></div><div class="sk" style="width:60%"></div></div>`;
  openSheet("answer");
  try {
    const book = R.book;
    const res = await store.ask({ book, question: req.question, selection: sel?.text || null, mode: req.mode, cutoff, quality: prefs.aiQuality });
    renderAnswer(title, res, cutoff, { mode: req.mode });
    // keep every real answer, so it can be read back later
    if (res.status === "answer") {
      store.saveAnswer({ book_id: book.id, title, mode: req.mode || null, question: req.question || null, selection: sel?.text || null,
        status: res.status, answer: res.answer, citations: res.citations, cutoff })
        .then(() => { const s = $("ansSaved"); if (s) s.innerHTML = `${ICON.check}Saved · find it again under Ask → Saved answers`; })
        .catch((e) => console.warn("saving the answer failed:", e.message));
    }
  } catch (e) {
    body.innerHTML = `<div class="cutoff-row"><span class="cutoff">${ICON.book}${esc(cutoffLabel(cutoff))}</span></div><div class="ans-q">${esc(title)}</div>
      <div class="notice err"><div class="ni">${ICON.warn}</div><div><h4>Couldn’t get an answer</h4><p>Something went wrong reaching the assistant. Your place in the book is untouched.</p><p style="font-size:12px;color:var(--muted);margin-top:6px">${esc(e.message)}</p></div></div>
      <div class="ans-actions"><button class="btn btn-ghost btn-block" data-close>Dismiss</button><button class="btn btn-primary btn-block" id="retryAsk">Try again</button></div>`;
    $("retryAsk").onclick = () => runAsk(R.lastReq, R.lastCutoff);
  }
}
function beyondCutoff(req) {
  const here = R.cutoff;
  const selSpine = req.selection.spine_index;
  const secTitle = (R.book.chapters?.spine || []).find((s) => s.i === selSpine)?.title || "a later section";
  $("answerBody").innerHTML = `<div class="notice warn" style="margin-top:6px"><div class="ni">${ICON.book}</div>
      <div><h4>That’s past your reading spot</h4><p>Your selection is from <b>${esc(secTitle)}</b>, which is past where you are (<b>${esc(here.label)}</b>). To stay spoiler-safe I only use the book up to your spot, so I may miss what this refers to.</p></div></div>
    <div class="ans-actions" style="flex-direction:column">
      <button class="btn btn-line btn-block" id="bcSafe">Answer through my spot</button>
      <button class="btn btn-primary btn-block" id="bcSel">Use text through this selection</button>
    </div>`;
  openSheet("answer");
  $("bcSafe").onclick = () => runAsk({ ...req, selection: { ...req.selection, spine_index: null } });
  $("bcSel").onclick = () => runAsk(req, { spine_index: selSpine, offset: 1e9, label: secTitle, cfi: null });
}
function fmtAnswer(text, n) {
  return esc(text).split(/\n{2,}/).map((p) => `<p>${p
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[(\d+)\]/g, (m, k) => (n.has(+k) ? `<span class="cite" data-cite="${k}">${k}</span>` : ""))
    .replace(/\n/g, "<br>")}</p>`).join("");
}
function renderAnswer(title, res, cutoff, { mode, saved } = {}) {
  R.lastAnswer = { title, res, cutoff };
  const head = `<div class="cutoff-row"><span class="cutoff">${ICON.book}${esc(cutoffLabel(cutoff))}</span></div>${saved ? `<div class="ans-when">Saved ${fmtDate(saved.created_at)}</div>` : ""}<div class="ans-q">${esc(title)}</div>`;
  const body = $("answerBody");
  if (res.status === "ambiguous" && res.options?.length) {
    body.innerHTML = head + `<div class="notice warn"><div class="ni">${ICON.warn}</div><div><h4>More than one character fits</h4><p>${esc(res.answer || "That name could mean more than one person so far. Which did you mean?")}</p></div></div>
      <div class="disambig">${res.options.map((o, i) => `<button data-opt="${i}"><div class="dt">${esc(o.name)}</div><div class="dd">${esc(o.description || "")}</div></button>`).join("")}</div>`;
    body.querySelectorAll("[data-opt]").forEach((b) => (b.onclick = () => {
      const o = res.options[+b.dataset.opt];
      runAsk({ mode: "name-who", selection: { type: "name", text: o.name, spine_index: null } }, cutoff);
    }));
    return;
  }
  if (res.status === "insufficient") {
    body.innerHTML = head + `<div class="notice warn"><div class="ni">${ICON.info}</div><div><h4>Not enough in the book yet</h4><p>${esc(res.answer || "Up to your spot, the book hasn’t said enough about this to answer confidently. I’d rather not guess.")}</p></div></div>
      <p style="font-size:13px;color:var(--muted);line-height:1.5;margin-top:6px">Keep reading and ask again later — the answer will grow as more of the story is available.</p>
      <div class="ans-actions"><button class="btn btn-ghost btn-block" id="ansBack">Back to my place</button></div>`;
    $("ansBack").onclick = backToMyPlace;
    return;
  }
  const nums = new Set(res.citations.map((c) => c.n));
  body.innerHTML = head + `<div class="ans-sub">${mode === "recap" ? "A recap of this chapter, up to your spot" : "An answer from what you’ve read so far"}</div>
    <div class="ans-text">${fmtAnswer(res.answer, nums)}</div>
    ${res.citations.length ? `<div class="sources"><h5>From the book · up to your spot</h5>
      ${res.citations.map((c) => `<button class="source" data-cite="${c.n}"><span class="sn">${c.n}</span><div><div class="sloc">${esc(c.section_title || "")}</div><div class="stext">“${esc(c.quote)}”</div></div><span class="sgo">${ICON.chev}</span></button>`).join("")}
    </div>` : ""}
    <div class="ans-actions">
      ${res.citations.length ? `<button class="btn btn-line btn-block" data-cite="${res.citations[0].n}">${ICON.book}Show me the passage</button>` : ""}
      ${saved ? `<button class="btn btn-line btn-block" id="ansList">All saved answers</button><button class="btn btn-ghost btn-block" id="ansDel" style="color:var(--bad)">Delete this answer</button>` : `<button class="btn btn-ghost btn-block" id="ansBack">Back to my place</button>`}
    </div>
    ${saved ? "" : '<div class="ans-saved" id="ansSaved"></div>'}`;
  if (saved) {
    $("ansList").onclick = () => openAnswers();
    $("ansDel").onclick = async () => {
      if (!(await confirmSheet({ title: "Delete this answer?", text: `“${title}” is removed from your saved answers.`, ok: "Delete" }))) return openSheet("answer");
      await store.deleteAnswer(saved.id); toast("Answer deleted"); openAnswers();
    };
  } else $("ansBack").onclick = backToMyPlace;
  body.querySelectorAll("[data-cite]").forEach((el) => (el.onclick = () => visitCitation(res.citations.find((c) => c.n === +el.dataset.cite))));
}

/* ---------------- saved answers ---------------- */
async function openAnswers() {
  if (!R.book) return;
  const body = $("answersBody");
  body.innerHTML = `<div class="ai-loading"><div class="sk" style="width:100%"></div><div class="sk" style="width:80%"></div></div>`;
  openSheet("answers");
  let list = [];
  try { list = await store.listAnswers(R.book.id); }
  catch (e) { body.innerHTML = `<div class="notice err"><div class="ni">${ICON.warn}</div><div><h4>Couldn’t load saved answers</h4><p>${esc(e.message)}</p></div></div>`; return; }
  if (!list.length) {
    body.innerHTML = `<p class="sa-empty">No saved answers for this book yet. Every answer you get from Ask is kept here automatically.</p>`;
    return;
  }
  body.innerHTML = list.map((a) => `<button class="sa-item" data-aid="${a.id}">
      <div class="sa-t">${esc(a.title)}</div>
      <div class="sa-d">${esc(trim(a.answer.replace(/\[\d+\]|\*\*/g, ""), 110))}</div>
      <div class="sa-m">${fmtDate(a.created_at)}${a.cutoff?.label ? " · " + esc(trim(a.cutoff.label, 30)) : ""}</div>
    </button>`).join("");
  body.querySelectorAll("[data-aid]").forEach((el) => (el.onclick = () => {
    const a = list.find((x) => x.id === el.dataset.aid);
    renderAnswer(a.title, { status: a.status, answer: a.answer, citations: a.citations || [], options: [] }, a.cutoff || {}, { mode: a.mode, saved: a });
    openSheet("answer");
  }));
}
$("askSaved").onclick = () => openAnswers();

/* ---------------- citation visits ---------------- */
async function visitCitation(c) {
  if (!c) return;
  closeSheets(); setControls(false);
  $("visitWhere").textContent = `${c.section_title || "Earlier"} · a source for your answer — not your place`;
  $("visitBanner").classList.add("show");
  const ok = await R.reader.showCitation(c);
  if (!ok) toast("Couldn’t find that passage exactly");
}
$("visitAnswer").onclick = () => { $("visitBanner").classList.remove("show"); openSheet("answer"); };
$("visitBack").onclick = backToMyPlace;
async function backToMyPlace() {
  closeSheets();
  $("visitBanner").classList.remove("show");
  if (R.reader?.visiting) { await R.reader.returnTo(R.placeCfi); toast("Back to your place · nothing changed"); }
}

/* ---------------- dictionary ---------------- */
async function openDict(word, context) {
  const body = $("dictBody");
  const top = `<div class="dict-top"><div class="dict-word">${esc(word)}</div><span class="dict-dir">EN → NL</span></div>`;
  body.innerHTML = top + `<div class="ai-loading"><div class="thinking"><span class="orb"></span> Looking up…</div></div>`;
  openSheet("dict");
  let res;
  try { res = await lookup(word); } catch (e) { res = { word, translations: [], error: e.message }; }
  const explainBtn = `<button class="btn btn-primary btn-block" id="dExplain">Explain in context</button>`;
  if (res.translations.length) {
    body.innerHTML = top + `${res.base ? `<div class="dict-base">base form: <b>${esc(res.base)}</b></div>` : ""}
      <div class="dict-trans">${res.translations.map((t) => `<span>${esc(t)}</span>`).join("")}</div>
      ${context ? `<div class="dict-ex">“${esc(trim(context, 220))}”</div>` : ""}
      <div class="ans-actions"><button class="btn btn-ghost btn-block" id="dSave">${ICON.plus}Save word</button>${explainBtn}</div>`;
    $("dSave").onclick = async () => {
      await store.addVocab({ word: res.word, translation: res.translations.join(", "), book_id: R.book?.id || null });
      toast(`Saved “${res.word}” to your word list`);
    };
  } else {
    body.innerHTML = top + `<div class="dict-empty">${ICON.search}<div>${res.error ? esc(res.error) : `No Dutch entry found for <b>“${esc(word)}”</b>.`}<br><span style="color:var(--muted);font-size:12.5px">Names and rare words often aren’t in the dictionary — ask instead.</span></div></div>
      <div class="ans-actions">${explainBtn.replace("Explain in context", "Explain in context instead")}</div>`;
  }
  $("dExplain").onclick = () => runAsk({ mode: "explain", selection: { type: "word", text: word, spine_index: R.sel?.spine_index ?? null } });
}

/* ---------------- chapters + bookmarks ---------------- */
async function renderChapters() {
  const l = $("chapList");
  if (!R.book) { l.innerHTML = ""; return; }
  const toc = R.book.chapters?.toc || [];
  const curIdx = R.desc?.spine_index ?? -1;
  // the toc entry you're in = last entry whose spine index <= current
  let curEntry = -1;
  toc.forEach((t, i) => { if (t.spine_index != null && t.spine_index <= curIdx) curEntry = i; });
  l.innerHTML = toc.map((t, i) => {
    const st = i === curEntry ? "current" : i < curEntry ? "read" : "ahead";
    return `<button class="shortcut" style="margin-bottom:6px" data-href="${esc(t.href)}">
      <span class="sc-ic" style="color:${st === "current" ? "var(--accent)" : st === "ahead" ? "var(--faint)" : "var(--muted)"}">${i + 1}</span>
      <span style="flex:1;min-width:0"><span class="sc-t" style="${st === "ahead" ? "color:var(--muted)" : ""}">${esc(t.label)}</span>
      <span class="sc-d">${st === "current" ? `You’re here · ${Math.round((R.desc?.percent || 0) * 100)}%` : st === "read" ? "Read" : "Not yet read"}</span></span></button>`;
  }).join("") || `<p style="color:var(--muted);font-size:14px">This book has no table of contents.</p>`;
  const bms = await store.listBookmarks(R.book.id).catch(() => []);
  if (bms.length) {
    l.innerHTML += `<div class="drawer-divider">Bookmarks</div>` + bms.map((b) => `<div style="display:flex;gap:6px;align-items:center">
      <button class="shortcut" style="margin-bottom:6px;flex:1" data-cfi="${esc(b.location)}"><span class="sc-ic">${ICON.book}</span><span><span class="sc-t">${esc(b.note || "Bookmark")}</span><span class="sc-d">${fmtDate(b.created_at)}</span></span></button>
      <button class="icon-btn" data-delbm="${b.id}" aria-label="Delete bookmark">✕</button></div>`).join("");
  }
  l.onclick = async (e) => {
    const h = e.target.closest("[data-href]"), c = e.target.closest("[data-cfi]"), d = e.target.closest("[data-delbm]");
    if (d) { await store.deleteBookmark(d.dataset.delbm); renderChapters(); return; }
    if (h || c) {
      closeSheets();
      if (R.reader.visiting) { R.reader.visiting = false; R.reader.clearCitation(); $("visitBanner").classList.remove("show"); }
      await R.reader.display(h ? h.dataset.href : c.dataset.cfi);
    }
  };
}

/* ---------------- appearance ---------------- */
function syncAppearance() {
  document.querySelectorAll("#themeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.theme === prefs.theme));
  document.querySelectorAll("#fontOpts button").forEach((b) => b.classList.toggle("on", b.dataset.font === prefs.font));
  $("sizeKnob").style.left = ((prefs.fontPct - FONT.min) / (FONT.max - FONT.min)) * 100 + "%";
  $("sizeVal").textContent = prefs.fontPct + "%";
  $("lineKnob").style.left = ((prefs.lineHeight - LINE.min) / (LINE.max - LINE.min)) * 100 + "%";
  $("lineVal").textContent = prefs.lineHeight.toFixed(1);
  document.querySelectorAll("#alignSeg button").forEach((b) => b.classList.toggle("on", (b.dataset.justify === "1") === !!prefs.justify));
  $("brightRange").value = prefs.brightness;
  applyBrightness();
}
// The web can't change the phone's screen brightness, so we dim the reading screen on top of it.
function applyBrightness() {
  const b = Math.max(30, Math.min(100, +prefs.brightness || 100));
  $("dimmer").style.opacity = ((100 - b) / 100).toFixed(2);
  $("brightVal").textContent = b + "%";
  $("brightRange").style.setProperty("--p", ((b - 30) / 70) * 100 + "%");
}
$("brightRange").oninput = (e) => { prefs.brightness = +e.target.value; applyBrightness(); };
$("brightRange").onchange = () => savePrefs();
document.querySelectorAll("#alignSeg button").forEach((b) => (b.onclick = () => { prefs.justify = b.dataset.justify === "1"; savePrefs(); R.reader?.applyPrefs(prefs); syncAppearance(); }));
document.querySelectorAll("#themeSeg button").forEach((b) => (b.onclick = () => setTheme(b.dataset.theme)));
document.querySelectorAll("#fontOpts button").forEach((b) => (b.onclick = () => { prefs.font = b.dataset.font; savePrefs(); R.reader?.applyPrefs(prefs); syncAppearance(); }));
document.querySelectorAll("[data-size]").forEach((b) => (b.onclick = () => {
  prefs.fontPct = Math.max(FONT.min, Math.min(FONT.max, prefs.fontPct + +b.dataset.size * FONT.step)); savePrefs(); R.reader?.applyPrefs(prefs); syncAppearance();
}));
document.querySelectorAll("[data-line]").forEach((b) => (b.onclick = () => {
  prefs.lineHeight = Math.round(Math.max(LINE.min, Math.min(LINE.max, prefs.lineHeight + +b.dataset.line * LINE.step)) * 10) / 10;
  savePrefs(); R.reader?.applyPrefs(prefs); syncAppearance();
}));

/* ============================================================ stats */
const DEFAULT_GOALS = { "month:books": 2, "month:pages": 1000, "year:books": 24, "year:pages": 9000 };
document.querySelectorAll("#statsSeg button").forEach((b) => (b.onclick = () => {
  S.period = b.dataset.period;
  const now = new Date();
  if (S.period === "month" && (S.py > now.getFullYear() || (S.py === now.getFullYear() && S.pm > now.getMonth()))) { S.py = now.getFullYear(); S.pm = now.getMonth(); }
  document.querySelectorAll("#statsSeg button").forEach((x) => x.classList.toggle("on", x === b));
  renderStats();
}));
$("prevP").onclick = () => shiftPeriod(-1);
$("nextP").onclick = () => shiftPeriod(1);
function shiftPeriod(d) {
  if (S.period === "month") { S.pm += d; if (S.pm < 0) { S.pm = 11; S.py--; } if (S.pm > 11) { S.pm = 0; S.py++; } }
  else S.py += d;
  renderStats();
}
const inPeriod = (dateStr) => {
  const d = new Date(dateStr.length === 10 ? dateStr + "T12:00:00" : dateStr);
  return d.getFullYear() === S.py && (S.period === "year" || d.getMonth() === S.pm);
};
// the shown month or year as an ISO range (a day of margin for time zones)
function periodRange() {
  const isMonth = S.period === "month";
  const a = new Date(S.py, isMonth ? S.pm : 0, 1), b = new Date(S.py, isMonth ? S.pm + 1 : 12, 1);
  a.setDate(a.getDate() - 1); b.setDate(b.getDate() + 1);
  return [a.toISOString(), b.toISOString()];
}
async function renderStats() {
  const isMonth = S.period === "month";
  const now = new Date();
  $("pLabel").textContent = isMonth ? `${MONTHS[S.pm]} ${S.py}` : `${S.py}`;
  // years can look one ahead, to set next year's goals
  $("nextP").disabled = isMonth ? (S.py > now.getFullYear() || (S.py === now.getFullYear() && S.pm >= now.getMonth())) : S.py > now.getFullYear();
  const isFuture = !isMonth && S.py > now.getFullYear();
  const [finished, sessions, goalsRows, books] = await Promise.all([store.listFinished(), store.listSessions(...periodRange()), store.getGoals(), store.listBooks()]);
  S.finished = finished; S.books = books;
  // a goal for this exact year wins over the general one (year 0), which wins over the defaults
  const goalYear = isMonth ? 0 : S.py;
  const goalRows = new Map(goalsRows.map((g) => [`${g.period}:${g.metric}:${g.year || 0}`, g.target]));
  const goalFor = (metric) => goalRows.get(`${S.period}:${metric}:${goalYear}`) ?? goalRows.get(`${S.period}:${metric}:0`) ?? DEFAULT_GOALS[`${S.period}:${metric}`];
  const list = finished.filter((f) => inPeriod(f.finished_on)).sort((a, b) => b.finished_on.localeCompare(a.finished_on));
  const pages = Math.round(sessions.filter((s) => inPeriod(s.started_at)).reduce((n, s) => n + (s.chars_read || 0), 0) / CHARS_PER_PAGE);
  const data = { books: list.length, pages };
  const isNow = isMonth ? S.py === now.getFullYear() && S.pm === now.getMonth() : S.py === now.getFullYear();
  // fraction of the period elapsed, for "on pace / behind pace"
  let elapsed = 1;
  if (isNow) {
    if (isMonth) elapsed = now.getDate() / new Date(S.py, S.pm + 1, 0).getDate();
    else { const start = new Date(S.py, 0, 1); elapsed = (now - start) / (new Date(S.py + 1, 0, 1) - start); }
  }
  const goalItem = (title, metric, done, unit) => {
    const goal = goalFor(metric);
    const reached = done >= goal, rem = Math.max(0, goal - done);
    const behind = !reached && done < goal * elapsed;
    const p = Math.min(1, goal ? done / goal : 0), r = 24, c = 2 * Math.PI * r;
    const u = rem === 1 ? unit.replace(/s$/, "") : unit;
    const label = isFuture ? `Starts 1 January ${S.py}` : reached ? "Goal reached" : isNow ? `${rem.toLocaleString()} ${u} to go — ${behind ? "behind pace" : "on pace"}` : `${rem.toLocaleString()} ${u} short`;
    return `<div class="goal-item"><div class="goal-ring"><svg viewBox="0 0 56 56"><circle cx="28" cy="28" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="6"/>
      <circle cx="28" cy="28" r="${r}" fill="none" stroke="${reached ? "var(--good)" : "var(--accent)"}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p)).toFixed(1)}"/></svg>
      <div class="gv"><b>${Math.round(p * 100)}%</b></div></div>
      <div class="goal-meta"><div class="gt">${title}<button class="edit" data-goal="${metric}">Edit</button></div>
        <div class="gsub">${done.toLocaleString()} of ${goal.toLocaleString()} ${unit}${metric === "pages" ? " (estimated)" : ""}</div>
        <span class="gstatus ${isFuture || reached || !behind ? "ok" : "beh"}">${isFuture ? ICON.info : reached ? ICON.check : behind ? ICON.info : ICON.check}${label}</span></div></div>`;
  };
  const goalHtml = `<div class="goal-card"><div class="goal-card-head">${isMonth ? MONTHS[S.pm] + " goals" : S.py + " reading goals"}</div>
    ${goalItem("Books", "books", data.books, "books")}${goalItem("Pages", "pages", data.pages, "pages")}</div>`;
  const markBtn = `<div style="padding:14px 20px 30px"><button class="btn btn-line btn-block" id="markFin">${ICON.check}Mark a book as finished</button></div>`;
  const c = $("statsContent");
  if (!list.length) {
    c.innerHTML = goalHtml + `<div class="stats-empty"><div class="se-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 016.5 17H20M4 19.5A2.5 2.5 0 006.5 22H20V2H6.5A2.5 2.5 0 004 4.5v15z"/></svg></div>
      ${isFuture ? `<h3>${S.py} hasn’t started yet</h3>
      <p>Set your goals for ${S.py} above with Edit. They only apply to ${S.py}; this year’s goals stay as they are.</p></div>` : `<h3>No books finished ${isMonth ? "this month" : "in " + S.py}</h3>
      <p>You read about ${pages.toLocaleString()} estimated pages${pages ? " here" : ""}. Reading still counts even when a book isn’t done.</p></div>`}` + (isFuture ? "" : markBtn);
  } else {
    const bookById = new Map(books.map((b) => [b.id, b]));
    c.innerHTML = goalHtml + `<div class="stat-grid">
        <div class="stat-tile"><div class="big">${data.books}</div><div class="lab">Books finished</div></div>
        <div class="stat-tile"><div class="big">${pages.toLocaleString()}</div><div class="lab">Pages read</div><div class="est">${ICON.info}Estimated, not print pages</div></div>
      </div>
      <div class="finished-head"><h4>Finished ${isMonth ? "this month" : "in " + S.py}</h4></div>
      ${list.map((f) => {
        const b = bookById.get(f.book_id) || { title: f.title };
        return `<button class="fin-item" data-fin="${f.id}">
          <div class="fc" style="${coverStyle(b)}">${b.cover ? "" : `<span class="fct">${esc(f.title)}</span>`}</div>
          <div class="fmeta"><div class="ft">${esc(f.title)}</div><div class="fa">${esc(f.author || "")}</div>
            <div class="fd">${f.rating ? starHTML(+f.rating, 13) : '<span style="color:var(--faint)">Not rated</span>'}<span>Finished ${fmtDate(f.finished_on)}</span>
              ${f.is_reread ? '<span class="reread-badge">Reread</span>' : ""}${f.source === "manual" || !f.book_id ? '<span class="noepub-badge">No EPUB</span>' : ""}</div></div>
          <span class="fgo">${ICON.chev}</span></button>`;
      }).join("")}` + markBtn;
  }
  if ($("markFin")) $("markFin").onclick = () => openFinish({ mark: true, book: R.book || books.find((b) => b.progress && !isFinished(b)) || books[0] || null });
  c.querySelectorAll("[data-fin]").forEach((el) => (el.onclick = () => openFinish({ rec: finished.find((f) => f.id === el.dataset.fin) })));
  c.querySelectorAll("[data-goal]").forEach((el) => (el.onclick = () => editGoal(el.dataset.goal, goalFor(el.dataset.goal), goalYear)));
}
function editGoal(metric, current, year) {
  $("genericTitle").textContent = year ? `${year} ${metric} goal` : `Monthly ${metric} goal`;
  $("genericBody").innerHTML = `<label class="field-label">Target ${metric}${metric === "pages" ? " (estimated pages)" : ""} ${year ? "in " + year : "per month"}</label>
    <input class="field" id="goalIn" type="number" inputmode="numeric" min="1" value="${current}">
    <div class="ans-actions"><button class="btn btn-primary btn-block" id="goalSave">Save goal</button></div>`;
  $("genericBody").onclick = null;
  openSheet("generic");
  $("goalSave").onclick = async () => {
    const v = parseInt($("goalIn").value, 10);
    if (!(v > 0)) return toast("Enter a number above 0");
    await store.setGoal(S.period, metric, v, year);
    closeSheets(); renderStats();
  };
}

/* ---------------- app updates ---------------- */
// A new deploy installs a new service worker; when it takes over, offer a
// reload instead of running old code until the app is fully restarted.
function registerServiceWorker() {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("/sw.js").then((reg) => {
    // an installed app can stay open for days: look for updates when it comes back
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return; // first install, nothing to update
    updateReady = true;
    showUpdateNotice();
  });
}

/* ---------------- star ratings (quarter-star) ---------------- */
function starHTML(rating, size) {
  const p = ((Math.max(0, Math.min(5, rating || 0)) / 5) * 100).toFixed(2);
  return `<span class="stars" style="font-size:${size}px"><span class="base">★★★★★</span><span class="fill" style="width:${p}%">★★★★★</span></span>`;
}

/* ---------------- finish sheet ---------------- */
function openFinish({ mark, book, rec }) {
  const st = rec
    ? { id: rec.id, title: rec.title, author: rec.author, book_id: rec.book_id, date: rec.finished_on, rating: rec.rating ? +rec.rating : 0, is_reread: rec.is_reread, source: rec.source }
    : { title: book?.title || "", author: book?.author || "", book_id: book?.id || null, date: today(), rating: 0, source: book ? "epub" : "manual" };
  if (mark) st.is_reread = !!(st.book_id && S.finished.some((f) => f.book_id === st.book_id));
  $("finishTitle").textContent = mark ? "Mark as finished" : st.title;
  const books = S.books;
  const render = () => {
    const b = books.find((x) => x.id === st.book_id);
    $("finishBody").innerHTML = `
      ${mark ? `<div class="detail-row"><span class="dl">Book</span><span class="dv"><select id="finBook">
          ${books.map((x) => `<option value="${x.id}" ${x.id === st.book_id ? "selected" : ""}>${esc(trim(x.title, 28))}</option>`).join("")}
          <option value="" ${!st.book_id ? "selected" : ""}>Not in library…</option></select></span></div>
        ${!st.book_id ? `<div style="display:flex;flex-direction:column;gap:8px;padding:12px 0;border-bottom:1px solid var(--line)">
          <input class="field" id="finT" placeholder="Title" value="${esc(st.title)}"><input class="field" id="finA" placeholder="Author" value="${esc(st.author)}"></div>` : ""}`
      : `<div style="display:flex;gap:14px;align-items:center;margin:4px 0 8px">
          <div class="fc" style="width:52px;height:72px;${coverStyle(b || { title: st.title })}">${b?.cover ? "" : `<span class="fct" style="font-size:9px">${esc(st.title)}</span>`}</div>
          <div><div style="font-size:17px;font-weight:600">${esc(st.title)}</div><div style="font-size:13px;color:var(--muted)">${esc(st.author || "")}</div></div></div>`}
      <div class="rating-row">
        <div class="rl">Your rating <span class="rating-val">${st.rating ? st.rating.toFixed(2) + " ★" : "Not rated"}</span>${st.rating ? '<button class="clear" id="rClear">Clear</button>' : ""}</div>
        <div style="display:flex;align-items:center;justify-content:space-between"><span class="star-input">${starHTML(st.rating, 30)}<span class="star-hit" id="starHit"></span></span><span class="hint">Tap — quarter-star steps</span></div>
      </div>
      <div class="detail-row"><span class="dl">Finish date</span><span class="dv"><input type="date" id="finDate" value="${st.date}" max="${today()}"></span></div>
      ${st.is_reread ? '<div class="detail-row"><span class="dl">Completion</span><span class="dv"><span class="reread-badge">Reread</span> counted as a new completion</span></div>' : ""}
      ${!st.book_id && !mark ? '<div class="detail-row"><span class="dl">Source</span><span class="dv"><span class="noepub-badge">No EPUB</span> history only</span></div>' : ""}
      <p style="font-size:12.5px;color:var(--muted);line-height:1.5;margin:14px 0 2px">Finishing adds the book to your completions. It doesn’t change your page estimate — that tracks reading activity separately.</p>
      <div class="ans-actions" style="flex-direction:column;gap:9px">
        <button class="btn btn-primary btn-block" id="finSave">${mark ? "Mark as finished" : "Save"}</button>
        ${!mark ? '<button class="btn btn-danger btn-block" id="finDel">Remove from finished</button>' : ""}
      </div>`;
    $("finBook")?.addEventListener("change", (e) => {
      const nb = books.find((x) => x.id === e.target.value);
      Object.assign(st, nb ? { book_id: nb.id, title: nb.title, author: nb.author, source: "epub" } : { book_id: null, title: "", author: "", source: "manual" });
      st.is_reread = !!(st.book_id && S.finished.some((f) => f.book_id === st.book_id));
      render();
    });
    $("finT")?.addEventListener("input", (e) => (st.title = e.target.value));
    $("finA")?.addEventListener("input", (e) => (st.author = e.target.value));
    $("finDate").onchange = (e) => (st.date = e.target.value || today());
    $("starHit").onpointerdown = (e) => {
      e.preventDefault();
      const r = e.currentTarget.parentElement.querySelector(".stars").getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      st.rating = Math.max(0.25, Math.min(5, Math.ceil(frac * 20) / 4));
      render();
    };
    $("rClear")?.addEventListener("click", () => { st.rating = 0; render(); });
    $("finSave").onclick = async () => {
      if (!st.title.trim()) return toast("Enter a title");
      const row = { book_id: st.book_id, title: st.title.trim(), author: st.author?.trim() || null, finished_on: st.date, rating: st.rating || null, is_reread: !!st.is_reread, source: st.book_id ? "epub" : "manual" };
      if (st.id) await store.updateFinished(st.id, row); else await store.addFinished(row);
      closeSheets();
      toast(mark ? `Marked “${row.title}” as finished` : "Saved");
      if (mark && row.book_id) {
        S.finished = await store.listFinished().catch(() => S.finished);
        const done = S.books.find((b) => b.id === row.book_id);
        if (done?.up_next != null) { await store.updateBook(done.id, { up_next: null }); done.up_next = null; }
        const next = upNext()[0];
        if (next) setTimeout(async () => {
          if (await confirmSheet({ title: "Up next", text: `Start “${next.title}”${next.author ? " by " + next.author : ""}?`, ok: "Start reading", cancel: "Not now" })) openBook(next.id);
        }, 700);
      }
      if (S.screen === "stats") renderStats(); else if (S.screen === "library") renderLibrary();
    };
    $("finDel")?.addEventListener("click", async () => {
      await store.deleteFinished(st.id); closeSheets(); toast("Removed from finished"); renderStats();
    });
  };
  render();
  openSheet("finish");
}

/* ============================================================ character portraits */
const P = { book: null, name: "", scope: "book", busy: null, list: [], err: "", lastDesc: null };
const cleanName = (s) => String(s || "").replace(/[’']s$/u, "").replace(/[^\p{L}\p{M}\s.'’-]/gu, "").trim();
$("askPortraits").onclick = () => openPortraits(R.book);
async function openPortraits(book, { name = "", autostart = false } = {}) {
  if (!book) return toast("Open a book first");
  P.book = book; P.err = "";
  if (name) P.name = name; else if (P.book?.id !== book.id) P.name = "";
  // "Up to my page" needs a reading position, which only exists inside the reader
  if (!(S.screen === "reader" && R.book?.id === book.id && R.cutoff)) P.scope = "book";
  renderPortraits();
  openSheet("portraits");
  loadPortraits();
  if (autostart && P.name && !P.busy) startPortrait();
}
async function loadPortraits() {
  try { P.list = await store.listPortraits(P.book.id); } catch (e) { P.err = e.message; }
  if ($("sheet-portraits").classList.contains("show")) renderPortraits();
}
function renderPortraits() {
  const canCut = S.screen === "reader" && R.book?.id === P.book?.id && !!R.cutoff;
  const busy = P.busy && P.busy.book_id === P.book.id ? P.busy : null;
  $("portraitsBody").innerHTML = `
    <form class="ask-field" id="pfForm" style="margin-top:2px">
      <input id="pfName" placeholder="Character name, e.g. Paul Atreides" value="${esc(P.name)}" autocomplete="off" enterkeyhint="go" ${busy ? "disabled" : ""}>
      <button class="ask-send" type="submit" aria-label="Draw portrait" ${busy || !P.name.trim() ? "disabled" : ""}>${ICON.portrait}</button>
    </form>
    <div class="appear-seg p-scope" id="pfScope">
      <button data-scope="book" class="${P.scope === "book" ? "on" : ""}" ${busy ? "disabled" : ""}>Whole book</button>
      <button data-scope="cutoff" class="${P.scope === "cutoff" ? "on" : ""}" ${!canCut || busy ? "disabled" : ""}>Up to my page</button>
    </div>
    <p class="p-note">${P.scope === "book"
      ? "Reads every mention in the whole book for the fullest description. It may show how they look later in the story."
      : "Only uses what you’ve read so far — no spoilers."}</p>
    ${busy ? `<div class="p-busy">${ICON.spin}<div><b>${busy.stage === "draw" ? "Painting" : "Reading about"} ${esc(busy.name)}…</b><span>${busy.stage === "draw" ? "Step 2 of 2 · painting the portrait from the book’s description." : "Step 1 of 2 · finding every mention of them in the book."} This can take a minute.</span></div></div>` : ""}
    ${P.err ? `<div class="p-err">${ICON.warn}<span>${esc(P.err)}</span></div>` : ""}
    <div class="drawer-divider">${P.list.length ? "Saved for this book" : "No portraits saved for this book yet"}</div>
    <div class="p-grid">${P.list.map((p) => `<button class="p-card" data-pid="${p.id}">
      <div class="p-img" style="background-image:url('${esc(p.image_url || "")}')"></div>
      <div class="p-name">${esc(p.name)}</div><div class="p-sub">${p.scope === "cutoff" ? "Up to " + esc(trim(p.cutoff_label || "your page", 18)) : "Whole book"}</div></button>`).join("")}</div>`;
  $("pfName").oninput = (e) => { P.name = e.target.value; $("pfForm").querySelector("button").disabled = !!busy || !P.name.trim(); };
  $("pfForm").onsubmit = (e) => { e.preventDefault(); if (P.name.trim()) startPortrait(); };
  $("pfScope").onclick = (e) => { const b = e.target.closest("[data-scope]"); if (!b || b.disabled) return; P.scope = b.dataset.scope; renderPortraits(); };
  $("portraitsBody").querySelectorAll("[data-pid]").forEach((el) => (el.onclick = () => showPortrait(P.list.find((p) => p.id === el.dataset.pid))));
}
async function startPortrait() {
  const book = P.book, name = cleanName(P.name) || P.name.trim(), scope = P.scope;
  const cutoff = scope === "cutoff" ? R.cutoff : null;
  P.busy = { book_id: book.id, name }; P.err = "";
  renderPortraits();
  try {
    // Reuse the description if painting failed last time (reading a whole book takes a while).
    const L = P.lastDesc;
    const reuse = L && L.book_id === book.id && L.query === name.toLowerCase() && L.scope === scope && (scope === "book" || L.cfi === cutoff?.cfi);
    const d = reuse ? { status: "described", description: L.description } : await store.describeCharacter({ book, name, scope, cutoff });
    if (d.status !== "described") { P.err = d.message || "Couldn’t find a description."; return; }
    P.lastDesc = { book_id: book.id, query: name.toLowerCase(), scope, cfi: cutoff?.cfi, description: d.description };
    P.busy = { ...P.busy, name: d.description.name || name, stage: "draw" };
    if ($("sheet-portraits").classList.contains("show")) renderPortraits();
    const r = await store.drawPortrait({ book, name, scope, cutoff, description: d.description });
    P.lastDesc = null;
    P.list = [r.portrait, ...P.list.filter((p) => p.id !== r.portrait.id)];
    P.name = "";
    toast(`Portrait of ${r.portrait.name} saved`);
    if ($("sheet-portraits").classList.contains("show") && P.book.id === book.id) showPortrait(r.portrait);
  } catch (e) {
    P.err = e.message + (P.lastDesc && P.lastDesc.book_id === book.id ? " The description was kept, so trying again goes straight to painting." : "");
    if (P.lastDesc) P.name = name;
  } finally {
    P.busy = null;
    if ($("sheet-portraits").classList.contains("show")) renderPortraits();
  }
}
function showPortrait(p) {
  if (!p) return;
  $("portraitTitle").textContent = p.name;
  const ev = Array.isArray(p.evidence) ? p.evidence : [];
  $("portraitBody").innerHTML = `
    <div class="p-hero"><img src="${esc(p.image_url || "")}" alt="Portrait of ${esc(p.name)}"></div>
    ${p.summary ? `<p class="p-summary">${esc(p.summary)}</p>` : ""}
    <h4 class="p-h">How the book describes them</h4>
    <p class="p-text">${esc(p.appearance || "")}</p>
    ${ev.length ? `<div class="p-quotes">${ev.map((e) => `<div class="p-q"><span class="p-trait">${esc(e.trait)}</span>“${esc(e.quote)}”</div>`).join("")}</div>` : ""}
    ${p.assumed ? `<p class="p-note"><b>Not in the text, so imagined:</b> ${esc(p.assumed)}</p>` : ""}
    <p class="p-note">${p.scope === "cutoff" ? "Based on the book up to " + esc(p.cutoff_label || "your page") : "Based on the whole book"} · ${fmtDate(p.created_at)}${p.model ? " · " + esc(p.model) : ""}</p>
    <div class="ans-actions" style="flex-direction:column;gap:9px">
      <button class="btn btn-line btn-block" id="pRedraw">${ICON.portrait}Draw again</button>
      <button class="btn btn-danger btn-block" id="pDelete">Delete portrait</button>
    </div>`;
  $("portraitBack").onclick = () => { openSheet("portraits"); renderPortraits(); };
  $("pRedraw").onclick = () => { P.name = p.query || p.name; P.scope = p.scope === "cutoff" && R.cutoff && R.book?.id === P.book?.id ? "cutoff" : "book"; openSheet("portraits"); startPortrait(); };
  $("pDelete").onclick = async () => {
    if (!(await confirmSheet({ title: "Delete this portrait?", text: `The picture of ${p.name} and its description will be removed. This can’t be undone.`, ok: "Delete" }))) { showPortrait(p); return; }
    try { await store.deletePortrait(p.id); } catch (e) { return toast("Couldn’t delete: " + e.message); }
    P.list = P.list.filter((x) => x.id !== p.id);
    toast("Portrait deleted");
    openSheet("portraits"); renderPortraits();
  };
  openSheet("portrait");
}

/* ---------------- confirm sheet (in-app "are you sure?") ---------------- */
function confirmSheet({ title, text, ok = "Yes", cancel = "Cancel" }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; obs.disconnect(); closeSheets(); resolve(v); };
    $("genericTitle").textContent = title;
    $("genericBody").innerHTML = `<p style="font-size:14.5px;line-height:1.55;color:var(--ink-soft);margin:2px 2px 4px">${esc(text)}</p>
      <div class="ans-actions" style="flex-direction:column;gap:9px">
        <button class="btn btn-primary btn-block" id="cfOk">${esc(ok)}</button>
        <button class="btn btn-line btn-block" id="cfNo">${esc(cancel)}</button></div>`;
    $("genericBody").onclick = null;
    $("cfOk").onclick = () => finish(true);
    $("cfNo").onclick = () => finish(false);
    openSheet("generic");
    // closing the sheet any other way (scrim, ✕, back button) counts as "no"
    const obs = new MutationObserver(() => { if (!$("sheet-generic").classList.contains("show")) finish(false); });
    obs.observe($("sheet-generic"), { attributes: true, attributeFilter: ["class"] });
  });
}

/* ============================================================ to-read list */
const T = { items: [], list: localStorage.getItem("lumen.tbrList") || "", filter: "all" };
async function renderTbr() {
  let finished = [], books = [];
  try {
    [T.items, finished, books] = await Promise.all([store.listTbr(), store.listFinished(), store.listBooks()]);
  } catch (e) { toast("Couldn’t load your list: " + e.message); return; }
  S.finished = finished; S.books = books;
  const lists = [...new Set(T.items.map((i) => i.list))].sort();
  if (!lists.includes(T.list)) T.list = lists[lists.length - 1] || "";
  $("tbrLists").innerHTML = lists.length > 1 ? lists.map((l) => `<button class="${l === T.list ? "on" : ""}" data-tlist="${esc(l)}">${esc(l)}</button>`).join("") : "";
  $("tbrLists").style.display = lists.length > 1 ? "" : "none";
  $("tbrFilter").style.display = T.items.length ? "" : "none";
  const shelf = T.items.find((i) => i.list === T.list && i.shelf_url)?.shelf_url;
  $("tbrHead").innerHTML = T.list ? `<span class="tbr-name">${esc(T.list)}</span>${shelf ? `<a class="tbr-gr" href="${esc(shelf)}" target="_blank" rel="noopener">Goodreads list ${ICON.ext}</a>` : ""}` : "";
  $("tbrHead").style.display = T.list ? "" : "none";
  const items = T.items.filter((i) => i.list === T.list).sort((a, b) => a.position - b.position).map((it) => {
    const fin = finished.filter((f) => sameBook(it, f)).sort((a, b) => b.finished_on.localeCompare(a.finished_on))[0] || null;
    const lib = books.find((b) => sameBook(it, b)) || null;
    return { ...it, fin, lib, crossed: !!(it.done_on || fin) };
  });
  if (!items.length) {
    $("tbrBody").innerHTML = `<div class="stats-empty"><div class="se-ic">${ICON.book}</div>
      <h3>No to-read list yet</h3>
      <p>On Goodreads, open your shelf (for example <i>to-read-2027</i>) in list view and save the page (Ctrl+S, “Webpage, Single File”). Then import that .mhtml or .html file here.</p>
      <button class="btn btn-primary" style="padding:13px 24px;margin-top:6px" id="tbrEmptyImport">${ICON.plus}Import a list</button></div>`;
    $("tbrEmptyImport").onclick = () => $("tbrPick").click();
    $("tbrTotal").style.display = "none";
    return;
  }
  const shown = items.filter((i) => T.filter === "all" || (T.filter === "done" ? i.crossed : !i.crossed));
  $("tbrBody").innerHTML = (shown.length ? shown.map(tbrRow).join("") : `<div class="filter-empty">${T.filter === "done" ? "Nothing crossed off yet." : "Everything is crossed off. Nice!"}</div>`)
    + `<p class="tbr-note">Books you mark as finished in Lumen are crossed off automatically (matched by title and author). Tap the circle to cross off a book by hand.</p>`;
  // totals
  const left = items.filter((i) => !i.crossed), done = items.length - left.length;
  const pagesLeft = left.reduce((n, i) => n + (i.pages || 0), 0);
  const pagesAll = items.reduce((n, i) => n + (i.pages || 0), 0);
  const unknown = left.filter((i) => !i.pages).length;
  const p = pagesAll ? ((pagesAll - pagesLeft) / pagesAll) * 100 : 0;
  $("tbrTotal").style.display = "";
  $("tbrTotal").innerHTML = `<div class="tt-row"><div><div class="tt-big">${pagesLeft.toLocaleString()}</div><div class="tt-lab">pages left to read</div></div>
      <div class="tt-side"><b>${left.length}</b> of ${items.length} books left<br><span>${(pagesAll - pagesLeft).toLocaleString()} of ${pagesAll.toLocaleString()} pages done</span></div></div>
    <div class="tt-bar"><i style="width:${p.toFixed(1)}%"></i></div>
    ${unknown ? `<div class="tt-warn">${ICON.info}${unknown} ${unknown === 1 ? "book has" : "books have"} no page count yet — tap ${unknown === 1 ? "it" : "them"} to add one</div>` : ""}`;
}
function tbrRow(i) {
  const status = i.fin ? `<span class="tbr-tag good">${ICON.check}Finished ${fmtDate(i.fin.finished_on)}</span>`
    : i.done_on ? `<span class="tbr-tag">${ICON.check}Crossed off ${fmtDate(i.done_on)}</span>`
    : i.lib?.progress ? `<span class="tbr-tag acc">Reading · ${pct(i.lib)}%</span>`
    : i.lib ? `<span class="tbr-tag acc">In your library</span>` : "";
  return `<div class="tbr-row${i.crossed ? " done" : ""}">
    <button class="tbr-check" data-tcheck="${i.id}" aria-label="${i.crossed ? "Mark as not read" : "Cross off"} ${esc(i.title)}">${i.crossed ? ICON.check : ""}</button>
    <div class="tbr-cover" style="${coverStyle(i)}"></div>
    <button class="tbr-main" data-tmenu="${i.id}">
      <div class="tbr-t">${esc(i.title)}</div>
      <div class="tbr-s">${esc([i.author, i.series].filter(Boolean).join(" · "))}</div>
      <div class="tbr-m">${i.pages ? `<span>${i.pages.toLocaleString()} pages</span>` : '<span class="tbr-nop">No page count</span>'}${status}</div>
    </button></div>`;
}
const tbrFind = (id) => {
  const it = T.items.find((x) => x.id === id); if (!it) return null;
  const fin = S.finished.find((f) => sameBook(it, f));
  return { it, fin, lib: S.books.find((b) => sameBook(it, b)) };
};
async function tbrToggle(id) {
  const r = tbrFind(id); if (!r) return;
  if (r.fin && !r.it.done_on) return toast("Crossed off because you finished it in Lumen");
  const done_on = r.it.done_on ? null : today();
  if (done_on && !(await confirmSheet({
    title: "Cross off this book?",
    text: `Are you sure you’ve read “${r.it.title}”? It will be crossed off your list${r.it.pages ? ` and ${r.it.pages.toLocaleString()} pages come off your total` : ""}.`,
    ok: "Yes, cross it off",
  }))) return;
  closeSheets();
  if (!done_on && r.fin) toast("Still crossed off: you finished it in Lumen");
  await store.updateTbr(id, { done_on }).catch((e) => toast("Couldn’t save: " + e.message));
  if (done_on) toast(`Crossed off “${trim(r.it.title, 30)}”`);
  renderTbr();
}
function tbrMenu(id) {
  const r = tbrFind(id); if (!r) return;
  const { it, fin, lib } = r;
  $("genericTitle").textContent = it.title;
  $("genericBody").innerHTML = `
    ${fin ? `<p class="tbr-note" style="margin:0 2px 10px">You finished this in Lumen on ${fmtDate(fin.finished_on)}, so it’s crossed off.</p>`
      : `<button class="shortcut" data-ta="toggle"><span class="sc-ic">${ICON.check}</span><span><span class="sc-t">${it.done_on ? "Not read yet" : "Cross off"}</span><span class="sc-d">${it.done_on ? "Put it back on your list" : "Mark as read without using Lumen"}</span></span></button>`}
    ${goodreadsBookUrl(it) ? `<button class="shortcut" data-ta="gr"><span class="sc-ic">${ICON.ext}</span><span><span class="sc-t">View on Goodreads</span><span class="sc-d">Reviews, editions and details</span></span></button>` : ""}
    ${lib ? `<button class="shortcut" data-ta="open"><span class="sc-ic">${ICON.book}</span><span><span class="sc-t">Read in Lumen</span><span class="sc-d">${lib.progress ? pct(lib) + "% read" : "In your library"}</span></span></button>` : ""}
    <label class="field-label" style="margin-top:12px">Page count</label>
    <div style="display:flex;gap:8px"><input class="field" id="tbrPages" type="number" inputmode="numeric" min="1" placeholder="e.g. 520" value="${it.pages || ""}"><button class="btn btn-line" id="tbrPagesSave">Save</button></div>
    <div class="ans-actions"><button class="btn btn-danger btn-block" data-ta="remove">Remove from list</button></div>`;
  $("genericBody").onclick = async (e) => {
    const a = e.target.closest("[data-ta]")?.dataset.ta; if (!a) return;
    if (a === "toggle") tbrToggle(id);
    if (a === "gr") window.open(goodreadsBookUrl(it), "_blank", "noopener");
    if (a === "open") openBook(lib.id);
    if (a === "remove") {
      if (!(await confirmSheet({ title: "Remove from list?", text: `“${it.title}” is removed from this to-read list.`, ok: "Remove" }))) return;
      await store.deleteTbr(id); closeSheets(); toast("Removed"); renderTbr();
    }
  };
  $("tbrPagesSave").onclick = async () => {
    const v = $("tbrPages").value.trim(), n = parseInt(v, 10);
    if (v && !(n > 0)) return toast("Enter a number above 0");
    await store.updateTbr(id, { pages: v ? n : null });
    closeSheets(); toast("Page count saved"); renderTbr();
  };
  openSheet("generic");
}
$("tbrBody").addEventListener("click", (e) => {
  const c = e.target.closest("[data-tcheck]"); if (c) return tbrToggle(c.dataset.tcheck);
  const m = e.target.closest("[data-tmenu]"); if (m) tbrMenu(m.dataset.tmenu);
});
$("tbrLists").onclick = (e) => { const b = e.target.closest("[data-tlist]"); if (!b) return; T.list = b.dataset.tlist; localStorage.setItem("lumen.tbrList", T.list); renderTbr(); };
document.querySelectorAll("#tbrFilter button").forEach((b) => (b.onclick = () => {
  T.filter = b.dataset.tf;
  document.querySelectorAll("#tbrFilter button").forEach((x) => x.classList.toggle("on", x === b));
  renderTbr();
}));
$("tbrImportBtn").onclick = () => $("tbrPick").click();
$("tbrPick").onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = "";
  if (!file) return;
  try {
    toast("Reading list…");
    const { listName, items } = await parseShelfFile(file);
    const existing = await store.listTbr();
    const { rows, added, updated } = mergeImport(existing, listName, items);
    await store.saveTbr(rows);
    T.list = listName; localStorage.setItem("lumen.tbrList", listName);
    toast(updated ? `“${listName}”: ${added} added, ${updated} updated` : `Imported “${listName}” · ${added} books`);
    renderTbr();
  } catch (err) { toast("Import failed: " + err.message); }
};

/* ============================================================ boot */
async function boot() {
  applyAppTheme();
  applyBrightness();
  history.pushState(null, "");
  const start = async () => {
    if (await store.needsSignIn()) { $("v-connect").classList.add("active"); $("v-connect").style.zIndex = 90; return; }
    go("library");
  };
  if (sessionStorage.getItem("lumen.unlocked") && localStorage.getItem(LOCK_KEY)) start();
  else { showLock(start); }
  if ("serviceWorker" in navigator && import.meta.env.PROD) registerServiceWorker();
}
boot();
