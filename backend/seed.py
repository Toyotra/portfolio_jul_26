"""
Move the site's content into Supabase (once), and back it up (whenever).

After the first import, edit everything in the Supabase dashboard
(Table Editor + Storage). This script is just for moving data around.

    python backend/seed.py             # first-time setup: images + import + songs
    python backend/seed.py images      # upload public/img/ to Storage → media
    python backend/seed.py import      # src/data/*.json → the tables
    python backend/seed.py songs       # upload songs/ (only ones not uploaded yet)
    python backend/seed.py covers      # find album art for songs that have none
    python backend/seed.py backup      # the tables → src/data/*.json

`import` refuses to run if the tables already have data, so it can't wipe
edits you made in the dashboard. Add --force to wipe and re-import anyway.

Needs SUPABASE_URL and SUPABASE_SECRET_KEY in the .env file at the project root.
"""

import json
import mimetypes
import os
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # the project folder
DATA_DIR = ROOT / "src" / "data"               # the site's JSON files
SONGS_DIR = ROOT / "songs"                     # your mp3s
SONGS_LIST = ROOT / "backend" / "songs.json"   # info about each mp3
IMG_DIR = ROOT / "public" / "img"              # the site's images

# Tables with many rows (wiped by `import --force`), and one-row settings tables.
LIST_TABLES = ["projects", "experiences", "awards", "stats", "skill_groups", "albums", "cat_photos", "sections"]
SINGLE_TABLES = ["home", "contact", "music_links", "ascii_face"]


# ======================================================================
# JSON files → table rows (no internet needed, so it's easy to test)
# ======================================================================
def build_rows(data: dict, fix_img=lambda path: path) -> dict:
    """Turn the old JSON files into rows for each table.
    `data` = {"projects": <projects.json>, "home": <home.json>, ...}
    `fix_img` changes an image path, e.g. "/img/orb.webp" → its Storage URL."""

    def ordered(items):  # sort_order 10, 20, 30… leaves gaps to slot rows in
        return [{"sort_order": (i + 1) * 10, **row} for i, row in enumerate(items)]

    projects = ordered({
        "slug": p["slug"], "short": p["short"], "sub": p.get("sub", ""), "tag": p.get("tag", ""),
        "name": p["name"], "date": p.get("date", ""), "description": p.get("description", ""),
        "thumbnail": fix_img(p.get("thumbnail", "")), "link": p.get("link", ""),
        "images": [fix_img(x) for x in p.get("images", [])],
        "bullet_points": p.get("bulletPoints", []),
    } for p in data["projects"])

    experiences = ordered({
        "category": category, "name": e["name"], "company": e.get("company", ""),
        "date": e.get("date", ""), "description": e.get("description", ""),
        "thumbnail": fix_img(e.get("thumbnail", "")), "link": e.get("link", ""),
        "bullet_points": e.get("bulletPoints", []),
    } for category in ("work", "volunteer", "fellowships") for e in data["experiences"].get(category, []))

    home = data["home"]
    bio = home.get("bio", {})
    music = data["music"]
    sections = data["sections"]

    return {
        "projects": projects,
        "experiences": experiences,
        "awards": ordered({"title": a["title"], "date": a.get("date", "")} for a in data["awards"]),
        "stats": ordered({"value": s["value"], "label": s["label"]} for s in data["stats"]),
        "skill_groups": ordered({"category": k, "items": v} for k, v in data["skills"].items()),
        "albums": ordered({
            "title": a["title"], "artist": a["artist"], "year": a.get("year"), "cover": fix_img(a.get("cover", "")),
        } for a in music.get("albums", [])),
        "cat_photos": ordered({"image": fix_img(c)} for c in data["cats"]),
        "sections": ordered({
            "id": sid, "nav": s.get("nav"), "title": s.get("title"), "kicker": s.get("kicker"),
            "big_line": s.get("bigLine"), "footer": s.get("footer"),
        } for sid, s in sections.items() if not sid.startswith("_")),
        "home": [{
            "id": True, "eyebrow": home.get("eyebrow", ""), "name": home.get("name", []),
            "tagline": home.get("tagline", ""), "catchphrase": home.get("catchphrase", ""),
            "bio_title": bio.get("title", ""), "bio_subtitle": bio.get("subtitle", ""),
            "bio_paragraphs": bio.get("paragraphs", []),
            "console_greeting": home.get("consoleGreeting", []), "quick_commands": home.get("quickCommands", []),
        }],
        "contact": [{"id": True, **{k: data["contact"].get(k, "") for k in ("email", "linkedin", "github", "devpost", "resume")}}],
        "music_links": [{
            "id": True,
            "guitar_covers_title": music.get("guitarCovers", {}).get("title", "Guitar Covers"),
            "guitar_covers_status": music.get("guitarCovers", {}).get("status", "Coming soon"),
            "youtube_url": music.get("youtube", {}).get("url", ""),
            "youtube_handle": music.get("youtube", {}).get("handle", ""),
            "youtube_note": music.get("youtube", {}).get("note", ""),
        }],
        "ascii_face": [{"id": True, "rows": data["face"]["rows"]}],
    }


