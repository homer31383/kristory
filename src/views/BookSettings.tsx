import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useDeleteBook, useUpdateBook, type BookWording } from '../hooks/useBooks'
import { useBookPagination } from '../hooks/useBookPagination'
import { pageColorOf } from '../book/pageColor'
import { pageList } from '../book/checks'
import { bookWording, buildCoverData, withCoverPhotos, wordingOf, type CoverPhotoChoice } from '../book/cover'
import { CoverPhotos } from '../book/CoverPhotos'
import { photoTime } from '../book/captions'
import { bookTheme } from '../book/tokens'
import type { BookPhoto } from '../book/model'
import { bookDateLine } from '../book/layouts/cover'
import { WordingFields, WordingPreview } from '../book/WordingForm'
import { ThumbBackfill } from '../book/ThumbBackfill'
import { EdgeSafetyCard } from '../book/EdgeSafetyCard'
import { FaceFinder } from '../book/FaceFinder'
import { bookPhotoKeys } from '../book/faceCrop'
import { edgeSafety, type EdgeSafety } from '../book/edge'
import { switchesToInclude } from '../book/newBookPlan'
import { pageTarget } from '../book/paginate'
import { money, parsePrice, printCost } from '../book/checks'
import type { Book, BookAuthors } from '../types'

const inputStyle = {
  backgroundColor: 'var(--input-bg)',
  borderColor: 'var(--border-card)',
  color: 'var(--text-primary)',
}

const cardStyle = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }


/** /book/:bookId/settings: the book's name, range, authors, page limit and printed wording. */
export default function BookSettings() {
  const { bookId } = useParams()
  const navigate = useNavigate()
  const pagination = useBookPagination(bookId)
  const { book, isLoading } = pagination

  if (isLoading) {
    return <div className="h-40 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
  }
  if (!book) {
    return (
      <p className="text-sm py-10 text-center" style={{ color: 'var(--text-secondary)' }}>
        This book no longer exists.
      </p>
    )
  }
  return <SettingsForm key={book.id} book={book} pagination={pagination} onBack={() => navigate(`/book/${book.id}`)} onDeleted={() => navigate('/book')} />
}

