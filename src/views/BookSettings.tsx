import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useDeleteBook, useUpdateBook, type BookWording } from '../hooks/useBooks'
import { useBookPagination } from '../hooks/useBookPagination'
import { bookWording } from '../book/cover'
import { authorMarks } from '../book/tokens'
import { bookDateLine } from '../book/layouts/cover'
import { WordingFields, WordingPreview } from '../book/WordingForm'
import type { Book, BookAuthors } from '../types'

const inputStyle = {
  backgroundColor: 'var(--input-bg)',
  borderColor: 'var(--border-card)',
  color: 'var(--text-primary)',
}

const cardStyle = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }

function wordingOf(book: Book): BookWording {
  return {
    cover_title: book.cover_title,
    subtitle: book.subtitle,
    byline: book.byline,
    dedication: book.dedication,
    cover_date_line: book.cover_date_line,
    author_marks: authorMarks(book.author_marks),
  }
}

/** /book/:bookId/settings: the book's name, range, authors, page limit and printed wording. */
export default function BookSettings() {
  const { bookId } = useParams()
  const navigate = useNavigate()
  const { book, coverData, isLoading } = useBookPagination(bookId)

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
  return <SettingsForm key={book.id} book={book} coverData={coverData} onBack={() => navigate(`/book/${book.id}`)} onDeleted={() => navigate('/book')} />
}

function SettingsForm({
  book,
  coverData,
  onBack,
  onDeleted,
}: {
  book: Book
  coverData: ReturnType<typeof useBookPagination>['coverData']
  onBack: () => void
  onDeleted: () => void
}) {
  const updateBook = useUpdateBook()
  const deleteBook = useDeleteBook()
  const [title, setTitle] = useState(book.title)
  const [dateFrom, setDateFrom] = useState(book.date_from ?? '')
  const [dateTo, setDateTo] = useState(book.date_to ?? '')
  const [authors, setAuthors] = useState<BookAuthors>(book.include_authors)
  const [pageLimit, setPageLimit] = useState(book.page_limit)
  const [wording, setWording] = useState<BookWording>(() => wordingOf(book))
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

  const preview = useMemo(() => {
    if (!coverData) return null
    const words = bookWording({ ...book, ...wording, title: title.trim() || book.title, date_from: draftFrom, date_to: draftTo })
    return { cover: { ...coverData.cover, ...words }, style: coverData.style }
  }, [coverData, book, wording, title, draftFrom, draftTo])

  const save = () => {
    setError(null)
    updateBook.mutate(
      {
        id: book.id,
        patch: {
          title: title.trim() || book.title,
          include_authors: authors,
          page_limit: pageLimit > 0 ? pageLimit : book.page_limit,
          ...(book.trip_id || !rangeOk ? {} : { date_from: dateFrom, date_to: dateTo }),
          // A blank book starts drawing journal entries once it has a range.
          ...(book.entry_source === 'none' && rangeOk && dateFrom && dateTo ? { entry_source: 'journal' as const } : {}),
          cover_title: wording.cover_title?.trim() || null,
          subtitle: wording.subtitle?.trim() ?? '',
          byline: wording.byline?.trim() ?? '',
          dedication: wording.dedication?.trim() || null,
          cover_date_line: wording.cover_date_line == null ? null : wording.cover_date_line.trim(),
          author_marks: wording.author_marks,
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
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border p-2.5 text-sm" style={inputStyle} />
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>What the books list calls it.</p>
        </div>
        {blank && (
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
    </div>
  )
}
