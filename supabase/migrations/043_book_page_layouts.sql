-- ════════════════════════════════════════════════════════════════════════════
-- 043: per-page layouts (Book Builder Batch B, stage 3).
--
--   page_layouts  jsonb array, one element per page of an item whose layout
--                 was picked by hand, other than the item's first page:
--                   seg     segment of the item (0 until page breaks, 044)
--                   page    the page's position within that segment's pages,
--                           0 based (0 is the segment's first page)
--                   layout  layout id from the catalog
--                   of      how many pages the segment had when the layout
--                           was picked; when the segment now has a different
--                           number of pages, the override is paused (not
--                           printed) and the item shows a notice, so it never
--                           lands on the wrong page
--
-- The first page of the item keeps using layout_override, as before, so
-- existing books print exactly as they do now. Empty array (the default)
-- means no page after the first has a layout picked by hand.
--
-- The table already has RLS with the household_only policy, table-level
-- grants to authenticated and service_role, no anon access, and truncate,
-- references and trigger revoked (035). A new column needs no grant. Safe to
-- run twice.
--
-- Run BEFORE deploying the build that uses it: every book item save sends
-- page_layouts and fails without the column.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.book_items add column if not exists page_layouts jsonb not null default '[]'::jsonb;

alter table public.book_items drop constraint if exists book_items_page_layouts_array;
alter table public.book_items add constraint book_items_page_layouts_array check (jsonb_typeof(page_layouts) = 'array');
