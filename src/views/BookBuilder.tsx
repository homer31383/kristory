import { Suspense, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { format, parse } from 'date-fns'
import { useBooks, useCreateBook, useDuplicateBook, type BookWording, type NewBook } from '../hooks/useBooks'
import { DEFAULT_BYLINE, bookWording } from '../book/cover'
import { bookDateLine } from '../book/layouts/cover'
import { DEFAULT_AUTHOR_MARKS, DEFAULT_THEME, bookTheme } from '../book/tokens'
import { WordingFields, WordingPreview } from '../book/WordingForm'
import { useTrips } from '../hooks/useTrips'
import { lazyRetry } from '../lib/lazyRetry'
import type { Book, BookAuthors } from '../types'

// The plan and import for a new book made with photos: loaded only when photos are chosen.
const ImportFlow = lazyRetry(() => import('../book/ImportFlow'))

const inputStyle = {
  backgroundColor: 'var(--input-bg)',
  borderColor: 'var(--border-card)',
  color: 'var(--text-primary)',
}

const AUTHOR_OPTIONS: { value: BookAuthors; label: string }[] = [
  { value: 'both', label: 'Both of us' },
  { value: 'chris', label: 'Chris only' },
  { value: 'krista', label: 'Krista only' },
]

/** Trim sizes the builder knows. Size and bleed are book settings so another printer can be added. */
const TRIM_SIZES = [{ value: '7x7', label: '7 x 7 in softcover' }]

function shortDate(d: string) {
  return format(parse(d, 'yyyy-MM-dd', new Date()), 'MMM d, yyyy')
}

function bookSubtitle(book: Book, tripTitle?: string) {
  const none = book.entry_source === 'none'
  if (none && !book.trip_id && !(book.date_from && book.date_to)) return 'Started blank'
  const base = book.trip_id
    ? tripTitle ? `Trip: ${tripTitle}` : 'Trip'
    : book.date_from && book.date_to ? `${shortDate(book.date_from)} to ${shortDate(book.date_to)}` : 'All entries'
  return none ? `${base}, no journal entries` : base
}

export default function BookBuilder() {
  const navigate = useNavigate()
  const { data: books = [], isLoading } = useBooks()
  const { data: trips = [] } = useTrips()
  const createBook = useCreateBook()
  const duplicateBook = useDuplicateBook()
  const [showForm, setShowForm] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)

  const [title, setTitle] = useState('')
  const [source, setSource] = useState<'range' | 'trip' | 'blank'>('range')
  // Draft the journal's entries in the dates (as always), or start with none; No dates always starts with none.
  const [includeEntries, setIncludeEntries] = useState(true)
  // Photos to import with the new book (optional), and the plan screen for them.
  const [photos, setPhotos] = useState<File[]>([])
  const [photosKey, setPhotosKey] = useState(0)
  const [planOpen, setPlanOpen] = useState(false)
  const [step, setStep] = useState<'form' | 'plan'>('form')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [tripId, setTripId] = useState('')
  const [authors, setAuthors] = useState<BookAuthors>('both')
  const [trimSize, setTrimSize] = useState('7x7')
  const [pageLimit, setPageLimit] = useState(140)
  const [wording, setWording] = useState<BookWording>({
    cover_title: null,
    subtitle: '',
    byline: DEFAULT_BYLINE,
    dedication: null,
    cover_date_line: null,
    author_marks: DEFAULT_AUTHOR_MARKS,
    cover_title_font: 'cover',
    cover_subtitle_script: false,
  })
  const [error, setError] = useState<string | null>(null)

  const tripTitle = new Map(trips.map((t) => [t.id, t.title]))
  const chosenTrip = trips.find((t) => t.id === tripId)
  const rangeFrom = source === 'blank' ? null : source === 'trip' ? chosenTrip?.start_date ?? null : dateFrom || null
  const rangeTo = source === 'blank' ? null : source === 'trip' ? chosenTrip?.end_date ?? null : dateTo || null

  // The cover and title page as they will print, before there are photos.
  const preview = useMemo(
    () => ({
      ...bookWording({ ...wording, title: title.trim() || 'Untitled', date_from: rangeFrom, date_to: rangeTo, theme: DEFAULT_THEME }),
      backQuote: '',
    }),
    [wording, title, rangeFrom, rangeTo],
  )

  const handleDuplicate = async (book: Book) => {
    setCopyError(null)
    try {
      await duplicateBook.mutateAsync(book)
    } catch (err) {
      console.error('[book] Duplicate failed:', err)
      setCopyError(err instanceof Error ? err.message : 'Could not copy the book.')
    }
  }

  const canCreate =
    title.trim() !== '' &&
    pageLimit > 0 &&
    (source === 'blank' || (source === 'trip' ? !!tripId : !!dateFrom && !!dateTo && dateFrom <= dateTo))

  /** The book as the form has it. The dates are stored whether or not the journal's entries are included. */
  const buildInput = (): NewBook => {
    const trip = trips.find((t) => t.id === tripId)
    return {
      title: title.trim(),
      date_from: source === 'blank' ? null : source === 'trip' ? trip?.start_date ?? null : dateFrom,
      date_to: source === 'blank' ? null : source === 'trip' ? trip?.end_date ?? null : dateTo,
      trip_id: source === 'trip' ? tripId : null,
      entry_source: source === 'blank' || !includeEntries ? 'none' : 'journal',
      include_authors: authors,
      trim_size: trimSize,
      page_limit: pageLimit,
      // Stored, so renaming the book later does not change its cover.
      cover_title: wording.cover_title?.trim() || title.trim(),
      subtitle: wording.subtitle?.trim() ?? '',
      byline: wording.byline?.trim() ?? '',
      dedication: wording.dedication?.trim() || null,
      cover_date_line: wording.cover_date_line == null ? null : wording.cover_date_line.trim(),
      author_marks: wording.author_marks,
      cover_title_font: wording.cover_title_font ?? 'cover',
      cover_subtitle_script: wording.cover_subtitle_script === true,
    }
  }

  /** The quick path, no photos: make the book and draft it (a failed draft deletes the book again). */
  const handleCreate = async () => {
    if (!canCreate) return
    setError(null)
    try {
      const book = await createBook.mutateAsync(buildInput())
      navigate(`/book/${book.id}`)
    } catch (err) {
      console.error('[book] Create failed:', err)
      // supabase-js returns its errors as plain objects with a message, not as Error.
      const text = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : 'Could not create the book.'
      setError(`${text} Nothing was saved.`)
    }
  }

  const pickPhotos = (files: File[]) => {
    if (files.length === 0) return
    setPhotos(files)
    setPhotosKey((k) => k + 1)
    setPlanOpen(false)
  }
  const clearPhotos = () => {
    setPhotos([])
    setPlanOpen(false)
  }
  const reviewPlan = () => {
    if (!canCreate) return
    setError(null)
    setPlanOpen(true)
    setStep('plan')
    window.scrollTo(0, 0)
  }

  // The plan's top card: the book's dates or trip in words.
  const sourceSummary =
    source === 'blank'
      ? 'No dates: each dated photo goes on the day it was taken.'
      : source === 'trip'
      ? `Trip: ${chosenTrip?.title ?? ''}${rangeFrom && rangeTo ? `, ${shortDate(rangeFrom)} to ${shortDate(rangeTo)}` : ''}`
      : rangeFrom && rangeTo
      ? `${shortDate(rangeFrom)} to ${shortDate(rangeTo)}`
      : ''

  return (
    <>
    {planOpen && photos.length > 0 && (
      <div hidden={step !== 'plan'} data-new-book-plan>
        <Suspense fallback={<div className="h-40 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />}>
          <ImportFlow
            key={photosKey}
            target={{
              kind: 'new',
              input: buildInput(),
              summary: sourceSummary,
              files: photos,
              onBack: () => setStep('form'),
              // Deleted after a cancel: back to the form as it was, ready to plan again.
              onDeleted: () => {
                setStep('form')
                setPlanOpen(false)
                setPhotosKey((k) => k + 1)
              },
            }}
          />
        </Suspense>
      </div>
    )}
    <div className="pb-24" hidden={step === 'plan'}>
      <div className="flex items-center gap-3 mb-1">
        <button
          onClick={() => navigate(-1)}
          className="w-10 h-10 flex items-center justify-center rounded-lg cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Back"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1 className="text-2xl font-bold" style={{ fontFamily: "'Playfair Display', serif", color: 'var(--text-primary)' }}>
          Book Builder
        </h1>
      </div>
      <p className="text-sm mb-5 ml-[52px]" style={{ color: 'var(--text-secondary)' }}>
        Turn a stretch of the journal into a printed book. The journal itself never changes.
      </p>

      {!showForm ? (
        <button
          onClick={() => setShowForm(true)}
          className="w-full py-2.5 rounded-xl text-sm font-medium border-2 border-dashed cursor-pointer mb-5"
          style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
        >
          + New book
        </button>
      ) : (
        <div
          className="rounded-xl border p-4 space-y-4 mb-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
        >
          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Title</label>
            <input
              spellCheck
              lang="en-US"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Our First Year"
              className="w-full rounded-xl border p-3 text-sm"
              style={inputStyle}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Dates</label>
            <div className="flex gap-2 mb-2">
              {(['range', 'trip', 'blank'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setSource(s)}
                  className="flex-1 py-2 rounded-lg text-sm font-medium border cursor-pointer"
                  style={{
                    borderColor: source === s ? 'var(--accent)' : 'var(--border-card)',
                    backgroundColor: source === s ? 'var(--accent)' : 'transparent',
                    color: source === s ? 'white' : 'var(--text-primary)',
                  }}
                >
                  {s === 'range' ? 'Date range' : s === 'trip' ? 'A trip' : 'No dates'}
                </button>
              ))}
            </div>
            {source === 'blank' ? (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No dates and no journal entries. Add your own pages and photos; you can add a date range later in the book's settings.
              </p>
            ) : source === 'range' ? (
              <div className="flex gap-3">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg border p-2.5 text-sm"
                  style={inputStyle}
                  aria-label="From"
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="flex-1 min-w-0 rounded-lg border p-2.5 text-sm"
                  style={inputStyle}
                  aria-label="To"
                />
              </div>
            ) : (
              <select
                value={tripId}
                onChange={(e) => setTripId(e.target.value)}
                className="w-full rounded-lg border p-2.5 text-sm"
                style={inputStyle}
              >
                <option value="">Choose a trip</option>
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({shortDate(t.start_date)})
                  </option>
                ))}
              </select>
            )}
          </div>

          {source !== 'blank' && (
            <div>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Journal entries</label>
              <div className="flex gap-2 mb-1">
                {([true, false] as const).map((v) => (
                  <button
                    key={String(v)}
                    onClick={() => setIncludeEntries(v)}
                    className="flex-1 py-2 rounded-lg text-xs font-medium border cursor-pointer"
                    style={{
                      borderColor: includeEntries === v ? 'var(--accent)' : 'var(--border-card)',
                      backgroundColor: includeEntries === v ? 'var(--accent)' : 'transparent',
                      color: includeEntries === v ? 'white' : 'var(--text-primary)',
                    }}
                    data-entries-choice={v ? 'include' : 'none'}
                    aria-pressed={includeEntries === v}
                  >
                    {v ? "Include the journal's entries" : 'Start with none'}
                  </button>
                ))}
              </div>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {includeEntries
                  ? source === 'trip'
                    ? 'Every entry of the trip is drafted into the book.'
                    : 'Every entry in these dates is drafted into the book.'
                  : 'No journal entries are drafted. The dates still set the cover date line and where imported photos go; you can pick entries later with Add journal entries.'}
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Photos (optional)</label>
            <div className="flex items-center gap-2 flex-wrap">
              <label className="px-4 py-2 rounded-lg border text-sm font-medium cursor-pointer" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}>
                {photos.length ? 'Choose other photos' : 'Choose photos'}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])]
                    e.target.value = ''
                    pickPhotos(files)
                  }}
                  data-new-book-file
                />
              </label>
              {photos.length > 0 && (
                <>
                  <span className="text-xs" style={{ color: 'var(--text-secondary)' }} data-photos-chosen>
                    {photos.length} photo{photos.length === 1 ? '' : 's'} chosen
                  </span>
                  <button onClick={clearPhotos} className="text-xs cursor-pointer" style={{ color: 'var(--accent)' }}>
                    Clear
                  </button>
                </>
              )}
            </div>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              {photos.length
                ? 'Next comes the plan: where each photo goes. Nothing is saved until you tap Create there.'
                : 'Import photos from this device with the book, each on the day it was taken. You can also import later.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Whose writing</label>
            <div className="flex gap-2">
              {AUTHOR_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  onClick={() => setAuthors(o.value)}
                  className="flex-1 py-2 rounded-lg text-xs font-medium border cursor-pointer"
                  style={{
                    borderColor: authors === o.value ? 'var(--accent)' : 'var(--border-card)',
                    backgroundColor: authors === o.value ? 'var(--accent)' : 'transparent',
                    color: authors === o.value ? 'white' : 'var(--text-primary)',
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-3">
            <div className="flex-1">
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Size</label>
              <select value={trimSize} onChange={(e) => setTrimSize(e.target.value)} className="w-full rounded-lg border p-2.5 text-sm" style={inputStyle}>
                {TRIM_SIZES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div className="w-28">
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Page limit</label>
              <input
                type="number"
                min={2}
                step={2}
                value={pageLimit}
                onChange={(e) => setPageLimit(Number(e.target.value) || 0)}
                className="w-full rounded-lg border p-2.5 text-sm"
                style={inputStyle}
              />
            </div>
          </div>

          <div className="pt-1 space-y-3">
            <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Cover, title page and author marks</div>
            <WordingPreview cover={preview} style={bookTheme(DEFAULT_THEME).coverStyle} />
            <WordingFields
              value={wording}
              onChange={(patch) => setWording((w) => ({ ...w, ...patch }))}
              derivedDateLine={bookDateLine(rangeFrom, rangeTo)}
              titlePlaceholder={title.trim() || 'Same as the title'}
            />
          </div>

          {error && <p className="text-xs" style={{ color: '#E0504A' }}>{error}</p>}

          <div className="flex gap-2">
            <button
              onClick={() => setShowForm(false)}
              className="flex-1 py-2.5 rounded-lg text-sm font-medium border cursor-pointer"
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              onClick={photos.length ? reviewPlan : handleCreate}
              disabled={!canCreate || createBook.isPending}
              className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
              data-new-book-go
            >
              {photos.length ? 'Review the plan' : createBook.isPending ? 'Drafting…' : 'Create and draft'}
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-20 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
          ))}
        </div>
      ) : books.length === 0 ? (
        !showForm && (
          <div className="text-center py-10">
            <div className="text-3xl mb-2">📕</div>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              No books yet. Pick a date range or a trip to draft your first one.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {copyError && <p className="text-xs" style={{ color: '#E0504A' }}>{copyError}</p>}
          {books.map((b) => (
            <div
              key={b.id}
              className="rounded-xl border flex items-center transition-all duration-150 hover:shadow-md"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}
            >
              <button
                onClick={() => navigate(`/book/${b.id}`)}
                className="flex-1 min-w-0 text-left p-4 flex items-center gap-3 cursor-pointer"
              >
                <span className="text-2xl">📕</span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{b.title}</div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {bookSubtitle(b, b.trip_id ? tripTitle.get(b.trip_id) : undefined)} · {b.trim_size.replace('x', ' x ')} in
                  </div>
                </div>
                <svg className="w-4 h-4" style={{ color: 'var(--text-muted)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
              <button
                onClick={() => handleDuplicate(b)}
                disabled={duplicateBook.isPending}
                className="mr-3 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50 flex-shrink-0"
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}
                title="Copy this book and its choices. Done flags start over; the journal is not touched."
              >
                {duplicateBook.isPending && duplicateBook.variables?.id === b.id ? 'Copying…' : 'Duplicate'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
    </>
  )
}
