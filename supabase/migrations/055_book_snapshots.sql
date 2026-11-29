-- Book Builder: snapshots of a book's whole book layer, their restore, who
-- has the editing panel open, and print prices (Stage 5) (2026-11-29).
-- Run BEFORE deploying the build that uses it: book settings write
-- book_books.price_per_page and cover_price, the Preview's Snapshots view and
-- Tag photos call book_snapshot_take and book_snapshot_restore, and the
-- Preview calls book_panel_seen while its panel is open.
-- Book layer only: no journal table is written or altered. The restore reads
-- journal_entries, entry_photos and trips only to skip what was deleted since
-- the snapshot, and never touches book_photos or any photo file.

-- ── Print prices ─────────────────────────────────────────────────────────────
-- Filled in by hand in book settings (null: not set). The estimate is
-- pages x price_per_page + cover_price, in whatever currency they are in.
alter table public.book_books
  add column if not exists price_per_page numeric(10, 2),
  add column if not exists cover_price numeric(10, 2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'book_books_prices') then
    alter table public.book_books add constraint book_books_prices check (
      (price_per_page is null or price_per_page >= 0) and (cover_price is null or cover_price >= 0)
    );
  end if;
end $$;

-- ── Snapshots ────────────────────────────────────────────────────────────────
-- data: {format: 1, book, items, audiences, photo_tags, item_audiences,
-- item_texts}, each row as to_jsonb() gives it. summary: counts for the list.
-- kind 'auto': taken by the app (before bulk tagging, before a restore); the
-- last 10 per book are kept. 'manual': taken by hand, kept until deleted.
create table if not exists public.book_snapshots (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.book_books(id) on delete cascade,
  name text not null,
  kind text not null default 'manual',
  summary jsonb not null default '{}'::jsonb,
  data jsonb not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint book_snapshots_name check (char_length(btrim(name)) between 1 and 120),
  constraint book_snapshots_kind check (kind in ('manual', 'auto')),
  constraint book_snapshots_data check (jsonb_typeof(data) = 'object')
);
create index if not exists book_snapshots_book on public.book_snapshots (book_id, created_at desc);

alter table public.book_snapshots enable row level security;
drop policy if exists household_only on public.book_snapshots;
create policy household_only on public.book_snapshots
  for all to authenticated
  using (public.is_household()) with check (public.is_household());

revoke all on public.book_snapshots from anon, public;
revoke truncate, references, trigger on public.book_snapshots from authenticated, anon, public;
grant select, insert, delete on public.book_snapshots to authenticated;

