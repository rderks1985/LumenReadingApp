# Lumen — private AI EPUB reader

A single-user EPUB reader for an Android phone, installed as a PWA, with a
spoiler-safe AI reading companion. Built from the *Lumen — Developer Handoff*
doc; the UI follows the clickable prototype.

## What's in v1 (MVP + stats release)

- **Passcode lock** (4 digits, hashed, on this device; re-locks after 5 min in the background)
- **Library**: import EPUBs (uploading / processing / duplicate / failed states), search, filters, sort, continue-reading card, remove
- **Reader** (epub.js, paginated): swipe or tap the edges to turn pages, light / sepia / dark, typeface and size, chapters, bookmarks, progress and time left
- **Ask**: tap a name or word, or long-press to select text → *Who's this? / Where did I meet them? / Explain / Ask*, plus *What just happened?* and *Recap*. Answers are short, cited, and use only the book **up to the end of the page you're on**
- **Citations**: jump to the quoted passage (highlighted, with a "not your place" banner), then *Back to my place*. Visiting never moves your place or counts toward stats
- **English → Dutch dictionary** on word tap (separate from the LLM), save words
- **Stats**: month/year, books finished, estimated pages (labelled as estimates), goals with pace, finished list, quarter-star ratings, rereads, books not in the library

Not in v1: scene illustrations, iOS, sharing, offline AI.

## Two modes

| | **Local** (default) | **Supabase** |
|---|---|---|
| When | `VITE_SUPABASE_URL` empty | `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` set |
| Books, progress, stats | this browser's IndexedDB | Postgres + private Storage bucket, RLS |
| AI questions | dev server's `/api/ask` (key in `.env`) | Edge Function `ask` (key as function secret) |

Both use the same answer code: `supabase/functions/_shared/answer.js`.
The Gemini key is **never** in the browser bundle.

## Run it on your PC

```powershell
npm install
copy .env.example .env      # then fill in GEMINI_API_KEY (or LUMEN_MOCK_AI=1 to try the UI)
npm run dev
```

Open http://localhost:5173. To try it right away, import `samples/the-salt-road.epub`
(a tiny original test book; rebuild it with `node scripts/make-sample-epub.mjs`).

On your phone (same Wi-Fi), open the `Network:` URL that `npm run dev` prints.
Installing as an app needs HTTPS, so for the real install deploy it (below).

## Supabase setup (the spec's backend)

1. Create a Supabase project. In **Authentication → Users**, add one user (your email + password). Turn off public sign-ups.
2. Apply the schema (tables, RLS, the private `epubs` bucket):
   ```powershell
   npx supabase login
   npx supabase link --project-ref <your-ref>
   npx supabase db push
   ```
3. Store the Gemini key as a function secret and deploy the function:
   ```powershell
   npx supabase secrets set GEMINI_API_KEY=<your key>
   npx supabase functions deploy ask
   ```
4. Put the project URL and **anon** key in `.env` as `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.
   The app then asks you to sign in once on each device.

Get a key at https://aistudio.google.com/apikey. `GEMINI_MODEL` defaults to `gemini-flash-latest`; set it to pin a specific model.

## Install on Android

`npm run build` produces `dist/` — a static site. Host it on any HTTPS static host
(Netlify, Cloudflare Pages, Vercel, GitHub Pages), open it in Chrome on the phone,
and choose **Add to Home screen / Install app**.

## How answering works (prefix now, RAG later)

On import the app extracts each chapter's plain text once (`book_text`). A question
sends `(question, book_id, cutoff)`; the function takes the text up to the cutoff
(the end of your current page), asks Gemini for JSON with exact quotes, and drops
any quote it can't find in that text. Later, RAG is a drop-in: swap `cutToPrefix`
for "top chunks up to the cutoff" — nothing in the app changes.

## Layout

```
index.html, src/main.js, src/styles.css   UI (screens, sheets, flows)
src/epub/importer.js                      one-time EPUB processing
src/epub/reader.js                        epub.js rendering, taps, cutoff, citations
src/epub/text.js                          shared text model (offsets, quote finding)
src/store/                                local (IndexedDB) and Supabase data layers
src/dict.js                               EN→NL dictionary (MyMemory API, cached)
supabase/migrations/                      schema + RLS + storage bucket
supabase/functions/ask/                   Edge Function (holds the key)
supabase/functions/_shared/answer.js      prompt, Gemini call, citation checks
public/                                   PWA manifest, service worker, icons
```

## Known limits / to verify on a real phone

- Test text selection, long-press and swipe on the actual Android device early (the
  spec flags this as the riskiest part). If web selection proves unreliable, wrap in Capacitor.
- The dictionary sends the single tapped word to the free MyMemory API.
- Page counts are estimates (1,800 characters ≈ one page), never print pages.
