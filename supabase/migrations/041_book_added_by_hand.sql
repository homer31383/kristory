-- ════════════════════════════════════════════════════════════════════════════
-- 041: journal entries added to a book by hand ("Add journal entries").
--
--   added_by_hand  true: the entry was picked on /book/:bookId/add-entries.
--                  The book shows it whatever its date range, trip or
--                  entry_source ('none' books included). false (default):
--                  the row came from auto-drafting and shows only while its
--                  entry is in the book's range, as before.
--
-- entry_source keeps its meaning (what auto-drafting reads); a blank book
-- stays blank for auto-drafting. No data changes: every existing row gets
-- false, so nothing shows or hides differently. The table already has RLS
-- with the household_only policy and table-level grants, which cover the new
-- column. Nothing changes for anon. Safe to run twice.
--
-- Run BEFORE deploying the build that uses it: the book screens filter on
-- this column and fail to load without it.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_items add column if not exists added_by_hand boolean not null default false;