-- ── Who has the editing panel open ───────────────────────────────────────────
-- One row per book and person, refreshed every 30 seconds while the Preview's
-- panel is open (book_panel_seen) and deleted when it closes. A row older
-- than 90 seconds counts as closed. Restore warns when the other person has
-- the panel open.
create table if not exists public.book_panel_presence (
  book_id uuid not null references public.book_books(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  item_id uuid,
  view text,
  seen_at timestamptz not null default now(),
  primary key (book_id, user_id),
  constraint book_panel_presence_view check (view is null or char_length(view) <= 40)
);

alter table public.book_panel_presence enable row level security;
drop policy if exists household_only on public.book_panel_presence;
create policy household_only on public.book_panel_presence
  for all to authenticated
  using (public.is_household()) with check (public.is_household());

revoke all on public.book_panel_presence from anon, public;
revoke truncate, references, trigger on public.book_panel_presence from authenticated, anon, public;
grant select, insert, update, delete on public.book_panel_presence to authenticated;

-- ── Take a snapshot ──────────────────────────────────────────────────────────
-- Security invoker: it reads and writes as the caller, so the household
-- policies apply. Automatic snapshots beyond the last 10 are deleted
-- (p_keep: one to keep anyway, the snapshot being restored).
create or replace function public.book_snapshot_take(p_book uuid, p_name text, p_kind text, p_user uuid, p_keep uuid default null)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_data jsonb;
  v_id uuid;
begin
  if p_kind is null or p_kind not in ('manual', 'auto') then
    raise exception 'Unknown snapshot kind: %', p_kind;
  end if;
  select pg_catalog.jsonb_build_object(
    'format', 1,
    'book', pg_catalog.to_jsonb(b),
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) order by i.sort_key, i.id) from public.book_items i where i.book_id = p_book), '[]'::jsonb),
    'audiences', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(a) order by a.sort_order, a.id) from public.book_audiences a where a.book_id = p_book), '[]'::jsonb),
    'photo_tags', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(t) order by t.id) from public.book_photo_audiences t where t.book_id = p_book), '[]'::jsonb),
    'item_audiences', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(r) order by r.id) from public.book_item_audiences r where r.book_id = p_book), '[]'::jsonb),
    'item_texts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(x) order by x.id) from public.book_item_audience_text x where x.book_id = p_book), '[]'::jsonb)
  )
  into v_data
  from public.book_books b
  where b.id = p_book;
  if v_data is null then
    raise exception 'Book not found';
  end if;

  insert into public.book_snapshots (book_id, name, kind, summary, data, created_by)
  values (
    p_book,
    pg_catalog.left(pg_catalog.btrim(coalesce(p_name, '')), 120),
    p_kind,
    pg_catalog.jsonb_build_object(
      'items', pg_catalog.jsonb_array_length(v_data -> 'items'),
      'audiences', pg_catalog.jsonb_array_length(v_data -> 'audiences'),
      'photo_tags', pg_catalog.jsonb_array_length(v_data -> 'photo_tags'),
      'item_audiences', pg_catalog.jsonb_array_length(v_data -> 'item_audiences'),
      'item_texts', pg_catalog.jsonb_array_length(v_data -> 'item_texts'),
      'bytes', pg_catalog.octet_length(v_data::text)
    ),
    v_data,
    p_user
  )
  returning id into v_id;

  if p_kind = 'auto' then
    delete from public.book_snapshots s
    where s.book_id = p_book
      and s.kind = 'auto'
      and s.id is distinct from p_keep
      and s.id not in (
        select k.id from public.book_snapshots k
        where k.book_id = p_book and k.kind = 'auto'
        order by k.created_at desc, k.id desc
        limit 10
      );
  end if;
  return v_id;
end
$$;

