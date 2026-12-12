-- 060: text sizes in the Book Builder (src/book/textSize.ts).
--
-- book_books.text_size and caption_size: "Book text size", the base size of
-- the journal text and of captions, percent of the design. Default 100, so
-- every existing book prints exactly as before.
--
-- book_items.page_sizes: text sizes picked per page, keyed exactly as
-- page_colors (056): [{seg, page, photos?, text?, caption?, cont?}], text
-- and caption percent of the book's base. Default [], so nothing changes.
--
-- Rotate 90 and Straighten need no column: they are keys on a photo's slot
-- in book_items.photo_ids (rotate, straighten).
--
-- No new table; the grants are restated (authenticated only, no anon). The
-- household RLS policy on both tables is unchanged. Idempotent.

alter table public.book_books add column if not exists text_size integer not null default 100;
alter table public.book_books add column if not exists caption_size integer not null default 100;
alter table public.book_books drop constraint if exists book_books_text_size;
alter table public.book_books add constraint book_books_text_size check (text_size between 80 and 130);
alter table public.book_books drop constraint if exists book_books_caption_size;
alter table public.book_books add constraint book_books_caption_size check (caption_size between 80 and 140);

alter table public.book_items add column if not exists page_sizes jsonb not null default '[]'::jsonb;
alter table public.book_items drop constraint if exists book_items_page_sizes_array;
alter table public.book_items add constraint book_items_page_sizes_array check (jsonb_typeof(page_sizes) = 'array');

revoke all on public.book_books from anon;
revoke all on public.book_items from anon;
grant select, insert, update, delete on public.book_books to authenticated;
grant select, insert, update, delete on public.book_items to authenticated;

-- Rollback (by hand):
--   alter table public.book_items drop column if exists page_sizes;
--   alter table public.book_books drop column if exists caption_size;
--   alter table public.book_books drop column if exists text_size;
