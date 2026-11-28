-- ════════════════════════════════════════════════════════════════════════════
-- 042: book-only text copy (Book Builder Batch B, stage 2).
--
--   text_copy  jsonb array, one element per author section edited for the
--              book ("Edit text" in the Preview panel):
--                section_id     the entry_sections row it replaces in the book
--                html           sanitized p/br/strong/em, printed instead of
--                               the journal text
--                source_hash    FNV-1a of the journal section's plain text
--                               when the copy was made (or when "Keep mine"
--                               or "Take the journal's" was chosen); a
--                               different hash shows "Journal changed since
--                               you edited"
--                hidden_before  that section's hidden_text ranges at the
--                               moment the copy was made; "Revert to journal
--                               text" puts exactly these back
--                updated_at, updated_by
--
-- The copy lives only on book_items. The journal (journal_entries,
-- entry_sections) is never written. Empty array (the default) means the book
-- prints the journal text as before, so no existing page changes.
--
-- The table already has RLS with the household_only policy, table-level
-- grants to authenticated and service_role, no anon access, and truncate,
-- references and trigger revoked (035). A new column needs no grant. Safe to
-- run twice.
--
-- Run BEFORE deploying the build that uses it: every book item save sends
-- text_copy and fails without the column.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_items add column if not exists text_copy jsonb not null default '[]'::jsonb;

alter table public.book_items drop constraint if exists book_items_text_copy_array;
alter table public.book_items add constraint book_items_text_copy_array check (jsonb_typeof(text_copy) = 'array');
