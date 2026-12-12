import JSZip from 'jszip'
import type { BookAudience, BookItem, BookItemAudience, BookItemAudienceText, BookLeftOut, BookPageBreak, BookPageColor, BookPageSize, BookPhotoAudience, BookPhotoSize, BookSnapshot } from '../types'
import { supabase } from './supabase'
import { getStorageUrl } from './helpers'
import { getMediaUrl } from './media'
import { format } from 'date-fns'
// 055 (snapshots, the restore, panel presence, print prices) goes into the rebuild SQL as written, so they never differ.
import sql055 from '../../supabase/migrations/055_book_snapshots.sql?raw'

export type BackupProgress = {
  phase: string
  detail?: string
  current?: number
  total?: number
}

type ProgressCallback = (p: BackupProgress) => void

// ---- Data fetching ----

async function fetchAll(table: string, select = '*', order?: string): Promise<any[]> {
  const q = supabase.from(table).select(select)
  if (order) q.order(order)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as any[]
}

// For tables added by recent migrations: a backup shouldn't fail outright
// just because the migration hasn't been run yet.
async function fetchAllOptional(table: string, select = '*', order?: string): Promise<any[]> {
  try {
    return await fetchAll(table, select, order)
  } catch (err) {
    console.error(`[backup] Skipping ${table}:`, err)
    return []
  }
}

async function fetchData(onProgress: ProgressCallback) {
  onProgress({ phase: 'Exporting data...' })

  const [
    users,
    entries,
    sections,
    photos,
    categories,
    taggedItems,
    recipeTags,
    taggedItemRecipeTags,
    participants,
    mediaTags,
    taggedItemMediaTags,
    trips,
    tripEntries,
    babyProfile,
    milestones,
    familyPosts,
    familyPostPhotos,
    nameSuggestions,
    appSettings,
    showerEvent,
    showerGuests,
    showerTasks,
    showerSchedule,
    showerHelpers,
    showerPhotos,
    showerMenu,
    journalMedia,
    books,
    bookItems,
    bookPhotos,
    bookDictionary,
    bookPhotoFaces,
    bookAudiences,
    bookPhotoAudiences,
    bookItemAudiences,
    bookItemAudienceText,
    bookSnapshots,
    bookImportBatches,
  ] = await Promise.all([
    fetchAll('users', '*', 'name'),
    fetchAll('journal_entries', '*', 'entry_date'),
    fetchAll('entry_sections', '*, user:users!user_id(name)'),
    fetchAll('entry_photos', '*', 'display_order'),
    fetchAll('categories', '*', 'name'),
    fetchAll(
      'tagged_items',
      // Pulls both tag taxonomies inline so the structured per-item view
      // doesn't silently drop the Library book tags.
      '*, category:categories!category_id(name, emoji), user:users!user_id(name), recipe_tags:tagged_item_recipe_tags!tagged_item_id(tag:recipe_tags!recipe_tag_id(name)), media_tags:tagged_item_media_tags!tagged_item_id(tag:media_tags!media_tag_id(name))',
    ),
    fetchAll('recipe_tags', '*', 'name'),
    fetchAll('tagged_item_recipe_tags'),
    fetchAll('tagged_item_participants', '*, user:users!user_id(name)'),
    fetchAll('media_tags', '*', 'name'),
    fetchAll('tagged_item_media_tags'),
    fetchAll('trips', '*', 'start_date'),
    fetchAll('trip_entries'),
    supabase.from('baby_profile').select('*').maybeSingle().then(r => r.data),
    fetchAll('baby_milestones', '*', 'milestone_date'),
    fetchAll('family_posts', '*', 'published_at'),
    fetchAll('family_post_photos', '*', 'display_order'),
    fetchAll('baby_name_suggestions', '*', 'created_at'),
    fetchAll('app_settings'),
    fetchAll('baby_shower_event'),
    fetchAll('baby_shower_guests', '*', 'name'),
    fetchAll('baby_shower_tasks', '*', 'display_order'),
    fetchAll('baby_shower_schedule', '*', 'display_order'),
    fetchAll('baby_shower_helpers', '*', 'created_at'),
    fetchAll('baby_shower_photos', '*', 'created_at'),
    fetchAll('baby_shower_menu', '*', 'display_order'),
    fetchAllOptional('journal_media', '*', 'sort_order'),
    fetchAllOptional('book_books', '*', 'created_at'),
    fetchAllOptional('book_items', '*', 'sort_key'),
    fetchAllOptional('book_photos', '*', 'created_at'),
    fetchAllOptional('book_dictionary', '*', 'word'),
    fetchAllOptional('book_photo_faces', '*', 'created_at'),
    fetchAllOptional('book_audiences', '*', 'created_at'),
    fetchAllOptional('book_photo_audiences', '*', 'created_at'),
    fetchAllOptional('book_item_audiences', '*', 'created_at'),
    fetchAllOptional('book_item_audience_text', '*', 'updated_at'),
    // 055: the list of snapshots only (what each holds is a copy of the book layer, already in data.json).
    fetchAllOptional('book_snapshots', 'id, book_id, name, kind, summary, created_by, created_at', 'created_at'),
    // 057: Add photos' import batches (name and date); each book photo carries its batch and left_out.
    fetchAllOptional('book_import_batches', '*', 'created_at'),
  ])

  return {
    users, entries, sections, photos, categories,
    taggedItems, recipeTags, taggedItemRecipeTags, participants,
    mediaTags, taggedItemMediaTags,
    trips, tripEntries, babyProfile, milestones,
    familyPosts, familyPostPhotos, nameSuggestions, appSettings,
    showerEvent, showerGuests, showerTasks, showerSchedule, showerHelpers, showerPhotos, showerMenu,
    journalMedia,
    books, bookItems, bookPhotos, bookDictionary, bookPhotoFaces,
    bookAudiences, bookPhotoAudiences, bookItemAudiences, bookItemAudienceText,
    bookSnapshots, bookImportBatches,
  }
}

// ---- Build structured JSON ----

