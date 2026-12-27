import { local } from "./local.js";
import { createRemote } from "./remote.js";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** The one data API the UI talks to: Supabase when configured, else local IndexedDB. */
// VITE_LUMEN_LOCAL=1 forces local mode (handy for testing without signing in).
const forceLocal = import.meta.env.VITE_LUMEN_LOCAL === "1";
export const store = url && key && !forceLocal ? createRemote(url, key) : local;
