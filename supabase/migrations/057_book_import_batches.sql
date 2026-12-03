-- 057: import batches and left-out tray photos (Book Builder, "Add photos").
--   book_import_batches  one row per "Add photos" run into a book: its name
--                        (default "Import Dec 2, 2026, 10:41 PM", editable) and
--                        when and by whom. Deleting the book deletes them.
--   book_photos.import_batch_id
--                        the batch a photo came in with (null: before 057, an
--                        Import, a new book's photos, Replace photo). Foreign
--                        key (import_batch_id, book_id), so a photo's batch is
--                        always of its own book; deleting a batch row only
--                        clears this column (on delete set null (import_batch_id)).
--   book_photos.left_out "Leave out of the book" for a photo in the tray: it is
--                        kept (row and files) but no longer offered by the
--                        tray, Place on their days, Add photos or the
--                        "New" filter. Put back clears it. Default false, so
--                        every existing photo is as before.
-- New photos are not put on any page by this step, so no page changes.
-- Household RLS (one household_only policy), authenticated and service_role
-- only, no anon, no public. Needs Postgres 15 or later for "set null (col)".
-- Safe to run twice.

create table if not exists public.book_import_batches (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_books(id) on delete cascade,
  name text not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint book_import_batches_name_len check (char_length(btrim(name)) between 1 and 120),
  constraint book_import_batches_id_book_key unique (id, book_id)
);
create index if not exists book_import_batches_book_idx on public.book_import_batches (book_id, created_at desc);

alter table public.book_import_batches enable row level security;
drop policy if exists household_only on public.book_import_batches;
create policy household_only on public.book_import_batches for all to authenticated
  using (public.is_household()) with check (public.is_household());
revoke all on public.book_import_batches from anon, public;
grant select, insert, update, delete on public.book_import_batches to authenticated, service_role;
revoke truncate, references, trigger on public.book_import_batches from authenticated;

alter table public.book_photos add column if not exists import_batch_id uuid;
alter table public.book_photos add column if not exists left_out boolean not null default false;

alter table public.book_photos drop constraint if exists book_photos_import_batch_fk;
alter table public.book_photos add constraint book_photos_import_batch_fk
  foreign key (import_batch_id, book_id) references public.book_import_batches (id, book_id)
  on delete set null (import_batch_id);
create index if not exists book_photos_import_batch_idx on public.book_photos (import_batch_id) where import_batch_id is not null;