function SettingsForm({
  book,
  pagination,
  onBack,
  onDeleted,
}: {
  book: Book
  pagination: ReturnType<typeof useBookPagination>
  onBack: () => void
  onDeleted: () => void
}) {
  const { coverData, views, entries, bookPhotos, photoById } = pagination
  const updateBook = useUpdateBook()
  const deleteBook = useDeleteBook()
  const [title, setTitle] = useState(book.title)
  const [dateFrom, setDateFrom] = useState(book.date_from ?? '')
  const [dateTo, setDateTo] = useState(book.date_to ?? '')
  // Journal entries, Include or None (entry_source): null until picked here.
  const [entryPick, setEntryPick] = useState<Book['entry_source'] | null>(null)
  const [authors, setAuthors] = useState<BookAuthors>(book.include_authors)
  const [pageLimit, setPageLimit] = useState(book.page_limit)
  // The printer's page rule (054): a multiple and a minimum; blank pages are added at the end to meet them.
  const savedMultiple = book.page_multiple ?? 2
  const savedMin = book.page_min ?? null
  const [pageMultiple, setPageMultiple] = useState(savedMultiple)
  const [pageMin, setPageMin] = useState<number | null>(savedMin)
  // Print prices (055): typed by hand, empty for none; nothing in the app has a price of its own.
  const priceText = (v: number | null | undefined) => (v == null ? '' : money(Number(v)))
  const [perPageText, setPerPageText] = useState(() => priceText(book.price_per_page))
  const [coverText, setCoverText] = useState(() => priceText(book.cover_price))
  const [wording, setWording] = useState<BookWording>(() => wordingOf(book))
  const [photoTimes, setPhotoTimes] = useState(!!book.show_photo_times)
  // Edge safety (048): saved with the form; the previews show it as chosen.
  const [edge, setEdge] = useState<EdgeSafety>(() => edgeSafety(book.edge_safety))
  // Photo layouts (052): the photo templates on photo pages, and crops centered on faces; saved with the form.
  const [autoTemplates, setAutoTemplates] = useState(!!book.auto_templates)
  const [faceCrops, setFaceCrops] = useState(!!book.face_crops)
  // "Arrange photos to fit" (053): only with the photo templates on.
  const [arrange, setArrange] = useState(!!book.arrange_photos)
  // Every photo this book uses or holds (its items' photos, kept off a page or not, and its photo tray), for Find faces.
  const bookPhotoList = useMemo(
    () => bookPhotoKeys(pagination.items, bookPhotos).map((k) => photoById.get(k)).filter((p): p is BookPhoto => !!p),
    [pagination.items, bookPhotos, photoById],
  )
  // Review's "Find faces" link opens this card (#faces), once the page has laid out.
  const { hash } = useLocation()
  useEffect(() => {
    if (hash !== '#faces' && hash !== '#bleed') return
    const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 60)
    return () => window.clearTimeout(t)
  }, [hash])
  // Pages whose background is not white (056 page colors, and the layouts designed on navy, mid or pale): Bleed.
  const coloredPages = useMemo(
    () => (pagination.pagination?.pages ?? []).filter((p) => p.kind !== 'blank' && pageColorOf(p) !== 'white').map((p) => p.number),
    [pagination.pagination],
  )
  const samplePhoto = useMemo(() => views.find((v) => v.item.included && v.photos.length > 0)?.photos[0]?.photo ?? null, [views])
  // How many of the included photos have a time: a capture time (046 journal uploads, imports, the photo tray) or one set by hand.
  const timed = useMemo(() => {
    const photos = new Map(views.filter((v) => v.item.included).flatMap((v) => v.photos.map((p) => [p.photo.id, p] as const)))
    return { all: photos.size, withTime: [...photos.values()].filter((p) => !!photoTime(p.slot, p.photo)).length }
  }, [views])
  // Cover photos (cover_choice: photo ids, focal points, strengths, No photo, style), saved with the form.
  const [coverPick, setCoverPick] = useState<CoverPhotoChoice>(() => {
    const c = book.cover_choice ?? {}
    return { style: c.style, photo_id: c.photo_id ?? null, back_photo_id: c.back_photo_id ?? null, front: c.front, back: c.back }
  })
  // Photos picked from days outside the book, until a save brings them in through the book's own query.
  const [picked, setPicked] = useState<Map<string, BookPhoto>>(() => new Map())
  const allPhotos = useMemo(() => {
    if (picked.size === 0) return photoById
    const out = new Map(photoById)
    for (const [id, p] of picked) if (!out.has(id)) out.set(id, p)
    return out
  }, [photoById, picked])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!savedAt) return
    const t = window.setTimeout(() => setSavedAt(null), 2500)
    return () => window.clearTimeout(t)
  }, [savedAt])

  const blank = book.entry_source === 'none'
  const rangeOk = !!book.trip_id || (!!dateFrom && !!dateTo && dateFrom <= dateTo)
  const draftFrom = book.trip_id ? book.date_from : rangeOk ? dateFrom : book.date_from
  const draftTo = book.trip_id ? book.date_to : rangeOk ? dateTo : book.date_to
  // entry_source changes only by the choice below, or when a book with no
  // entries and no dates first gets a range (it then includes them, unless
  // None is picked). Saving anything else never switches it.
  const rangeTyped = !book.trip_id && !!dateFrom && !!dateTo && dateFrom <= dateTo
  const entrySource = entryPick ?? (switchesToInclude(book, false, rangeTyped) ? 'journal' : book.entry_source)
  const showEntries = rangeOk || !!(book.date_from && book.date_to)

  const laidOut = pagination.pagination
  // Pages before the rule's blanks (the blanks the book adds at the end), and what the rule as typed would make.
  const content = useMemo(() => {
    const list = laidOut?.pages ?? []
    let n = list.length
    while (n > 0 && list[n - 1].kind === 'blank') n--
    return n
  }, [laidOut])
  const multipleOk = Number.isInteger(pageMultiple) && pageMultiple >= 1 && pageMultiple <= 24
  const minOk = pageMin === null || (Number.isInteger(pageMin) && pageMin >= 1 && pageMin <= 2000)
  const ruled = pageTarget(content, multipleOk ? pageMultiple : savedMultiple, minOk ? pageMin : savedMin)
  const perPage = parsePrice(perPageText)
  const coverPrice = parsePrice(coverText)
  const savedPerPage = book.price_per_page == null ? null : Number(book.price_per_page)
  const savedCover = book.cover_price == null ? null : Number(book.cover_price)
  const estimate = printCost(ruled, { price_per_page: perPage ?? null, cover_price: coverPrice ?? null })
  const preview = useMemo(() => {
    if (!coverData) return null
    const drawn = buildCoverData({ ...book, cover_choice: withCoverPhotos(book.cover_choice, coverPick) }, views, allPhotos, laidOut ?? undefined)
    const words = bookWording({ ...book, ...wording, title: title.trim() || book.title, date_from: draftFrom, date_to: draftTo })
    return { cover: { ...drawn.cover, ...words, edge }, style: drawn.style }
  }, [coverData, book, coverPick, views, allPhotos, laidOut, wording, title, draftFrom, draftTo, edge])

  const save = () => {
    setError(null)
    updateBook.mutate(
      {
        id: book.id,
        patch: {
          title: title.trim() || book.title,
          include_authors: authors,
          page_limit: pageLimit > 0 ? pageLimit : book.page_limit,
          // Sent only when changed, so a save works before 054 runs while the rule is untouched.
          ...(multipleOk && pageMultiple !== savedMultiple ? { page_multiple: pageMultiple } : {}),
          ...(minOk && pageMin !== savedMin ? { page_min: pageMin } : {}),
          // Sent only when changed, so a save works before 055 runs while the prices are untouched.
          ...(perPage !== undefined && perPage !== savedPerPage ? { price_per_page: perPage } : {}),
          ...(coverPrice !== undefined && coverPrice !== savedCover ? { cover_price: coverPrice } : {}),
          ...(book.trip_id || !rangeOk ? {} : { date_from: dateFrom, date_to: dateTo }),
          ...(entrySource !== book.entry_source ? { entry_source: entrySource } : {}),
          cover_title: wording.cover_title?.trim() || null,
          subtitle: wording.subtitle?.trim() ?? '',
          byline: wording.byline?.trim() ?? '',
          dedication: wording.dedication?.trim() || null,
          cover_date_line: wording.cover_date_line == null ? null : wording.cover_date_line.trim(),
          author_marks: wording.author_marks,
          cover_title_font: wording.cover_title_font ?? 'cover',
          cover_subtitle_script: wording.cover_subtitle_script === true,
          cover_choice: withCoverPhotos(book.cover_choice, coverPick),
          show_photo_times: photoTimes,
          edge_safety: edge,
          auto_templates: autoTemplates,
          face_crops: faceCrops,
          arrange_photos: arrange,
        },
      },
      {
        onSuccess: () => setSavedAt(Date.now()),
        onError: (err) => setError(err instanceof Error ? err.message : 'Could not save.'),
      },
    )
  }

  return (
    <div className="pb-24">
      <div className="flex items-center gap-2 mb-4">
        <button
          onClick={onBack}
          className="w-10 h-10 flex items-center justify-center rounded-lg cursor-pointer flex-shrink-0"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Back to the book"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1 className="flex-1 min-w-0 text-xl font-bold truncate" style={{ fontFamily: "'Playfair Display', serif", color: 'var(--text-primary)' }}>
          Book settings
        </h1>
      </div>

      <div className="rounded-xl border p-4 mb-4 space-y-3" style={cardStyle}>
        <div>
          <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Book name</label>
          <input spellCheck lang="en-US" type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border p-2.5 text-sm" style={inputStyle} />
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>What the books list calls it.</p>
        </div>
        {blank && !showEntries && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            This book started blank. Add a date range to bring in journal entries from it; your own pages stay where they are.
          </p>
        )}
        {!book.trip_id && (
          <div className="flex gap-3">
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="flex-1 min-w-0 rounded-lg border p-2.5 text-sm" style={inputStyle} aria-label="From" />
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="flex-1 min-w-0 rounded-lg border p-2.5 text-sm" style={inputStyle} aria-label="To" />
          </div>
        )}
        {showEntries && (
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Journal entries</label>
            <div className="flex gap-2">
              {(['journal', 'none'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setEntryPick(v)}
                  className="flex-1 py-2 rounded-lg text-xs font-medium border cursor-pointer"
                  style={{
                    borderColor: entrySource === v ? 'var(--accent)' : 'var(--border-card)',
                    backgroundColor: entrySource === v ? 'var(--accent)' : 'transparent',
                    color: entrySource === v ? 'white' : 'var(--text-primary)',
                  }}
                  aria-pressed={entrySource === v}
                  data-entry-source={v}
                >
                  {v === 'journal' ? 'Include' : 'None'}
                </button>
              ))}
            </div>
            <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
              {entrySource === 'journal'
                ? book.trip_id
                  ? "The trip's journal entries are drafted into the book."
                  : "The journal's entries in these dates are drafted into the book."
                : 'No journal entries are drafted. Entries picked with Add journal entries stay, and so do your own pages.'}
              {entrySource === 'none' && book.entry_source === 'journal' ? ' Saving hides the drafted entries; their choices are kept and come back with Include.' : ''}
              {entryPick === null && entrySource !== book.entry_source ? ' This book had no dates, so it includes the entries once it gets them; pick None to keep it without.' : ''}
            </p>
          </div>
        )}
        <div className="flex gap-2">
          {(['both', 'chris', 'krista'] as const).map((a) => (
            <button
              key={a}
              onClick={() => setAuthors(a)}
              className="flex-1 py-2 rounded-lg text-xs font-medium border cursor-pointer"
              style={{
                borderColor: authors === a ? 'var(--accent)' : 'var(--border-card)',
                backgroundColor: authors === a ? 'var(--accent)' : 'transparent',
                color: authors === a ? 'white' : 'var(--text-primary)',
              }}
            >
              {a === 'both' ? 'Both' : a === 'chris' ? 'Chris only' : 'Krista only'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs" style={{ color: 'var(--text-secondary)' }}>Page limit</label>
          <input type="number" min={2} step={2} value={pageLimit} onChange={(e) => setPageLimit(Number(e.target.value) || 0)} className="w-24 rounded-lg border p-2 text-sm" style={inputStyle} />
          <span className="text-xs ml-auto" style={{ color: 'var(--text-muted)' }}>{book.trim_size.replace('x', ' x ')} in</span>
        </div>
        <div className="rounded-lg border p-3 space-y-2" style={{ borderColor: 'var(--border-card)' }} data-page-rule>
          <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Printer's page rule</div>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            The page counts your printer accepts. Blank pages are added at the end of the book (and of every version) to meet it. The page limit above
            is the most pages.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs" style={{ color: 'var(--text-secondary)' }} htmlFor="page-multiple">Pages in multiples of</label>
            <input
              id="page-multiple"
              type="number"
              min={1}
              max={24}
              value={pageMultiple}
              onChange={(e) => setPageMultiple(Math.floor(Number(e.target.value)) || 0)}
              className="w-20 rounded-lg border p-2 text-sm"
              style={inputStyle}
              data-page-multiple
            />
            <label className="text-xs ml-2" style={{ color: 'var(--text-secondary)' }} htmlFor="page-min">At least</label>
            <input
              id="page-min"
              type="number"
              min={1}
              max={2000}
              value={pageMin ?? ''}
              placeholder="none"
              onChange={(e) => setPageMin(e.target.value === '' ? null : Math.floor(Number(e.target.value)) || null)}
              className="w-20 rounded-lg border p-2 text-sm"
              style={inputStyle}
              data-page-min
            />
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>pages</span>
          </div>
          {!multipleOk && <p className="text-[11px]" style={{ color: '#B23A35' }}>The multiple is a whole number from 1 to 24.</p>}
          {!minOk && <p className="text-[11px]" style={{ color: '#B23A35' }}>The minimum is a whole number from 1 to 2000, or empty for none.</p>}
          {laidOut && (
            <p className="text-[11px]" style={{ color: ruled > pageLimit ? '#B23A35' : 'var(--text-muted)' }} data-page-rule-line>
              {`${content} pages of content, ${ruled} with the rule (${ruled - content === 0 ? 'no blank pages added' : `${ruled - content} blank ${ruled - content === 1 ? 'page' : 'pages'} at the end`}).`}
              {ruled > pageLimit ? ` That is ${ruled - pageLimit} over the page limit.` : ''}
            </p>
          )}
        </div>
        <div className="rounded-lg border p-3 space-y-2" style={{ borderColor: 'var(--border-card)' }} data-print-prices>
          <div className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>Print prices</div>
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            From your printer, in your currency. The Book check in the Preview shows each version's estimated cost: its pages, blank pages included,
            times the price per page, plus the cover. Leave them empty for no estimate.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs" style={{ color: 'var(--text-secondary)' }} htmlFor="price-page">Price per page</label>
            <input
              id="price-page"
              inputMode="decimal"
              value={perPageText}
              placeholder="none"
              onChange={(e) => setPerPageText(e.target.value)}
              className="w-24 rounded-lg border p-2 text-sm"
              style={inputStyle}
              data-price-page
            />
            <label className="text-xs ml-2" style={{ color: 'var(--text-secondary)' }} htmlFor="price-cover">Cover price</label>
            <input
              id="price-cover"
              inputMode="decimal"
              value={coverText}
              placeholder="none"
              onChange={(e) => setCoverText(e.target.value)}
              className="w-24 rounded-lg border p-2 text-sm"
              style={inputStyle}
              data-price-cover
            />
          </div>
          {(perPage === undefined || coverPrice === undefined) && (
            <p className="text-[11px]" style={{ color: '#B23A35' }}>A price is a number of 0 or more with up to 2 decimals, like 0.45, or empty.</p>
          )}
          {laidOut && estimate.total !== null && (
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }} data-price-line>
              {`This book: ${ruled} pages x ${money(estimate.perPage ?? 0)} + ${money(estimate.cover ?? 0)} = ${money(estimate.total)}.`}
            </p>
          )}
        </div>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          A wider range adds the new days to the book. A narrower one hides days outside it but keeps their choices.
        </p>
      </div>

      <div className="rounded-xl border p-4 mb-4 space-y-4" style={cardStyle}>
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Cover and title page</h2>
        {preview && <WordingPreview cover={preview.cover} style={preview.style} />}
        <WordingFields
          value={wording}
          onChange={(patch) => setWording((w) => ({ ...w, ...patch }))}
          derivedDateLine={bookDateLine(draftFrom, draftTo)}
          titlePlaceholder={title.trim() || book.title}
        />
      </div>

      {preview && (
        <div className="rounded-xl border p-4 mb-4 space-y-3" style={cardStyle}>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Cover photos</h2>
          <CoverPhotos
            value={coverPick}
            onChange={setCoverPick}
            cover={preview.cover}
            style={preview.style}
            themeStyle={bookTheme(book.theme).coverStyle}
            views={views}
            entries={entries ?? []}
            bookPhotos={bookPhotos ?? []}
            photoById={allPhotos}
            onPicked={(p) => setPicked((m) => (m.has(p.id) ? m : new Map(m).set(p.id, p)))}
            firstDate={book.date_from ?? ''}
          />
        </div>
      )}

      <div className="rounded-xl border p-4 mb-4 space-y-2" style={cardStyle}>
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Photo captions</h2>
        <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--text-primary)' }}>
          <input type="checkbox" checked={photoTimes} onChange={(e) => setPhotoTimes(e.target.checked)} className="w-4 h-4" style={{ accentColor: 'var(--accent)' }} data-book-times />
          Show time on all photos
        </label>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Prints when each photo was taken, like "2:35 pm", from the camera's own clock. A photo can turn it on or off for itself, and get its own caption, in the editor.
          {timed.all > 0 && ` ${timed.withTime} of the ${timed.all} photos in this book have a time; the others print none.`}
        </p>
      </div>

      <div id="faces" className="rounded-xl border p-4 mb-4 space-y-2" style={{ ...cardStyle, scrollMarginTop: 16 }} data-photo-layouts>
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Photo layouts</h2>
        <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--text-primary)', minHeight: 44 }}>
          <input type="checkbox" checked={autoTemplates} onChange={(e) => setAutoTemplates(e.target.checked)} className="w-4 h-4" style={{ accentColor: 'var(--accent)' }} data-auto-templates />
          Use the new templates automatically
        </label>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Pages of photos with no words get one of the photo templates (2 to 6 photos), picked by how many photos there are and their shapes. Pages
          with words do not change. Off, pages are laid out as before. Every template is in the editor's layout picker either way.
        </p>
        <label
          className="flex items-center gap-2 text-sm cursor-pointer pt-2"
          style={{ color: autoTemplates ? 'var(--text-primary)' : 'var(--text-muted)', minHeight: 44 }}
        >
          <input
            type="checkbox"
            checked={arrange}
            disabled={!autoTemplates}
            onChange={(e) => setArrange(e.target.checked)}
            className="w-4 h-4"
            style={{ accentColor: 'var(--accent)' }}
            data-arrange-photos
          />
          Arrange photos to fit
        </label>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          On a page that gets a template automatically, the photos may change places on the page so each is cropped as little as possible. The
          order you gave them does not change, and a page can keep it with "Keep my order" in the editor.
          {!autoTemplates && ' Works with "Use the new templates automatically".'}
        </p>
        <label className="flex items-center gap-2 text-sm cursor-pointer pt-2" style={{ color: 'var(--text-primary)', minHeight: 44 }}>
          <input type="checkbox" checked={faceCrops} onChange={(e) => setFaceCrops(e.target.checked)} className="w-4 h-4" style={{ accentColor: 'var(--accent)' }} data-face-crops />
          Center crops on faces
        </label>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          A photo you have not cropped by hand is cropped to keep the faces in it in view, for whatever shape it prints in. Faces are found on
          this device, once per photo; nothing is uploaded and the journal photo is not changed. Moving a photo in its slot still sets the crop
          yourself.
        </p>
        <FaceFinder photos={bookPhotoList} />
      </div>

      {preview && (
        <div className="rounded-xl border p-4 mb-4 space-y-2" style={cardStyle}>
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Edge safety</h2>
          <EdgeSafetyCard value={edge} onChange={setEdge} cover={preview.cover} photo={samplePhoto} />
        </div>
      )}

      <div id="bleed" className="rounded-xl border p-4 mb-4 space-y-2 scroll-mt-4" style={cardStyle} data-bleed-card>
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Bleed</h2>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }} data-bleed-count>
          {coloredPages.length === 0
            ? 'No page has a colored background, so nothing here needs bleed.'
            : `${coloredPages.length} page${coloredPages.length === 1 ? ' has' : 's have'} a colored background to the edge (${pageList(coloredPages)}).`}
        </p>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          The PDF is each page at 7 x 7 in with no bleed. A printer cuts a little past or short of the edge, so a color that stops at the edge can show
          a thin white line. Until bleed is part of the PDF, ask the printer to extend the edges (bleed on the printer's side), or give those pages White in
          the Preview's Page color. Edge safety above keeps text, photos and page numbers clear of the cut either way.
        </p>
      </div>

      {error && <p className="text-xs mb-2" style={{ color: '#E0504A' }}>{error}</p>}
      <div className="flex gap-2">
        <button
          onClick={save}
          disabled={updateBook.isPending}
          className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          {updateBook.isPending ? 'Saving…' : savedAt ? 'Saved' : 'Save'}
        </button>
        {confirmDelete ? (
          <button
            onClick={() => deleteBook.mutate(book.id, { onSuccess: onDeleted })}
            className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer"
            style={{ backgroundColor: '#E0504A' }}
          >
            Delete for good
          </button>
        ) : (
          <button
            onClick={() => setConfirmDelete(true)}
            className="py-2.5 px-3 rounded-lg text-sm font-medium border cursor-pointer"
            style={{ borderColor: 'var(--border-card)', color: '#E0504A' }}
          >
            Delete book
          </button>
        )}
      </div>
      {confirmDelete && (
        <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
          Deletes the book and its choices. Journal entries and photos are not touched.
        </p>
      )}

      <div className="rounded-xl border p-4 mt-6" style={cardStyle}>
        <ThumbBackfill />
      </div>
    </div>
  )
}
