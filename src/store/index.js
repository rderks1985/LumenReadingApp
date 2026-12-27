import { local } from "./local.js";
import { createRemote } from "./remote.js";

// Filled in at build time by vite.config.js from SUPABASE_URL / SUPABASE_ANON_KEY.
const url = __SUPABASE_URL__;
const key = __SUPABASE_ANON_KEY__;

/** The one data API the UI talks to: Supabase when configured, else local IndexedDB. */
// VITE_LUMEN_LOCAL=1 forces local mode (handy for testing without signing in).
const forceLocal = import.meta.env.VITE_LUMEN_LOCAL === "1";
export const store = url && key && !forceLocal ? createRemote(url, key) : local;