def read_local_data() -> dict:
    return {f.stem: json.loads(f.read_text(encoding="utf-8")) for f in DATA_DIR.glob("*.json")}


# ======================================================================
# Talking to Supabase
# ======================================================================
def connect():
    from dotenv import load_dotenv
    from supabase import create_client

    load_dotenv(ROOT / ".env")
    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    secret = os.environ.get("SUPABASE_SECRET_KEY", "")
    if not url or not secret:
        sys.exit("Missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env (see .env.example)")
    # The secret key gets past Row Level Security, so this script can write.
    # It must NEVER end up in frontend code or on GitHub.
    return url, create_client(url, secret)


def upload(db, bucket: str, path: str, file: Path) -> None:
    content_type = mimetypes.guess_type(file.name)[0] or "application/octet-stream"
    db.storage.from_(bucket).upload(
        path, file.read_bytes(),
        {"content-type": content_type, "upsert": "true", "cache-control": "31536000"},
    )


def bucket_files(db, bucket: str, folder: str = "") -> set:
    """Names of the files already in a bucket folder."""
    names, offset = set(), 0
    while True:
        page = db.storage.from_(bucket).list(folder, {"limit": 1000, "offset": offset})
        names |= {f["name"] for f in page}
        if len(page) < 1000:
            return names
        offset += 1000


# ---------------------------------------------------------------- images
def push_images(url, db) -> None:
    files = sorted(p for p in IMG_DIR.rglob("*") if p.is_file())
    print(f"images: uploading {len(files)} files to Storage → media")
    for f in files:
        rel = f.relative_to(ROOT / "public").as_posix()  # "img/orb.webp"
        upload(db, "media", rel, f)
        print(f"  ✓ {rel}")


# ---------------------------------------------------------------- import
def push_import(url, db, force: bool) -> None:
    has_data = db.table("projects").select("id").limit(1).execute().data
    if has_data and not force:
        print("import: skipped, the tables already have data (your dashboard edits are safe).\n"
              "        To wipe them and re-import src/data/*.json, run: python backend/seed.py import --force")
        return

    # Images that are in Storage get their Storage URL; others keep their /img/ path.
    in_storage = bucket_files(db, "media", "img")

    def fix_img(path: str) -> str:
        if path.startswith("/img/") and path.removeprefix("/img/") in in_storage:
            return f"{url}/storage/v1/object/public/media{path}"
        return path

    rows = build_rows(read_local_data(), fix_img)
    for table in LIST_TABLES:
        if table == "sections":
            db.table(table).delete().neq("id", "").execute()
        else:
            db.table(table).delete().gte("id", 0).execute()
        db.table(table).insert(rows[table]).execute()
        print(f"  ✓ {table}: {len(rows[table])} rows")
    for table in SINGLE_TABLES:
        db.table(table).upsert(rows[table]).execute()
        print(f"  ✓ {table}")
    print("import: done")


# ----------------------------------------------------------------- songs
def push_songs(url, db) -> None:
    songs = json.loads(SONGS_LIST.read_text(encoding="utf-8"))["songs"]
    have_files = bucket_files(db, "songs")
    have_rows = {r["slug"] for r in db.table("songs").select("slug").execute().data}
    added = 0
    for i, s in enumerate(songs):
        src = SONGS_DIR / s["file"]
        path = f"{s['slug']}{src.suffix.lower()}"  # "periphery-scarlet.mp3"
        if path in have_files and s["slug"] in have_rows:
            continue  # already there: leave it (and any dashboard edits) alone
        if not src.exists():
            print(f"  ✗ missing file, skipped: {src.name}")
            continue
        if path not in have_files:
            upload(db, "songs", path, src)
        if s["slug"] not in have_rows:
            db.table("songs").insert({
                "slug": s["slug"], "title": s["title"], "artist": s["artist"], "file_path": path,
                "sort_order": (i + 1) * 10, "published": s.get("published", True),
            }).execute()
        added += 1
        print(f"  ✓ {s['artist']} - {s['title']}")
    print(f"songs: added {added}, {len(songs) - added} already there or skipped")


