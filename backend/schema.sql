-- =====================================================================
-- Portfolio database. Run once in Supabase: Dashboard → SQL Editor →
-- New query → paste this whole file → Run.
--
-- Re-running it is safe for your data: tables are only created if they
-- don't exist yet; the security rules and get_site() are just refreshed.
--
-- After this, edit everything in Dashboard → Table Editor.
-- =====================================================================


-- ---------------------------------------------------------------------
-- LISTS: one row per item. sort_order = position on the site (low first).
-- Rows are seeded 10, 20, 30… so you can slot a new one in at 15.
-- published = untick to hide a row without deleting it.
-- Columns ending in [] are lists: in the editor, type ["one", "two"].
-- ---------------------------------------------------------------------

create table if not exists public.projects (
  id            bigint generated always as identity primary key,
  sort_order    int     not null default 0,
  published     boolean not null default true,
  slug          text    not null unique,
  short         text    not null,
  sub           text    not null default '',
  tag           text    not null default '',
  name          text    not null,
  date          text    not null default '',
  description   text    not null default '',
  thumbnail     text    not null default '',
  link          text    not null default '',
  images        text[]  not null default '{}',
  bullet_points text[]  not null default '{}'
);
comment on table  public.projects is 'Builds face. One row per project.';
comment on column public.projects.slug is 'Short id used in links (/#builds, "open agri-bot"). Letters, numbers, dashes.';
comment on column public.projects.short is 'Name on the card, e.g. "Pomme".';
comment on column public.projects.sub is 'One line under the card name.';
comment on column public.projects.tag is 'Award / event line on the card.';
comment on column public.projects.name is 'Full title in the pop-up.';
comment on column public.projects.thumbnail is 'Image URL (from Storage → media, or /img/name.webp).';
comment on column public.projects.images is 'Gallery image URLs, as a list.';

create table if not exists public.experiences (
  id            bigint generated always as identity primary key,
  sort_order    int     not null default 0,
  published     boolean not null default true,
  category      text    not null check (category in ('work', 'volunteer', 'fellowships')),
  name          text    not null,
  company       text    not null default '',
  date          text    not null default '',
  description   text    not null default '',
  thumbnail     text    not null default '',
  link          text    not null default '',
  bullet_points text[]  not null default '{}'
);
comment on table  public.experiences is 'Experience face. category must be work, volunteer or fellowships.';
comment on column public.experiences.name is 'Role / title.';
comment on column public.experiences.thumbnail is 'Logo image URL.';

create table if not exists public.awards (
  id         bigint generated always as identity primary key,
  sort_order int     not null default 0,
  published  boolean not null default true,
  title      text    not null,
  date       text    not null default ''
);
comment on table public.awards is 'Honors face list.';

create table if not exists public.stats (
  id         bigint generated always as identity primary key,
  sort_order int  not null default 0,
  value      text not null,
  label      text not null
);
comment on table public.stats is 'Number tiles on the honors face, e.g. value "$56K+", label "in scholarships".';

create table if not exists public.skill_groups (
  id         bigint generated always as identity primary key,
  sort_order int    not null default 0,
  category   text   not null unique,
  items      text[] not null default '{}'
);
comment on table public.skill_groups is 'Skills face. One row per column, e.g. category "software", items ["Python", "C++"].';

create table if not exists public.albums (
  id         bigint generated always as identity primary key,
  sort_order int  not null default 0,
  title      text not null,
  artist     text not null,
  year       int,
  cover      text not null default ''
);
comment on table public.albums is 'Favorite albums in the music vault. cover = image URL.';

create table if not exists public.cat_photos (
  id         bigint generated always as identity primary key,
  sort_order int  not null default 0,
  image      text not null
);
comment on table public.cat_photos is 'Photos the "cat" console command picks from.';

