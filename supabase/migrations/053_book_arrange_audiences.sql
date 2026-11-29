-- Book Builder: "Arrange photos to fit" (2026-11-29).
-- Run BEFORE deploying the build that uses it: book settings and every new
-- book write the new book_books column, and the book screens read it.

-- "Arrange photos to fit": on a page that gets a photo template
-- automatically, the photos may print in the slots that crop them least.
-- The stored order (book_items.photo_ids) never changes. Off for every book
-- made before this; the app creates new books with it on.
alter table public.book_books
  add column if not exists arrange_photos boolean not null default false;

-- Rollback:
--   alter table public.book_books drop column if exists arrange_photos;
