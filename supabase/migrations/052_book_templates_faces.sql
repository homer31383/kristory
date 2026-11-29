-- Book Builder photo templates, stage 1 (2026-11-29).
-- Run BEFORE deploying the stage 1 build: book settings writes the two new
-- book_books columns, every new book is created with them, and the book
-- screens read book_photo_faces when "Center crops on faces" is on.

-- "Use the new templates automatically": pages of photos with no words get
-- one of the photo templates. Off for every book made before this; the app
-- creates new books with it on.
alter table public.book_books
  add column if not exists auto_templates boolean not null default false;

-- "Center crops on faces": a photo nobody has cropped by hand is centered on
-- the faces found in it. Off for every book made before this; the app creates
-- new books with it on.
alter table public.book_books
  add column if not exists face_crops boolean not null default false;

-- Faces found in a photo by the on-device detector, once per photo. Book
-- layer only: the journal photo is never changed. One row per journal photo
-- (entry_photo_id) or per book photo (book_photo_id), never both.
-- faces: [{x, y, w, h, score}], each a fraction of the photo (0 to 1); an
-- empty array means the detector found none.
create table if not exists public.book_photo_faces (
  id uuid primary key default gen_random_uuid(),
  entry_photo_id uuid unique references public.entry_photos(id) on delete cascade,
  book_photo_id uuid unique references public.book_photos(id) on delete cascade,
  faces jsonb not null default '[]'::jsonb,
  detector text not null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint book_photo_faces_one_photo check (num_nonnulls(entry_photo_id, book_photo_id) = 1),
  constraint book_photo_faces_array check (jsonb_typeof(faces) = 'array')
);

alter table public.book_photo_faces enable row level security;
drop policy if exists household_only on public.book_photo_faces;
create policy household_only on public.book_photo_faces
  for all to authenticated
  using (public.is_household()) with check (public.is_household());

revoke all on public.book_photo_faces from anon, public;
revoke truncate, references, trigger on public.book_photo_faces from authenticated, anon, public;
grant select, insert, update, delete on public.book_photo_faces to authenticated;

-- Rollback:
--   drop table if exists public.book_photo_faces;
--   alter table public.book_books drop column if exists face_crops;
--   alter table public.book_books drop column if exists auto_templates;
