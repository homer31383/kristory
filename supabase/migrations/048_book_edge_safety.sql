-- Book Builder: Edge safety (book settings).
--
--   edge_safety  'off'     prints as before.
--                'safe'    Safe margins: page numbers, text, captions and
--                          photos that are not meant to bleed keep 0.25 in
--                          from the trim (photos 0.5 in from the binding);
--                          full-page photos and photos marked "Bleed on
--                          purpose" still run to the edge.
--                'strict'  everything keeps 0.25 in clear, full-page photos
--                          and cover photos too.
--
-- Existing books stay 'off' (the column default); the app creates new books
-- with 'safe'. The table already has RLS with the household_only policy and
-- table-level grants to authenticated and service_role, which cover this
-- column. Nothing changes for anon. Safe to run twice.
--
-- Rollback:
--   alter table public.book_books drop constraint if exists book_books_edge_safety_check;
--   alter table public.book_books drop column if exists edge_safety;

alter table public.book_books
  add column if not exists edge_safety text not null default 'off';
do $$ begin
  alter table public.book_books add constraint book_books_edge_safety_check
    check (edge_safety in ('off', 'safe', 'strict'));
exception when duplicate_object then null; end $$;
