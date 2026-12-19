# Backend (Supabase)

All of the site's content lives in Supabase: projects, experiences, awards, skills, stats, home text, contact links, albums, cat photos, songs and images. **You edit it in the Supabase dashboard in your browser**, like a spreadsheet, and the site shows the change the next time someone loads the page. No code, no rebuild, no redeploy.

## How it works

```
 YOU (browser)                     SUPABASE (the backend)                    VISITOR'S BROWSER
 ─────────────                     ──────────────────────                    ─────────────────
 Dashboard → Table Editor ───────▶ ┌─ Postgres database ───────────┐
   (edit rows like a sheet)        │ projects, experiences, awards │
                                   │ skill_groups, stats, home,    │  get_site()  ┌──────────────┐
 Dashboard → Storage ────────────▶ │ contact, sections, songs, …   │ ───────────▶ │ content.js   │
   (upload mp3s / images)          ├─ Storage ─────────────────────┤   one call   │ (the shell,  │
                                   │ songs bucket · media bucket   │ ───────────▶ │  on Vercel)  │
                                   └───────────────────────────────┘  file URLs   └──────────────┘
```

- **Database (Postgres):** one table per kind of thing. `projects` has one row per project, `experiences` one row per job, and so on. Columns are the fields (`name`, `date`, `thumbnail`…).
- **Storage:** file hosting. The `songs` bucket has the mp3s, the `media` bucket the images. Each file gets a public URL, and the tables store those URLs.
- **`get_site()`:** a small function in the database (in `schema.sql`) that gathers every table into one JSON answer. The website makes this single request when it loads.
- **Security:** the website uses the **publishable key**, which anyone can see. That's fine, because **Row Level Security** rules on every table say "anyone can read, nobody can write." You can edit because you're logged into the dashboard as the owner. (This was tested: writing with the public key gets rejected.)
- **Fallback:** if Supabase is down or slow (over 5 s), the site uses `src/data/*.json` instead, so it never shows a blank page.

## One-time setup (about 10 minutes)

1. Make a project at **supabase.com** (free tier is fine).
2. **SQL Editor** → New query → paste all of `backend/schema.sql` → **Run**. This creates the tables.
3. **Project Settings → API Keys**: copy `.env.example` to `.env` at the project root and fill in the URL and both keys.
4. Move your current content in (Python, run once):
   ```
   source .venv/bin/activate          # the .venv already exists in this folder
   pip install -r backend/requirements.txt
   python backend/seed.py             # uploads images + songs, fills every table
   ```
5. `npm run dev`. If the browser console shows no `[content] Supabase unavailable` warning, it's reading from Supabase.
6. On Vercel/Netlify, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the site's environment variables (**never** the secret key) and redeploy once. After that, content changes never need a redeploy.

## Editing (Dashboard → Table Editor)

| to… | do this |
| --- | --- |
| edit any text | click the cell, type, save |
| add a project / job / award | **Insert → Insert row**, fill it in |
| reorder | change `sort_order`. Rows start at 10, 20, 30…, so `15` slots between the first two |
| hide without deleting | untick `published` (projects, experiences, awards, songs) |
| a list cell (`bullet_points`, `images`, `items`, `name`…) | it's a list, written like `["first point", "second point"]` |
| red / grey highlight in home + sections text | `*word*` = red, `_word_` = grey |
| hide a contact link | empty its cell in `contact` |
| add an image | **Storage → media** → upload → click the file → **Copy URL** → paste into the cell (e.g. a project's `thumbnail`) |
| add / remove songs | drop mp3s into `songs/` (or delete them) → `python backend/seed.py sync`, or leave `python backend/seed.py watch` running and it happens by itself. See **Songs** below |

Every table and most columns have a short description in the editor (hover the column header).
**Don't change** the `id`s in `sections` (home, work, builds, honors, stack, contact); the site needs exactly those. `experiences.category` must be `work`, `volunteer` or `fellowships`.

## The Python script (`backend/seed.py`)

You only need it for moving data around, never for normal edits:

| command | what it does |
| --- | --- |
| `python backend/seed.py` | first-time setup: images + import + songs |
| `python backend/seed.py backup` | saves what's live into `src/data/*.json`. Do this now and then, so the fallback is current and git has a snapshot |
| `python backend/seed.py covers` | finds album art (Apple's catalog, then Deezer's) for songs with an empty `cover`, uploads it to Storage → media, and fills in `cover` + `album`. `--force` redoes all of them |
| `python backend/seed.py sync` | makes the site's songs match the `songs/` folder (see **Songs** below). `--dry-run` shows what would change |
| `python backend/seed.py watch` | keeps running and syncs every time the folder changes. Ctrl+C stops it |
| `python backend/seed.py import --force` | **wipes the tables** and reloads them from `src/data/*.json`. Without `--force` it refuses if there's data, so it can't eat your edits |

The **secret key** in `.env` can do anything to your database. Keep it out of git (`.env` is already gitignored) and out of the frontend. If it ever leaks, rotate it in Project Settings → API Keys.

## Songs

The `songs/` folder decides which songs are on the site.

- **Add:** drop an mp3 in. Sync reads the artist and title from the file name (`Artist - Title (Official Video) [id].mp3` → *Artist*, *Title*). If there's no artist in the name, it asks YouTube which channel posted the video (from the `[id]`), then Apple's catalog as a last resort, flagged "check it". It uploads the file, adds it to the end of the playlist, and fetches the album art.
- **Remove:** delete the mp3. Its song is **hidden** (`published` unticked), not deleted, so a mistake is easy to undo: put the file back and it reappears. To delete one for good, delete its row in Table Editor → songs and its file in Storage → songs.
- **Safety:** if the folder is empty or a sync would hide more than half the songs, it stops and asks you to rerun with `--yes`.
- **Edits stick:** songs already on the site aren't touched, so renaming or reordering in the dashboard is safe.
- **Wrong name?** Fix it in the dashboard after syncing, or before syncing add the file to `backend/songs.json` with the right `artist` / `title`.
- **watch** waits until files stop changing (and ignores `.part` / `.crdownload` downloads in progress), so it never uploads half a song.

## Free-tier limits
1 GB storage (songs are ~73 MB) and **5 GB/month of downloads**. A song is ~7–8 MB, so that's roughly 650 full plays a month before you hit the limit, with images on top. Fine for a portfolio, but don't autoplay songs.