function buildDataJson(raw: Awaited<ReturnType<typeof fetchData>>) {
  const tripMap = new Map(raw.trips.map((t: any) => [t.id, t.title]))
  const entryDateById = new Map<string, string>(raw.entries.map((e: any) => [e.id, e.entry_date]))
  const photoPathById = new Map<string, string>(raw.photos.map((p: any) => [p.id, p.storage_path]))
  const bookPhotoPathById = new Map<string, string>(raw.bookPhotos.map((p: any) => [p.id, p.path]))
  const sectionAuthorById = new Map<string, string>(raw.sections.map((s: any) => [s.id, s.user?.name]))

  // Build entry -> trip lookup
  const entryTripMap = new Map<string, string>()
  for (const te of raw.tripEntries) {
    entryTripMap.set(te.entry_id, tripMap.get(te.trip_id) ?? '')
  }

  // Build entry -> sections
  const sectionsByEntry = new Map<string, any[]>()
  for (const s of raw.sections) {
    const arr = sectionsByEntry.get(s.entry_id) ?? []
    arr.push(s)
    sectionsByEntry.set(s.entry_id, arr)
  }

  // Build entry -> photos
  const photosByEntry = new Map<string, any[]>()
  for (const p of raw.photos) {
    const arr = photosByEntry.get(p.entry_id) ?? []
    arr.push(p)
    photosByEntry.set(p.entry_id, arr)
  }

  // Build entry -> audio/video
  const mediaByEntry = new Map<string, any[]>()
  for (const m of raw.journalMedia) {
    const arr = mediaByEntry.get(m.entry_id) ?? []
    arr.push(m)
    mediaByEntry.set(m.entry_id, arr)
  }

  // Build item -> participants
  const participantsByItem = new Map<string, string[]>()
  for (const p of raw.participants) {
    const arr = participantsByItem.get(p.tagged_item_id) ?? []
    arr.push(p.user?.name ?? 'Unknown')
    participantsByItem.set(p.tagged_item_id, arr)
  }

  // Build entry -> tagged items.
  // The mapping includes every tagged_items column so a restore from this
  // JSON is lossless — Library / Books rich fields from migration 030
  // (status, themes, summary, etc.) used to silently drop here.
  const itemsByEntry = new Map<string, any[]>()
  const standaloneItems: any[] = []
  for (const item of raw.taggedItems) {
    const mapped = {
      name: item.name,
      category: item.category?.name ?? '',
      rating: item.rating,
      location_name: item.location_name,
      location_lat: item.location_lat ?? null,
      location_lng: item.location_lng ?? null,
      location_place_id: item.location_place_id ?? null,
      ingredients: item.ingredients,
      instructions: item.instructions,
      item_date: item.item_date,
      // Library / Books rich fields (migration 030).
      subtitle: item.subtitle ?? null,
      author: item.author ?? null,
      status: item.status ?? null,
      format: item.format ?? null,
      start_date: item.start_date ?? null,
      finish_date: item.finish_date ?? null,
      recommended_by: item.recommended_by ?? null,
      themes: item.themes ?? null,
      summary: item.summary ?? null,
      what_stuck: item.what_stuck ?? null,
      cover_url: item.cover_url ?? null,
      favorite: item.favorite ?? false,
      hall_of_fame: item.hall_of_fame ?? false,
      isbn: item.isbn ?? null,
      page_count: item.page_count ?? null,
      subcategory: item.subcategory ?? null,
      recipe_tags: (item.recipe_tags ?? []).map((rt: any) => rt.tag?.name).filter(Boolean),
      media_tags: (item.media_tags ?? []).map((mt: any) => mt.tag?.name).filter(Boolean),
      participants: participantsByItem.get(item.id) ?? [],
    }
    if (item.entry_id) {
      const arr = itemsByEntry.get(item.entry_id) ?? []
      arr.push(mapped)
      itemsByEntry.set(item.entry_id, arr)
    } else {
      standaloneItems.push(mapped)
    }
  }

  // Build entry -> family post
  const familyPostByEntry = new Map<string, any>()
  const fpPhotosByPost = new Map<string, string[]>()
  for (const fpp of raw.familyPostPhotos) {
    const photo = raw.photos.find((p: any) => p.id === fpp.entry_photo_id)
    if (photo) {
      const arr = fpPhotosByPost.get(fpp.family_post_id) ?? []
      arr.push(photo.storage_path)
      fpPhotosByPost.set(fpp.family_post_id, arr)
    }
  }
  for (const fp of raw.familyPosts) {
    familyPostByEntry.set(fp.entry_id, {
      caption: fp.caption,
      published_at: fp.published_at,
      shared_photos: fpPhotosByPost.get(fp.id) ?? [],
    })
  }

  // Build journal entries
  const journalEntries = raw.entries.map((entry: any) => {
    const entrySections = (sectionsByEntry.get(entry.id) ?? []).map((s: any) => ({
      author: s.user?.name ?? 'Unknown',
      content: s.content,
    }))
    const entryPhotos = (photosByEntry.get(entry.id) ?? [])
      .sort((a: any, b: any) => a.display_order - b.display_order)
      // taken_at (046): the camera's local capture time, new uploads only.
      .map((p: any) => ({ storage_path: p.storage_path, display_order: p.display_order, thumb_path: p.thumb_path ?? null, taken_at: p.taken_at ?? null }))
    const entryMedia = (mediaByEntry.get(entry.id) ?? [])
      .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((m: any) => ({
        file_path: m.file_path,
        file_name: m.file_name ?? null,
        file_type: m.file_type,
        mime_type: m.mime_type,
        file_size_bytes: m.file_size_bytes,
        duration_seconds: m.duration_seconds,
        thumbnail_path: m.thumbnail_path,
        caption: m.caption,
        share_to_family: m.share_to_family,
        sort_order: m.sort_order,
        user_id: m.user_id,
      }))
    const entryItems = itemsByEntry.get(entry.id) ?? []
    const trip = entryTripMap.get(entry.id)
    const familyPost = familyPostByEntry.get(entry.id)

    return {
      entry_date: entry.entry_date,
      sections: entrySections,
      photos: entryPhotos,
      media: entryMedia,
      tagged_items: entryItems,
      ...(trip ? { trip } : {}),
      ...(familyPost ? { family_post: familyPost } : {}),
    }
  })

  // App settings as key-value
  const settingsObj: Record<string, string> = {}
  for (const s of raw.appSettings) {
    // The retired app PIN is never written to backups.
    if (s.key === 'app_pin') continue
    settingsObj[s.key] = s.value
  }

  return {
    backup_date: new Date().toISOString(),
    app_version: '1.1.0',
    users: raw.users.map((u: any) => ({ name: u.name })),
    journal_entries: journalEntries,
    standalone_items: standaloneItems,
    trips: raw.trips.map((t: any) => ({
      title: t.title,
      start_date: t.start_date,
      end_date: t.end_date,
      summary: t.summary,
      cover_photo_path: t.cover_photo_path,
    })),
    categories: raw.categories.map((c: any) => ({
      name: c.name,
      emoji: c.emoji,
      is_default: c.is_default,
    })),
    recipe_tags: raw.recipeTags.map((t: any) => ({ name: t.name, emoji: t.emoji })),
    // The Library tag taxonomy (migration 030).
    media_tags: raw.mediaTags.map((t: any) => ({
      name: t.name,
      category_type: t.category_type,
    })),
    baby: {
      profile: raw.babyProfile ? {
        name: raw.babyProfile.name,
        due_date: raw.babyProfile.due_date,
        birth_date: raw.babyProfile.birth_date,
        birth_weight: raw.babyProfile.birth_weight,
        birth_length: raw.babyProfile.birth_length,
        notes: raw.babyProfile.notes,
      } : null,
      milestones: raw.milestones.map((m: any) => ({
        title: m.title,
        milestone_type: m.milestone_type,
        milestone_date: m.milestone_date,
        notes: m.notes,
        photo_path: m.photo_path,
      })),
      name_suggestions: raw.nameSuggestions.map((n: any) => ({
        name: n.name,
        suggested_by: n.suggested_by,
      })),
    },
    family_posts: raw.familyPosts.map((fp: any) => ({
      caption: fp.caption,
      published_at: fp.published_at,
      shared_photos: fpPhotosByPost.get(fp.id) ?? [],
    })),
    baby_shower: {
      event: raw.showerEvent,
      guests: raw.showerGuests,
      tasks: raw.showerTasks,
      schedule: raw.showerSchedule,
      helpers: raw.showerHelpers,
      photos: raw.showerPhotos,
      menu: raw.showerMenu,
    },
    // Book builder (migration 034). Entries by date and photos by storage
    // path, like the rest of this file.
    books: raw.books.map((b: any) => ({
      title: b.title,
      date_from: b.date_from,
      date_to: b.date_to,
      trip: b.trip_id ? tripMap.get(b.trip_id) ?? null : null,
      include_authors: b.include_authors,
      trim_size: b.trim_size,
      bleed_in: b.bleed_in,
      page_limit: b.page_limit,
      cover_choice: b.cover_choice,
      cover_title: b.cover_title ?? null,
      subtitle: b.subtitle ?? null,
      byline: b.byline ?? null,
      dedication: b.dedication ?? null,
      cover_date_line: b.cover_date_line ?? null,
      theme: b.theme ?? null,
      entry_source: b.entry_source ?? 'journal',
      author_marks: b.author_marks ?? 'colors',
      show_photo_times: b.show_photo_times ?? false,
      // Edge safety (048): 'off', 'safe' (Safe margins) or 'strict'.
      edge_safety: b.edge_safety ?? 'off',
      // 052: "Use the new templates automatically" and "Center crops on faces".
      auto_templates: b.auto_templates ?? false,
      face_crops: b.face_crops ?? false,
      // 053: "Arrange photos to fit".
      arrange_photos: b.arrange_photos ?? false,
      // 054: the printer's page rule (blank pages at the end up to a multiple of page_multiple, at least page_min).
      page_multiple: b.page_multiple ?? 2,
      page_min: b.page_min ?? null,
      // 055: print prices typed in book settings (null: not set).
      price_per_page: b.price_per_page ?? null,
      cover_price: b.cover_price ?? null,
      // 058: the cover title's font ('cover' or 'script') and "Use it for the subtitle too".
      cover_title_font: b.cover_title_font ?? 'cover',
      cover_subtitle_script: b.cover_subtitle_script ?? false,
      // 060: "Book text size", the base of the journal text and of captions, percent of the design.
      text_size: b.text_size ?? 100,
      caption_size: b.caption_size ?? 100,
      // 061: front-matter settings ("Title and dedication on one page": combine, color, size), {} as before.
      front_matter: b.front_matter ?? {},
      // 055: the book's snapshots, newest last (names and counts only; restore needs the database rows, not this list).
      snapshots: (raw.bookSnapshots as BookSnapshot[])
        .filter((s) => s.book_id === b.id)
        .map((s) => ({ name: s.name, kind: s.kind, created_at: s.created_at, summary: s.summary })),
      // Photos that belong to the book, not the journal (037). Files are in
      // photos/ at their path, like journal photos.
      book_photos: raw.bookPhotos
        .filter((p: any) => p.book_id === b.id)
        .map((p: any) => ({
          path: p.path,
          print_path: p.print_path,
          thumb_path: p.thumb_path ?? null,
          width: p.width,
          height: p.height,
          taken_at: p.taken_at,
          original_name: p.original_name,
          // 057: the Add photos batch it came in with (name), and "Leave out of the book".
          import_batch: p.import_batch_id ? raw.bookImportBatches.find((x: any) => x.id === p.import_batch_id)?.name ?? null : null,
          left_out: p.left_out ?? false,
        })),
      import_batches: raw.bookImportBatches
        .filter((x: any) => x.book_id === b.id)
        .map((x: any) => ({ name: x.name, created_at: x.created_at })),
      items: raw.bookItems
        .filter((i: any) => i.book_id === b.id)
        .map((i: any) => ({
          kind: i.kind ?? 'entry',
          entry_date: i.entry_id ? entryDateById.get(i.entry_id) ?? null : null,
          custom_style: i.custom_style ?? null,
          custom_date: i.custom_date ?? null,
          custom_title: i.custom_title ?? null,
          custom_show_date: i.custom_show_date ?? true,
          added_by_hand: i.added_by_hand ?? false,
          custom_author: i.custom_author ?? null,
          custom_body: i.custom_body ?? null,
          sort_key: i.sort_key,
          included: i.included,
          done: i.done,
          split_authors: i.split_authors,
          hero_photo: i.hero_photo_id ? photoPathById.get(i.hero_photo_id) ?? null : null,
          photos: (i.photo_ids ?? []).map((slot: any) => ({
            storage_path:
              (typeof slot.photo_id === 'string' && slot.photo_id.startsWith('b:')
                ? bookPhotoPathById.get(slot.photo_id.slice(2))
                : photoPathById.get(slot.photo_id)) ?? null,
            zoom: slot.zoom,
            focal_x: slot.focal_x,
            focal_y: slot.focal_y,
            // Photo pages placed by hand (page, full) and the segment after a page break (seg, 044).
            page: slot.page,
            full: slot.full,
            seg: slot.seg,
            // The book's caption for the photo and its Show time override (Batch C; missing: none, follows the book).
            caption: slot.caption,
            show_time: slot.show_time,
            // A time of day set by hand in the book ("14:35"), in place of the camera's.
            time: slot.time,
            // "Bleed on purpose" under Edge safety's Safe margins.
            bleed: slot.bleed,
            // Kept with the item but not printed (Remove from this page: Keep with this entry).
            off: slot.off,
            // On a photo page left out of the printed book (050), laid out in its place.
            out: slot.out,
            // "Keep my order" (053): its page prints in the stored order, not arranged to fit.
            keep_order: slot.keep_order,
            // Rotate 90 (clockwise quarter turns) and Straighten (degrees), as the book turns the photo.
            rotate: slot.rotate,
            straighten: slot.straighten,
            // Replace photo: the photo this slot held before, with its own crop, caption and times (Put back in the Left out area).
            replaced: slot.replaced
              ? {
                  storage_path:
                    (typeof slot.replaced.photo_id === 'string' && slot.replaced.photo_id.startsWith('b:')
                      ? bookPhotoPathById.get(slot.replaced.photo_id.slice(2))
                      : photoPathById.get(slot.replaced.photo_id)) ?? null,
                  zoom: slot.replaced.zoom,
                  focal_x: slot.replaced.focal_x,
                  focal_y: slot.replaced.focal_y,
                  caption: slot.replaced.caption,
                  show_time: slot.replaced.show_time,
                  time: slot.replaced.time,
                }
              : undefined,
          })),
          hidden_text: (i.hidden_text ?? []).map((r: any) => ({
            author: sectionAuthorById.get(r.section_id) ?? null,
            start: r.start,
            end: r.end,
            snippet: r.snippet,
          })),
          // 042: book-only text, printed instead of the journal section's text.
          text_copy: (i.text_copy ?? []).map((c: any) => ({
            section_id: c.section_id,
            author: sectionAuthorById.get(c.section_id) ?? null,
            html: c.html,
            source_hash: c.source_hash,
            hidden_before: (c.hidden_before ?? []).map((r: any) => ({ start: r.start, end: r.end, snippet: r.snippet, source_hash: r.source_hash })),
            updated_at: c.updated_at,
          })),
          layout_override: i.layout_override,
          // 043: layouts picked by hand for pages after the first, by position within the segment.
          page_layouts: (i.page_layouts ?? []).map((pl: any) => ({ seg: pl.seg, page: pl.page, layout: pl.layout, of: pl.of })),
          // 044: page breaks in the book's text and captions for the segments after the first.
          page_breaks: (i.page_breaks ?? []).map((b: any) => ({
            section_id: b.section_id,
            author: sectionAuthorById.get(b.section_id) ?? null,
            offset: b.offset,
            snippet: b.snippet,
            source_hash: b.source_hash,
          })),
          seg_captions: (i.seg_captions ?? []).map((c: any) => ({ seg: c.seg, caption: c.caption })),
          // 050: text pages left out of the printed book, each from where its words start to where the next text page's
          // start (null: the start or the end of the item's text), anchored like page breaks.
          left_out: ((i.left_out ?? []) as BookLeftOut[]).map((r) => {
            const end = (a: BookPageBreak | null) =>
              a ? { section_id: a.section_id, author: sectionAuthorById.get(a.section_id) ?? null, offset: a.offset, snippet: a.snippet, source_hash: a.source_hash } : null
            return { from: end(r.from), to: end(r.to) }
          }),
          // 051: combined days, on the group's first day: the days after it on the same page (by their place in the book,
          // as items have no id here), and whether the text runs on by choice. Stage 2 (2026-11-29): the look ('b': a row
          // per day), the photos picked by hand for the page (each with its day's place and its storage path; none:
          // automatic) and where the days' other photos go ('off': left off while combined).
          combine: i.combine
            ? {
                days: ((i.combine.with ?? []) as string[]).map((id) => {
                  const d = raw.bookItems.find((x: { id: string }) => x.id === id)
                  return d ? { sort_key: d.sort_key, entry_date: d.entry_id ? entryDateById.get(d.entry_id) ?? null : null, custom_title: d.custom_title ?? null } : null
                }),
                overflow: i.combine.overflow ?? null,
                layout: i.combine.layout ?? null,
                photos: Array.isArray(i.combine.photos)
                  ? (i.combine.photos as { item: string; photo: string }[]).map((c) => {
                      const d = raw.bookItems.find((x: { id: string }) => x.id === c.item)
                      return {
                        day: d ? { sort_key: d.sort_key, entry_date: d.entry_id ? entryDateById.get(d.entry_id) ?? null : null, custom_title: d.custom_title ?? null } : null,
                        storage_path: (c.photo.startsWith('b:') ? bookPhotoPathById.get(c.photo.slice(2)) : photoPathById.get(c.photo)) ?? null,
                      }
                    })
                  : null,
                rest: i.combine.rest ?? null,
              }
            : null,
          // 059: a chapter page's choices (subtitle, list, thumbnails, row labels by day) as they are; null otherwise.
          chapter_page: i.chapter_page ?? null,
          // 060: text sizes picked per page, keyed as page_colors: the part and place, a later page's photos by
          // storage path, the journal text and caption percent of the book's base, and "Continue on the next page".
          page_sizes: ((i.page_sizes ?? []) as BookPageSize[]).map((r) => ({
            seg: r.seg ?? 0,
            page: r.page ?? 0,
            text: r.text ?? null,
            caption: r.caption ?? null,
            cont: !!r.cont,
            photos: (r.photos ?? []).map((id) => (id.startsWith('b:') ? bookPhotoPathById.get(id.slice(2)) : photoPathById.get(id)) ?? null),
          })),
          // 049: photo sizes picked by hand, per page (the page's photos in slot order and its layout).
          // 056: page colors, one per page picked: the part and place, a later page's photos by storage path, and
          // whether "Mix up the colors" suggested it.
          page_colors: ((i.page_colors ?? []) as BookPageColor[]).map((r) => ({
            seg: r.seg ?? 0,
            page: r.page ?? 0,
            color: r.color,
            mix: !!r.mix,
            photos: (r.photos ?? []).map((id) => (id.startsWith('b:') ? bookPhotoPathById.get(id.slice(2)) : photoPathById.get(id)) ?? null),
          })),
          photo_sizes: ((i.photo_sizes ?? []) as BookPhotoSize[]).map((z) => ({
            photos: z.photos ?? [],
            layout: z.layout,
            fill: !!z.fill,
            grow: z.grow ?? 0,
            rows: z.rows ?? null,
            cols: z.cols ?? null,
            empty: z.empty ?? null,
          })),
          // 045: book-only heading for a journal entry (null: the journal's).
          heading_title: i.heading_title ?? null,
          heading_date: i.heading_date ?? null,
          heading_hide_date: i.heading_hide_date ?? false,
          heading_source_hash: i.heading_source_hash ?? null,
          caption_override: i.caption_override,
          pin_side: i.pin_side,
        })),
      // 047: words Proofread ignores in this book only.
      ignored_words: raw.bookDictionary.filter((w: any) => w.book_id === b.id).map((w: any) => w.word),
      // 053: the book's audiences in order, each with the photos tagged for it (by storage path; book_photo true
      // means a book_photos row) and the pages kept for it (by their place in the book). No tag: everyone.
      audiences: (raw.bookAudiences as BookAudience[])
        .filter((a) => a.book_id === b.id)
        .sort((x, y) => x.sort_order - y.sort_order || String(x.created_at).localeCompare(String(y.created_at)))
        .map((a) => ({
          name: a.name,
          color: a.color,
          sort_order: a.sort_order,
          // 054: this audience's own cover wording and dedication (null: the master's; '' prints nothing).
          cover_title: a.cover_title ?? null,
          subtitle: a.subtitle ?? null,
          byline: a.byline ?? null,
          cover_date_line: a.cover_date_line ?? null,
          dedication: a.dedication ?? null,
          // 054: custom pages' own title and text in this audience's version, each page by its place in the book.
          page_text: (raw.bookItemAudienceText as BookItemAudienceText[])
            .filter((t) => t.audience_id === a.id)
            .map((t) => {
              const it = (raw.bookItems as BookItem[]).find((x) => x.id === t.item_id)
              return it ? { sort_key: it.sort_key, custom_title: it.custom_title ?? null, own_title: t.custom_title, own_body: t.custom_body, own_subtitle: t.custom_subtitle ?? null } : null
            })
            .filter(Boolean),
          photos: (raw.bookPhotoAudiences as BookPhotoAudience[])
            .filter((t) => t.audience_id === a.id)
            .map((t) => ({
              storage_path: (t.book_photo_id ? bookPhotoPathById.get(t.book_photo_id) : photoPathById.get(t.entry_photo_id ?? '')) ?? null,
              book_photo: !!t.book_photo_id,
            })),
          pages: (raw.bookItemAudiences as BookItemAudience[])
            .filter((t) => t.audience_id === a.id)
            .map((t) => {
              const it = (raw.bookItems as BookItem[]).find((x) => x.id === t.item_id)
              return it
                ? { sort_key: it.sort_key, entry_date: it.entry_id ? entryDateById.get(it.entry_id) ?? null : null, custom_title: it.custom_title ?? null }
                : null
            })
            .filter(Boolean),
        })),
    })),
    // 047: the household spelling dictionary ("Add to dictionary" in Proofread, every book).
    spelling_dictionary: raw.bookDictionary.filter((w: any) => !w.book_id).map((w: any) => w.word),
    // 052: faces found in photos (Find faces), by the photo's storage path; each face a fraction of the photo.
    photo_faces: (raw.bookPhotoFaces as { entry_photo_id: string | null; book_photo_id: string | null; faces: unknown; detector: string }[]).map((f) => ({
      storage_path: (f.book_photo_id ? bookPhotoPathById.get(f.book_photo_id) : f.entry_photo_id ? photoPathById.get(f.entry_photo_id) : undefined) ?? null,
      book_photo: !!f.book_photo_id,
      faces: f.faces ?? [],
      detector: f.detector,
    })),
    app_settings: settingsObj,
  }
}

