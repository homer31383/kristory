-- ════════════════════════════════════════════════════════════════════════════
-- 040: small thumbnails for journal and book photos.
--
--   entry_photos.thumb_path  400 px JPEG (quality 0.8) in kristory-photos at
--   book_photos.thumb_path   thumbs/<display path>, e.g.
--                            thumbs/2025-07-17/<uuid>.jpg and
--                            thumbs/book/<book_id>/<uuid>.jpg. Null until the
--                            thumbnail exists; screens then use the display
--                            copy.
--
-- Only these two nullable columns are added. No other column of
-- entry_photos changes, and RLS, policies and grants stay as they are
-- (table-level grants cover the new columns). Storage needs no change: the
-- kristory-photos policies are per bucket, so thumbs/ is covered.
--
-- Run BEFORE deploying the build that uses it: new journal and book photo
-- uploads write thumb_path and fail without the column. Safe to run twice.
-- ════════════════════════════════════════════════════════════════════════════

alter table public.entry_photos add column if not exists thumb_path text;
alter table public.book_photos add column if not exists thumb_path text;

-- Check: how many photos still need a thumbnail (Book settings > Generate thumbnails).
select 'entry_photos' as t, count(*) filter (where thumb_path is null) as missing, count(*) as total from public.entry_photos
union all
select 'book_photos', count(*) filter (where thumb_path is null), count(*) from public.book_photos;
