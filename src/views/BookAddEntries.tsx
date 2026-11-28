import { memo, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { format, parse } from 'date-fns'
import { useAddEntriesToBook, useBook, useBookEntries, useBookItems, useJournalEntriesInRange } from '../hooks/useBooks'
import { useUser } from '../hooks/useUser'
import { photoThumbUrl } from '../lib/helpers'
import { authorKey, type BookEntry } from '../book/model'
import { sectionPlainText, wordCount } from '../book/text'
import { photoPagesOn, planAddEntries } from '../book/addEntries'
import type { BookItem } from '../types'

/**
 * /book/:bookId/add-entries: pick journal days to put into this book, any
 * book, blank ones included. New rows are marked added_by_hand (041) so the
 * book shows them whatever its range; entry_source and the range keep
 * deciding what auto-drafting brings in. The journal is only read.
 */

type Status = 'new' | 'in' | 'skipped' | 'hidden'

interface Row {
  entry: BookEntry
  status: Status
  authors: string[]
  words: number
  text: string
  tags: string[]
  photoPages: number
  photoPageCount: number
}

const AUTHOR_COLOR: Record<string, string> = { chris: '#6B5CA5', krista: '#D4708F' }

function niceDay(day: string): string {
  return format(parse(day, 'yyyy-MM-dd', new Date()), 'EEE, MMM d, yyyy')
}

export default function BookAddEntries() {
  const { bookId } = useParams()
  const navigate = useNavigate()
  const { user } = useUser()
  const { data: book, isLoading } = useBook(bookId)
  const { data: items } = useBookItems(bookId)
  const { data: shown } = useBookEntries(book)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const { data: journal, isLoading: loadingJournal, error: journalError } = useJournalEntriesInRange(from, to)
  const add = useAddEntriesToBook(bookId ?? '')

  const [search, setSearch] = useState('')
  const [author, setAuthor] = useState<'all' | 'chris' | 'krista'>('all')
  const [tag, setTag] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [moveDays, setMoveDays] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const rows = useMemo<Row[]>(() => {
    if (!journal || !items) return []
    const itemByEntry = new Map<string, BookItem>(items.filter((i) => i.entry_id).map((i) => [i.entry_id!, i]))
    const visible = new Set((shown ?? []).map((e) => e.id))
    return journal.map((entry) => {
      const item = itemByEntry.get(entry.id)
      const status: Status = !item ? 'new' : !visible.has(entry.id) ? 'hidden' : item.included ? 'in' : 'skipped'
      const texts = entry.sections.map((s) => ({ name: s.user?.name ?? '', text: sectionPlainText(s.content) }))
      const authors = texts.filter((t) => wordCount(t.text) > 0).map((t) => t.name)
      const tags = entry.tagged_items.map((t) => t.category?.name ?? '').filter(Boolean)
      const pages = photoPagesOn(items, entry.entry_date)
      return {
        entry,
        status,
        authors,
        words: texts.reduce((n, t) => n + wordCount(t.text), 0),
        text: [...texts.map((t) => t.text), ...entry.tagged_items.map((t) => t.name), ...tags].join(' ').toLowerCase(),
        tags,
        photoPages: pages.length,
        photoPageCount: pages.reduce((n, p) => n + p.photo_ids.length, 0),
      }
    })
  }, [journal, items, shown])

  const tagOptions = useMemo(() => [...new Set(rows.flatMap((r) => r.tags))].sort(), [rows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(
      (r) =>
        (!q || r.text.includes(q) || r.entry.entry_date.includes(q)) &&
        (author === 'all' || r.authors.some((a) => authorKey(a) === author)) &&
        (!tag || r.tags.includes(tag)),
    )
  }, [rows, search, author, tag])

  const addable = filtered.filter((r) => r.status !== 'in')
  const picked = rows.filter((r) => selected.has(r.entry.id) && r.status !== 'in')

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const toggleMove = (day: string) =>
    setMoveDays((s) => {
      const n = new Set(s)
      if (n.has(day)) n.delete(day)
      else n.add(day)
      return n
    })

  const submit = () => {
    if (!book || !items || picked.length === 0) return
    setError(null)
    const plan = planAddEntries(book, items, picked.map((r) => r.entry), moveDays, user?.id ?? null)
    add.mutate(plan, {
      onSuccess: () => navigate(`/book/${book.id}`),
      onError: (err) => setError(err instanceof Error ? err.message : String(err)),
    })
  }

  if (isLoading) return <div className="h-40 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
  if (!book) {
    return (
      <p className="text-sm py-10 text-center" style={{ color: 'var(--text-secondary)' }}>
        This book no longer exists.
      </p>
    )
  }

  const card = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }
  const input = { borderColor: 'var(--border-card)', backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }

  return (
    <div className="pb-28">
      <div className="flex items-center gap-2 mb-4">
        <button onClick={() => navigate(`/book/${book.id}`)} className="p-2 -ml-2 rounded-lg cursor-pointer" style={{ color: 'var(--text-secondary)' }} aria-label="Back to the book">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <h1 className="flex-1 min-w-0 text-xl font-bold truncate" style={{ fontFamily: "'Playfair Display', serif", color: 'var(--text-primary)' }}>
          Add journal entries
        </h1>
      </div>

      <div className="rounded-xl border p-4 mb-4 space-y-3" style={card}>
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Pick days from the journal to put into <strong>{book.title}</strong>. They go in by date, before any custom pages on the same day, and stay in the book whatever its date range. The journal itself is not changed.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="block mt-1 rounded-lg border px-2 py-1.5 text-sm" style={input} />
          </label>
          <label className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            To
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="block mt-1 rounded-lg border px-2 py-1.5 text-sm" style={input} />
          </label>
          {(from || to) && (
            <button onClick={() => { setFrom(''); setTo('') }} className="text-xs py-2 cursor-pointer" style={{ color: 'var(--accent)' }}>
              Whole journal
            </button>
          )}
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search words and tags"
          className="w-full rounded-lg border px-3 py-2 text-sm"
          style={input}
        />
        <div className="flex flex-wrap gap-2">
          <select value={author} onChange={(e) => setAuthor(e.target.value as typeof author)} className="rounded-lg border px-2 py-1.5 text-xs" style={input}>
            <option value="all">Both authors</option>
            <option value="chris">Written by Chris</option>
            <option value="krista">Written by Krista</option>
          </select>
          <select value={tag} onChange={(e) => setTag(e.target.value)} className="rounded-lg border px-2 py-1.5 text-xs" style={input}>
            <option value="">Any tag</option>
            {tagOptions.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <button
            onClick={() => setSelected((s) => new Set([...s, ...addable.map((r) => r.entry.id)]))}
            disabled={addable.length === 0}
            className="cursor-pointer disabled:opacity-40"
            style={{ color: 'var(--accent)' }}
          >
            Select all in range ({addable.length})
          </button>
          <button onClick={() => setSelected(new Set())} disabled={selected.size === 0} className="cursor-pointer disabled:opacity-40" style={{ color: 'var(--accent)' }}>
            Clear
          </button>
          <span className="ml-auto" style={{ color: 'var(--text-secondary)' }}>
            {filtered.length} of {rows.length} entries shown
          </span>
        </div>
      </div>

      {journalError && <p className="text-xs mb-3" style={{ color: '#E0504A' }}>Could not load the journal: {String((journalError as Error).message ?? journalError)}</p>}
      {loadingJournal || !items ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-xl animate-pulse" style={{ backgroundColor: 'var(--bg-card)' }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>No journal entries match.</p>
      ) : (
        <div className="space-y-2">
          {filtered.map((r) => (
            <EntryRow
              key={r.entry.id}
              row={r}
              checked={selected.has(r.entry.id)}
              moving={moveDays.has(r.entry.entry_date)}
              onToggle={toggle}
              onToggleMove={toggleMove}
            />
          ))}
        </div>
      )}

      <div className="fixed left-0 right-0 bottom-0 z-30 border-t px-4 py-3" style={{ ...card, paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}>
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <span className="text-xs flex-1" style={{ color: 'var(--text-secondary)' }}>
            {picked.length} selected
            {error && <span className="block" style={{ color: '#E0504A' }}>{error}</span>}
          </span>
          <button
            onClick={submit}
            disabled={picked.length === 0 || add.isPending}
            className="px-5 py-2.5 rounded-lg text-sm font-medium text-white cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {add.isPending ? 'Adding...' : `Add selected${picked.length ? ` (${picked.length})` : ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}

const STATUS_NOTE: Record<Status, string | null> = {
  new: null,
  in: 'In this book',
  skipped: 'In this book, skipped. Adding includes it again.',
  hidden: 'In this book but outside its range. Adding shows it again, with its earlier choices.',
}

const EntryRow = memo(function EntryRow({
  row,
  checked,
  moving,
  onToggle,
  onToggleMove,
}: {
  row: Row
  checked: boolean
  moving: boolean
  onToggle: (id: string) => void
  onToggleMove: (day: string) => void
}) {
  const { entry, status } = row
  const added = status === 'in'
  const photos = [...entry.photos].sort((a, b) => a.display_order - b.display_order)
  const note = STATUS_NOTE[status]
  return (
    <div
      className="rounded-xl border p-3"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: checked ? 'var(--accent)' : 'var(--border-card)', opacity: added ? 0.6 : 1, contentVisibility: 'auto', containIntrinsicSize: 'auto 84px' }}
    >
      <label className={`flex items-start gap-3 ${added ? '' : 'cursor-pointer'}`}>
        <input type="checkbox" checked={added || checked} disabled={added} onChange={() => onToggle(entry.id)} className="mt-1" />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{niceDay(entry.entry_date)}</span>
            {row.authors.map((a) => (
              <span key={a} className="text-[11px] font-semibold" style={{ color: AUTHOR_COLOR[authorKey(a) ?? ''] ?? 'var(--text-secondary)' }}>{a}</span>
            ))}
          </div>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {row.words} word{row.words === 1 ? '' : 's'}, {photos.length} photo{photos.length === 1 ? '' : 's'}
            {row.tags.length ? ` · ${[...new Set(row.tags)].join(', ')}` : ''}
          </div>
          {note && <div className="text-[11px] mt-0.5" style={{ color: added ? 'var(--text-muted)' : '#B7791F' }}>{note}</div>}
        </div>
        {photos.length > 0 && (
          <div className="flex gap-1 flex-shrink-0">
            {photos.slice(0, 3).map((p) => (
              <img key={p.id} src={photoThumbUrl(p)} alt="" loading="lazy" decoding="async" className="rounded object-cover" style={{ width: 36, height: 36 }} />
            ))}
            {photos.length > 3 && (
              <span className="rounded flex items-center justify-center text-[10px]" style={{ width: 36, height: 36, backgroundColor: 'var(--border-card)', color: 'var(--text-secondary)' }}>
                +{photos.length - 3}
              </span>
            )}
          </div>
        )}
      </label>
      {!added && row.photoPages > 0 && (
        <label className="flex items-center gap-2 mt-2 ml-7 text-[11px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={moving} onChange={() => onToggleMove(entry.entry_date)} />
          Move {row.photoPageCount} imported photo{row.photoPageCount === 1 ? '' : 's'} from this day ({row.photoPages} photo page{row.photoPages === 1 ? '' : 's'}) into this entry's page
        </label>
      )}
    </div>
  )
})
