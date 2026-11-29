-- Book Builder: "Arrange photos to fit", and audiences with photo tags
-- (Stage 3) (2026-11-29).
-- Run BEFORE deploying the build that uses it: book settings and every new
-- book write book_books.arrange_photos, and the Preview reads and writes the
-- three audience tables. Book layer only: nothing here writes a journal
-- table (entry_photos is only referenced, and a deleted journal photo takes
-- its tags with it).

-- "Arrange photos to fit": on a page that gets a photo template
-- automatically, the photos may print in the slots that crop them least.
-- The stored order (book_items.photo_ids) never changes. Off for every book
-- made before this; the app creates new books with it on.
alter table public.book_books
  add column if not exists arrange_photos boolean not null default false;

-- (id, book_id) keys, so a tag or a restriction can only point at a photo,
-- a page or an audience of the same book.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'book_photos_id_book_key') then
    alter table public.book_photos add constraint book_photos_id_book_key unique (id, book_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'book_items_id_book_key') then
    alter table public.book_items add constraint book_items_id_book_key unique (id, book_id);
  end if;
end $$;

-- A book's audiences ("Krista's family", "Chris's family"). "Everyone" is
-- not a row: a photo or page with no tag is for everyone.
create table if not exists public.book_audiences (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_books(id) on delete cascade,
  name text not null,
  color text not null,
  sort_order integer not null default 0,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint book_audiences_id_book_key unique (id, book_id),
  constraint book_audiences_name check (char_length(btrim(name)) between 1 and 60),
  constraint book_audiences_color check (color ~ '^#[0-9A-Fa-f]{6}$')
);
create unique index if not exists book_audiences_book_name on public.book_audiences (book_id, lower(btrim(name)));

-- A photo's audiences in one book: one row per photo and audience, for a
-- journal photo (entry_photo_id) or a book photo (book_photo_id), never
-- both. A photo printed in several places is tagged once. No row: Everyone.
create table if not exists public.book_photo_audiences (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_books(id) on delete cascade,
  audience_id uuid not null,
  entry_photo_id uuid references public.entry_photos(id) on delete cascade,
  book_photo_id uuid,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint book_photo_audiences_audience foreign key (audience_id, book_id)
    references public.book_audiences (id, book_id) on delete cascade,
  constraint book_photo_audiences_book_photo foreign key (book_photo_id, book_id)
    references public.book_photos (id, book_id) on delete cascade,
  constraint book_photo_audiences_one_photo check (num_nonnulls(entry_photo_id, book_photo_id) = 1),
  constraint book_photo_audiences_entry_key unique (audience_id, entry_photo_id),
  constraint book_photo_audiences_book_key unique (audience_id, book_photo_id)
);
create index if not exists book_photo_audiences_book on public.book_photo_audiences (book_id);
create index if not exists book_photo_audiences_entry_photo on public.book_photo_audiences (entry_photo_id);
create index if not exists book_photo_audiences_book_photo on public.book_photo_audiences (book_photo_id);

-- A page or custom page (a book item) kept for some audiences only ("Who
-- gets this page"). No row: everyone.
create table if not exists public.book_item_audiences (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_books(id) on delete cascade,
  audience_id uuid not null,
  item_id uuid not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint book_item_audiences_audience foreign key (audience_id, book_id)
    references public.book_audiences (id, book_id) on delete cascade,
  constraint book_item_audiences_item foreign key (item_id, book_id)
    references public.book_items (id, book_id) on delete cascade,
  constraint book_item_audiences_key unique (audience_id, item_id)
);
create index if not exists book_item_audiences_book on public.book_item_audiences (book_id);
create index if not exists book_item_audiences_item on public.book_item_audiences (item_id);

-- Household only, signed in, no anon, as every Kristory table.
alter table public.book_audiences enable row level security;
alter table public.book_photo_audiences enable row level security;
alter table public.book_item_audiences enable row level security;

drop policy if exists household_only on public.book_audiences;
create policy household_only on public.book_audiences
  for all to authenticated
  using (public.is_household()) with check (public.is_household());
drop policy if exists household_only on public.book_photo_audiences;
create policy household_only on public.book_photo_audiences
  for all to authenticated
  using (public.is_household()) with check (public.is_household());
drop policy if exists household_only on public.book_item_audiences;
create policy household_only on public.book_item_audiences
  for all to authenticated
  using (public.is_household()) with check (public.is_household());

revoke all on public.book_audiences from anon, public;
revoke all on public.book_photo_audiences from anon, public;
revoke all on public.book_item_audiences from anon, public;
revoke truncate, references, trigger on public.book_audiences from authenticated, anon, public;
revoke truncate, references, trigger on public.book_photo_audiences from authenticated, anon, public;
revoke truncate, references, trigger on public.book_item_audiences from authenticated, anon, public;
grant select, insert, update, delete on public.book_audiences to authenticated;
-- Tags and restrictions are only added and taken away, never changed.
grant select, insert, delete on public.book_photo_audiences to authenticated;
grant select, insert, delete on public.book_item_audiences to authenticated;

-- Rollback:
--   drop table if exists public.book_item_audiences;
--   drop table if exists public.book_photo_audiences;
--   drop table if exists public.book_audiences;
--   alter table public.book_items drop constraint if exists book_items_id_book_key;
--   alter table public.book_photos drop constraint if exists book_photos_id_book_key;
--   alter table public.book_books drop column if exists arrange_photos;
