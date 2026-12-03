-- 058: the cover title's font (Book Builder).
--   cover_title_font       'cover' (default: the cover's own font, as every
--                          book printed before) or 'script' (Great Vibes, the
--                          font of the page date headings): the front cover
--                          title, and the back cover's title where its
--                          style prints one in another font (style A).
--   cover_subtitle_script  true: the subtitle uses the script as well (only
--                          with 'script'; style B already sets it in script).
--   Audience versions use the master's choice; only the wording is theirs.
-- book_books already has RLS with household_only, grants to authenticated
-- and service_role, no anon (034, 035); new columns need no grant. Safe to
-- run twice.

alter table public.book_books add column if not exists cover_title_font text not null default 'cover';
alter table public.book_books drop constraint if exists book_books_cover_title_font;
alter table public.book_books add constraint book_books_cover_title_font check (cover_title_font in ('cover', 'script'));

alter table public.book_books add column if not exists cover_subtitle_script boolean not null default false;
