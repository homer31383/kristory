-- ════════════════════════════════════════════════════════════════════════════
-- 039: "Show date on page" for custom pages.
--
--   custom_show_date  true (default): a custom page prints its custom_date
--                     in the header. false: the date still orders the page
--                     (sort_key) but is not printed. Journal entry items
--                     ignore it and always print their date.
--
-- No data changes: every existing row gets true, so nothing prints
-- differently. The table already has RLS with the household_only policy
-- and table-level grants, which cover the new column. Nothing changes for
-- anon. Safe to run twice.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_items add column if not exists custom_show_date boolean not null default true;
