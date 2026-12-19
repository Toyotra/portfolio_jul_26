"""
Keep the site's songs in step with the songs/ folder.

    python backend/seed.py sync            # add new mp3s, hide removed ones
    python backend/seed.py sync --dry-run  # just show what would change
    python backend/seed.py watch           # keep running, sync whenever the folder changes

The folder decides which songs are on the site:
  * a new file is uploaded, added to the end of the playlist, and gets its cover
  * a removed file's song is HIDDEN (published = false), not deleted. Put the
    file back and it comes back. To delete one for good, delete its row in the
    dashboard (and its file in Storage → songs).
  * songs already on the site are left alone, so dashboard edits stick.

Artist and title come from the file name ("Artist - Title (Official Video) [id].mp3").
If the guess is wrong, fix it in the dashboard, or add the file to
backend/songs.json before syncing to set the name yourself.
"""

import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

AUDIO = {".mp3", ".m4a", ".aac", ".ogg", ".opus", ".wav", ".flac"}
PARTIAL = {".part", ".crdownload", ".tmp", ".ytdl", ".download"}  # files still being downloaded

# bits YouTube titles carry that aren't part of the song name
JUNK = re.compile(
    r"\s*[\(\[][^\)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|stream|hd|hq|4k|"
    r"remaster(ed)?|explicit|clean|mv|m/v|live session|full song)\b[^\)\]]*[\)\]]",
    re.IGNORECASE,
)
YT_ID = re.compile(r"\s*\[[A-Za-z0-9_-]{11}\]\s*$")


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "song"


def parse_name(stem: str) -> tuple[str, str]:
    """'Polaris - Lucid (Official Audio Stream) [guZFqKF7F7Q]' → ('Polaris', 'Lucid').
    Returns artist '' when the name has no 'Artist - ' part."""
    name = YT_ID.sub("", stem)
    name = JUNK.sub("", name).strip()
    for sep in (" - ", " – ", " — ", " -- "):
        if sep in name:
            artist, title = name.split(sep, 1)
            return artist.strip(), title.strip()
    return "", name