# ---------------------------------------------------------------- covers
def _alnum(text: str) -> str:
    return "".join(c for c in text.lower() if c.isalnum())


def find_cover(artist: str, title: str):
    """Look the song up in Apple's public iTunes catalog, then Deezer's (free, no account).
    Only the artist + title are sent. Returns (album name, 600px art URL) or None."""
    for term in (f"{artist} {title}", title):  # second try: title only, then filter by artist
        query = urllib.parse.urlencode({"term": term, "entity": "song", "limit": 50})
        req = urllib.request.Request(f"https://itunes.apple.com/search?{query}", headers={"User-Agent": "portfolio-cover-fetch/1.0"})
        with urllib.request.urlopen(req, timeout=20) as r:
            results = json.load(r)["results"]
        for hit in results:
            if _alnum(artist) in _alnum(hit.get("artistName", "")) and _alnum(title) in _alnum(hit.get("trackName", "")) and hit.get("artworkUrl100"):
                return hit.get("collectionName", ""), hit["artworkUrl100"].replace("100x100bb", "600x600bb")
    # backup: Deezer's public catalog (also free, no account), which has some songs Apple doesn't
    query = urllib.parse.urlencode({"q": f"{artist} {title}"})
    req = urllib.request.Request(f"https://api.deezer.com/search?{query}", headers={"User-Agent": "portfolio-cover-fetch/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        results = json.load(r).get("data", [])
    for hit in results:
        if _alnum(artist) in _alnum(hit["artist"]["name"]) and _alnum(title) in _alnum(hit["title"]) and hit["album"].get("cover_xl"):
            return hit["album"]["title"], hit["album"]["cover_xl"]
    return None


def push_covers(url, db, force: bool) -> None:
    songs = db.table("songs").select("id, slug, title, artist, cover").order("sort_order").execute().data
    todo = [s for s in songs if force or not s["cover"]]
    print(f"covers: looking up {len(todo)} of {len(songs)} songs")
    for s in todo:
        found = find_cover(s["artist"], s["title"])
        if not found:
            print(f"  ✗ no match: {s['artist']} - {s['title']} (upload one to Storage → media and paste its URL in the cover cell)")
            continue
        album, art = found
        with urllib.request.urlopen(art, timeout=30) as r:
            data = r.read()
        path = f"covers/{s['slug']}.jpg"
        db.storage.from_("media").upload(path, data, {"content-type": "image/jpeg", "upsert": "true", "cache-control": "31536000"})
        db.table("songs").update({"cover": f"{url}/storage/v1/object/public/media/{path}", "album": album}).eq("id", s["id"]).execute()
        print(f"  ✓ {s['artist']} - {s['title']}  →  {album}")
    print("covers: done")


# ---------------------------------------------------------------- backup
def pull_backup(url, db) -> None:
    """Save what's live in the database into src/data/*.json. The site uses
    these files as its fallback when Supabase can't be reached, so running
    this now and then keeps the fallback current. They're in git too, so
    every backup is a snapshot you can go back to."""
    site = db.rpc("get_site").execute().data
    site.pop("songs", None)  # songs only live in Supabase
    for key, value in site.items():
        out = DATA_DIR / f"{key}.json"
        out.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"  ✓ {out.relative_to(ROOT)}")
    print("backup: done")


# ------------------------------------------------------------------ main
if __name__ == "__main__":
    args = sys.argv[1:]
    force = "--force" in args
    wanted = [a for a in args if a != "--force"] or ["images", "import", "songs", "covers"]
    jobs = ["images", "import", "songs", "covers", "backup"]
    for name in wanted:
        if name not in jobs:
            sys.exit(f"unknown job '{name}'. pick from: {', '.join(jobs)}")

    url, db = connect()
    for name in jobs:  # fixed order: images before import, so URLs point at Storage
        if name not in wanted:
            continue
        if name == "images":
            push_images(url, db)
        elif name == "import":
            push_import(url, db, force)
        elif name == "songs":
            push_songs(url, db)
        elif name == "covers":
            push_covers(url, db, force)
        elif name == "backup":
            pull_backup(url, db)