create table if not exists public.songs (
  id         bigint generated always as identity primary key,
  sort_order int     not null default 0,
  published  boolean not null default true,
  slug       text    not null unique,
  title      text    not null,
  artist     text    not null,
  file_path  text    not null
);
-- added later: album art + album name (filled in by `python backend/seed.py covers`)
alter table public.songs add column if not exists album text not null default '';
alter table public.songs add column if not exists cover text not null default '';
comment on table  public.songs is 'Songs. Upload the mp3 to Storage → songs, then add a row here.';
comment on column public.songs.cover is 'Album art URL. Leave empty and run seed.py covers to find it, or upload your own to Storage → media and paste the URL.';
comment on column public.songs.file_path is 'The file name inside the songs bucket, e.g. periphery-scarlet.mp3';

-- One row per screen. Don't add or rename ids: the site has exactly these six.
create table if not exists public.sections (
  id         text primary key check (id in ('home', 'work', 'builds', 'honors', 'stack', 'contact')),
  sort_order int  not null default 0,
  nav        text,
  title      text,
  kicker     text,
  big_line   text,
  footer     text
);
comment on table  public.sections is 'Menu label + heading per screen. *word* = red highlight. Leave a cell empty (NULL) to skip it.';
comment on column public.sections.big_line is 'Contact screen only: the big line.';
comment on column public.sections.footer is 'Contact screen only: footer text.';


-- ---------------------------------------------------------------------
-- SETTINGS: tables with exactly one row (id is always true).
-- ---------------------------------------------------------------------

create table if not exists public.home (
  id               boolean primary key default true check (id),
  eyebrow          text   not null default '',
  name             text[] not null default '{}',
  tagline          text   not null default '',
  catchphrase      text   not null default '',
  bio_title        text   not null default '',
  bio_subtitle     text   not null default '',
  bio_paragraphs   text[] not null default '{}',
  console_greeting text[] not null default '{}',
  quick_commands   text[] not null default '{}'
);
comment on table  public.home is 'Intro text, bio and console. *word* = red highlight, _word_ = grey.';
comment on column public.home.name is 'Big name, one word per line: ["JAD", "MENKARA"].';
comment on column public.home.quick_commands is 'Console buttons, e.g. ["help", "builds"].';

create table if not exists public.contact (
  id       boolean primary key default true check (id),
  email    text not null default '',
  linkedin text not null default '',
  github   text not null default '',
  devpost  text not null default '',
  resume   text not null default ''
);
comment on table public.contact is 'Leave a value empty to hide it everywhere on the site. https:// is optional.';

create table if not exists public.music_links (
  id                   boolean primary key default true check (id),
  guitar_covers_title  text not null default 'Guitar Covers',
  guitar_covers_status text not null default 'Coming soon',
  youtube_url          text not null default '',
  youtube_handle       text not null default '',
  youtube_note         text not null default ''
);
comment on table public.music_links is 'Music vault extras.';

create table if not exists public.ascii_face (
  id   boolean primary key default true check (id),
  rows text[] not null default '{}'
);
comment on table public.ascii_face is 'Generated ASCII portrait. No need to edit.';


-- ---------------------------------------------------------------------
-- SECURITY. The publishable key is public (it ships in the frontend), so
-- Row Level Security decides what it can do: read only. Editing works in
-- the dashboard because you're logged in as the owner, and seed.py uses
-- the secret key; both skip these rules.
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['projects', 'experiences', 'awards', 'stats', 'skill_groups', 'albums',
                           'cat_photos', 'songs', 'sections', 'home', 'contact', 'music_links', 'ascii_face']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- Table permissions. Newer Supabase projects don't hand these out
-- automatically for tables made in the SQL editor. Public roles may only
-- read; service_role (the secret key, used by seed.py) may do everything.
grant usage on schema public to anon, authenticated, service_role;
grant select on all tables in schema public to anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- The old one-blob table from the first version, if you created it.
drop table if exists public.site_content;


