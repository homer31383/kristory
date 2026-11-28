# The Kristory

> **Security source of truth:** read `D:\AI\Claude\SECURITY-STATE.md` before changing sign-in, keys, grants, RLS, storage or any public-facing page. It overrides anything in this file that says otherwise (PIN gates, user pickers, RLS off, anon grants, legacy anon or service_role keys, public tables).

A shared daily journal PWA for Chris and Krista. Both users write their own section for each day, attach photos, audio and video, tag items across categories, keep a book/media Library, track recipes, organize trips, record baby milestones, and plan a shared baby registry. The app also exposes:
- a separate baby feed at `/family` called **"The Babory"**: full view for the signed-in household, read-only view for extended family behind a server-checked family PIN;
- `/book`, the **Book Builder** (signed-in household only): printable 7 x 7 in books curated from the journal. See "Book Builder" under Architecture Patterns.
- `/shower`, the full shower page for a signed-in household member and a static "This page is closed" page for everyone else (also on its own custom domain), and the shower manager at `/shower/m` (sign-in required).

**Household lockdown (branch `household-lockdown`, 2026-10-20).** The app signs in with Supabase Auth (email + password, Chris and Krista only, sign-ups disabled). The PIN gates and the user picker are gone. `supabase/lockdown/2026-10-20_kristory.sql` (written, applied by hand) turns RLS on for every Kristory-owned table with a single `public.is_household()` policy, revokes anon, and makes both buckets household-only for listing and writes (public object URLs still work). Rollback: `2026-10-20_kristory_rollback.sql`. `2026-10-20_kristory_setup.sql` created `babory_family_links` for the old private-link feature; `2026-10-20_babory_pin.sql` drops it.

**Babory family PIN (branch `babory-pin`, 2026-10-20).** Run `supabase/lockdown/2026-10-20_babory_pin.sql` (rollback `..._babory_pin_rollback.sql`) BEFORE deploying the `babory-pin` build, and set `BABORY_SESSION_SECRET` on Vercel.

**TODO:** Order Up must move to sign-in or a narrow function, then drop the anon select policy on baby_profile (`baby_profile_anon_read`) and the anon column grant `select (name, birth_date)`, both added by the lockdown SQL. Until then, note that Order Up currently runs `select *` on baby_profile, which fails under the column grant until it asks for `name,birth_date` explicitly.

**Book builder (branch `book-builder`, 2026-10-30).** Run `supabase/migrations/034_book_builder.sql` BEFORE deploying the `book-builder` build: photo uploads write the new `entry_photos` columns and fail without them. `035_book_revoke_extra.sql` revokes truncate, references and trigger on `book_books` and `book_items` (already applied by hand on the live database; idempotent).

**Book Builder Batch B (branch `book-custom`, 2026-11-27).** Stage 1 (photo pages, Import photos per page, Make full page, five and six photo grids) needs no migration. Stage 2 (book-only text copy): run `042_book_text_copy.sql` BEFORE deploying: every book item save sends `book_items.text_copy` and fails without it. Stage 3 (per-page layouts, Review layout for several pages): run `043_book_page_layouts.sql` BEFORE deploying: every book item save sends `book_items.page_layouts`. Stage 4 (page breaks): run `044_book_page_breaks.sql` BEFORE deploying: every book item save sends `book_items.page_breaks` and `seg_captions`. Stage 5 (heading overrides for journal entries): run `045_book_heading_override.sql` BEFORE deploying: every book item save sends `heading_title`, `heading_date`, `heading_hide_date` and `heading_source_hash`.

**Books for anyone (branch `book-custom`, from `book-builder`, 2026-11-27).** Stage 0: run `supabase/migrations/036_book_settings.sql` BEFORE deploying: the app selects and writes the new `book_books` wording and theme columns. Stage 1: run `037_book_custom_pages.sql` BEFORE deploying and deploy right after it (it scales `book_items.sort_key` by 1000; an older build would draft new entries with the old, smaller keys). Author marks: run `038_book_author_marks.sql` BEFORE deploying: book setup and settings write `book_books.author_marks`, and a save fails without the column. Run `039_book_custom_show_date.sql` and `040_photo_thumbs.sql` BEFORE deploying the build that uses them: the editor saves `book_items.custom_show_date`, and every journal and book photo upload writes `thumb_path` (uploads fail without 040). Stage 2 (batch photo import, `/book/:bookId/import`) needs no migration. Add journal entries: run `041_book_added_by_hand.sql` BEFORE deploying: every book screen reads `book_items.added_by_hand` and fails without it.

**Registry retired (2026-10-20).** `/registry` is a static "This page is closed" page (`ClosedPage`), with no auth or database calls, no realtime and no nav entry. `src/views/Registry.tsx` and `src/registry/` were removed on 2026-10-21, so no `babylist_*` table is read or written at runtime.

**`STATE-SNAPSHOT.md`** (2026-10-17) is the code-verified reference for the full schema, every route, features, storage, and backup gaps. Keep it in sync when you change any of those.

## Tech Stack

- **Framework**: Vite + React 19 + TypeScript 5.9
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite` plugin) + CSS custom properties for theming
- **Backend**: Supabase (PostgreSQL + Storage + Auth email/password)
- **Data**: TanStack React Query v5 (`useQuery`, `useMutation`, `useInfiniteQuery`)
- **Routing**: React Router v6 with nested layout routes
- **Rich text**: Tiptap (starter-kit + placeholder)
- **Dates**: date-fns v3
- **PDF export**: jsPDF
- **Backup ZIPs**: JSZip
- **CSV**: papaparse is in `package.json` but `src/` no longer imports it (only untracked local recovery scripts use it); `ShowerManage` has its own CSV parser
- **QR codes**: qrcode (shower photo-upload QR)
- **EXIF**: exifr (bundled, only in the lazy book import chunk) reads capture dates
- **AI**: `@anthropic-ai/sdk` in Vercel serverless functions under `api/` (model `claude-sonnet-5`)
- **HTML sanitization**: DOMPurify
- **PWA**: vite-plugin-pwa with Workbox (skipWaiting + clientsClaim, auto-update)
- **Hosting**: Vercel (`vercel.json` has SPA rewrite for client-side routes)
- **Source control**: GitHub `homer31383/kristory` (private)

## Critical Rules — Read Before Editing

These rules have caused real bugs in the past. Follow them.

1. **Supabase nested queries MUST use explicit FK hints** with `!column_name` syntax. PostgREST returns a 400 error otherwise because most tables have multiple foreign-key paths.
   - Correct: `sections:entry_sections!entry_id(*, user:users!user_id(name))`
   - Wrong: `sections:entry_sections(*, user:users(name))`
   - Used in `useEntries.ts`, `useTrips.ts`, `useItems.ts`, `useRecipes.ts`, `useBaby.ts`, `useFamilyFeed.ts`.

2. **Photos resize to 1600px max edge, JPEG quality 0.85** before upload. See `resizeImage()` in `src/lib/helpers.ts`. Journal uploads go through `preparePhotoUpload()`, which also makes a 3000 px JPEG 0.9 print copy when the source is larger than 1600 px (book builder). The canvas dimensions use `Math.round(img.width * scale)`. Do not change to `Math.floor` or you will get off-by-one rendering glitches on certain devices.

3. **Auto-save debounce is 1.5 seconds** for journal entry editing (`DEBOUNCE_SAVE_MS` in `src/lib/constants.ts`). Do not lower this — Supabase will rate-limit you under sustained typing.

4. **PWA uses `skipWaiting: true` + `clientsClaim: true`** so users get updates on next reload. Do not change without coordinating — could leave users stuck on stale builds.

5. **Dates are local timezone, not UTC**. Stored as `YYYY-MM-DD` in `journal_entries.entry_date`, `tagged_items.item_date`, `baby_milestones.milestone_date`. Always parse with `parse(dateStr, 'yyyy-MM-dd', new Date())` from date-fns. Never use `new Date(dateStr)` directly — that interprets as UTC midnight and shifts the date by a day in many timezones.

6. **`categories.user_id` is NOT NULL**. Always pass the current user ID when creating categories (`useCreateCategory`).

7. **`tagged_items.entry_id` IS nullable** — standalone items (recipes, items added without a journal entry) have `entry_id = null` and use `item_date` instead. Don't assume an `entry_id` exists.

8. **Deploy is manual, run from the user's shell**. The user runs `npx vercel --prod` themselves from their terminal — do not run it from the agent shell unless explicitly asked. Same for `git push` — the user pushes from their Windows terminal.

9. **PowerShell uses `;` for command chaining, NOT `&&`**. The user is on Windows; if you give them a multi-step command, use `;` between commands (or hand them as separate commands).

10. **Family feed `published_at` should use the journal entry's date, NOT the share date**. When creating a `family_posts` row, set `published_at` from the linked entry's `entry_date` (`{entryDate}T12:00:00Z`). The feed timeline groups by entry date so the chronology reflects when things happened.

11. **No `www` subdomain on Vercel URLs**. The deployed origin is `https://the-kristory.vercel.app`. If you need to construct share links, use `window.location.origin` so it works in dev and prod.

