-- 059: chapter pages (Book Builder, 2026-12-12).
--
-- A chapter page is a custom chapter item (book_items.kind 'custom',
-- custom_style 'chapter') with book_items.chapter_page set: its subtitle
-- line, whether the "What's next" list and its thumbnails print, and row
-- labels typed by hand. Its title stays custom_title and its intro
-- custom_body. An audience's version can have its own subtitle line
-- (book_item_audience_text.custom_subtitle), as it already has its own title
-- and text.
--
-- Run BEFORE deploying the build that uses it: every book item save from the
-- Preview panel sends chapter_page and fails without the column.
--
-- No new table: both tables keep their household RLS policy and grants
-- (authenticated only, no anon), which cover the new columns. Book layer
-- only: no journal table is read, written or referenced here. Idempotent.

alter table public.book_items
  add column if not exists chapter_page jsonb;

alter table public.book_items drop constraint if exists book_items_chapter_page_object;
alter table public.book_items
  add constraint book_items_chapter_page_object
  check (chapter_page is null or jsonb_typeof(chapter_page) = 'object');

alter table public.book_item_audience_text
  add column if not exists custom_subtitle text;

-- A row needs at least one of its own fields; the subtitle now counts.
alter table public.book_item_audience_text drop constraint if exists book_item_audience_text_some;
alter table public.book_item_audience_text
  add constraint book_item_audience_text_some
  check (custom_title is not null or custom_body is not null or custom_subtitle is not null);

alter table public.book_item_audience_text drop constraint if exists book_item_audience_text_subtitle_length;
alter table public.book_item_audience_text
  add constraint book_item_audience_text_subtitle_length
  check (coalesce(char_length(custom_subtitle), 0) <= 200);

-- Grants are unchanged, restated so a rebuild from this file alone is right.
revoke all on public.book_item_audience_text from anon, public;
grant select, insert, update, delete on public.book_item_audience_text to authenticated;
revoke all on public.book_items from anon;

-- Rollback:
--   alter table public.book_item_audience_text drop constraint if exists book_item_audience_text_subtitle_length;
--   delete from public.book_item_audience_text where custom_title is null and custom_body is null;
--   alter table public.book_item_audience_text drop constraint if exists book_item_audience_text_some;
--   alter table public.book_item_audience_text add constraint book_item_audience_text_some check (custom_title is not null or custom_body is not null);
--   alter table public.book_item_audience_text drop column if exists custom_subtitle;
--   alter table public.book_items drop constraint if exists book_items_chapter_page_object;
--   alter table public.book_items drop column if exists chapter_page;
