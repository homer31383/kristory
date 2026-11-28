-- ════════════════════════════════════════════════════════════════════════════
-- 045: book-only heading overrides for journal entries (Book Builder Batch B,
-- stage 5).
--
--   heading_title        null: the journal's heading (journal entries have no
--                        title, so none prints); text: printed as the title;
--                        '' means "no title" (same as the journal's)
--   heading_date         null: the date as the journal gives it; text: printed
--                        in place of the date line ("Our first week home",
--                        "Summer 2026")
--   heading_hide_date    true: no date line ("Hide date")
--   heading_source_hash  hash of the journal's heading (its entry date, the
--                        only heading the journal has) when an override was
--                        made; a different hash shows "Journal changed since
--                        you edited" with Keep mine or Take the journal's
--
-- Revert to journal title sets heading_title null; Revert to journal date
-- sets heading_date null and heading_hide_date false. The journal is never
-- written.
--
-- The table already has RLS with the household_only policy, table-level
-- grants to authenticated and service_role, no anon access, and truncate,
-- references and trigger revoked (035). New columns need no grant. Safe to
-- run twice.
--
-- Run BEFORE deploying the build that uses it: every book item save sends
-- these columns and fails without them.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_items add column if not exists heading_title text;
alter table public.book_items add column if not exists heading_date text;
alter table public.book_items add column if not exists heading_hide_date boolean not null default false;
alter table public.book_items add column if not exists heading_source_hash text;