12. **API functions use a named `export async function POST(req: Request)`**, never `export default`. The default export is the legacy `(req, res)` signature and Vercel ignores the returned `Response`. Each function also needs a `maxDuration` entry in `vercel.json`. `ANTHROPIC_API_KEY` is server-side only.

13. **Create tables with SQL, not the Supabase Table Editor.** After the household lockdown, a new Kristory table needs RLS enabled with the single policy `household_only ... for all to authenticated using (public.is_household()) with check (public.is_household())`, no anon grant, and `grant select, insert, update, delete ... to authenticated, service_role`.

14. **Tables subscribed to realtime need `REPLICA IDENTITY FULL`.** Without it, filtered DELETE events are dropped (see migration 021). Also don't use partial unique indexes as upsert targets.

15. **The agent can't run SQL.** It only has the browser key (`VITE_SUPABASE_ANON_KEY`, now an `sb_publishable_` key; PostgREST); after the lockdown that key alone can't read Kristory tables at all, so column probes need a signed-in token. The user runs every migration in the Supabase SQL Editor. Ship code that depends on a new column only after the user confirms the migration ran. To check, probe `GET /rest/v1/<table>?select=<col>&limit=1`: 200 means the column exists, 400 means it doesn't.

16. **The book has one editor: the Preview panel.** Every editing control for a book item (photos, crop, layout, caption, text, include, done, custom page fields, delete) lives in `ItemEditorPanel` (`src/book/editor/`), shown in `/book/:bookId/preview?edit=<item id>`. Add new editing controls to the panel, never to a second editor or a separate screen, and make them work in all three panel sizes: docked (1100 px and wider), the half sheet on a phone, and expanded. Link to it with `previewEditUrl()` from `src/book/editor/url.ts`.

## User IDs (Hardcoded References)

These UUIDs are referenced throughout production data — never regenerate them:

- **Chris**: `9df51388-65e8-44bf-bfad-65729744190b`
- **Krista**: `cab9d09c-0083-4ce1-aaf5-9a045d8a4315`

The `users` table was set up manually in Supabase; `033_hand_made_tables.sql` recreates it for a rebuild. The `USERS` constant in `src/lib/constants.ts` has empty `id` strings. At sign-in, `src/hooks/useUser.tsx` matches the Auth account's `user_metadata.name` ("Chris" / "Krista") to a `users` row by name; that row's id (not the Auth user id) is what every `user_id` column references.

## Design System

CSS custom properties defined in `src/index.css` under `:root` (light) and `html.dark` (dark). Components use inline `style={{ color: 'var(--text-primary)' }}` instead of Tailwind color utilities — this is intentional for theming. The `ThemeProvider` toggles `html.dark` based on the user's preference stored in `localStorage('kristory-theme')`.