def artist_from_youtube(stem: str) -> str:
    """File names from YouTube downloaders end in [video id]. YouTube's public oEmbed
    endpoint (no key) gives that video's channel + title. Only the id is sent."""
    m = re.search(r"\[([A-Za-z0-9_-]{11})\]\s*$", stem)
    if not m:
        return ""
    q = urllib.parse.urlencode({"url": f"https://www.youtube.com/watch?v={m.group(1)}", "format": "json"})
    req = urllib.request.Request(f"https://www.youtube.com/oembed?{q}", headers={"User-Agent": "portfolio-cover-fetch/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            info = json.load(r)
    except (OSError, ValueError):
        return ""
    channel = info.get("author_name", "")
    if channel.endswith(" - Topic"):  # YouTube Music's auto-made artist channel: exact
        return channel[: -len(" - Topic")]
    return parse_name(info.get("title", ""))[0]  # the video's own "Artist - Title", if it has one


def guess_artist(title: str) -> str:
    """No artist in the file name: ask Apple's public catalog who has a song with exactly this title."""
    q = urllib.parse.urlencode({"term": title, "entity": "song", "limit": 10})
    req = urllib.request.Request(f"https://itunes.apple.com/search?{q}", headers={"User-Agent": "portfolio-cover-fetch/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            for hit in json.load(r)["results"]:
                if slugify(hit.get("trackName", "")) == slugify(title):
                    return hit["artistName"]
    except OSError:
        pass
    return ""


def local_songs(songs_dir: Path, overrides_file: Path) -> list[dict]:
    """Every audio file in the folder, with its artist / title / slug."""
    overrides = {}
    if overrides_file.exists():
        overrides = {s["file"]: s for s in json.loads(overrides_file.read_text(encoding="utf-8")).get("songs", [])}
    found, used = [], set()
    for f in sorted(p for p in songs_dir.iterdir() if p.is_file() and p.suffix.lower() in AUDIO):
        o = overrides.get(f.name, {})
        artist, title = parse_name(f.stem)
        artist, title = o.get("artist", artist), o.get("title", title)
        guessed = False
        if not artist:
            artist = artist_from_youtube(f.stem)
        if not artist:  # last resort: the catalog, flagged so you check it
            artist, guessed = guess_artist(title), True
        slug = o.get("slug") or slugify(f"{artist}-{title}" if artist else title)
        base, n = slug, 2
        while slug in used:  # two files that parse to the same name
            slug, n = f"{base}-{n}", n + 1
        used.add(slug)
        found.append({"file": f, "slug": slug, "title": title, "artist": artist or "Unknown artist",
                      "published": o.get("published", True), "guessed": guessed and bool(artist)})
    return found


def sync(url, db, upload, bucket_files, push_covers, songs_dir: Path, overrides_file: Path,
         dry_run=False, yes=False, quiet_if_nothing=False) -> bool:
    """Make Supabase match the folder. Returns True if anything changed."""
    if not songs_dir.is_dir():
        print(f"sync: {songs_dir} doesn't exist, nothing to do")
        return False
    local = local_songs(songs_dir, overrides_file)
    rows = {r["slug"]: r for r in db.table("songs").select("id, slug, published, sort_order").execute().data}
    in_storage = bucket_files(db, "songs")
    want = {s["slug"]: s for s in local}

    add = [s for s in local if s["slug"] not in rows]
    reupload = [s for s in local if s["slug"] in rows and f"{s['slug']}{s['file'].suffix.lower()}" not in in_storage]
    show = [s for s in local if s["slug"] in rows and s["published"] and not rows[s["slug"]]["published"]]
    hide = [r for slug, r in rows.items() if r["published"] and (slug not in want or not want[slug]["published"])]

    if not (add or reupload or show or hide):
        if not quiet_if_nothing:
            print(f"sync: up to date ({len(local)} songs in the folder)")
        return False

    # safety: an empty folder, or losing most of the playlist at once, is more likely a mistake
    published = sum(1 for r in rows.values() if r["published"])
    if hide and (not local or len(hide) > published / 2) and not yes and not dry_run:
        print(f"sync: STOPPED. This would hide {len(hide)} of {published} songs"
              f"{' (the folder is empty)' if not local else ''}.\n"
              f"      If that's really what you want, run: python backend/seed.py sync --yes")
        return False

    label = "would " if dry_run else ""
    for s in add:
        extra = f"  (artist guessed: check it)" if s["guessed"] else ""
        print(f"  + {label}add      {s['artist']} - {s['title']}{extra}")
    for s in reupload:
        print(f"  ↑ {label}re-upload {s['artist']} - {s['title']} (file missing in Storage)")
    for s in show:
        print(f"  ↺ {label}show     {s['artist']} - {s['title']} (file is back)")
    for r in hide:
        print(f"  − {label}hide     {r['slug']} (file removed from the folder)")
    if dry_run:
        return False

    next_order = max((r["sort_order"] for r in rows.values()), default=0) + 10
    for s in add + reupload:
        path = f"{s['slug']}{s['file'].suffix.lower()}"
        upload(db, "songs", path, s["file"])
        if s in add:
            db.table("songs").insert({
                "slug": s["slug"], "title": s["title"], "artist": s["artist"], "file_path": path,
                "sort_order": next_order, "published": s["published"],
            }).execute()
            next_order += 10
    for s in show:
        db.table("songs").update({"published": True}).eq("slug", s["slug"]).execute()
    for r in hide:
        db.table("songs").update({"published": False}).eq("id", r["id"]).execute()
    if add:
        push_covers(url, db, False)  # only fills songs that have no cover yet
    print(f"sync: done: {len(add)} added, {len(show)} shown again, {len(hide)} hidden")
    return True


def snapshot(songs_dir: Path):
    """What the folder looks like right now (names, sizes, times), or None while a download is in progress."""
    if not songs_dir.is_dir():
        return ()
    files = [p for p in songs_dir.iterdir() if p.is_file()]
    if any(p.suffix.lower() in PARTIAL for p in files):
        return None
    return tuple(sorted((p.name, p.stat().st_size, p.stat().st_mtime_ns) for p in files if p.suffix.lower() in AUDIO))


def watch(run_sync, songs_dir: Path, interval=2.0, settle=3.0) -> None:
    """Sync now, then again whenever the folder changes and has stopped changing for `settle` seconds."""
    print(f"watch: watching {songs_dir} (Ctrl+C to stop)")
    run_sync(quiet_if_nothing=False)
    last_synced = snapshot(songs_dir)
    seen, seen_at = last_synced, time.monotonic()
    try:
        while True:
            time.sleep(interval)
            now = snapshot(songs_dir)
            if now != seen:  # still changing (or a download in progress): wait for it to settle
                seen, seen_at = now, time.monotonic()
                continue
            if now is not None and now != last_synced and time.monotonic() - seen_at >= settle:
                print(f"\nwatch: folder changed ({time.strftime('%H:%M:%S')})")
                try:
                    run_sync(quiet_if_nothing=False)
                except Exception as e:  # network hiccup etc.: report it and keep watching
                    print(f"watch: sync failed ({type(e).__name__}: {e}); will retry on the next change")
                last_synced = now
    except KeyboardInterrupt:
        print("\nwatch: stopped")
        sys.exit(0)
