-- Text pages left out of a book (book only): [{from, to}], each end an anchor
-- {section_id, offset, snippet, source_hash} like a page break, or null for
-- the start or the end of the item's text.
alter table public.book_items
  add column if not exists left_out jsonb not null default '[]'::jsonb;

alter table public.book_items
  drop constraint if exists book_items_left_out_array;
alter table public.book_items
  add constraint book_items_left_out_array check (jsonb_typeof(left_out) = 'array');