### Light theme palette
- **Page background**: `#EDE6DE` (warm pinkish beige)
- **Card background**: `#F7F3EF`
- **Card border**: `#DDD5CB`
- **Text primary**: `#2C2522`
- **Text secondary**: `#8C8078`
- **Text muted**: `#B5ADA5`
- **Accent**: `#6B5CA5` (purple — also Chris's color)
- **Chris**: `#6B5CA5` (purple)
- **Krista**: `#D4708F` (pink)

### Baby accents (currently hardcoded, do not adapt to dark mode)
- `#FFF8E7` (warm cream) — milestone cards, baby widget
- `#F0C987` (warm yellow) — milestone borders
- `#F0FAF0` (mint) — baby tag pills

### Typography
- **Headings**: `'Playfair Display', serif` — section titles, view headers, "The Kristory" branding
- **Body**: `'Inter', sans-serif` — everything else
- Both loaded from Google Fonts (cached by Workbox CacheFirst)

## Database Tables

Before the lockdown SQL runs, all tables have RLS **disabled**. After it, every Kristory-owned table has RLS on with one household policy (the list is in the lockdown file); `users`, `categories`, the core `babylist_*` tables, `babylist_extension_tokens` and the Axiom tables are owned elsewhere and not locked by it. The schema lives in `supabase/migrations/001`–`032`. The full column-level schema is in `STATE-SNAPSHOT.md` §2.

**Not created by any migration here:**
- `users`, `baby_profile`, `baby_milestones`: created manually in Supabase. `033_hand_made_tables.sql` recreates them idempotently (with grants) for a fresh rebuild.
- The core `babylist_*` tables (`registries`, `people`, `catalog_items`, `catalog_tiers`, `custom_items`, `alternatives`, `picks`): created by the standalone Babylist / BabyRegistryExtension repo. That repo shares this database and its migration numbers collide with ours.
- `meals`, `meal_ingredients`, `grocery_categories`: owned by Axiom Tasks.
- The `categories.user_id` column exists live but is in no migration.

All migrations through `032` are applied in production (probed 2026-10-17). `034_book_builder.sql` (2026-10-30) also adds `entry_photos.width`, `height`, `print_path`, `print_width`, `print_height`. `035_book_revoke_extra.sql` is applied (by hand, before the file existed).

| Table | Purpose |
|---|---|
| `users` | Chris and Krista (manual, not in migrations) |
| `journal_entries` | One row per day, unique by `entry_date` |
| `entry_sections` | One row per (entry, user) — each user's prose for that day |
| `entry_photos` | Photos attached to a journal entry. `thumb_path` (040): 400 px thumbnail, null until made |
| `journal_media` | Audio/video clips on an entry (`kristory-media` bucket, `share_to_family` controls Babory visibility). Migration `031_journal_media.sql` |
| `categories` | Tag categories (Movies, Restaurants, Home Cooking, Baby, etc.) |
| `tagged_items` | Tagged items. Linked to an entry or standalone (recipes, books). Migration 030 added the Library/Books fields: author, status, format, dates, summary, themes, cover_url, favorite, hall_of_fame, isbn, etc. |
| `media_tags` / `tagged_item_media_tags` | Book subcategory tags (Fiction, Art, Memoir, …) and their junction (030) |
| `recipe_tags` | Pasta, Salad, Soup, etc. |
| `tagged_item_recipe_tags` | Many-to-many between tagged_items and recipe_tags |
| `tagged_item_participants` | Many-to-many between items and users (who participated) |
| `trips` | Trip with date range, optional cover photo and summary |
| `trip_entries` | Junction linking trips to journal entries |
| `baby_milestones` | Pregnancy/first-year milestones with optional notes/photos/entry link |
| `baby_profile` | Single row with name, due date, birth date, weight, length, `family_pin` |
| `baby_name_suggestions` | Names suggested via the family feed |
| `family_posts` | Baby updates shared to the family feed |
| `family_post_photos` | Which entry photos are visible in each family post |
| `babory_family_pin` | One row (`id = true`): scrypt `pin_hash`, `salt`, `version`, `updated_at`, `updated_by`. Service-role only (RLS on, no policies). `supabase/lockdown/2026-10-20_babory_pin.sql` |
| `babory_family_attempts` | Wrong-PIN counters keyed `ip:<hmac>`, `dev:<hmac>` and `*global*`. Service-role only. Same file, with the `babory_*` security-definer functions |
| `babory_family_lockouts` | One row per new lockout (`kind` 'device' or 'global'), pruned after 7 days. Service-role only. Same file |
| `book_books` | Book builder books: title (the books list name), `entry_source` ('journal', or 'none' for a book that starts blank; 037), `date_from`/`date_to` or `trip_id`, `include_authors` (both/chris/krista), `trim_size` ('7x7'), `bleed_in`, `page_limit` (140), `cover_choice` jsonb (photos, back quote, cover style; its old `title`/`subtitle` keys are no longer read). 036 adds the printed wording: `cover_title` (wordmark; null shows the title), `subtitle` (null or empty: no line), `byline` (default 'Chris & Krista', empty: none), `dedication` (page 3 when filled), `cover_date_line` (null: derived from the dates, empty: none), `theme` (default 'navy', no check). 038 adds `author_marks` ('badge_colors', 'colors' (default; every existing book), 'none'). Household RLS. Migrations 034, 036, 037, 038 |
| `book_items` | One row per (book, entry) or per custom page: `kind` ('entry' with `entry_id`, or 'custom' with `entry_id` null, enforced by a check), `sort_key` bigint, `included`, `done`, `split_authors`, `hero_photo_id` (entry_photos only; null when the hero is a book photo), `photo_ids` jsonb `[{photo_id, focal_x, focal_y, zoom, page, full}]` (`page`, `full`: photo pages placed by hand, Batch B stage 1, no migration; `seg`: the segment after a page break, 044) (first is the hero; crop keys left out at their defaults; book photos as `"b:<book_photos.id>"`), `hidden_text` jsonb `[{section_id, start, end, snippet, source_hash}]`, `text_copy` (042) jsonb `[{section_id, html, source_hash, hidden_before, updated_at, updated_by}]` (book-only text per author section), `page_layouts` (043) jsonb `[{seg, page, layout, of}]` (layouts picked by hand for pages after the first, and for the first page of segment 1 and up), `page_breaks` (044) jsonb `[{section_id, offset, snippet, source_hash}]` (page breaks in the book's text, in reading order), `seg_captions` (044) jsonb `[{seg, caption}]` (captions for segments after the first), `heading_title`, `heading_date` (text, null: the journal's), `heading_hide_date` (default false), `heading_source_hash` (045: a journal entry's book-only heading), `layout_override`, `caption_override`, `pin_side`, `updated_by`. Custom items (037): `custom_style` ('page' or 'chapter'), `custom_date`, `custom_title`, `custom_author` ('chris', 'krista', 'both', 'none'), `custom_body` (sanitized p/br/strong/em), `custom_show_date` (039, default true). `added_by_hand` (041, default false): picked on Add journal entries; the book shows it whatever its range or `entry_source`. Realtime, REPLICA IDENTITY FULL. Migrations 034, 037 |
| `book_photos` | Photos that belong to a book, never to the journal: `path` (1600 px), `print_path` (3000 px or null), `width`/`height`, `print_width`/`print_height`, `taken_at` (timestamp without time zone: EXIF local wall time), `original_name`, `original_size`, `content_hash` (SHA-256), `created_by`, `thumb_path` (040, 400 px or null). A duplicated book gets new rows pointing at the same files. Household RLS, grants to authenticated and service_role, no anon, truncate/references/trigger revoked. Migration 037 |
| `app_settings` | Key-value store: app_pin, last_backup_date, backup_reminder, backup_frequency, shower_guest_count |
| `baby_shower_event` | Single row: date/time/location/description/registry links + background presentation settings (007, 013–014, 023–027) |
| `baby_shower_guests` | Guest list, RSVP, plus-one, dietary, side L/B, invite/gift/thank-you tracking, jsonb address (007–008, 011, 015) |
| `baby_shower_tasks` / `_schedule` / `_helpers` / `_menu` / `_photos` | Shower prep checklist, day-of schedule, helpers, menu, guest-uploaded photos (009–010, 012, 016–017) |
| `babylist_item_states` / `_catalog_tier_overrides` / `_section_states` / `_extension_tokens` | Registry overlay tables added by this repo (019–022, 028). Core `babylist_*` tables come from the extension repo |

### Table grants (required since Supabase change, Oct 30 2026)

- Every new table in `public` must be granted explicitly in the same SQL that creates it, whether it's a migration file or run in the dashboard SQL editor. Since the household lockdown:
  `grant select, insert, update, delete on public.<table> to authenticated, service_role;` (no anon), plus RLS and the `household_only` policy.
- Migrations 001-033 still grant anon; the lockdown SQL revokes it.
- Never grant anon and never disable RLS on a new table. A table only the server touches gets `service_role` alone.
- If supabase-js returns "permission denied" on a table, check for a missing grant first, then check that table's RLS policy.
- To list public tables that are missing authenticated write access (anon is not supposed to have any):
  `select table_name from information_schema.tables t where table_schema = 'public' and table_type = 'BASE TABLE' and not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.table_name = t.table_name and g.grantee = 'authenticated' and g.privilege_type = 'INSERT');`

## Key Routes

| Route | View | Notes |
|---|---|---|
| `/` | redirect to `/journal` | Sign-in screen when signed out (`RequireAuth`) |
| `/journal` | `Journal` | Timeline, infinite scroll, baby widget, family feed link |
| `/journal/:date` | `EntryDetail` | Editor with photos, tagged items, trip, milestone, family share |
| `/photos` | `PhotoMemories` | Shuffled gallery of all entry photos (sign-in, no Layout) |
| `/explore` | `Explore` | "The Library": search, Hall of Fame, Currently Reading, category cards (`/library` redirects here) |
| `/library/books`, `/library/books/:bookId` | `Books`, `BookDetail` | Rich books list/detail, AI summary/themes, bookshelf scan |
| `/library/river`, `/library/:categoryId/river` | `LibraryRiver` | Cover collage (sign-in, no Layout) |
| `/lists` | `Lists` | Trips, Baby, category grid, suggested trips |
| `/lists/:catId` | `CategoryDetail` | Items in a category with filters |
| `/book-of-food` | `BookOfFood` | Recipe browser |
| `/recipes/:id` | `RecipeDetail` | Single recipe view/edit |
| `/items/:id` | `ItemDetail` | Single tagged item view/edit |
| `/on-this-day` | `OnThisDay` | Same date in previous years |
| `/trips/new` | `CreateTrip` | Trip creation form |
| `/trips/:id` | `TripDetail` | Trip detail with timeline, edit |
| `/baby` | `Baby` | Timeline / Milestones / Firsts / Names tabs, family share card |
| `/registry` | `ClosedPage` | Retired: static "This page is closed", no auth, no database calls |
| `/settings` | `Settings` | All settings + Backup & Restore |
| `/book` | `BookBuilder` | Book Builder: books list and new-book setup (Lists page card) |
| `/book/:bookId` | `BookReview` | Review contact sheet: photo strip on every row (hero first, up to 4 then "+N", warning icons on flagged photos, tap for Remove from book (undoable), Make hero, Adjust crop, Make full page (undoable); "+" adds the day's unused photos, or book photos on a custom page), page meter, filmstrip of spreads (desktop), quick skips, include/skip (swipe on phone), done, flags, Add page (at the start, at the end, or "+ Page" after any row: text page, photo page, chapter divider, dedication), Custom and Chapter tags, Edited for book tag, Select pages for a layout (one layout for the first page of several, only layouts that fit all of them, or Auto; undoable), Preview, Crops, Print and Settings buttons |
| `/book/:bookId/settings` | `BookSettings` | Book name, range, authors, page limit, and the printed wording (cover title, subtitle, byline, date line, dedication, author marks) with a live front cover, title page, dedication, back cover and inside page. Generate thumbnails (all journal and book photos without one). Delete book. Lazy, inside Layout |
| `/book/:bookId/preview` | `BookPreview` | Spread viewer (single pages on phone), scaled with a CSS transform; arrows, swipe, cover style A/B toggle (saved to `cover_choice.style`). The working screen for fixing pages: "Edit this page" under each page (or E for the focused page, Escape closes) opens the editor panel docked beside the spread from 1100 px wide, or a bottom sheet (about half the height) that keeps the page in view; tap a photo on a page to select it, drag the selected photo to move its focal point. `?page=N` opens the spread with page N and follows the current spread; `?edit=<item id>` opens the panel on that item (at its first page unless `page` is given) and `&photo=<id>` selects a photo. Panel header: Previous and Next entry (the spread follows), Entry 1/Entry 2 on a shared page, Expand (desktop: panel 60 percent wide, page shrinks beside it; phone: full-height sheet with a small page kept at the top) or Collapse, remembered for the session (`sessionStorage` `kristory-book-panel-expanded`), and Done. This is the book's only editor. Sign-in, no Layout |
| `/book/:bookId/print` | `BookPrint` | Every page as a 7 x 7 in sheet for Save as PDF in desktop Chrome; optional covers; `?test=effects` adds the effects test sheet. Sign-in, no Layout |
| `/book/:bookId/entry/:itemId` | `EntryRedirect` (`App.tsx`) | Old editor links: redirects (replace) to `/book/:bookId/preview?edit=<item id>`. The standalone editor screen was removed |
| `/book/:bookId/add-entries` | `BookAddEntries` | Add journal entries: date range (default the whole journal), entries with date, authors, words, photo count and thumbnails, search, author and tag filters, Select all in range, Clear, count; Add selected. Per day, "Move imported photos from this day into this entry's page" when that day has photo-only custom pages. Lazy, inside Layout. Opened from the review summary card |
| `/book/:bookId/import` | `BookImport` | Batch photo import: pick many photos, dates from EXIF, one custom photo page per day (optional 1 h or 3 h gap split), Photos per page (Auto, 1, 2, 3, 4, 6: each page split into even pages, 7 at 3 is 3, 2, 2), Undated pile, duplicate flags, storage estimate, upload 3 at a time with retry, cancel keeps finished ones and offers Remove these. Lazy, inside Layout. Opened from "Import photos" in the review summary card |
| `/book/:bookId/crops` | `BookCrops` | Every placed photo in its slot shape, flagged first; tap one to open the preview panel at that page with the photo selected. Sign-in, no Layout |
| `/family` | `FamilyFeed` | **"The Babory"** branding, no Kristory chrome; household sign-in, or the family PIN screen then the read-only feed when nobody is signed in |
| `/family/photos` | `FamilyPhotos` | Babory photo gallery; same access as `/family` |
| `/shower` | `ShowerRoute` | `BabyShower` for a signed-in household member (`is_household()` check, reads through their session); everyone else gets the static `ClosedPage` and no shower queries run. No sign-in prompt (sign in at `/shower/m`) |
| `/shower/m` | `ShowerManage` | Shower manager; household sign-in |

Every route except `/shower` (household check in `ShowerRoute`, no sign-in prompt), `/registry` and signed-out visits to `/family` is wrapped in `RequireAuth` (`src/components/RequireAuth.tsx`), which shows the sign-in screen (titled "The Babory" / "Shower Manager" on those routes) until a household member is signed in. Sign out is in Settings > Account; it removes all realtime channels and clears the React Query cache. The family routes still never query journal entries directly. `baby_profile.family_pin` still exists in the database but nothing reads it.

**Babory family PIN.** When nobody is signed in, `/family` and `/family/photos` show `FamilyPinScreen`. The PIN goes to `api/babory-unlock.ts`, which checks locks first (5 wrong tries per IP or per device in 15 minutes lock that key for 15 minutes; more than 30 wrong tries in an hour across all devices lock the page for an hour), then compares an scrypt hash with `timingSafeEqual`. Every failure, lockout or missing PIN is the same `401 {"error":"Wrong PIN"}`. A right PIN sets the `babory_session` cookie (httpOnly, Secure, SameSite=Lax, 30 days; `{v, exp}` signed with HMAC-SHA256 and `BABORY_SESSION_SECRET`). `api/babory-feed.ts` (GET) answers only for a valid cookie whose `v` equals the current PIN `version`, so changing the PIN signs every family device out; otherwise 401. It returns only the baby's name and dates, family posts, shared photos (public URLs), shared clips and milestone titles. `api/babory-signout.ts` clears the cookie. The household sets or changes the PIN in Settings > Family Feed (`FamilyPinControls` → `api/babory-pin.ts`, household-only). The PIN is exactly 4 digits, and the server rejects easy ones (`isWeakPin` in `api/_lib/babory.ts`): one digit repeated, runs by 1 up or down (0123…6789, 9876…3210, plus 7890 and 0987), and the baby's birthday as MMDD or DDMM (`birth_date`, or `due_date` while there is no birth date). Settings also shows device and page (global) lockouts in the last 7 days, from the service-only `babory_family_lockouts` table; `babory_register_failure` records one event per new lockout. Family viewers have no Names tab and no writes. Shared server code is in `api/_lib/babory.ts`.

**Custom domain:** on any hostname ending in `leahybernierbabyshower.com`, `App.tsx` serves only `/shower` (same `ShowerRoute`: shower page for the household, closed page for everyone else) and `/shower/m`; every other path redirects to `/shower`.

## Architecture Patterns

### Shared Journal
Each day has one `journal_entries` row. Each user gets their own `entry_sections` row per entry (keyed on `entry_id + user_id`). Sections are upserted on conflict. Chris and Krista write independently for the same date.

### Lazy Entry Creation
Entries are created on-demand when the user first types or uploads a photo. The `ensureEntry()` pattern in `EntryDetail.tsx` handles this.

### Cache Invalidation
React Query keys: `['entity']` for lists, `['entity', id]` for singles. Mutations invalidate related keys in their `onSuccess` callbacks. Trip mutations also invalidate `['suggested-trips']` and `['entries']`.

### Theming
CSS custom properties in `:root` (light) and `html.dark` (dark). Use `style={{ color: 'var(--text-primary)' }}` not Tailwind color classes.

### Collapsible Animations
The `collapsible-content` CSS class uses `grid-template-rows: 0fr/1fr` for smooth expand/collapse. Used in Journal timeline, Baby milestones, Family feed timeline.

### Photo Storage
Photos go to the public `kristory-photos` Supabase Storage bucket. URLs are built with `getStorageUrl(path)`.
- **Journal photos:** `{entry_date}/{uuid}.jpg`. They keep their original folder after "Change Entry Date".
- **Print copies:** `print/{entry_date}/{uuid}.jpg` (3000 px, JPEG 0.9), recorded in `entry_photos.print_path`. Only for uploads larger than 1600 px since migration 034. Deleting the photo removes both files. Not in the backup ZIP.
- **Thumbnails (040):** `thumbs/<display path>` (400 px, JPEG 0.8), e.g. `thumbs/2025-07-17/{uuid}.jpg`, `thumbs/book/{book_id}/{uuid}.jpg`, recorded in `thumb_path`. `preparePhotoUpload()` makes them from the original; journal and book uploads remove every uploaded file when a later step (thumbnail upload, row insert) fails. Older photos get one from Generate thumbnails in book settings (`src/book/ThumbBackfill.tsx`: 3 at a time, 3 tries each, cancel and resume, upsert to the fixed path, updates only `thumb_path` and only while it is null). Small images (review strip, add tray, filmstrip, editor trays) use `photoThumbUrl()` from `helpers.ts`, falling back to the display copy. Pages, crops and print never use thumbnails. Deleting a photo removes its thumbnail too.
- **Book photos:** `book/{book_id}/{uuid}.jpg` (1600 px) and `print/book/{book_id}/{uuid}.jpg` (3000 px, when the original is larger), rows in `book_photos` (`uploadBookPhoto()` in `useBooks.ts`: both files first, then the row; a failure removes what was uploaded). Deleting a book removes a file only when no other `book_photos` row (a duplicate) uses it. Display copies are in the backup ZIP under `photos/`.
- **Shower:** `shower-photos/{uuid}.{ext}` (guest uploads, full resolution), `shower/background.jpg`, `shower/tile.jpg`, and `gifts/{guest_id}.jpg`.

The bucket's storage policies are not in any migration.

### AI Functions (`api/`)
- `parse-ingredients` (Save as Axiom Meal)
- `scan-recipe` (vision, 1–5 pages)
- `scan-bookshelf` (vision)
- `book-ai` (summary / themes / classify)

All use `claude-sonnet-5`, need `ANTHROPIC_API_KEY`, and have `maxDuration` 60/60/60/30 respectively.

`babory-unlock`, `babory-feed` and `babory-signout` serve the family PIN flow and don't need a household session (the PIN and the signed cookie are their credentials); `babory-pin` is household-only. Every other function starts with `verifyHousehold(req)` from `api/_lib/household.ts` (import it as `./_lib/household.js`). It reads `Authorization: Bearer <access token>`, validates it at `/auth/v1/user`, then looks the user up in `household_members` with `SUPABASE_SERVICE_ROLE_KEY`. It uses plain fetch, not supabase-js (2.98 would send a key as Bearer), so an `sb_secret_...` key only ever goes in the `apikey` header; legacy JWT keys (now disabled) would also get a Bearer header. Needs `SUPABASE_URL` (or `VITE_SUPABASE_URL`) and `SUPABASE_SERVICE_ROLE_KEY` on Vercel. Browser callers build headers with `apiHeaders()` from `src/lib/supabase.ts`.

### Registry (retired, code removed)
`/registry` renders `ClosedPage`. The registry code (`src/registry/`, `src/views/Registry.tsx`) was removed on 2026-10-21. The `babylist_*` tables and their migrations are untouched.

### Book Builder
A book is a layer of decisions on top of the journal; it never edits entries, sections or photos (it only fills in `entry_photos` size metadata).
- **Pages are never stored.** `paginate()` in `src/book/paginate.ts` computes them from the items every time, for every screen. Page 1 is a right page. It adds a title page, a chapter opener per trip (always on a right page, blank inserted when needed), blanks for `pin_side`, and a trailing blank so the count is even. Two short photo-less days share a `two-quiet` page. Overflow text and photos continue on extra pages.
- **Layout catalog** is `src/book/catalog.ts`: layout ids, slot rectangles (px on the 672 px page, used for the DPI check and the review thumbnails), text box, tone, and the layout choice. `rankLayouts()` lists every layout that suits a page, best first, by photo count, orientation (portrait-heavy means more than half portrait) and word count, and never lists a layout with more photo slots than photos: milestone first for milestones; 0 photos text-day only; 1 photo full-bleed (no words), then by room for the words (navy-panel 45, navy-frame or navy-top 80, split-day or text-day); 2 photos band-text (portrait-heavy) or two-authors; 3 photos navy-trio, photo-day (all landscape) or grid-day; 4+ navy-trio or white-mosaic; photos placed by hand (`LayoutNeeds.grids`) also get `white-five` (5) and `white-six` (6+), which automatic layout never uses, so older books do not change. With `grids`, `chooseLayout()` only swaps to a layout that holds as many photos, so a page placed by hand never spills onto an extra page. `chooseLayout(needs, avoid)` takes the best one that differs from the page before, so two consecutive pages never get the same automatic layout. Exceptions: a day with no photos has only text-day, text continuation pages are always text-day, and a manual `layout_override` is used as is. Two `two-quiet` pages are never paired back to back. `MANUAL_ONLY_LAYOUTS` (`mid-arch`) is never picked automatically, only by hand (phase 2 picker).
- **Layout components** are in `src/book/layouts/`, one per design file in `docs/book-layouts/` (the `.dc.html` files are the source of truth; do not restyle). Each renders a 672 x 672 px page (7 in at 96 px per inch). `TwoQuiet`, `Blank` and `Dedication` are derived pages with no design file. `Main`/`BackCover` are cover option A, `CoverScript`/`BackScript` option B. Shared pieces are in `parts.tsx` (components) and `style.ts` (padding, rule colors, `splitWordmark`, `lengthScale`). `index.tsx` maps layout ids to components (`BookPageView`, `BookCoverView`).
- **Themes:** colors, shades, mats, page backgrounds and the default cover style come from the book's theme, never from a module constant. `src/book/tokens.ts` has `THEMES` (only `navy` so far), `bookTheme(id)` (unknown ids get the default) and `useBookTheme()`, which returns `{ color, shade, mat, bg, coverStyle }`. Every layout starts with `const { color: COLOR, ... } = useBookTheme()`; there is no exported `COLOR`. `BookPageView` and `BookCoverView` set `BookThemeContext` from `cover.theme`; the review, editor and crops screens wrap their thumbnails in it too. A new theme is one more `makeTheme(...)` entry filling every color role of `BookPalette`; no layout changes. Fonts (`FONT`) and sizes (`TYPE`) are shared by all themes, so text fitting measures in the default theme. Do not put color literals in a layout.
- **Printed wording** (`bookWording()` in `src/book/cover.ts`, into `CoverData`): the wordmark is `cover_title` (else the book's title), set by `splitWordmark()`: a leading "The" small above, the first letter as the big gold initial, the rest beside it, stepped down for long titles (`lengthScale`). Existing books were set to 'The Kristory' by 036, so they print as before. Covers, title page and back covers read `title`, `subtitle`, `byline` and `dateLine` from `CoverData`; empty values print nothing. The date line comes from `bookDateLine()` in `layouts/cover.ts` (exact days up to a month, then months, whole years as years) unless `cover_date_line` overrides it. New books store `cover_title` explicitly (default: the title typed in setup), so renaming a book never changes its cover. The same fields and a live preview are in book setup and the settings screen (`src/book/WordingForm.tsx`).
- **Author marks** (`book_books.author_marks`, 038; `AuthorMarks`, `authorMarks()`, `AuthorMarksContext` in `tokens.ts`): 'badge_colors' prints the C and K header badges and each author's colored rule; 'colors' (default) prints only the rules; 'none' prints no badges and the neutral rule for everyone (and neutral cover dots on cover A). `paginate()` leaves `page.badges` empty unless 'badge_colors', so the fitter and every thumbnail follow; `TextBlocks` reads the context for the rule. `BookPageView` and `BookCoverView` set the context from `CoverData.marks` (from `bookWording()`). `custom_author` only changes the rule color (and the badge under 'badge_colors'). Setup and settings show it with a live inside page (`samplePage()` in `WordingForm.tsx`). Duplicate copies it (whole row).
- **Review photo strip** (`src/book/ReviewPhotos.tsx`): thumbnails are the display copy at a fixed 48 px with `loading="lazy"` and `decoding="async"`, no Supabase image transformations. Per-photo flags come from `photoFlagsByItem()` in `paginate.ts` (DPI and crop loss where the photo landed, and duplicates). Changes save `photo_ids` and `hero_photo_id` (`heroIdFor`) through `useUpdateBookItems`, like the editor (realtime, last save wins). Rows use `content-visibility: auto` and a memoized `EntryRow` instead of a virtual list.
- **Missing fields are empty, never a crash:** every wording and size helper (`bookWording`, `wordingOf` in `cover.ts`, `splitWordmark`, `lengthScale`, `trimInches`, `dateRangeLabel`, `bookDateLine`) takes undefined and null and treats them as empty, through `cleanText()` in `src/book/str.ts`. Never build a stand-in `Book` with `as unknown as Book`: type it in full (see `SAMPLE_BOOK` in `WordingForm.tsx`) so a new column it lacks fails the build, not the screen.
- **Error boundaries and stale chunks:** every lazy book route sits in `ErrorBoundary` (`src/components/ErrorBoundary.tsx`: message plus Reload) inside `Lazy` in `App.tsx`, and each wording preview tile in `PreviewBoundary`. Book screens load with `lazyRetry()` (`src/lib/lazyRetry.ts`): a chunk that fails to load is retried once, then the page reloads once (session flag) to pick up a new deploy.
- **Dedication:** when `book_books.dedication` is filled in, `paginate()` adds a blank page 2 and the `dedication` page on page 3 (a right page). One per book.
- **SVG defs** (`bk-wc`, `bk-ink`, `bk-sk1`, `bk-sk2`, `bk-sprig`, `bk-leaf`) are in `BookDefs.tsx`. Mount `<BookDefs />` once per screen that shows pages; it is a 0 x 0 svg, not `display: none`, or Chrome drops the filters.
- **Text fitting:** `src/book/fit.tsx` renders the page's own layout offscreen (`renderToStaticMarkup`, photos as empty boxes via `MeasureContext`) and binary-searches how many words fit in its `[data-fit-box]`. It runs after the book fonts load (`useTextFitter`); until then `paginate()` uses word estimates. Text that does not fit continues on `text-day` pages, except a leftover of 40 words or fewer: the page's body type is set smaller (14.5, 14, then 13.5 px, the floor) until it all fits (`BookPage.textScale`, applied by `TextBlocks` through `TextScaleContext`). Only when 13.5 px is not enough does the text continue. The folio (page number) keeps at least 16 px (`TYPE.folioGap` in `tokens.ts`) between it and the content above on every layout: `Folio` in `parts.tsx` carries it as top padding inside the `[data-fit-box]`, so the fitter counts it and text steps down or continues instead of using that space. The page header uses the design's styles; the date never wraps and the weekday drops below it in narrow columns.
- **Shared hook:** `useBookPagination(bookId, draft?)` (`src/hooks/useBookPagination.ts`) gives review, editor, crops, preview and print the same item views, pages and cover data (`src/book/cover.ts`: `cover_choice` first, else the first and last heroes and the last sentence).
- **Print:** `src/book/print.tsx` adds `@page { size: 7in 7in; margin: 0 }` only while the print route is mounted; each `.book-sheet` has `print-color-adjust: exact` and a page break after it (not after the last). `usePrintReady` waits for `document.fonts.ready` and every image before setting `data-book-ready="true"` and enabling Print. Photos use `print_path` when present. Chrome rasterizes every SVG and CSS filter (watercolor sprigs, the cover K outline, the faint cover photo) at 300 ppi; blend modes, gradients, text stroke and `object-fit` stay vector. Book fonts are self-hosted static TrueType files in `public/fonts/book/` (Lora 400, 500, 600, italic 400 and Great Vibes, SIL OFL), declared in `src/book/fonts.css`, so the PDF embeds them as TrueType; Google's variable Lora embedded as Type 3. index.html no longer loads Lora or Great Vibes from Google. The PDF has no bleed yet (phase 4).
- **Lazy loading:** `App.tsx` loads the four book screens with `React.lazy`, so the layouts, the fitter, `react-dom/server` and the book fonts CSS stay out of the main bundle.
- **Flags never remove anything:** no photo, over 180 words, DPI under 200 (soft) or 150 (hard), crop loss over 40% (soft) or 65% (hard), duplicate photo, text changed since a passage was hidden, journal changed since a book-only copy was made ("Journal changed since you edited", hard), per-page layouts paused ("Page layouts paused", hard), a page break that lost its place ("Page break lost its place", hard, also on the Review row), a heading override made before Change Entry Date moved the entry ("Journal changed since you edited", hard, the same flag as a text copy). DPI and crop loss are read at each photo's current zoom and focal point (`photoReadings()` in `paginate.ts`), from the print copy's size when there is one, with bleed on edges a slot touches.
- **Crops** (`src/book/crop.ts`): per photo per book item, stored on `photo_ids`; the journal photo is never changed. `zoom` 1 fills the slot (cover, the default), 0 shows the whole photo (contain), geometric in between. The focal point works like object-position and stays in view; an axis where the photo is smaller than the slot is centered. Below fill the photo sits on a mat in the page color (`MAT` in `tokens.ts`: white with a thin edge on white and pale pages, navy with a white edge on dark ones, from `matTone()` in `catalog.ts`), drawn by `Photo` in `parts.tsx`. `CropControl` is the shared control (focal tap or drag, zoom slider, DPI and crop readouts, Reset).
- **Page contexts** (`layouts/measure.ts`): `PageContext` (`textScale`, `mat`), set by `BookPageView`; `PhotoSourceContext` is `'print'` (default, uses `print_path`) or `'screen'` (display copy; the editor, crops, preview and `ScaledPage`).
- **Editor rules:** the editor (the preview panel) keeps a local draft of `photo_ids`, `hero_photo_id` (always `photo_ids[0]`), `hidden_text`, `text_copy`, `page_layouts`, `layout_override` and `caption_override`, autosaves 700 ms after the last change and on leaving or hiding the page; include and done save at once. Pages are computed with this item's crops stripped and the crops applied to its pages afterwards, so a crop drag does not repaginate. When a refetch brings someone else's save, a banner offers "Load their version" or "Keep mine" (last save wins). Hiding text snaps to whole words and rewrites the section's ranges against the current text (helpers in `src/book/editing.ts`); "Accept new text" re-anchors them after a journal edit. Photos added from other days get their size measured and saved. The layout picker lists Auto, `rankLayouts()` and, for one photo, `mid-arch`.
- **Photo pages** (`src/book/photoPages.ts`, Batch B stage 1, no migration): slots in `photo_ids` may carry `page` (0 is the item's first page, 1, 2 ... are photo pages after its text, in order) and `full` (made with Make full page: alone on its page, printed `full-bleed`). An item with no `page` on any slot is laid out automatically as before; the first hand edit converts it with `materialize()` from where its photos print now, so nothing jumps. `paginate()` puts page 0 on the first page (an empty page 0 is skipped when the item has no words), text continuation pages next, then each later page (more photos than its layout holds overflow onto the next page). Operations: `makeFullPage`, `splitAt` (this photo and the ones after it start a new page), `mergeWithNext`, `movePhoto` (end of the previous page, start of the next one; past the text it makes a new photo page), `addToItem` (onto a neighbouring item), `splitFirstPage` (layout picker). `withCrop()` and `withoutCrops()` (through `placementOf()`) keep `page`, `full` and `seg`. A photo page is a custom page with no title and no words (`isPhotoPage`); one emptied by a move or merge is deleted only after both items are saved (`PageTools.crossSave`: other item, then this item via `draft.commit()`, then the delete). Add journal entries drops `page`/`full` from photos it moves in (an automatic entry stays automatic).
- **Editor modules** (`src/book/editor/`, the preview panel's code; the only editor): `useItemDraft(bookId, itemId | null)` holds the draft, the 700 ms autosave (also flushed when the edited item changes and when the page is hidden), the theirs/mine banner state, `structural` (the draft without crops, passed to `useBookPagination`), `crops`, `setCrop` and `setFlag` (include and done, saved at once). `ItemEditorPanel` renders, in order: banners, the item's flags, `PhotoSelector` (the item's photos, the selected one outlined in gold), `CropPanel` for the selected photo directly below it, layout picker, caption, include and done, the hide-text view or the custom page fields, Add photos, then Delete for a custom page (`onDeleted` closes the panel). After the crop comes `PageTools` ("This page": Split page here, Merge with next page, Move to previous page, Move to next page, Make full page with an 8 second `UndoToast`); a move off this item's first or last page goes onto the neighbouring entry or custom page (never a chapter or a shared page), and Merge across items only takes a photo page. The layout picker lists, under "Split into 2 pages", layouts with fewer slots than the first page has photos; picking one sets the layout and moves the rest to a new page after it. With photos placed by hand, an added photo joins the selected photo's page. `parts.tsx` has the pieces; `url.ts` has `previewEditUrl()`. Review rows' Edit, a new page from Add page, the Crops screen and old entry links all open the panel.
- **Preview editing** (`BookPreview.tsx`): the panel is lazy (`lazyRetry`), so the preview loads no editor code until a page is edited. The edited item's pages get its unsaved crops with `applyCrops()`, so dragging never repaginates. `Photo` in `layouts/parts.tsx` carries `data-photo-id`; a tap on a photo finds its item from the page's `itemIds` and their `photo_ids` (a `two-quiet` page offers Entry 1 and Entry 2 in the panel header) and selects it. The selected photo gets a gold outline and `touch-action: none` from an injected rule, so only it captures touch; elsewhere the page still scrolls and swipes. Dragging uses pointer events with pointer capture: the focal point moves by the pointer delta over the overflow from `photoBox()` (the photo follows the finger), clamped 0 to 1, through the same `setCrop` as the crop control. A touch that starts on the selected photo does not turn the spread. Realtime is on (`useBookItemsRealtime`).
- **Hidden text** offsets point into the section's plain text from `sectionPlainText()` (`src/book/text.ts`); keep that function deterministic or saved offsets break. `source_hash` is FNV-1a of that text. When it no longer matches, the snippet is looked up again and the item is flagged.
- **Per-page layouts** (043, `book_items.page_layouts`, `src/book/pageLayouts.ts`, UI in `src/book/editor/PageLayouts.tsx`): the item's first page keeps using `layout_override`; each later page can have its own layout, stored as `{seg, page, layout, of}`: `seg` the segment (0 until page breaks), `page` the page's 0-based position in the segment, `of` the segment's page count when it was picked. Only a photo page (photos, no words, `isPhotoOnlyPage`) takes one: text continuation pages are always Text day, and `photoPageOptions()` lists only layouts that hold all the page's photos, so a pick never changes the count. `paginate()` applies the picks after placing the item (`applyPageLayouts()`) and records `layoutsByItem` (count, applied, paused). A pick is paused (not printed; the page keeps its automatic layout) when the count differs from `of` (Edit text, a photo move, split or merge, a first-page layout that changes how text flows, photos added or removed) or when the page at that position no longer takes the layout; the item gets the hard flag "Page layouts paused". An item placed on a shared quiet page has all its picks paused. The panel's layout picker works on the page of the selected photo: "Layout: page N of M in this entry"; page 1 uses `LayoutPicker` (layout_override), later photo pages `PageLayoutPicker` (Auto plus the options, saved with `setPageLayout`). `PausedLayoutsBanner` says what changed and offers "Use them on the same page numbers" (first shows, in plain words, that each layout goes on whatever is now at its page number, what each page now holds, and thumbnails of those pages after applying; then Apply: `reusePaused()` keeps the ones that fit, counted against the new count, and clears the others) or "Clear them" (`clearPaused()`). Picks compare by value, not identity (the draft is a JSON copy). Review: "Select pages for a layout" shows a checkbox per row (not chapters) and a bar fixed at the bottom (`LayoutSelectionBar`, `src/book/LayoutSelection.tsx`) with Auto and `sharedFirstPageOptions()`: the layouts that fit the first page of every selected item (`firstPageOptions()`, the same list the panel's first-page picker uses). Applying writes `layout_override` on all of them in one update; Undo restores each item's own value. Backup exports `page_layouts`; the rebuild SQL has the column and its array check.
- **Page breaks** (044, `book_items.page_breaks` and `seg_captions`, `src/book/breaks.ts`, UI in `src/book/editor/PageBreaks.tsx`): the panel's "Page breaks" section (after Text) shows the book's text with a small + at every paragraph or sentence start (`breakPoints()`: after . ! or ?, with any closing quote, or after a newline; a later author section also at its start; never inside a word or inside a hidden passage); tapping one offers "Start a new page here" (`addBreak()`). Break i starts segment i + 1; segment 0 is the text before the first break. A break is `{section_id, offset, snippet, source_hash}` against the section's active text (the book-only copy when there is one, else the journal text; plain text from `sectionRich()`): exact when the hash matches, else found again by its snippet (the 40 characters after it), at a word start, nearest the old offset (`resolveBreak()`); not found, it is lost: not used, the item gets the hard flag "Page break lost its place" (panel and Review row), its segment's text joins the segment before, its photos print after that segment's photos, its picks pause and its caption is not printed; the panel lists it with Remove. Save for book, Revert and Take the journal's re-anchor the section's breaks to the new text (`reanchorBreaks()`; a lost one is kept as it was). `buildItemView()` gives `breaks` (`resolveBreaks()`: applied, lost) and `segments` (`splitSegments()`: tokens cut at the breaks; tokens carry `at`, their offset in the plain text). `paginate()` places each segment like an entry of its own (`placeSegment()`): its photos (slots with `seg`, none means 0; placed by hand per segment), its first-page layout (segment 0: `layout_override`; later segments: `page_layouts` `{seg, page: 0}`, always applied), its caption (`segCaption()`: segment 0 `caption_override`, later `seg_captions`), text continuation and photo pages; pages carry `seg` and `segPage`, and `applyPageLayouts()` runs per segment (`PageLayoutState.counts` per segment). A later segment with no words and no photos prints nothing. An item with breaks never shares a quiet page; chapter openers and the even page count work as before. Panel: the selected photo's segment decides "This page", the layout pickers ("page N of M in part K of this entry") and the caption ("Caption: part K"); PageTools works inside the segment (`inSeg()`-style) and Move to previous or next page at a segment's edge moves the photo into the neighbouring segment; moves onto another item never carry `seg` and are not offered onto an item with breaks. Split into 2 pages is not offered once an item has breaks. Removing a break (confirmed) merges its segment into the one before (`removeBreak()`: its photos after that segment's, as photo pages when either is placed by hand; its picks and caption dropped; later segments renumbered). Every change is a draft edit saved by `writeItemPatch()` (book_items only; last save wins; realtime unchanged). Duplicate copies both columns; backup exports them and each slot's `page`, `full` and `seg`; the rebuild SQL has both columns and their array checks.
- **Heading overrides** (045, `book_items.heading_title`, `heading_date`, `heading_hide_date`, `heading_source_hash`, `src/book/heading.ts`, UI in `src/book/editor/Heading.tsx`): journal entries have no title; their printed heading is only the date ("July 1" in script, the weekday beside it). The panel's "Heading" section (journal entries only, between "In the book" and Text) has Title (empty, with a placeholder saying journal entries have none; empty means no title and stores null), Date line (seeded with the date as it prints under a title, `journalDateText()`, e.g. "October 10, 2026"; typing that text back stores null; empty prints no date), Hide date, "Revert to journal title" and "Revert to journal date" (line and Hide date). `withHeading()` records `heading_source_hash` (`journalHeadingHash()`: the entry date hashed) with the first override, keeps it while overrides remain and clears it when none is left. When Change Entry Date moves the entry the hash no longer matches: the hard flag "Journal changed since you edited" (panel, Review row) and a notice with Keep mine (`keepHeading()`: rebases the hash) or Take the journal's (`takeJournalHeading()`: clears all four). Typing autosaves with the draft; Reverts, Keep mine and Take the journal's save at once (`draft.commit()`); every save goes through `writeItemPatch()` (book_items only). `buildItemView()` gives `heading` (`headingView()`: title, dateLine, edited, changed; plain for custom pages). Pages carry `heading` (the title) and `dateLine` (null: the date; '' none; text replaces it) on every page of the entry and on its half of a two-quiet page; `headerText(entryDate, heading, dateLine)` prints the title large with the date line beside it, or the date line alone (no weekday), or nothing when the date is hidden and there is no title (`EntryHeader` returns nothing, as for custom pages). Typed text wraps and steps down like a custom title. MidArch's line and the Milestone date line follow the same rules. The fitter's cache key includes `dateLine`. Word counts are body text only and do not change. Review rows show the title (date beside it), `prints "..."` or `date hidden`, and "Edited for book" when either is overridden. Duplicate copies all four columns; backup exports them; the rebuild SQL has them.
- **Book-only text copy** (042, `book_items.text_copy`, `src/book/textCopy.ts`, UI in `src/book/editor/TextCopy.tsx`): "Edit text" under a section in the panel's Text section switches the panel to the expanded size (restored afterwards) and opens `RichTextEditor` seeded with the text as the book prints it now (`tokensToHtml()` of the visible tokens, hidden passages left out); Save for book stores the sanitized HTML (p/br/strong/em) per author section with `source_hash` (hashText of the journal plain text) and a snapshot of that section's hidden ranges in `hidden_before`. The section's ranges stay in `hidden_text`, unused while the copy exists, so "Revert to journal text" just deletes the copy and `hidden_text` is exactly as before (same array and order; if the section's ranges were changed meanwhile they are replaced by `hidden_before` as stored). `buildItemView()` gives each section `text` (the copy's plain text when there is one, else the journal's), `journalText`, `copy` and `journalChanged`, and the item `edited` and `copyChanged`; tokens, word counts, flags, the fitter and every page read the copy. A copied section shows the "Edited for book" tag (also on its Review row), its text, Edit text, Compare with journal (side by side) and Revert (confirmed). When the journal text changed after the copy, the banner "Journal changed since you edited" shows the comparison with Keep mine (`keepCopy`: rebases `source_hash`) or Take the journal's (same as Revert). Each action saves at once through `draft.commit()`; all item saves go through `writeItemPatch()` (`src/book/itemWrites.ts`), which only updates `book_items`. The journal is never written. Custom pages have their own text and no copy. Backup: data.json exports `text_copy` per item; the rebuild SQL has the column and its array check.
- **Duplicate book** (books list, `useDuplicateBook`): copies the `book_books` row as "Copy of ..." (pinning `cover_title` first), every `book_photos` row (new ids, same files; `b:` ids in items and `cover_choice` remapped) and every `book_items` row including custom pages, with `done` reset; included, photos, crops, hidden text, book-only text copies (`text_copy`), per-page layouts (`page_layouts`), layout and caption overrides carry over (`duplicateItemRow()` in `src/book/itemWrites.ts`). Journal tables are never copied or written. Any failure deletes the new book, so nothing half-made is left.
- **Custom pages** (`kind` 'custom', `src/book/custom.ts`): book-only pages, never in the journal, the Babory or `/family`, and never written to a journal table. `customEntry()` in `model.ts` gives them a stand-in entry (date `custom_date`, one section `custom:<item id>` from `custom_body`, no tags or trip) so the editor, layout picker, crops, flags, done and realtime work as for entries. They print whatever the book's author setting; `custom_author` only sets the header badges ('none': no badge; null author rules are neutral). A title shows in the header in place of the date. `custom_show_date` false ("Show date on page" off) keeps `custom_date` for ordering but prints no date: the title alone, or no header at all when there is no title (`EntryHeader` returns nothing; under badge_colors a slim badge row stays). FullBleed, NavyPanel and MidArch use the same `headerText()` from `parts.tsx`. Journal entries always print their date. `custom_style` 'chapter' prints the opener layout on a right page with its title, date and first photo, and becomes the folio label after it. Custom items never open or end a trip, never pair on a `two-quiet` page and are never caught by "Skip short days"; an empty custom page gets an "Empty page" flag instead of "No photo". The Dedication choice in Add page opens the book settings (one dedication per book).
- **Order:** `sort_key` alone. Entries are yyyymmdd * 10000 (`dateSortKey`; 037 scaled the old * 10 keys). A custom item takes a key between its neighbours (`placeKey`), staying inside its day's span when it follows a dated item; giving it a date moves it after that day's items (`keyForDate`, saved at once). When no integer is left between neighbours, the custom items between the two surrounding entries are respaced; entries never move.
- **Book photo ids:** `photo_ids` and `cover_choice` hold journal photos as bare uuids and book photos as `"b:<id>"` (`bookPhotoKey`, `isBookPhotoId`, `bookPhotoAsPhoto` in `model.ts`). `useBookPagination` adds the book's `book_photos` to `photoById`. "Replace with original" and size backfill are for journal photos only.
- **Batch import** (`src/views/BookImport.tsx`, rules in `src/book/importPlan.ts`, data in `src/book/importData.ts`):
  - Dates: exifr reads `DateTimeOriginal`, then `CreateDate`, then `DateTimeDigitized` from the ORIGINAL file before any resize, with `reviveValues: false`, so the value stays the camera's local wall time string (`exifWallTime()`: "2025:07:17 23:30:00" becomes "2025-07-17T23:30:00", never through a UTC Date). Zeroed or invalid dates count as none. `lastModified` is shown only as a hint for undated photos.
  - Plan: `groupByDay()` makes one group per day in capture order, split at gaps over 1 or 3 hours when chosen. Photos per page then splits each page with `chunkBalanced()` (`photoPages.ts`); each part is its own custom page, its slots get `page: 0` (so the grids can be used), and at 1 per page `full: true`. Undated photos go to the book's photo tray (`book_photos` with no item) unless given a page. Unreadable files (HEIC outside Safari) are listed and left out. Tapping a photo skips it; a day can be unticked.
  - Duplicates (flag, never block; `bookDuplicates()`): same original name and size, or same capture time and display size, against every `book_photos` row (this book or another) and within the batch. Journal: same day and same display size, confirmed with a 64-bit difference hash of the preview against the journal thumbnail; kept as "May already be in the journal" when the journal image cannot be read.
  - Storage: lists `book/{id}`, `print/book/{id}` and `thumbs/book/{id}` for this book's use and per-copy averages; the estimate uses them (defaults 300 KB, 1.3 MB, 20 KB). Over 150 photos or about 300 MB needs a confirming tick.
  - Upload: `uploadBookPhoto()` with `taken_at`, 3 at a time, 3 tries each; it removes its own files when a step fails, so a failure leaves no row. Pages are made after the uploads (`createImportedItems()`: custom 'page' items, `custom_date` the day, photos `b:<id>` in capture order, placed with `keyForDate` after everything on that day). Failures offer Retry or Continue without them. Cancel stops after the photos in progress, makes pages from what finished and offers Remove these (`removeImport()`: the items, the rows, then the files). Leaving the page while uploading asks first.
- **Blank books:** `entry_source` 'none' auto-drafts no journal entries (`fetchDrawnEntries` returns none) and shows "Started blank"; adding a date range in settings switches it to 'journal'. Null dates with 'journal' still mean every entry.
- **Add journal entries** (`src/views/BookAddEntries.tsx`, plan in `src/book/addEntries.ts`, `useAddEntriesToBook`): the book shows its drawn entries (`fetchDrawnEntries`: trip or range, none for 'none') plus every entry whose item has `added_by_hand` (`fetchBookEntries`). `entry_source` and the range keep meaning only what auto-drafting brings in (`useCreateBook`, `useSyncBookItems`), so a blank book stays blank for auto-drafting and a narrowed range still hides auto-drafted days, never hand-picked ones. `planAddEntries()`: a new entry gets `draftItem()` (journal photos in order, first as hero, automatic layout) with `included` true and `added_by_hand` true at `dateSortKey(day)`, the start of its day, so it comes before that day's custom pages (imports sit later in the span); a custom item exactly on that key moves just after it. Rows already in the book (skipped, or hidden outside the range) are included and marked by hand, keeping their earlier choices; included visible ones show "In this book" and cannot be picked; `unique (book_id, entry_id)` stops a second row. Inserts are upserts that ignore duplicates, so a row the other person added first wins. With the per-day move toggle, photo-only custom pages of that day (`isPhotoOnlyPage`: only book photos, no title, no words) give their photo slots (crops kept) to the entry after its journal photos, and are deleted only after the entry's row is saved. Realtime: an INSERT, or an UPDATE that changes `added_by_hand`, refetches the book's entries. Only `book_items` is written.
- **Draft:** every entry in range gets a row (`sort_key` = yyyymmdd * 10000), photos in journal order, first as hero. Only entries with nothing for the chosen authors start skipped. Entries added later are drafted when the book is opened; items are never deleted when the range shrinks.
- **Sync between Chris and Krista:** last save wins. Realtime on `book_items` merges only `included`, `done`, `updated_by`, `updated_at`, so an open editor is never overwritten; everything else arrives on focus refetch (`staleTime: 0`).
- **Photo sizes:** photos from before 034 are measured in the browser the first time a book uses them, and the size is saved on `entry_photos`.
- Book Builder pages use the `household_only` policy like every other table; no anon access, no server route.

### Audio & Video
Clips go to the public `kristory-media` bucket as `{entry_id}/{uuid}.{ext}` (50MB cap), with video posters at `{entry_id}/{uuid}-thumb.jpg`. Uploads use XHR in `src/lib/media.ts` for progress, sending the session access token as `Authorization` and the browser key (`sb_publishable_`) as `apikey`. Players live in `src/components/media/`; use `preload="none"` on the family feed. Deleting a journal entry must call `deleteEntryMediaFiles(entryId)` first: the rows cascade but bucket files don't.

### Family Feed Separation
The `/family` route uses a completely separate page layout. It only ever queries `family_posts`, `family_post_photos`, `entry_photos`, `journal_media` (nested under the post's entry, filtered to `share_to_family`), `baby_profile`, `baby_milestones`, and `baby_name_suggestions` — never journal entries, tagged items, trips, etc.

## Known Quirks / Gotchas

1. **`tsc --noEmit` vs `tsc -b`**: Local `tsc --noEmit` is more lenient. Vercel runs `tsc -b` (build mode) which catches unused variables/imports that `--noEmit` misses. Always run `npm run build` before deploying.

2. **Storage bucket policies**: Before the lockdown SQL, `kristory-photos` and `kristory-media` have public SELECT/INSERT/DELETE policies. After it, both buckets stay public (public URLs work for anyone), but listing, API downloads, insert, update and delete need a household session (`kristory household ...` policies).

3. **Photo upload canvas math**: Use `Math.round(img.width * scale)` in `resizeImage()`. Other rounding causes off-by-one rendering glitches on some devices.

4. **`baby_profile` and `baby_milestones` were created by hand**: Both tables were created manually in Supabase. `033_hand_made_tables.sql` and the disaster recovery `REBUILD-GUIDE.txt` (generated dynamically in backup ZIPs by `src/lib/backup.ts`) contain the SQL. Keep all three in sync, grants included.

5. **Family feed `published_at` must use entry date**: When creating a `family_posts` row, set `published_at = {entryDate}T12:00:00Z` so the feed timeline reflects when things happened, not when they were shared. Already enforced in `useCreateFamilyPost`.

6. **Vercel SPA routing**: `vercel.json` has a rewrite rule (`/(.*) → /index.html`) so `/family` and other client-side routes work on direct navigation. Without it, users get 404s on hard reloads.

7. **No `www` subdomain**: The deployed origin is `https://the-kristory.vercel.app`. Always use `window.location.origin` in code rather than hardcoding URLs.

8. **PowerShell uses `;` for chaining, not `&&`**: The user is on Windows. When suggesting commands, use `;` (or separate commands).

9. **Constants user IDs are empty strings**: `USERS` in `src/lib/constants.ts` has empty `id` strings; actual UUIDs come from the `users` table at sign-in via `useUser` (see User IDs). Never hardcode the UUIDs in `constants.ts`.

10. **PWA service worker caching**: PWA auto-updates on reload (`skipWaiting + clientsClaim`). Google Fonts cached with CacheFirst. If styles look stale, check the service worker in DevTools.

11. **CSS variables vs Tailwind**: Most color styling uses inline `style={{ color: 'var(--text-primary)' }}` rather than Tailwind classes. Intentional for theming but means you can't use Tailwind's color utilities for theme colors.

12. **Baby feature hardcoded light colors**: Baby UI (`Baby.tsx`, `Lists.tsx` BabyCard, `Journal.tsx` countdown widget, `EntryDetail.tsx` milestone section) uses hardcoded warm colors (`#FFF8E7`, `#F0C987`, `#F0FAF0`) that don't adapt to dark mode.

13. **`categories.user_id` exists only in the live DB.** It is not in any migration, not in the REBUILD-GUIDE SQL, and not in the `Category` type, but the app always inserts it.

14. **Milestone "Share with family?" prompt is broken.** `handleCompleteMilestone` in `Baby.tsx` never links an entry, so "Share" only navigates to today's entry and doesn't create a post.

15. **PINs are gone.** The lockdown SQL deletes `app_settings.app_pin` and sets `baby_profile.family_pin` to null. The column remains, unused.

## Source Control & Deployment

- **Repo**: `github.com/homer31383/kristory` (private)
- **Branch**: `main`
- **Deploy**: User runs `npx vercel --prod` from their own terminal — agent does NOT deploy unless explicitly asked
- **Git push**: User runs `git push` manually from their Windows terminal
- **Pre-deploy check**: Always run `npm run build` locally first — `tsc -b` is stricter than `tsc --noEmit`
- **GitHub CLI**: Installed at `/c/Users/chris/gh/gh.exe` but NOT authenticated. Git push works via Windows credential helper.

## Backup System

The Settings page has a "Backup & Restore" section that exports a ZIP containing:
- `data.json` — fully denormalized JSON of every table
- `README.txt` — human-readable summary with counts
- `REBUILD-GUIDE.txt` — dynamically generated complete rebuild instructions including the full SQL schema, user IDs, storage policies, and step-by-step Vercel/Supabase setup
- `photos/<storage_path>`: every journal photo, downloaded from Supabase Storage
- `media/<path>`: every audio/video clip and video poster from `kristory-media`

**Not covered** (full list in `STATE-SNAPSHOT.md` §9):
- Registry (`babylist_*`) data.
- Shower image files.
- `categories.user_id` in the rebuild SQL.
- IDs and FKs: data.json is denormalized, not a restorable dump.
- `ANTHROPIC_API_KEY` in the guide.
- Restore itself: the button is still "Coming soon".

Backup reminders can be set to weekly or monthly and surface as a card on the Journal home when overdue. State stored in `app_settings`: `last_backup_date`, `backup_reminder`, `backup_frequency`.
