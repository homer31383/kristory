-- 056: a color per page (Book Builder).
--   page_colors  jsonb array, one entry per page whose color was picked:
--     seg      the item's part (044 page breaks; 0 without breaks)
--     page     the page's place in that part, 0 based (0: the part's first page)
--     color    'white', 'pale' (pale blue-gray), 'mid' (mid blue) or 'navy'
--     photos   for a later page with photos: its photo ids ("b:<id>" for book
--              photos), so the color follows them when the pages re-flow
--     mix      true when "Mix up the colors" suggested it (it may change it
--              again); missing when picked by hand (it never does)
--   A page with no entry prints in the color its layout is designed in. The
--   color never changes what prints where: only the page and the color of
--   its text, rules, badges, sprigs and page number. An empty array (the
--   default) leaves every page as it prints now.
-- book_items already has RLS with household_only, grants to authenticated
-- and service_role, no anon (035); new columns need no grant. Safe to run twice.

alter table public.book_items add column if not exists page_colors jsonb not null default '[]'::jsonb;

alter table public.book_items drop constraint if exists book_items_page_colors_array;
alter table public.book_items add constraint book_items_page_colors_array check (jsonb_typeof(page_colors) = 'array');
