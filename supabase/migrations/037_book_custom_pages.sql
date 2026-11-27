-- ════════════════════════════════════════════════════════════════════════════
-- 037: custom pages and book photos.
--
-- Custom pages live in the book only. They never appear in the journal, the
-- Babory feed or /family, and nothing here writes a journal table.
--
-- book_items
--   entry_id        now nullable: a custom item has none.
--   kind            'entry' (a journal entry, entry_id set) or 'custom'
--                   (entry_id null). Enforced by book_items_kind_entry_check.
--   custom_style    'page' (text and/or photo page) or 'chapter' (divider,
--                   printed like the trip opener on a right page).
--   custom_date     optional. Shown on the page and used to place the item.
--   custom_title    optional heading (a page) or the chapter title.
--   custom_author   'chris', 'krista', 'both' or 'none' (no badge).
--   custom_body     sanitized HTML: <p>, <br>, <strong>, <em> only.
--   sort_key        now bigint. Existing keys (yyyymmdd * 10) are multiplied
--                   by 1000, so an entry's key is yyyymmdd * 10000 and custom
--                   pages fit between days. Order is unchanged.
--
-- book_books
--   entry_source    'journal' (entries from the range or trip, as before) or
--                   'none' (a book that starts blank). Null dates with
--                   'journal' still mean every entry.
--
-- book_photos: photos that belong to a book, not to a journal entry. In
-- book_items.photo_ids and cover_choice they are written "b:<id>", so they
-- never collide with entry_photos ids (bare uuids). hero_photo_id stays a
-- foreign key to entry_photos and is null when the hero is a book photo.
--   path            1600 px display copy, book/{book_id}/{uuid}.jpg
--   print_path      3000 px print copy, print/book/{book_id}/{uuid}.jpg, or
--                   null when the original was 1600 px or smaller
--   width, height   size of path; print_width, print_height size of print_path
--   taken_at        EXIF DateTimeOriginal as local wall time (no time zone)
--   original_name, original_size, content_hash (SHA-256 hex of the original
--                   file): duplicate checks on import
-- A duplicated book gets its own rows pointing at the same files; a file is
-- removed only when no book_photos row references it any more.
--
-- Access: household RLS, no anon. Run in the Supabase SQL Editor BEFORE
-- deploying the stage 1 build, and deploy right after (an older build would
-- draft new entries with the old, smaller sort keys). Safe to run twice.
-- ════════════════════════════════════════════════════════════════════════════

-- ── book_items ───────────────────────────────────────────────────────────────
alter table public.book_items alter column entry_id drop not null;
alter table public.book_items alter column sort_key type bigint;

alter table public.book_items add column if not exists kind text not null default 'entry';
alter table public.book_items add column if not exists custom_style text not null default 'page';
alter table public.book_items add column if not exists custom_date date;
alter table public.book_items add column if not exists custom_title text;
alter table public.book_items add column if not exists custom_author text not null default 'none';
alter table public.book_items add column if not exists custom_body text;

alter table public.book_items drop constraint if exists book_items_kind_check;
alter table public.book_items add constraint book_items_kind_check check (kind in ('entry', 'custom'));
alter table public.book_items drop constraint if exists book_items_kind_entry_check;
alter table public.book_items add constraint book_items_kind_entry_check
  check ((kind = 'entry' and entry_id is not null) or (kind = 'custom' and entry_id is null));
alter table public.book_items drop constraint if exists book_items_custom_style_check;
alter table public.book_items add constraint book_items_custom_style_check check (custom_style in ('page', 'chapter'));
alter table public.book_items drop constraint if exists book_items_custom_author_check;
alter table public.book_items add constraint book_items_custom_author_check
  check (custom_author in ('chris', 'krista', 'both', 'none'));

-- Old keys are yyyymmdd * 10 (about 2e8); new ones are about 2e11. The guard
-- keeps a second run from scaling twice.
update public.book_items set sort_key = sort_key * 1000 where sort_key < 1000000000;

-- ── book_books ───────────────────────────────────────────────────────────────
alter table public.book_books add column if not exists entry_source text not null default 'journal';
alter table public.book_books drop constraint if exists book_books_entry_source_check;
alter table public.book_books add constraint book_books_entry_source_check check (entry_source in ('journal', 'none'));

-- ── book_photos ──────────────────────────────────────────────────────────────
create table if not exists public.book_photos (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_books(id) on delete cascade,
  path text not null,
  print_path text,
  width integer,
  height integer,
  print_width integer,
  print_height integer,
  taken_at timestamp without time zone,
  original_name text,
  original_size bigint,
  content_hash text,
  created_by uuid references public.users(id),
  created_at timestamptz not null default now()
);

create index if not exists book_photos_book_id_idx on public.book_photos(book_id, taken_at);
create index if not exists book_photos_path_idx on public.book_photos(path);
create index if not exists book_photos_content_hash_idx on public.book_photos(content_hash);

alter table public.book_photos enable row level security;

drop policy if exists household_only on public.book_photos;
create policy household_only on public.book_photos for all to authenticated
  using (public.is_household()) with check (public.is_household());

revoke all on public.book_photos from anon, public;
grant select, insert, update, delete on public.book_photos to authenticated, service_role;
revoke truncate, references, trigger on public.book_photos from authenticated, anon, public;

-- Storage: book photos go in the existing kristory-photos bucket, whose
-- "kristory household photos ..." policies already allow household insert,
-- select and delete. No storage change.

-- Checks:
--   select kind, count(*), min(sort_key), max(sort_key) from public.book_items group by kind;
--   select entry_source, count(*) from public.book_books group by entry_source;
--   select grantee, privilege_type from information_schema.role_table_grants
--     where table_schema = 'public' and table_name = 'book_photos' order by 1, 2;