-- ---------------------------------------------------------------------
-- STORAGE: public buckets = files load by URL with no key, like a CDN.
--   https://<project>.supabase.co/storage/v1/object/public/<bucket>/<file>
-- Upload in Dashboard → Storage (or with seed.py).
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('songs', 'songs', true), ('media', 'media', true)
on conflict (id) do update set public = excluded.public;


-- ---------------------------------------------------------------------
-- get_site(): the whole site in ONE request, in the exact JSON shape the
-- frontend was built around (same as the old src/data/*.json files).
-- The website calls this; you never need to touch it.
-- Uses json (not jsonb) because json keeps key order (skill columns).
-- ---------------------------------------------------------------------
create or replace function public.get_site()
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  with exp as (  -- experiences, grouped into work / volunteer / fellowships
    select category, json_agg(json_build_object(
      'name', name, 'company', company, 'date', date, 'description', description,
      'thumbnail', thumbnail, 'link', link, 'bulletPoints', bullet_points) order by sort_order, id) as list
    from public.experiences where published
    group by category
  )
  select json_build_object(
    'projects', coalesce((
      select json_agg(json_build_object(
        'slug', slug, 'short', short, 'sub', sub, 'tag', tag, 'name', name, 'date', date,
        'description', description, 'thumbnail', thumbnail, 'link', link,
        'images', images, 'bulletPoints', bullet_points) order by sort_order, id)
      from public.projects where published), '[]'),

    'experiences', json_build_object(
      'work',        coalesce((select list from exp where category = 'work'), '[]'),
      'volunteer',   coalesce((select list from exp where category = 'volunteer'), '[]'),
      'fellowships', coalesce((select list from exp where category = 'fellowships'), '[]')
    ),

    'awards', coalesce((
      select json_agg(json_build_object('title', title, 'date', date) order by sort_order, id)
      from public.awards where published), '[]'),

    'stats', coalesce((
      select json_agg(json_build_object('value', value, 'label', label) order by sort_order, id)
      from public.stats), '[]'),

    'skills', coalesce((
      select json_object_agg(category, items order by sort_order, id)
      from public.skill_groups), '{}'),

    'cats', coalesce((
      select json_agg(image order by sort_order, id) from public.cat_photos), '[]'),

    'music', json_build_object(
      'albums', coalesce((
        select json_agg(json_build_object('title', title, 'artist', artist, 'year', year, 'cover', cover) order by sort_order, id)
        from public.albums), '[]'),
      'guitarCovers', (select json_build_object('title', guitar_covers_title, 'status', guitar_covers_status) from public.music_links),
      'youtube', (select json_build_object('url', youtube_url, 'handle', youtube_handle, 'note', youtube_note) from public.music_links)
    ),

    'sections', coalesce((
      select json_object_agg(id, json_strip_nulls(json_build_object(
        'nav', nav, 'title', title, 'kicker', kicker, 'bigLine', big_line, 'footer', footer)) order by sort_order)
      from public.sections), '{}'),

    'home', (
      select json_build_object(
        'eyebrow', eyebrow, 'name', name, 'tagline', tagline, 'catchphrase', catchphrase,
        'bio', json_build_object('title', bio_title, 'subtitle', bio_subtitle, 'paragraphs', bio_paragraphs),
        'consoleGreeting', console_greeting, 'quickCommands', quick_commands)
      from public.home),

    'contact', (
      select json_build_object('email', email, 'linkedin', linkedin, 'github', github, 'devpost', devpost, 'resume', resume)
      from public.contact),

    'face', (select json_build_object('rows', rows) from public.ascii_face),

    'songs', coalesce((
      select json_agg(json_build_object('slug', slug, 'title', title, 'artist', artist, 'album', album, 'cover', cover, 'file_path', file_path) order by sort_order, id)
      from public.songs where published), '[]')
  );
$$;

grant execute on function public.get_site() to anon, authenticated;