// ---- Build README ----

function buildReadme(raw: Awaited<ReturnType<typeof fetchData>>) {
  const now = format(new Date(), 'MMMM d, yyyy')
  const entryDates = raw.entries.map((e: any) => e.entry_date).sort()
  const earliest = entryDates[0] ?? 'N/A'
  const latest = entryDates[entryDates.length - 1] ?? 'N/A'
  const recipeCount = raw.taggedItems.filter((i: any) => i.ingredients || i.instructions).length
  const bookCount = raw.taggedItems.filter(
    (i: any) => (i.category?.name ?? '').toLowerCase() === 'books',
  ).length
  const showerGuestCount = raw.showerGuests.length

  return `The Kristory — Data Backup
Exported: ${now}

This backup contains:
- ${raw.entries.length} journal entries (earliest: ${earliest} — latest: ${latest})
- ${raw.photos.length} photos
- ${raw.journalMedia.length} audio/video clips
- ${raw.taggedItems.length} tagged items across ${raw.categories.length} categories
- ${recipeCount} recipes
- ${bookCount} books in the Library
- ${raw.mediaTags.length} media tags (Library tag taxonomy)
- ${raw.trips.length} trips
- ${raw.milestones.length} baby milestones
- ${raw.familyPosts.length} family feed posts
- ${raw.nameSuggestions.length} baby name suggestions
- Baby shower data: ${showerGuestCount} guest${showerGuestCount === 1 ? '' : 's'}, ${raw.showerTasks.length} task${raw.showerTasks.length === 1 ? '' : 's'}, ${raw.showerMenu.length} menu item${raw.showerMenu.length === 1 ? '' : 's'}, ${raw.showerPhotos.length} photo${raw.showerPhotos.length === 1 ? '' : 's'}

To restore: Use the rebuild prompt (THE-KRISTORY-REBUILD-PROMPT.txt)
to recreate the app, then import this data.json file via Settings.
`
}

