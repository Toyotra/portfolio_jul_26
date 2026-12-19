// Loads the site's content from Supabase when the page opens.
// You shouldn't need to edit this: content is edited in the Supabase dashboard.
//
// If Supabase isn't set up (no VITE_SUPABASE_* in .env), is down, or takes
// longer than 5 seconds, the site falls back to the local src/data/*.json
// files, so the page always loads.

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

// The local JSON files, loaded only if we need the fallback.
const LOCAL = import.meta.glob('./data/*.json', { import: 'default' });
const loadLocal = async (key) => LOCAL[`./data/${key}.json`]?.();

const KEYS = ['face', 'projects', 'experiences', 'awards', 'cats', 'music', 'home', 'sections', 'contact', 'skills', 'stats'];

// One request: get_site() (defined in backend/schema.sql) gathers every table
// into the same shape the old JSON files had, so main.js didn't need to change.
async function fromSupabase() {
  if (!SUPABASE_URL || !SUPABASE_KEY) return { content: {}, songs: [] };
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_site`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`supabase answered ${r.status}`);
  const { songs = [], ...content } = await r.json();
  // drop anything empty (e.g. a settings table with no row yet) so it falls back to local
  for (const k of Object.keys(content)) if (content[k] == null) delete content[k];
  return {
    content,
    songs: songs.map((s) => ({ ...s, url: `${SUPABASE_URL}/storage/v1/object/public/songs/${encodeURIComponent(s.file_path)}` })),
  };
}

let remote = { content: {}, songs: [] };
try {
  remote = await fromSupabase();
} catch (err) {
  console.warn('[content] Supabase unavailable, using local data:', err.message);
}

// Anything Supabase didn't give us comes from the local files.
const content = {};
await Promise.all(KEYS.map(async (k) => (content[k] = remote.content[k] ?? (await loadLocal(k)))));

export const { face, projects, experiences, awards, cats, music, home, sections, contact, skills, stats } = content;
// [{ slug, title, artist, file_path, url }] in play order. Empty without Supabase.
export const songs = remote.songs;
