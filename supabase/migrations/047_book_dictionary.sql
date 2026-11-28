-- Book Builder Batch C item 14: the household spelling dictionary for Proofread.
-- Run BEFORE deploying the item 14 build: Proofread and Duplicate book read
-- and write book_dictionary.
-- book_id null: "Add to dictionary" (every book). book_id set: "Ignore" in that book only.
create table if not exists public.book_dictionary (
  id uuid primary key default gen_random_uuid(),
  word text not null check (word = lower(word) and char_length(word) between 1 and 64),
  book_id uuid references public.book_books(id) on delete cascade,
  added_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (word, book_id)
);

alter table public.book_dictionary enable row level security;
drop policy if exists household_only on public.book_dictionary;
create policy household_only on public.book_dictionary
  for all to authenticated
  using (public.is_household()) with check (public.is_household());

revoke all on public.book_dictionary from anon, public;
revoke truncate, references, trigger on public.book_dictionary from authenticated, anon, public;
grant select, insert, delete on public.book_dictionary to authenticated;
-- Read access for server-side tools (added when the migration was run).
grant select on public.book_dictionary to service_role;

-- Pre-seeded names. The live database was seeded with the household's own
-- list when this was run; this list is the proposal it started from.
insert into public.book_dictionary (word) values
  ('remy'), ('krista'), ('chris'), ('kristory'), ('babory'), ('bernier'), ('leahy')
on conflict do nothing;

-- Rollback: drop table if exists public.book_dictionary;