// ---- Build REBUILD-GUIDE ----

function buildRebuildGuide(raw: Awaited<ReturnType<typeof fetchData>>) {
  const now = format(new Date(), 'MMMM d, yyyy')

  // Get user IDs and names
  const userLines = raw.users.map((u: any) => `  - ${u.name}: ${u.id}`).join('\n')

  // Get current seed categories
  const categoryValues = raw.categories
    .filter((c: any) => c.is_default)
    .map((c: any) => `  ('${c.name.replace(/'/g, "''")}', '${(c.emoji ?? '📌').replace(/'/g, "''")}', true)`)
    .join(',\n')

  // Get current recipe tag seeds
  const recipeTagValues = raw.recipeTags
    .map((t: any) => `  ('${t.name.replace(/'/g, "''")}', '${(t.emoji ?? '').replace(/'/g, "''")}')`)
    .join(',\n')

  return `================================================================================
THE KRISTORY — COMPLETE REBUILD GUIDE
================================================================================
Generated: ${now}

This guide contains everything needed to rebuild The Kristory from scratch
if the app, database, or hosting is lost. Keep this file safe.

================================================================================
1. PREREQUISITES
================================================================================

You will need:
  - Node.js 18+ and npm (https://nodejs.org)
  - A Supabase account (https://supabase.com) — free tier works
  - A Vercel account (https://vercel.com) — free tier works
  - A GitHub account (https://github.com) — to host the source code
  - The Kristory source code (rebuild from scratch with Claude Code,
    or restore from a code backup/repository)

================================================================================
2. CREATE SUPABASE PROJECT
================================================================================

a) Go to https://supabase.com and create a new project.
b) Note down your project URL and anon key from Settings > API:
   - Project URL: https://YOUR_PROJECT.supabase.co
   - Anon public key: eyJ...

================================================================================
3. RUN THE COMPLETE DATABASE MIGRATION
================================================================================

Open the Supabase SQL Editor and run this entire block:

------------ BEGIN SQL ------------

-- ============================================
-- USERS TABLE (must exist first)
-- ============================================

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL
);
grant select, insert, update, delete on public.users to anon, authenticated, service_role;

ALTER TABLE users DISABLE ROW LEVEL SECURITY;

-- Insert the two users (Chris & Krista)
-- These specific UUIDs are referenced throughout the data
INSERT INTO users (id, name) VALUES
${raw.users.map((u: any) => `  ('${u.id}', '${u.name.replace(/'/g, "''")}')`).join(',\n')}
ON CONFLICT (id) DO NOTHING;

-- ============================================
-- JOURNAL ENTRIES
-- ============================================

CREATE TABLE IF NOT EXISTS journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date date UNIQUE NOT NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.journal_entries to anon, authenticated, service_role;

ALTER TABLE journal_entries DISABLE ROW LEVEL SECURITY;

-- ============================================
-- ENTRY SECTIONS (one per user per day)
-- ============================================

CREATE TABLE IF NOT EXISTS entry_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  content text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (entry_id, user_id)
);
grant select, insert, update, delete on public.entry_sections to anon, authenticated, service_role;

ALTER TABLE entry_sections ADD COLUMN IF NOT EXISTS fts tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(content, ''))) STORED;
CREATE INDEX IF NOT EXISTS idx_entry_sections_fts ON entry_sections USING GIN (fts);

ALTER TABLE entry_sections DISABLE ROW LEVEL SECURITY;

-- ============================================
-- ENTRY PHOTOS
-- ============================================

CREATE TABLE IF NOT EXISTS entry_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  storage_path text NOT NULL,
  display_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  width integer,
  height integer,
  print_path text,
  print_width integer,
  print_height integer,
  thumb_path text, -- 400 px thumbnail (migration 040)
  taken_at timestamp without time zone -- camera's local capture time, new uploads (migration 046)
);
grant select, insert, update, delete on public.entry_photos to anon, authenticated, service_role;

ALTER TABLE entry_photos DISABLE ROW LEVEL SECURITY;

-- ============================================
-- CATEGORIES
-- ============================================

CREATE TABLE IF NOT EXISTS categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  emoji text,
  is_default boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.categories to anon, authenticated, service_role;

ALTER TABLE categories DISABLE ROW LEVEL SECURITY;

-- Seed default categories
INSERT INTO categories (name, emoji, is_default) VALUES
${categoryValues}
ON CONFLICT (name) DO NOTHING;

-- Also insert the Baby category
INSERT INTO categories (name, emoji, is_default) VALUES ('Baby', '👶', true)
ON CONFLICT (name) DO NOTHING;

-- ============================================
-- TAGGED ITEMS
-- ============================================
-- Includes the Library / Books rich fields from migration 030.

