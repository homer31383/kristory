-- ════════════════════════════════════════════════════════════════════════════
-- 044: page breaks (Book Builder Batch B, stage 4).
--
--   page_breaks   jsonb array, in reading order; break i starts segment i + 1
--                 of the item (segment 0 is the text before the first break):
--                   section_id   the author section the break is in
--                   offset       character offset into that section's
--                                active text (the book-only copy when there
--                                is one, else the journal text, as plain
--                                text), always at the start of a word
--                   snippet      the text right after the break, used to find
--                                it again when the text changes
--                   source_hash  hash of the active text when the break was
--                                placed; a different hash means the text
--                                changed, so the break is looked up again by
--                                its snippet, and flagged when it cannot be
--                                found (then it is not used)
--
--   seg_captions  jsonb array of {seg, caption}: an optional caption for
--                 segment 1, 2, ... (segment 0 keeps caption_override).
--
-- Each segment's photos are the photo_ids slots with that "seg" (no slot
-- key means 0), and its layouts are the page_layouts entries with that
-- "seg" (043); neither needs a new column. Empty arrays (the defaults) mean
-- no breaks, so every existing page prints as before.
--
-- The table already has RLS with the household_only policy, table-level
-- grants to authenticated and service_role, no anon access, and truncate,
-- references and trigger revoked (035). New columns need no grant. Safe to
-- run twice.
--
-- Run BEFORE deploying the build that uses it: every book item save sends
-- page_breaks and seg_captions and fails without them.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_items add column if not exists page_breaks jsonb not null default '[]'::jsonb;
alter table public.book_items add column if not exists seg_captions jsonb not null default '[]'::jsonb;

alter table public.book_items drop constraint if exists book_items_page_breaks_array;
alter table public.book_items add constraint book_items_page_breaks_array check (jsonb_typeof(page_breaks) = 'array');

alter table public.book_items drop constraint if exists book_items_seg_captions_array;
alter table public.book_items add constraint book_items_seg_captions_array check (jsonb_typeof(seg_captions) = 'array');
