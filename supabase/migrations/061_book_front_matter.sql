-- 061: the book's front matter (src/book/frontMatter.ts).
--
-- book_books.front_matter: front-matter settings, an object with each key
-- left out at its default: {combine, color, size}. combine true: "Title and
-- dedication on one page" (the title page and the dedication print as one
-- page; the blank page 2 and the dedication's own page go). color: that
-- page's color ('white', 'pale', 'mid', 'navy'; missing: white, as the title
-- page). size: the dedication's size there, percent of the book's caption
-- size (060). Default {}, so every existing book prints exactly as before.
--
-- No new table; the grants are restated (authenticated only, no anon). The
-- household RLS policy on book_books is unchanged. Idempotent.
--
-- Rollback: alter table public.book_books drop constraint if exists
-- book_books_front_matter_object; alter table public.book_books drop column
-- if exists front_matter;

alter table public.book_books add column if not exists front_matter jsonb not null default '{}'::jsonb;
alter table public.book_books drop constraint if exists book_books_front_matter_object;
alter table public.book_books add constraint book_books_front_matter_object check (jsonb_typeof(front_matter) = 'object');

revoke all on public.book_books from anon;
grant select, insert, update, delete on public.book_books to authenticated;