CREATE TABLE IF NOT EXISTS tagged_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid REFERENCES journal_entries(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES categories(id),
  user_id uuid NOT NULL REFERENCES users(id),
  name text NOT NULL,
  rating integer CHECK (rating >= 1 AND rating <= 5),
  location_name text,
  location_lat decimal,
  location_lng decimal,
  location_place_id text,
  ingredients text,
  instructions text,
  item_date date,
  -- Library / Books rich fields
  subtitle text,
  author text,
  status text DEFAULT 'want' CHECK (status IN ('want', 'reading', 'read', 'abandoned', 'reference')),
  format text CHECK (format IN ('physical', 'ebook', 'audiobook')),
  start_date date,
  finish_date date,
  recommended_by text,
  themes text,
  summary text,
  what_stuck text,
  cover_url text,
  favorite boolean DEFAULT false,
  hall_of_fame boolean DEFAULT false,
  isbn text,
  page_count integer,
  subcategory text,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.tagged_items to anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS idx_tagged_items_name ON tagged_items USING GIN (to_tsvector('english', name));

ALTER TABLE tagged_items DISABLE ROW LEVEL SECURITY;

-- ============================================
-- RECIPE TAGS
-- ============================================

CREATE TABLE IF NOT EXISTS recipe_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  emoji text,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.recipe_tags to anon, authenticated, service_role;

ALTER TABLE recipe_tags DISABLE ROW LEVEL SECURITY;

-- Seed recipe tags
INSERT INTO recipe_tags (name, emoji) VALUES
${recipeTagValues}
ON CONFLICT (name) DO NOTHING;

-- ============================================
-- RECIPE TAG JUNCTION
-- ============================================

CREATE TABLE IF NOT EXISTS tagged_item_recipe_tags (
  tagged_item_id uuid REFERENCES tagged_items(id) ON DELETE CASCADE,
  recipe_tag_id uuid REFERENCES recipe_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (tagged_item_id, recipe_tag_id)
);
grant select, insert, update, delete on public.tagged_item_recipe_tags to anon, authenticated, service_role;

ALTER TABLE tagged_item_recipe_tags DISABLE ROW LEVEL SECURITY;

-- ============================================
-- ITEM PARTICIPANTS
-- ============================================

CREATE TABLE IF NOT EXISTS tagged_item_participants (
  tagged_item_id uuid REFERENCES tagged_items(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (tagged_item_id, user_id)
);
grant select, insert, update, delete on public.tagged_item_participants to anon, authenticated, service_role;

ALTER TABLE tagged_item_participants DISABLE ROW LEVEL SECURITY;

-- ============================================
-- MEDIA TAGS (Library tag taxonomy — migration 030)
-- ============================================

CREATE TABLE IF NOT EXISTS media_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  category_type text NOT NULL DEFAULT 'books',
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.media_tags to anon, authenticated, service_role;

ALTER TABLE media_tags DISABLE ROW LEVEL SECURITY;

-- Seed the initial Books taxonomy.
INSERT INTO media_tags (name, category_type) VALUES
  ('Fiction', 'books'),
  ('Nonfiction', 'books'),
  ('Art', 'books'),
  ('Memoir', 'books'),
  ('Biography', 'books'),
  ('Poetry', 'books'),
  ('Graphic Novel', 'books'),
  ('Cookbook', 'books'),
  ('History', 'books'),
  ('Science', 'books'),
  ('Philosophy', 'books'),
  ('Self-Help', 'books'),
  ('Fantasy', 'books'),
  ('Sci-Fi', 'books'),
  ('Mystery', 'books'),
  ('Horror', 'books'),
  ('Romance', 'books'),
  ('Travel', 'books'),
  ('Business', 'books'),
  ('Design', 'books'),
  ('Photography', 'books'),
  ('Architecture', 'books'),
  ('Children', 'books')
ON CONFLICT (name) DO NOTHING;

-- ============================================
-- MEDIA TAG JUNCTION
-- ============================================

CREATE TABLE IF NOT EXISTS tagged_item_media_tags (
  tagged_item_id uuid REFERENCES tagged_items(id) ON DELETE CASCADE,
  media_tag_id uuid REFERENCES media_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (tagged_item_id, media_tag_id)
);
grant select, insert, update, delete on public.tagged_item_media_tags to anon, authenticated, service_role;

ALTER TABLE tagged_item_media_tags DISABLE ROW LEVEL SECURITY;

-- ============================================
-- TRIPS
-- ============================================

CREATE TABLE IF NOT EXISTS trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  summary text,
  cover_photo_path text,
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.trips to anon, authenticated, service_role;

ALTER TABLE trips DISABLE ROW LEVEL SECURITY;

-- ============================================
-- TRIP ENTRIES JUNCTION
-- ============================================

CREATE TABLE IF NOT EXISTS trip_entries (
  trip_id uuid NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  PRIMARY KEY (trip_id, entry_id)
);
grant select, insert, update, delete on public.trip_entries to anon, authenticated, service_role;

ALTER TABLE trip_entries DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY PROFILE
-- ============================================

CREATE TABLE IF NOT EXISTS baby_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text,
  due_date date,
  birth_date date,
  birth_weight text,
  birth_length text,
  notes text,
  family_pin text DEFAULT '2026',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_profile to anon, authenticated, service_role;

ALTER TABLE baby_profile DISABLE ROW LEVEL SECURITY;

-- Insert one default row
INSERT INTO baby_profile (name) VALUES (null);

-- ============================================
-- BABY MILESTONES
-- ============================================

CREATE TABLE IF NOT EXISTS baby_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid REFERENCES journal_entries(id) ON DELETE SET NULL,
  title text NOT NULL,
  milestone_type text NOT NULL DEFAULT 'custom',
  milestone_date date NOT NULL,
  notes text,
  photo_path text,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_milestones to anon, authenticated, service_role;

ALTER TABLE baby_milestones DISABLE ROW LEVEL SECURITY;

-- ============================================
-- FAMILY FEED POSTS
-- ============================================

CREATE TABLE IF NOT EXISTS family_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid REFERENCES journal_entries(id) ON DELETE CASCADE,
  caption text,
  published_at timestamptz DEFAULT now(),
  user_id uuid REFERENCES users(id),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.family_posts to anon, authenticated, service_role;

ALTER TABLE family_posts DISABLE ROW LEVEL SECURITY;

-- ============================================
-- FAMILY POST PHOTOS
-- ============================================

CREATE TABLE IF NOT EXISTS family_post_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_post_id uuid REFERENCES family_posts(id) ON DELETE CASCADE,
  entry_photo_id uuid REFERENCES entry_photos(id) ON DELETE CASCADE,
  display_order integer DEFAULT 0
);
grant select, insert, update, delete on public.family_post_photos to anon, authenticated, service_role;

ALTER TABLE family_post_photos DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY NAME SUGGESTIONS
-- ============================================

CREATE TABLE IF NOT EXISTS baby_name_suggestions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  suggested_by text,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_name_suggestions to anon, authenticated, service_role;

ALTER TABLE baby_name_suggestions DISABLE ROW LEVEL SECURITY;

-- ============================================
-- APP SETTINGS (key-value store)
-- ============================================

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.app_settings to anon, authenticated, service_role;

ALTER TABLE app_settings DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY SHOWER — EVENT
-- ============================================
-- All optional event-level config (date, location, hero image,
-- background styling, etc.). Migrations 007 + 013/014 + 023-027.

CREATE TABLE IF NOT EXISTS baby_shower_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_date date,
  event_time text,
  location_name text,
  location_address text,
  description text,
  registry_links jsonb DEFAULT '[]',
  hero_image_path text,
  hero_focal_point text DEFAULT '50% 50%',
  background_image_path text,
  background_opacity decimal DEFAULT 0.85,
  background_zoom decimal DEFAULT 1.0,
  bg_fill_color text DEFAULT '#EDE6DE',
  bg_tile_path text,
  bg_tile_count integer DEFAULT 5,
  bg_feather_edges boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_shower_event to anon, authenticated, service_role;

ALTER TABLE baby_shower_event DISABLE ROW LEVEL SECURITY;

-- Seed an empty event row so the editor has something to update.
INSERT INTO baby_shower_event (event_date)
SELECT NULL WHERE NOT EXISTS (SELECT 1 FROM baby_shower_event);

-- ============================================
-- BABY SHOWER — HELPERS (created BEFORE tasks: tasks.helper_id FKs here)
-- ============================================

CREATE TABLE IF NOT EXISTS baby_shower_helpers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  role text NOT NULL,
  color text DEFAULT '#6B5CA5',
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_shower_helpers to anon, authenticated, service_role;

ALTER TABLE baby_shower_helpers DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY SHOWER — GUESTS
-- ============================================
-- Migrations 007 + 008 + 011 (address became JSONB) + 015 (side).

CREATE TABLE IF NOT EXISTS baby_shower_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text,
  phone text,
  address jsonb,
  invitation_sent boolean DEFAULT false,
  invitation_sent_date date,
  rsvp_status text DEFAULT 'pending' CHECK (rsvp_status IN ('pending', 'yes', 'no', 'maybe')),
  rsvp_date date,
  plus_one boolean DEFAULT false,
  plus_one_name text,
  gift_description text,
  gift_photo_path text,
  thank_you_sent boolean DEFAULT false,
  dietary_needs text,
  notes text,
  side text CHECK (side IN ('L', 'B')),
  added_by text DEFAULT 'host',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_shower_guests to anon, authenticated, service_role;

ALTER TABLE baby_shower_guests DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY SHOWER — TASKS
-- ============================================

CREATE TABLE IF NOT EXISTS baby_shower_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  completed boolean DEFAULT false,
  display_order integer DEFAULT 0,
  helper_id uuid REFERENCES baby_shower_helpers(id) ON DELETE SET NULL,
  due_date date,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_shower_tasks to anon, authenticated, service_role;

ALTER TABLE baby_shower_tasks DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY SHOWER — SCHEDULE
-- ============================================

CREATE TABLE IF NOT EXISTS baby_shower_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  time_slot text NOT NULL,
  description text NOT NULL,
  display_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_shower_schedule to anon, authenticated, service_role;

ALTER TABLE baby_shower_schedule DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY SHOWER — PHOTOS
-- ============================================

CREATE TABLE IF NOT EXISTS baby_shower_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_path text NOT NULL,
  uploaded_by text,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_shower_photos to anon, authenticated, service_role;

ALTER TABLE baby_shower_photos DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BABY SHOWER — MENU
-- ============================================

CREATE TABLE IF NOT EXISTS baby_shower_menu (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name text NOT NULL,
  quantity integer DEFAULT 1,
  unit_label text DEFAULT 'servings',
  notes text,
  prepared boolean DEFAULT false,
  display_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.baby_shower_menu to anon, authenticated, service_role;

ALTER TABLE baby_shower_menu DISABLE ROW LEVEL SECURITY;

-- ============================================
-- JOURNAL MEDIA (audio + video on entries)
-- ============================================

CREATE TABLE IF NOT EXISTS journal_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  file_path text NOT NULL,
  file_url text NOT NULL,
  file_name text,
  file_type text NOT NULL CHECK (file_type IN ('video', 'audio')),
  mime_type text NOT NULL,
  file_size_bytes bigint,
  duration_seconds numeric,
  thumbnail_path text,
  caption text,
  share_to_family boolean NOT NULL DEFAULT true,
  sort_order integer DEFAULT 0,
  created_at timestamptz DEFAULT now()
);
grant select, insert, update, delete on public.journal_media to anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS journal_media_entry_id_idx ON journal_media(entry_id);
ALTER TABLE journal_media DISABLE ROW LEVEL SECURITY;

-- ============================================
-- BOOK BUILDER (migrations 034, 036 to 051, household only)
-- ============================================

CREATE TABLE IF NOT EXISTS book_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  date_from date,
  date_to date,
  trip_id uuid REFERENCES trips(id) ON DELETE SET NULL,
  include_authors text NOT NULL DEFAULT 'both' CHECK (include_authors IN ('both', 'chris', 'krista')),
  trim_size text NOT NULL DEFAULT '7x7',
  bleed_in numeric NOT NULL DEFAULT 0.125,
  page_limit integer NOT NULL DEFAULT 140 CHECK (page_limit > 0),
  cover_choice jsonb,
  cover_title text,
  subtitle text,
  byline text NOT NULL DEFAULT 'Chris & Krista',
  dedication text,
  cover_date_line text,
  theme text NOT NULL DEFAULT 'navy',
  entry_source text NOT NULL DEFAULT 'journal' CHECK (entry_source IN ('journal', 'none')),
  author_marks text NOT NULL DEFAULT 'colors' CHECK (author_marks IN ('badge_colors', 'colors', 'none')),
  show_photo_times boolean NOT NULL DEFAULT false,
  edge_safety text NOT NULL DEFAULT 'off' CHECK (edge_safety IN ('off', 'safe', 'strict')),
  auto_templates boolean NOT NULL DEFAULT false,
  face_crops boolean NOT NULL DEFAULT false,
  arrange_photos boolean NOT NULL DEFAULT false,
  page_multiple integer NOT NULL DEFAULT 2 CONSTRAINT book_books_page_multiple CHECK (page_multiple BETWEEN 1 AND 24),
  page_min integer CONSTRAINT book_books_page_min CHECK (page_min IS NULL OR page_min BETWEEN 1 AND 2000),
  cover_title_font text NOT NULL DEFAULT 'cover' CONSTRAINT book_books_cover_title_font CHECK (cover_title_font IN ('cover', 'script')),
  cover_subtitle_script boolean NOT NULL DEFAULT false,
  text_size integer NOT NULL DEFAULT 100 CONSTRAINT book_books_text_size CHECK (text_size BETWEEN 80 AND 130),
  caption_size integer NOT NULL DEFAULT 100 CONSTRAINT book_books_caption_size CHECK (caption_size BETWEEN 80 AND 140),
  front_matter jsonb NOT NULL DEFAULT '{}'::jsonb CONSTRAINT book_books_front_matter_object CHECK (jsonb_typeof(front_matter) = 'object'),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS book_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES book_books(id) ON DELETE CASCADE,
  entry_id uuid REFERENCES journal_entries(id) ON DELETE CASCADE,
  sort_key bigint NOT NULL DEFAULT 0,
  kind text NOT NULL DEFAULT 'entry' CHECK (kind IN ('entry', 'custom')),
  custom_style text NOT NULL DEFAULT 'page' CHECK (custom_style IN ('page', 'chapter')),
  custom_date date,
  custom_title text,
  custom_show_date boolean NOT NULL DEFAULT true,
  added_by_hand boolean NOT NULL DEFAULT false,
  custom_author text NOT NULL DEFAULT 'none' CHECK (custom_author IN ('chris', 'krista', 'both', 'none')),
  custom_body text,
  included boolean NOT NULL DEFAULT true,
  done boolean NOT NULL DEFAULT false,
  split_authors boolean NOT NULL DEFAULT false,
  hero_photo_id uuid REFERENCES entry_photos(id) ON DELETE SET NULL,
  photo_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  hidden_text jsonb NOT NULL DEFAULT '[]'::jsonb,
  text_copy jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_text_copy_array CHECK (jsonb_typeof(text_copy) = 'array'),
  page_layouts jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_page_layouts_array CHECK (jsonb_typeof(page_layouts) = 'array'),
  page_breaks jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_page_breaks_array CHECK (jsonb_typeof(page_breaks) = 'array'),
  seg_captions jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_seg_captions_array CHECK (jsonb_typeof(seg_captions) = 'array'),
  photo_sizes jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_photo_sizes_array CHECK (jsonb_typeof(photo_sizes) = 'array'),
  page_colors jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_page_colors_array CHECK (jsonb_typeof(page_colors) = 'array'),
  left_out jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_left_out_array CHECK (jsonb_typeof(left_out) = 'array'),
  combine jsonb CONSTRAINT book_items_combine_object CHECK (combine IS NULL OR jsonb_typeof(combine) = 'object'),
  chapter_page jsonb CONSTRAINT book_items_chapter_page_object CHECK (chapter_page IS NULL OR jsonb_typeof(chapter_page) = 'object'),
  page_sizes jsonb NOT NULL DEFAULT '[]'::jsonb CONSTRAINT book_items_page_sizes_array CHECK (jsonb_typeof(page_sizes) = 'array'),
  heading_title text,
  heading_date text,
  heading_hide_date boolean NOT NULL DEFAULT false,
  heading_source_hash text,
  layout_override text,
  caption_override text,
  pin_side text CHECK (pin_side IN ('left', 'right')),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (book_id, entry_id),
  CONSTRAINT book_items_kind_entry_check
    CHECK ((kind = 'entry' AND entry_id IS NOT NULL) OR (kind = 'custom' AND entry_id IS NULL))
);
CREATE INDEX IF NOT EXISTS book_items_book_id_idx ON book_items(book_id, sort_key);