-- ── Restore a snapshot ───────────────────────────────────────────────────────
-- One call is one transaction: everything is restored or nothing is. First an
-- automatic snapshot of the book as it is ("Before restoring ...") is taken;
-- its id is returned, so restoring it undoes the restore. Then the book's
-- settings, audiences, items, photo tags, page restrictions and custom page
-- texts are put back as the snapshot has them: rows it does not have are
-- deleted, rows it has are inserted or updated with every column it holds
-- (a column added after the snapshot keeps its value, or its default for a
-- row inserted again). Skipped, because they no longer exist: items whose
-- journal entry was deleted, tags whose photo was deleted; a hero photo or a
-- trip that was deleted is left empty. book_photos and photo files are never
-- touched.
create or replace function public.book_snapshot_restore(p_snapshot uuid, p_user uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_book uuid;
  v_name text;
  v_data jsonb;
  v_before uuid;
  v_row jsonb;
  v_items jsonb;
  v_audiences jsonb;
  v_tags jsonb;
  v_restrictions jsonb;
  v_texts jsonb;
  v_table text;
  v_rows jsonb;
  v_cols text;
  v_set text;
begin
  select s.book_id, s.name, s.data into v_book, v_name, v_data
  from public.book_snapshots s
  where s.id = p_snapshot;
  if v_book is null then
    raise exception 'Snapshot not found';
  end if;
  if coalesce((v_data ->> 'format')::int, 0) <> 1 then
    raise exception 'Unknown snapshot format';
  end if;
  -- One restore at a time per book.
  perform 1 from public.book_books b where b.id = v_book for update;
  if not found then
    raise exception 'Book not found';
  end if;

  v_before := public.book_snapshot_take(v_book, 'Before restoring "' || v_name || '"', 'auto', p_user, p_snapshot);

  -- Settings: the book row's columns the snapshot has, not its id, author or dates.
  v_row := v_data -> 'book';
  if v_row ->> 'trip_id' is not null and not exists (select 1 from public.trips t where t.id = (v_row ->> 'trip_id')::uuid) then
    v_row := pg_catalog.jsonb_set(v_row, '{trip_id}', 'null'::jsonb);
  end if;
  select pg_catalog.string_agg(pg_catalog.format('%I = r.%I', a.attname, a.attname), ', ' order by a.attnum)
  into v_set
  from pg_catalog.pg_attribute a
  where a.attrelid = 'public.book_books'::regclass and a.attnum > 0 and not a.attisdropped
    and a.attname not in ('id', 'created_by', 'created_at', 'updated_at')
    and v_row ? a.attname;
  if v_set is not null then
    execute pg_catalog.format(
      'update public.book_books b set %s, updated_at = now() from pg_catalog.jsonb_populate_record(null::public.book_books, $1) r where b.id = $2',
      v_set
    ) using v_row, v_book;
  end if;

  -- The rows to put back, without what no longer exists.
  select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into v_audiences
  from pg_catalog.jsonb_array_elements(v_data -> 'audiences') e
  where e ->> 'book_id' = v_book::text;

  -- Restored items are saved by the person restoring, now (realtime sends that on).
  select coalesce(pg_catalog.jsonb_agg(
    case
      when e ->> 'hero_photo_id' is not null and not exists (select 1 from public.entry_photos p where p.id = (e ->> 'hero_photo_id')::uuid)
        then pg_catalog.jsonb_set(e, '{hero_photo_id}', 'null'::jsonb)
      else e
    end || pg_catalog.jsonb_build_object('updated_by', p_user, 'updated_at', now())), '[]'::jsonb)
  into v_items
  from pg_catalog.jsonb_array_elements(v_data -> 'items') e
  where e ->> 'book_id' = v_book::text
    and (e ->> 'entry_id' is null or exists (select 1 from public.journal_entries j where j.id = (e ->> 'entry_id')::uuid));

  -- Audiences: the ones the snapshot does not have go (their tags, restrictions and texts with them). Names are
  -- unique per book, so the ones that stay take a placeholder name first and names can swap.
  delete from public.book_audiences a
  where a.book_id = v_book
    and not exists (select 1 from pg_catalog.jsonb_array_elements(v_audiences) e where (e ->> 'id')::uuid = a.id);
  update public.book_audiences a set name = a.id::text where a.book_id = v_book;

  -- Items: the ones the snapshot does not have go (their restrictions and texts with them).
  delete from public.book_items i
  where i.book_id = v_book
    and not exists (select 1 from pg_catalog.jsonb_array_elements(v_items) e where (e ->> 'id')::uuid = i.id);

  -- Tags, restrictions and texts are written again whole.
  delete from public.book_photo_audiences t where t.book_id = v_book;
  delete from public.book_item_audiences r where r.book_id = v_book;
  delete from public.book_item_audience_text x where x.book_id = v_book;

  -- Audiences and items: insert or update with every column the snapshot has.
  for v_table, v_rows in
    select v.t, v.r from (values (1, 'book_audiences', v_audiences), (2, 'book_items', v_items)) as v(n, t, r) order by v.n
  loop
    continue when pg_catalog.jsonb_array_length(v_rows) = 0;
    select
      pg_catalog.string_agg(pg_catalog.format('%I', a.attname), ', ' order by a.attnum),
      pg_catalog.string_agg(pg_catalog.format('%I = excluded.%I', a.attname, a.attname), ', ' order by a.attnum) filter (where a.attname <> 'id')
    into v_cols, v_set
    from pg_catalog.pg_attribute a
    where a.attrelid = ('public.' || v_table)::regclass and a.attnum > 0 and not a.attisdropped
      and exists (select 1 from pg_catalog.jsonb_array_elements(v_rows) e where e ? a.attname);
    execute pg_catalog.format(
      'insert into public.%I (%s) select %s from pg_catalog.jsonb_populate_recordset(null::public.%I, $1) on conflict (id) do update set %s',
      v_table, v_cols, v_cols, v_table, v_set
    ) using v_rows;
  end loop;

  -- Photo tags whose photo still exists, restrictions and texts whose item was put back.
  select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into v_tags
  from pg_catalog.jsonb_array_elements(v_data -> 'photo_tags') e
  where e ->> 'book_id' = v_book::text
    and exists (select 1 from public.book_audiences a where a.id = (e ->> 'audience_id')::uuid and a.book_id = v_book)
    and (
      (e ->> 'entry_photo_id' is not null and exists (select 1 from public.entry_photos p where p.id = (e ->> 'entry_photo_id')::uuid))
      or (e ->> 'book_photo_id' is not null and exists (select 1 from public.book_photos p where p.id = (e ->> 'book_photo_id')::uuid and p.book_id = v_book))
    );
  select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into v_restrictions
  from pg_catalog.jsonb_array_elements(v_data -> 'item_audiences') e
  where e ->> 'book_id' = v_book::text
    and exists (select 1 from public.book_audiences a where a.id = (e ->> 'audience_id')::uuid and a.book_id = v_book)
    and exists (select 1 from public.book_items i where i.id = (e ->> 'item_id')::uuid and i.book_id = v_book);
  select coalesce(pg_catalog.jsonb_agg(e), '[]'::jsonb) into v_texts
  from pg_catalog.jsonb_array_elements(v_data -> 'item_texts') e
  where e ->> 'book_id' = v_book::text
    and exists (select 1 from public.book_audiences a where a.id = (e ->> 'audience_id')::uuid and a.book_id = v_book)
    and exists (select 1 from public.book_items i where i.id = (e ->> 'item_id')::uuid and i.book_id = v_book);

  for v_table, v_rows in
    select v.t, v.r from (values (1, 'book_photo_audiences', v_tags), (2, 'book_item_audiences', v_restrictions), (3, 'book_item_audience_text', v_texts)) as v(n, t, r) order by v.n
  loop
    continue when pg_catalog.jsonb_array_length(v_rows) = 0;
    select pg_catalog.string_agg(pg_catalog.format('%I', a.attname), ', ' order by a.attnum)
    into v_cols
    from pg_catalog.pg_attribute a
    where a.attrelid = ('public.' || v_table)::regclass and a.attnum > 0 and not a.attisdropped
      and exists (select 1 from pg_catalog.jsonb_array_elements(v_rows) e where e ? a.attname);
    execute pg_catalog.format(
      'insert into public.%I (%s) select %s from pg_catalog.jsonb_populate_recordset(null::public.%I, $1)',
      v_table, v_cols, v_cols, v_table
    ) using v_rows;
  end loop;

  return v_before;
end
$$;

-- ── The panel is open ────────────────────────────────────────────────────────
create or replace function public.book_panel_seen(p_book uuid, p_user uuid, p_item uuid, p_view text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.book_panel_presence (book_id, user_id, item_id, view, seen_at)
  values (p_book, p_user, p_item, pg_catalog.left(p_view, 40), now())
  on conflict (book_id, user_id) do update
    set item_id = excluded.item_id, view = excluded.view, seen_at = excluded.seen_at;
$$;

-- The others with the panel open on this book now (seen in the last 90 seconds), by the server's clock.
create or replace function public.book_panel_others(p_book uuid, p_user uuid)
returns table (user_id uuid, item_id uuid, view text, seconds_ago integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.user_id, p.item_id, p.view, pg_catalog.floor(extract(epoch from now() - p.seen_at))::integer
  from public.book_panel_presence p
  where p.book_id = p_book
    and p.user_id is distinct from p_user
    and p.seen_at > now() - interval '90 seconds';
$$;

-- Signed-in household members only: no anon, no public.
revoke all on function public.book_snapshot_take(uuid, text, text, uuid, uuid) from public, anon;
revoke all on function public.book_snapshot_restore(uuid, uuid) from public, anon;
revoke all on function public.book_panel_seen(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.book_panel_others(uuid, uuid) from public, anon;
grant execute on function public.book_snapshot_take(uuid, text, text, uuid, uuid) to authenticated;
grant execute on function public.book_snapshot_restore(uuid, uuid) to authenticated;
grant execute on function public.book_panel_seen(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.book_panel_others(uuid, uuid) to authenticated;

-- Rollback:
--   drop function if exists public.book_panel_others(uuid, uuid);
--   drop function if exists public.book_panel_seen(uuid, uuid, uuid, text);
--   drop function if exists public.book_snapshot_restore(uuid, uuid);
--   drop function if exists public.book_snapshot_take(uuid, text, text, uuid, uuid);
--   drop table if exists public.book_panel_presence;
--   drop table if exists public.book_snapshots;
--   alter table public.book_books drop constraint if exists book_books_prices;
--   alter table public.book_books drop column if exists price_per_page, drop column if exists cover_price;
