import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { format, parse } from 'date-fns'
import { useBooks, useCreateBook, useDuplicateBook, type BookWording, type NewBook } from '../hooks/useBooks'
import { DEFAULT_BYLINE, bookWording } from '../book/cover'
import { bookDateLine } from '../book/layouts/cover'
import { DEFAULT_AUTHOR_MARKS, DEFAULT_THEME, bookTheme } from '../book/tokens'
import { WordingFields, WordingPreview } from '../book/WordingForm'
import { useTrips } from '../hooks/useTrips'
import type { Book, BookAuthors } from '../types'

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
  if (book.entry_source === 'none') return 'Started blank'
  if (book.trip_id) return tripTitle ? `Trip: ${tripTitle}` : 'Trip'
  if (book.date_from && book.date_to) return `${shortDate(book.date_from)} to ${shortDate(book.date_to)}`
  return 'All entries'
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

  const handleCreate = async () => {
    if (!canCreate) return
    setError(null)
    const trip = trips.find((t) => t.id === tripId)
    const input: NewBook = {
      title: title.trim(),
      date_from: source === 'blank' ? null : source === 'trip' ? trip?.start_date ?? null : dateFrom,
      date_to: source === 'blank' ? null : source === 'trip' ? trip?.end_date ?? null : dateTo,
      trip_id: source === 'trip' ? tripId : null,
      entry_source: source === 'blank' ? 'none' : 'journal',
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
    }
    try {
      const book = await createBook.mutateAsync(input)
      navigate(`/book/${book.id}`)
    } catch (err) {
      console.error('[book] Create failed:', err)
      setError(err instanceof Error ? err.message : 'Could not create the book.')
    }
  }

  return (
    <div className="pb-24">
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
            <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>Entries from</label>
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
                  {s === 'range' ? 'Date range' : s === 'trip' ? 'A trip' : 'Start blank'}
                </button>
              ))}
            </div>
            {source === 'blank' ? (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No journal entries. Add your own pages and photos; you can add a date range later in the book's settings.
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
              onClick={handleCreate}
              disabled={!canCreate || createBook.isPending}
              className="flex-1 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {createBook.isPending ? 'Drafting…' : 'Create and draft'}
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
  )
}
