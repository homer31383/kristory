-- Book Builder Batch C item 13: photo capture times.
-- Run BEFORE deploying the item 13 build: new journal uploads write
-- entry_photos.taken_at, and book settings writes book_books.show_photo_times.

-- The camera's local capture time (EXIF), read from the original before resize.
-- New journal uploads only; existing photos stay null (no backfill).
alter table public.entry_photos
  add column if not exists taken_at timestamp without time zone;

-- "Show time on all photos" for a book; single photos override it in book_items.photo_ids.
alter table public.book_books
  add column if not exists show_photo_times boolean not null default false;

-- Rollback:
-- alter table public.entry_photos drop column if exists taken_at;
-- alter table public.book_books drop column if exists show_photo_times;
