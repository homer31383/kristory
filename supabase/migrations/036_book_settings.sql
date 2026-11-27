-- ════════════════════════════════════════════════════════════════════════════
-- 036: per-book wording and theme, so a book can be for anyone.
--
--   cover_title      the big script wordmark on the covers and title page.
--                    Null shows the book's title. Existing books get
--                    'The Kristory', their wordmark today.
--   subtitle         the italic line under the wordmark. Null or empty shows
--                    no line. Existing books keep today's line:
--                    cover_choice.subtitle, else the title.
--   byline           the small caps line, default 'Chris & Krista'. Empty
--                    shows none.
--   dedication       printed on page 3 (page 2 left blank) when filled in.
--   cover_date_line  null: derived from date_from and date_to. Empty: no
--                    date line. Anything else is printed as written.
--                    Existing books get '' so their pages do not change.
--   theme            key into THEMES in src/book/tokens.ts, default 'navy'.
--                    No check constraint, so a new theme needs no migration.
--
-- cover_choice keeps the photos, the back quote and the cover style; the app
-- no longer reads its subtitle and title keys (copied here).
--
-- The table already has RLS with the household_only policy, and its grants
-- (select, insert, update, delete to authenticated and service_role, from
-- 034 and 035) are table-level, so they cover these columns. Nothing changes
-- for anon. Safe to run twice.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_books add column if not exists cover_title text;
alter table public.book_books add column if not exists subtitle text;
alter table public.book_books add column if not exists byline text not null default 'Chris & Krista';
alter table public.book_books add column if not exists dedication text;
alter table public.book_books add column if not exists cover_date_line text;
alter table public.book_books add column if not exists theme text not null default 'navy';

-- Existing books (cover_title still null) keep exactly what they print today.
update public.book_books
set cover_title = 'The Kristory',
    subtitle = coalesce(subtitle, nullif(btrim(cover_choice->>'subtitle'), ''), title),
    cover_date_line = coalesce(cover_date_line, '')
where cover_title is null;

-- Check (expect every row to have cover_title, byline and theme):
--   select id, title, cover_title, subtitle, byline, cover_date_line, theme from public.book_books;
