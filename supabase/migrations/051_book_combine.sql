-- Combined days (book only): consecutive days printed on one page, stored on the first day's row.
alter table public.book_items
  add column if not exists combine jsonb;

alter table public.book_items
  drop constraint if exists book_items_combine_object;
alter table public.book_items
  add constraint book_items_combine_object check (combine is null or jsonb_typeof(combine) = 'object');
