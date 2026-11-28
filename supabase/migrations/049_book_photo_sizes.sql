-- 049: photo sizes per page (Book Builder).
--   photo_sizes  jsonb array, one entry per resized page:
--     photos   the page's photo ids in slot order ("b:<id>" for book photos)
--     layout   the layout the sizes were made for
--     fill     true: the photo area grows into space the text does not use
--     grow     px the photo area grows (0 up to the room left; Fill is the most)
--     rows     divider positions between rows, as fractions of the photo area
--     cols     divider positions in each row, as fractions of that row
--     empty    for a layout with more slots than photos: 'share' or 'blank'
--   Sizes never change which words print on a page. An empty array (the
--   default) leaves every page as it prints now.
-- book_items already has RLS with household_only, grants to authenticated
-- and service_role, no anon (035); new columns need no grant. Safe to run twice.

alter table public.book_items add column if not exists photo_sizes jsonb not null default '[]'::jsonb;

alter table public.book_items drop constraint if exists book_items_photo_sizes_array;
alter table public.book_items add constraint book_items_photo_sizes_array check (jsonb_typeof(photo_sizes) = 'array');