CREATE TABLE IF NOT EXISTS book_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES book_books(id) ON DELETE CASCADE,
  path text NOT NULL,
  print_path text,
  width integer,
  height integer,
  print_width integer,
  print_height integer,
  thumb_path text,
  taken_at timestamp without time zone,
  original_name text,
  original_size bigint,
  content_hash text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS book_photos_book_id_idx ON book_photos(book_id, taken_at);
CREATE INDEX IF NOT EXISTS book_photos_path_idx ON book_photos(path);
ALTER TABLE book_photos ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_only ON book_photos FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
grant select, insert, update, delete on public.book_photos to authenticated, service_role;
revoke truncate, references, trigger on public.book_photos from authenticated, anon, public;
CREATE INDEX IF NOT EXISTS book_items_entry_id_idx ON book_items(entry_id);

-- Needs public.is_household() (household lockdown). No anon access.
ALTER TABLE book_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_only ON book_books FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
CREATE POLICY household_only ON book_items FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
grant select, insert, update, delete on public.book_books to authenticated, service_role;
grant select, insert, update, delete on public.book_items to authenticated, service_role;
revoke truncate, references, trigger on public.book_books from authenticated, anon, public;
revoke truncate, references, trigger on public.book_items from authenticated, anon, public;
ALTER TABLE book_items REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE book_items;

-- Proofread's spelling words (047): book_id null is the household
-- dictionary, a book id is "Ignore" in that book. Stored lowercase.
CREATE TABLE IF NOT EXISTS book_dictionary (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  word text NOT NULL CHECK (word = lower(word) AND char_length(word) BETWEEN 1 AND 64),
  book_id uuid REFERENCES book_books(id) ON DELETE CASCADE,
  added_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (word, book_id)
);
ALTER TABLE book_dictionary ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_only ON book_dictionary FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
revoke all on public.book_dictionary from anon, public;
revoke truncate, references, trigger on public.book_dictionary from authenticated, anon, public;
grant select, insert, delete on public.book_dictionary to authenticated;
grant select on public.book_dictionary to service_role;

-- Faces found in photos by the on-device detector (052), once per photo.
-- faces: [{x, y, w, h, score}], fractions of the photo; [] when none.
CREATE TABLE IF NOT EXISTS book_photo_faces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_photo_id uuid UNIQUE REFERENCES entry_photos(id) ON DELETE CASCADE,
  book_photo_id uuid UNIQUE REFERENCES book_photos(id) ON DELETE CASCADE,
  faces jsonb NOT NULL DEFAULT '[]'::jsonb,
  detector text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT book_photo_faces_one_photo CHECK (num_nonnulls(entry_photo_id, book_photo_id) = 1),
  CONSTRAINT book_photo_faces_array CHECK (jsonb_typeof(faces) = 'array')
);
ALTER TABLE book_photo_faces ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_only ON book_photo_faces FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
revoke all on public.book_photo_faces from anon, public;
revoke truncate, references, trigger on public.book_photo_faces from authenticated, anon, public;
grant select, insert, update, delete on public.book_photo_faces to authenticated;

-- Audiences (053): a book's audiences, the photos tagged for them and the
-- pages kept for them. No tag or restriction: everyone. Every key carries
-- the book, so a tag can only point at the same book's photo, page and audience.
ALTER TABLE book_photos ADD CONSTRAINT book_photos_id_book_key UNIQUE (id, book_id);
ALTER TABLE book_items ADD CONSTRAINT book_items_id_book_key UNIQUE (id, book_id);
-- Import batches (057): Add photos runs; each book photo may name its batch,
-- and "Leave out of the book" keeps a tray photo stored but not offered.
CREATE TABLE IF NOT EXISTS book_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES book_books(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT book_import_batches_id_book_key UNIQUE (id, book_id)
);
CREATE INDEX IF NOT EXISTS book_import_batches_book_idx ON book_import_batches (book_id, created_at desc);
ALTER TABLE book_import_batches ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_only ON book_import_batches FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
revoke all on public.book_import_batches from anon, public;
grant select, insert, update, delete on public.book_import_batches to authenticated, service_role;
revoke truncate, references, trigger on public.book_import_batches from authenticated;
ALTER TABLE book_photos ADD COLUMN IF NOT EXISTS import_batch_id uuid;
ALTER TABLE book_photos ADD COLUMN IF NOT EXISTS left_out boolean NOT NULL DEFAULT false;
ALTER TABLE book_photos ADD CONSTRAINT book_photos_import_batch_fk
  FOREIGN KEY (import_batch_id, book_id) REFERENCES book_import_batches (id, book_id)
  ON DELETE SET NULL (import_batch_id);
