-- Book Builder: Preview as, per-audience wording and custom page text, and
-- the printer's page rule (Stage 4) (2026-11-29).
-- Run BEFORE deploying the build that uses it: book settings write
-- book_books.page_multiple and page_min, the Audiences view and Book wording
-- (previewing as an audience) write the wording columns of book_audiences,
-- and the Preview reads and writes book_item_audience_text. Book layer only:
-- no journal table is read, written or referenced here.

-- The printer's page rule: blank pages are added at the end until the page
-- count is a multiple of page_multiple and at least page_min (null: no
-- minimum). page_limit (already there) is the most pages. The defaults keep
-- every book as it prints today (an even page count).
alter table public.book_books
  add column if not exists page_multiple integer not null default 2,
  add column if not exists page_min integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'book_books_page_multiple') then
    alter table public.book_books add constraint book_books_page_multiple check (page_multiple between 1 and 24);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'book_books_page_min') then
    alter table public.book_books add constraint book_books_page_min check (page_min is null or page_min between 1 and 2000);
  end if;
end $$;

-- An audience's own cover wording and dedication. Null: the master's (the
-- book_books column of the same name). Empty text: this version prints
-- nothing there.
alter table public.book_audiences
  add column if not exists cover_title text,
  add column if not exists subtitle text,
  add column if not exists byline text,
  add column if not exists cover_date_line text,
  add column if not exists dedication text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'book_audiences_wording_length') then
    alter table public.book_audiences add constraint book_audiences_wording_length check (
      coalesce(char_length(cover_title), 0) <= 200
      and coalesce(char_length(subtitle), 0) <= 300
      and coalesce(char_length(byline), 0) <= 200
      and coalesce(char_length(cover_date_line), 0) <= 200
      and coalesce(char_length(dedication), 0) <= 2000
    );
  end if;
end $$;

-- A custom page's own title and text in one audience's version. Null: the
-- master's (book_items.custom_title, custom_body); empty text prints
-- nothing. custom_body is sanitized like book_items.custom_body (p, br,
-- strong, em). A row with neither is deleted, never kept.
create table if not exists public.book_item_audience_text (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_books(id) on delete cascade,
  audience_id uuid not null,
  item_id uuid not null,
  custom_title text,
  custom_body text,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint book_item_audience_text_audience foreign key (audience_id, book_id)
    references public.book_audiences (id, book_id) on delete cascade,
  constraint book_item_audience_text_item foreign key (item_id, book_id)
    references public.book_items (id, book_id) on delete cascade,
  constraint book_item_audience_text_key unique (audience_id, item_id),
  constraint book_item_audience_text_some check (custom_title is not null or custom_body is not null),
  constraint book_item_audience_text_length check (
    coalesce(char_length(custom_title), 0) <= 200 and coalesce(char_length(custom_body), 0) <= 20000
  )
);
create index if not exists book_item_audience_text_book on public.book_item_audience_text (book_id);
create index if not exists book_item_audience_text_item on public.book_item_audience_text (item_id);

-- Household only, signed in, no anon, as every Kristory table.
alter table public.book_item_audience_text enable row level security;
drop policy if exists household_only on public.book_item_audience_text;
create policy household_only on public.book_item_audience_text
  for all to authenticated
  using (public.is_household()) with check (public.is_household());

revoke all on public.book_item_audience_text from anon, public;
revoke truncate, references, trigger on public.book_item_audience_text from authenticated, anon, public;
grant select, insert, update, delete on public.book_item_audience_text to authenticated;

-- Rollback:
--   drop table if exists public.book_item_audience_text;
--   alter table public.book_audiences drop constraint if exists book_audiences_wording_length;
--   alter table public.book_audiences
--     drop column if exists cover_title, drop column if exists subtitle, drop column if exists byline,
--     drop column if exists cover_date_line, drop column if exists dedication;
--   alter table public.book_books drop constraint if exists book_books_page_multiple;
--   alter table public.book_books drop constraint if exists book_books_page_min;
--   alter table public.book_books drop column if exists page_multiple, drop column if exists page_min;
