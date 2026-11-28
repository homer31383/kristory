-- ════════════════════════════════════════════════════════════════════════════
-- 038: how a book marks who wrote each passage.
--
--   author_marks  'badge_colors'  initial badges (C, K) in the page header
--                                 and each author's colored rule (the look
--                                 before this migration).
--                 'colors'        no badges; the colored rule stays (Chris
--                                 purple, Krista pink, neutral for no one).
--                 'none'          no badges, and one neutral rule color for
--                                 every author.
--
-- Every existing book gets 'colors' (the column default), so badges leave
-- the printed pages of existing books. Switch a book back to 'badge_colors'
-- in its settings to keep them.
--
-- The table already has RLS with the household_only policy, and its grants
-- (select, insert, update, delete to authenticated and service_role) are
-- table-level, so they cover this column. Nothing changes for anon. Safe to
-- run twice.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_books add column if not exists author_marks text not null default 'colors';

alter table public.book_books drop constraint if exists book_books_author_marks_check;
alter table public.book_books add constraint book_books_author_marks_check
  check (author_marks in ('badge_colors', 'colors', 'none'));

-- Check: every book shows 'colors'.
select author_marks, count(*) from public.book_books group by author_marks;