CREATE TABLE IF NOT EXISTS book_audiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES book_books(id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cover_title text,
  subtitle text,
  byline text,
  cover_date_line text,
  dedication text,
  CONSTRAINT book_audiences_wording_length CHECK (
    coalesce(char_length(cover_title), 0) <= 200 AND coalesce(char_length(subtitle), 0) <= 300
    AND coalesce(char_length(byline), 0) <= 200 AND coalesce(char_length(cover_date_line), 0) <= 200
    AND coalesce(char_length(dedication), 0) <= 2000
  ),
  CONSTRAINT book_audiences_id_book_key UNIQUE (id, book_id),
  CONSTRAINT book_audiences_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  CONSTRAINT book_audiences_color CHECK (color ~ '^#[0-9A-Fa-f]{6}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS book_audiences_book_name ON book_audiences (book_id, lower(btrim(name)));
CREATE TABLE IF NOT EXISTS book_photo_audiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES book_books(id) ON DELETE CASCADE,
  audience_id uuid NOT NULL,
  entry_photo_id uuid REFERENCES entry_photos(id) ON DELETE CASCADE,
  book_photo_id uuid,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT book_photo_audiences_audience FOREIGN KEY (audience_id, book_id) REFERENCES book_audiences (id, book_id) ON DELETE CASCADE,
  CONSTRAINT book_photo_audiences_book_photo FOREIGN KEY (book_photo_id, book_id) REFERENCES book_photos (id, book_id) ON DELETE CASCADE,
  CONSTRAINT book_photo_audiences_one_photo CHECK (num_nonnulls(entry_photo_id, book_photo_id) = 1),
  CONSTRAINT book_photo_audiences_entry_key UNIQUE (audience_id, entry_photo_id),
  CONSTRAINT book_photo_audiences_book_key UNIQUE (audience_id, book_photo_id)
);
CREATE INDEX IF NOT EXISTS book_photo_audiences_book ON book_photo_audiences (book_id);
CREATE INDEX IF NOT EXISTS book_photo_audiences_entry_photo ON book_photo_audiences (entry_photo_id);
CREATE INDEX IF NOT EXISTS book_photo_audiences_book_photo ON book_photo_audiences (book_photo_id);
CREATE TABLE IF NOT EXISTS book_item_audiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES book_books(id) ON DELETE CASCADE,
  audience_id uuid NOT NULL,
  item_id uuid NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT book_item_audiences_audience FOREIGN KEY (audience_id, book_id) REFERENCES book_audiences (id, book_id) ON DELETE CASCADE,
  CONSTRAINT book_item_audiences_item FOREIGN KEY (item_id, book_id) REFERENCES book_items (id, book_id) ON DELETE CASCADE,
  CONSTRAINT book_item_audiences_key UNIQUE (audience_id, item_id)
);
CREATE INDEX IF NOT EXISTS book_item_audiences_book ON book_item_audiences (book_id);
CREATE INDEX IF NOT EXISTS book_item_audiences_item ON book_item_audiences (item_id);
ALTER TABLE book_audiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_photo_audiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_item_audiences ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_only ON book_audiences FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
CREATE POLICY household_only ON book_photo_audiences FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
CREATE POLICY household_only ON book_item_audiences FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
revoke all on public.book_audiences from anon, public;
revoke all on public.book_photo_audiences from anon, public;
revoke all on public.book_item_audiences from anon, public;
revoke truncate, references, trigger on public.book_audiences from authenticated, anon, public;
revoke truncate, references, trigger on public.book_photo_audiences from authenticated, anon, public;
revoke truncate, references, trigger on public.book_item_audiences from authenticated, anon, public;
grant select, insert, update, delete on public.book_audiences to authenticated;
grant select, insert, delete on public.book_photo_audiences to authenticated;
grant select, insert, delete on public.book_item_audiences to authenticated;
-- A custom page's own title and text in one audience's version (054). Null: the master's.
CREATE TABLE IF NOT EXISTS book_item_audience_text (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES book_books(id) ON DELETE CASCADE,
  audience_id uuid NOT NULL,
  item_id uuid NOT NULL,
  custom_title text,
  custom_body text,
  custom_subtitle text,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT book_item_audience_text_audience FOREIGN KEY (audience_id, book_id) REFERENCES book_audiences (id, book_id) ON DELETE CASCADE,
  CONSTRAINT book_item_audience_text_item FOREIGN KEY (item_id, book_id) REFERENCES book_items (id, book_id) ON DELETE CASCADE,
  CONSTRAINT book_item_audience_text_key UNIQUE (audience_id, item_id),
  CONSTRAINT book_item_audience_text_some CHECK (custom_title IS NOT NULL OR custom_body IS NOT NULL OR custom_subtitle IS NOT NULL),
  CONSTRAINT book_item_audience_text_length CHECK (coalesce(char_length(custom_title), 0) <= 200 AND coalesce(char_length(custom_body), 0) <= 20000),
  CONSTRAINT book_item_audience_text_subtitle_length CHECK (coalesce(char_length(custom_subtitle), 0) <= 200)
);
CREATE INDEX IF NOT EXISTS book_item_audience_text_book ON book_item_audience_text (book_id);
CREATE INDEX IF NOT EXISTS book_item_audience_text_item ON book_item_audience_text (item_id);
ALTER TABLE book_item_audience_text ENABLE ROW LEVEL SECURITY;
CREATE POLICY household_only ON book_item_audience_text FOR ALL TO authenticated
  USING (public.is_household()) WITH CHECK (public.is_household());
revoke all on public.book_item_audience_text from anon, public;
revoke truncate, references, trigger on public.book_item_audience_text from authenticated, anon, public;
grant select, insert, update, delete on public.book_item_audience_text to authenticated;

-- 055: print prices, snapshots and their restore, who has the editing panel open. As in the migration.
${sql055.replace(/\r\n/g, '\n').split('\n-- Rollback:')[0].trim()}

-- ============================================
-- STORAGE BUCKET
-- ============================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('kristory-photos', 'kristory-photos', true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kristory-media', 'kristory-media', true, 52428800, ARRAY[
  'video/mp4', 'video/webm', 'video/quicktime',
  'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/webm', 'audio/wav', 'audio/x-wav',
  'image/jpeg'
])
ON CONFLICT (id) DO NOTHING;

------------ END SQL ------------

================================================================================
4. CONFIGURE STORAGE BUCKET ACCESS
================================================================================

In the Supabase dashboard:
  a) Go to Storage > kristory-photos bucket
  b) Click "Policies" and add these policies:
     - Allow SELECT (read) for all users (public read)
     - Allow INSERT (upload) for all users (public write)
     - Allow DELETE for all users

  Or run this SQL:

  CREATE POLICY "Public read" ON storage.objects FOR SELECT
    USING (bucket_id = 'kristory-photos');
  CREATE POLICY "Public insert" ON storage.objects FOR INSERT
    WITH CHECK (bucket_id = 'kristory-photos');
  CREATE POLICY "Public delete" ON storage.objects FOR DELETE
    USING (bucket_id = 'kristory-photos');

  The kristory-media bucket (audio/video) needs the same three policies:

  CREATE POLICY "kristory-media public read" ON storage.objects FOR SELECT
    USING (bucket_id = 'kristory-media');
  CREATE POLICY "kristory-media public insert" ON storage.objects FOR INSERT
    WITH CHECK (bucket_id = 'kristory-media');
  CREATE POLICY "kristory-media public delete" ON storage.objects FOR DELETE
    USING (bucket_id = 'kristory-media');

================================================================================
5. SET UP THE APP
================================================================================

a) Clone or recreate the repository:
   git clone https://github.com/homer31383/kristory.git
   cd kristory

b) Install dependencies:
   npm install

c) Create .env file with your Supabase credentials:
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY_HERE

d) Test locally:
   npm run dev

e) Build for production:
   npm run build

================================================================================
6. DEPLOY TO VERCEL
================================================================================

a) Push to GitHub:
   git remote add origin https://github.com/YOUR_USERNAME/kristory.git
   git push -u origin main

b) Go to https://vercel.com and import the GitHub repository.

c) Set environment variables in Vercel project settings:
   - VITE_SUPABASE_URL = https://YOUR_PROJECT.supabase.co
   - VITE_SUPABASE_ANON_KEY = YOUR_ANON_KEY_HERE

d) Deploy:
   npx vercel --prod

   Or connect to GitHub for automatic deploys on push.

================================================================================
7. RESTORE DATA FROM BACKUP
================================================================================

The data.json file in this backup contains all journal entries, tagged items,
recipes, trips, milestones, family posts, and app settings.

To restore data:

a) MANUAL SQL APPROACH:
   - Open data.json and use the structured data to write INSERT statements
   - Insert in dependency order:
     1. categories (if custom categories exist beyond seeds)
     2. journal_entries
     3. entry_sections
     4. entry_photos (after uploading photos — see step 8)
     5. tagged_items (includes the Library rich-book columns —
        author/status/format/summary/themes/what_stuck/cover_url/etc.)
     6. tagged_item_recipe_tags
     7. tagged_item_participants
     8. media_tags (seeded by step 3 SQL; insert any user-added rows)
     9. tagged_item_media_tags
    10. trips
    11. trip_entries
    12. baby_profile (UPDATE the existing row)
    13. baby_milestones
    14. family_posts
    15. family_post_photos
    16. baby_name_suggestions
    17. app_settings
    18. baby_shower_event (UPDATE the existing row)
    19. baby_shower_helpers (before tasks — tasks.helper_id FKs here)
    20. baby_shower_guests
    21. baby_shower_tasks
    22. baby_shower_schedule
    23. baby_shower_photos
    24. baby_shower_menu
    25. journal_media (after uploading media files, see step 8;
        file_url = {SUPABASE_URL}/storage/v1/object/public/kristory-media/{file_path})
    26. book_books, then book_items (data.json "books": match entries by
        entry_date and photos by storage_path; print copies under print/
        are not in this ZIP and can be made again from the originals)
    27. book_dictionary (data.json "spelling_dictionary": book_id null;
        each book's "ignored_words": that book's id)
    28. book_photo_faces (data.json "photo_faces": match photos by
        storage_path; book_photo true means a book_photos row. Optional:
        Find faces in book settings makes them again)
    29. book_audiences, then book_photo_audiences and book_item_audiences
        (data.json each book's "audiences": photos by storage_path, book_photo
        true means a book_photos row; pages by sort_key, entry_date and
        custom_title)
    30. book_item_audience_text (data.json each audience's "page_text":
        the custom page by sort_key and custom_title; own_title and
        own_body are its text in that audience's version). Each audience's
        cover_title, subtitle, byline, cover_date_line and dedication go on
        its book_audiences row in step 29
    31. book_books.price_per_page and cover_price (data.json each book's
        "price_per_page" and "cover_price"). Snapshots are not restored
        from this ZIP: each book's "snapshots" only lists them; take new
        ones after the rebuild
    32. book_items.page_colors (data.json each item's "page_colors": seg,
        page, color and mix as they are; photos by storage_path, as the
        page's photo ids; done with step 26)
    33. book_import_batches and book_photos.import_batch_id, left_out
        (data.json each book's "import_batches": name, created_at; each
        book photo's "import_batch" by name and "left_out"; done with
        step 26)
    34. book_books.cover_title_font and cover_subtitle_script (data.json
        each book's "cover_title_font" and "cover_subtitle_script")
    35. book_items.chapter_page (data.json each item's "chapter_page" as
        it is: subtitle, list, thumbs, labels by day; done with step 26)
        and book_item_audience_text.custom_subtitle (each audience's
        "page_text" "own_subtitle"; done with step 30)
    36. book_books.text_size and caption_size (data.json each book's
        "text_size" and "caption_size") and book_items.page_sizes (each
        item's "page_sizes": seg, page, text, caption and cont as they
        are; photos by storage_path, as the page's photo ids; done with
        step 26). Each photo slot's "rotate" and "straighten" go back on
        its slot in photo_ids with step 26
    37. book_books.front_matter (data.json each book's "front_matter" as it
        is: combine, color, size)

b) FUTURE RESTORE TOOL:
   - A "Restore from Backup" feature in Settings is planned
   - Upload data.json and it will handle the import automatically

================================================================================
8. RE-UPLOAD PHOTOS
================================================================================

Photos are in the photos/ folder of this backup, organized as:
  photos/{entry_date}/{uuid}.jpg

To re-upload:

a) SUPABASE DASHBOARD:
   - Go to Storage > kristory-photos
   - For each date folder, create the folder and upload the JPG files

b) SUPABASE CLI:
   npx supabase storage cp ./photos/ storage://kristory-photos/ --recursive

c) PROGRAMMATIC:
   Use the Supabase JS client to upload each file:

   const { data, error } = await supabase.storage
     .from('kristory-photos')
     .upload(storagePath, fileBlob, { contentType: 'image/jpeg' })

   The storage_path in data.json matches the path in the photos/ folder.

Audio and video clips are in the media/ folder, organized as:
  media/{entry_id}/{uuid}.{ext}         (the clip)
  media/{entry_id}/{uuid}-thumb.jpg     (video poster frame)

Upload them to the kristory-media bucket at the same paths, e.g.:
   npx supabase storage cp ./media/ storage://kristory-media/ --recursive

The file_path and thumbnail_path values in data.json match those paths.

================================================================================
9. REBUILDING THE APP FROM SCRATCH
================================================================================

If you've lost the source code entirely, the full app can be rebuilt by giving
Claude Code (or any AI coding assistant) the rebuild prompt file:

  THE-KRISTORY-REBUILD-PROMPT.txt

This file (kept separately from this backup) contains the complete
specification for recreating every component, hook, view, and feature.
Combined with this REBUILD-GUIDE.txt and the data.json backup, you can
fully reconstruct The Kristory.

================================================================================
10. USER IDS (IMPORTANT — REFERENCED IN DATA)
================================================================================

These UUIDs are used throughout the database. When rebuilding, create the
users table with these exact IDs so that data.json references remain valid:

${userLines}

================================================================================
END OF REBUILD GUIDE
================================================================================
`
}

// ---- Photo download ----

async function downloadPhotos(
  photos: any[],
  zip: JSZip,
  onProgress: ProgressCallback,
) {
  const photosFolder = zip.folder('photos')!
  const total = photos.length
  const BATCH = 10

  for (let i = 0; i < total; i += BATCH) {
    const batch = photos.slice(i, i + BATCH)
    const results = await Promise.allSettled(
      batch.map(async (photo: any) => {
        const url = getStorageUrl(photo.storage_path)
        const resp = await fetch(url)
        if (!resp.ok) return null
        const blob = await resp.blob()
        return { path: photo.storage_path, blob }
      })
    )

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        photosFolder.file(result.value.path, result.value.blob)
      }
    }

    onProgress({
      phase: 'Downloading photos',
      detail: `${Math.min(i + BATCH, total)} of ${total}`,
      current: Math.min(i + BATCH, total),
      total,
    })
  }
}

// ---- Audio/video download ----

async function downloadMedia(
  media: any[],
  zip: JSZip,
  onProgress: ProgressCallback,
) {
  const mediaFolder = zip.folder('media')!
  const paths: string[] = media.flatMap((m: any) => (m.thumbnail_path ? [m.file_path, m.thumbnail_path] : [m.file_path]))
  const total = paths.length
  // Videos run up to 50MB each, so keep fewer in flight than photos.
  const BATCH = 3

  for (let i = 0; i < total; i += BATCH) {
    const batch = paths.slice(i, i + BATCH)
    const results = await Promise.allSettled(
      batch.map(async (path) => {
        const resp = await fetch(getMediaUrl(path))
        if (!resp.ok) return null
        return { path, blob: await resp.blob() }
      })
    )

    for (const result of results) {
      if (result.status === 'fulfilled' && result.value) {
        // Already-compressed formats; deflating them just burns time.
        mediaFolder.file(result.value.path, result.value.blob, { compression: 'STORE' })
      }
    }

    onProgress({
      phase: 'Downloading audio & video',
      detail: `${Math.min(i + BATCH, total)} of ${total}`,
      current: Math.min(i + BATCH, total),
      total,
    })
  }
}

// ---- Estimate size ----

export async function estimateBackupSize(): Promise<{ photoCount: number; estimatedMB: number }> {
  const { count, error } = await supabase
    .from('entry_photos')
    .select('*', { count: 'exact', head: true })
  if (error) throw error
  const photoCount = count ?? 0
  // Audio/video sizes are stored, so add them exactly. Ignore failures
  // (e.g. before the journal_media migration has run).
  const { data: mediaRows } = await supabase.from('journal_media').select('file_size_bytes')
  const mediaBytes = (mediaRows ?? []).reduce((sum, m) => sum + (Number(m.file_size_bytes) || 0), 0)
  // Rough estimate: ~200KB per resized photo + ~1MB for JSON data
  const estimatedMB = Math.round((photoCount * 200) / 1024 + 1 + mediaBytes / (1024 * 1024))
  return { photoCount, estimatedMB }
}

// ---- Main export ----

export async function createFullBackup(onProgress: ProgressCallback) {
  // 1. Fetch all data
  const raw = await fetchData(onProgress)

  // 2. Build JSON
  onProgress({ phase: 'Building backup package...' })
  const dataJson = buildDataJson(raw)
  const readme = buildReadme(raw)
  const rebuildGuide = buildRebuildGuide(raw)

  // 3. Create ZIP
  const zip = new JSZip()
  const dateStr = format(new Date(), 'yyyy-MM-dd')
  const folder = zip.folder(`kristory-backup-${dateStr}`)!

  folder.file('data.json', JSON.stringify(dataJson, null, 2))
  folder.file('README.txt', readme)
  folder.file('REBUILD-GUIDE.txt', rebuildGuide)

  // 4. Download photos
  if (raw.photos.length > 0) {
    // Journal photos and book photos (display copies; print copies are not in the backup).
    await downloadPhotos([...raw.photos, ...raw.bookPhotos.map((p: any) => ({ storage_path: p.path }))], folder, onProgress)
  }
  if (raw.journalMedia.length > 0) {
    await downloadMedia(raw.journalMedia, folder, onProgress)
  }

  // 5. Generate ZIP
  onProgress({ phase: 'Compressing backup...' })
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })

  // 6. Record last backup date
  await supabase
    .from('app_settings')
    .upsert({ key: 'last_backup_date', value: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'key' })

  // 7. Trigger download
  onProgress({ phase: 'Done! Downloading...' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `kristory-backup-${dateStr}.zip`
  a.click()
  URL.revokeObjectURL(url)
}

// ---- Backup reminder helpers ----

export async function getBackupSettings(): Promise<{
  lastBackupDate: string | null
  reminderEnabled: boolean
  reminderFrequency: 'weekly' | 'monthly'
}> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', ['last_backup_date', 'backup_reminder', 'backup_frequency'])

  if (error) throw error

  const map = new Map((data ?? []).map((r: any) => [r.key, r.value]))
  return {
    lastBackupDate: map.get('last_backup_date') ?? null,
    reminderEnabled: map.get('backup_reminder') === 'true',
    reminderFrequency: (map.get('backup_frequency') as 'weekly' | 'monthly') ?? 'monthly',
  }
}

export async function setBackupReminder(enabled: boolean, frequency: 'weekly' | 'monthly') {
  const now = new Date().toISOString()
  await supabase.from('app_settings').upsert([
    { key: 'backup_reminder', value: String(enabled), updated_at: now },
    { key: 'backup_frequency', value: frequency, updated_at: now },
  ], { onConflict: 'key' })
}
