import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useBookPagination } from '../hooks/useBookPagination'
import { useUpdateBook, useUpdateBookItems } from '../hooks/useBooks'
import { useAddDictionaryWord, useBookDictionary, useRemoveDictionaryWord } from '../hooks/useBookDictionary'
import { useUser } from '../hooks/useUser'
import { EditedTag } from '../book/components'
import { UndoToast } from '../book/UndoToast'
import { previewEditUrl } from '../book/editor/url'
import { useAudienceWrites, useBookAudiences } from '../hooks/useBookAudiences'
import { buildVersion, knownVersion, MASTER, versionChoices } from '../book/versions'
import {
  versionFix,
  makeChecker,
  proofPlaces,
  proofread,
  suggestFor,
  undoPatch,
  type ProofGroup,
  type ProofIssue,
  type ProofPlace,
  type Speller,
} from '../book/proofread'
import type { Book, BookDictionaryWord } from '../types'

/**
 * Proofread (/book/:bookId/proofread, Batch C item 14): every word the
 * spelling dictionary does not know in what the book prints, per entry,
 * with suggestions. A suggestion changes the book only (a section's
 * book-only copy, made when needed; custom text, titles, captions; the
 * book's wording). Ignore (this book) and Add to dictionary (every book)
 * save in the shared household dictionary. Spelling only, US English.
 * Proofread as (Stage 4, ?as=): a version of the book, with its own wording
 * and custom page text; a fix to text the version has of its own changes it
 * there, anything else in the master.
 */
export default function BookProofread() {
  const { bookId } = useParams<{ bookId: string }>()
  const navigate = useNavigate()
  const pagination = useBookPagination(bookId)
  const { book } = pagination

  if (pagination.error) {
    return <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>Could not load this book.</p>
  }
  if (!pagination.isLoading && bookId && !book) {
    return <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>This book does not exist.</p>
  }
  if (!book || !pagination.pagination) {
    return <p className="text-sm py-8 text-center" style={{ color: 'var(--text-muted)' }}>Loading the book...</p>
  }
  return <Proofread book={book} pagination={pagination} onBack={() => navigate(`/book/${book.id}`)} />
}

type Status = { state: 'loading' } | { state: 'ready'; speller: Speller } | { state: 'error' }

/** Loads nspell and the English word list (their own chunk) after the screen is up. */
function useSpeller(): [Status, () => void] {
  const [status, setStatus] = useState<Status>({ state: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    setStatus({ state: 'loading' })
    // Let the screen paint first: building the dictionary takes a moment.
    const t = setTimeout(() => {
      import('../book/spellDict')
        .then((m) => live && setStatus({ state: 'ready', speller: m.createSpeller() }))
        .catch((err) => {
          console.error('[book] Could not load the spelling dictionary:', err)
          if (live) setStatus({ state: 'error' })
        })
    }, 30)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [attempt])
  return [status, () => setAttempt((n) => n + 1)]
}

type Toast = { message: string; undo: () => void }

function Proofread({
  book,
  pagination,
  onBack,
}: {
  book: Book
  pagination: ReturnType<typeof useBookPagination>
  onBack: () => void
}) {
  const navigate = useNavigate()
  const { user } = useUser()
  const [status, retry] = useSpeller()
  const dictQ = useBookDictionary(book.id)
  const addWord = useAddDictionaryWord(book.id)
  const removeWord = useRemoveDictionaryWord(book.id)
  const updateItems = useUpdateBookItems(book.id)
  const updateBook = useUpdateBook()
  const [toast, setToast] = useState<Toast | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const { views: masterViews, viewById } = pagination
  // Proofread as (Stage 4): Master, Everyone only or one audience, as in the Preview. Session only (?as=).
  const [params, setParams] = useSearchParams()
  const aud = useBookAudiences(book.id)
  const audWrites = useAudienceWrites(book.id)
  const [audBusy, setAudBusy] = useState(false)
  const as = knownVersion(params.get('as'), aud.audiences)
  const setAs = (id: string) => {
    const next = new URLSearchParams(params)
    if (id === MASTER) next.delete('as')
    else next.set('as', id)
    setParams(next, { replace: true })
  }
  const choices = versionChoices(aud.audiences)
  const audience = aud.audiences.find((a) => a.id === as) ?? null
  const { items: masterItems, pagination: masterPagination, entryById, photoById, milestoneByEntry, bookTrip, fit } = pagination
  const version = useMemo(() => {
    if (as === MASTER || !masterItems || !masterPagination) return null
    const data = { audiences: aud.audiences, photoTags: aud.photoTags, itemAudiences: aud.itemAudiences, itemTexts: aud.itemTexts }
    return buildVersion(
      { book, items: masterItems, views: masterViews, pagination: masterPagination, entryById, photoById, milestoneByEntry, bookTrip, fit },
      as,
      data,
    )
  }, [as, book, masterItems, masterViews, masterPagination, entryById, photoById, milestoneByEntry, bookTrip, fit, aud.audiences, aud.photoTags, aud.itemAudiences, aud.itemTexts])
  const shownBook = version?.book ?? book
  const views = version?.views ?? masterViews
  const versionById = useMemo(() => new Map((version?.views ?? []).map((v) => [v.item.id, v])), [version])
  const pages = (version?.pagination ?? masterPagination)?.pages ?? null

  const words = useMemo(() => dictQ.data ?? [], [dictQ.data])
  const household = useMemo(() => words.filter((w) => !w.book_id), [words])
  const ignored = useMemo(() => words.filter((w) => w.book_id === book.id), [words, book.id])
  const lists = useMemo(
    () => ({ household: new Set(household.map((w) => w.word)), ignored: new Set(ignored.map((w) => w.word)) }),
    [household, ignored],
  )

  const places = useMemo(() => proofPlaces(shownBook, views, pages), [shownBook, views, pages])
  const speller = status.state === 'ready' ? status.speller : null
  const groups = useMemo(() => (speller ? proofread(places, makeChecker(speller, lists)) : []), [speller, places, lists])
  const placeByKey = useMemo(() => new Map(places.flatMap((g) => g.places).map((p) => [p.key, p])), [places])
  const placeCount = useMemo(() => places.reduce((n, g) => n + g.places.length, 0), [places])
  const issueCount = groups.reduce((n, g) => n + g.issues.length, 0)

  // Suggestions are worked out a few words at a time, so the list shows at once.
  const [suggestions, setSuggestions] = useState<Map<string, string[]>>(() => new Map())
  const cache = useRef(new Map<string, string[]>())
  useEffect(() => {
    cache.current = new Map()
    setSuggestions(new Map())
  }, [speller, lists.household])
  useEffect(() => {
    if (!speller) return
    const todo = [...new Set(groups.flatMap((g) => g.issues.map((i) => i.word)))].filter((w) => !cache.current.has(w))
    if (todo.length === 0) return
    let live = true
    let at = 0
    const step = () => {
      if (!live) return
      const end = Math.min(todo.length, at + 8)
      for (; at < end; at++) cache.current.set(todo[at], suggestFor(todo[at], speller, lists.household))
      setSuggestions(new Map(cache.current))
      if (at < todo.length) setTimeout(step, 0)
    }
    const t = setTimeout(step, 0)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [groups, speller, lists.household])

  const busy = updateItems.isPending || updateBook.isPending || audBusy

  const applyFix = useCallback(
    (issue: ProofIssue, place: ProofPlace, repl: string) => {
      const itemId = 'itemId' in place.source && place.source.itemId ? place.source.itemId : null
      const view = itemId ? viewById.get(itemId) : undefined
      const text = itemId && audience ? aud.itemTexts.find((t) => t.audience_id === audience.id && t.item_id === itemId) ?? null : null
      const fix = versionFix(place.source, issue, repl, {
        master: book,
        version: shownBook,
        masterView: view,
        versionView: itemId ? versionById.get(itemId) ?? view : undefined,
        audience,
        text,
        userId: user?.id ?? null,
        now: new Date().toISOString(),
      })
      setFailed(null)
      if (fix.target === 'none') return setFailed(fix.reason)
      const src = place.source
      const madeCopy = src.kind === 'text' && !!view && !view.sections.find((s) => s.section.id === src.sectionId)?.copy
      const message = `Changed "${issue.word}" to "${repl}"${madeCopy ? '. This text is now edited for the book.' : ''}`
      const notSaved = () => setFailed('The change was not saved. Check the connection and try again.')
      if (fix.target === 'audience') {
        // This version's own wording (054).
        const a = aud.audiences.find((x) => x.id === fix.audienceId)!
        const before = Object.fromEntries(Object.keys(fix.patch).map((k) => [k, (a as unknown as Record<string, unknown>)[k] ?? null]))
        setAudBusy(true)
        audWrites
          .updateAudiences([{ id: fix.audienceId, ...fix.patch }])
          .then(
            () => setToast({ message: `${message} in ${a.name}'s version`, undo: () => void audWrites.updateAudiences([{ id: fix.audienceId, ...before }]) }),
            notSaved,
          )
          .finally(() => setAudBusy(false))
      } else if (fix.target === 'item-text') {
        // This version's own text for a custom page (054).
        setAudBusy(true)
        audWrites
          .setItemText(fix.audienceId, fix.itemId, fix.next)
          .then(
            (prev) =>
              setToast({
                message: `${message} in ${audience?.name ?? 'this'} version`,
                undo: () =>
                  void audWrites.setItemText(fix.audienceId, fix.itemId, {
                    custom_title: prev?.custom_title ?? null,
                    custom_body: prev?.custom_body ?? null,
                  }),
              }),
            notSaved,
          )
          .finally(() => setAudBusy(false))
      } else if (fix.target === 'item') {
        const item = viewById.get(fix.itemId)!.item
        const before = undoPatch(item, fix.patch)
        updateItems.mutate(
          { ids: [fix.itemId], patch: fix.patch },
          { onError: () => setFailed('The change was not saved. Check the connection and try again.') },
        )
        setToast({ message, undo: () => updateItems.mutate({ ids: [fix.itemId], patch: before }) })
      } else {
        const before = Object.fromEntries(Object.keys(fix.patch).map((k) => [k, (book as unknown as Record<string, unknown>)[k] ?? null]))
        updateBook.mutate(
          { id: book.id, patch: fix.patch },
          { onError: () => setFailed('The change was not saved. Check the connection and try again.') },
        )
        setToast({ message, undo: () => updateBook.mutate({ id: book.id, patch: before as typeof fix.patch }) })
      }
    },
    [book, shownBook, viewById, versionById, audience, aud.itemTexts, aud.audiences, audWrites, user, updateItems, updateBook],
  )

  const accept = useCallback(
    (word: string, scope: 'book' | 'household') => {
      setFailed(null)
      addWord.mutate(
        { word, scope },
        {
          onSuccess: (row) => {
            if (row) setToast({ message: scope === 'book' ? `Ignoring "${word}" in this book` : `Added "${word}" to the dictionary`, undo: () => removeWord.mutate(row.id) })
          },
          onError: () => setFailed('The word was not saved. Check the connection and try again.'),
        },
      )
    },
    [addWord, removeWord],
  )

  const open = (g: ProofGroup, issue?: ProofIssue) => {
    if (!g.itemId) return navigate(g.key === 'book' ? `/book/${book.id}/settings` : `/book/${book.id}/preview`)
    const place = issue ? placeByKey.get(issue.placeKey) : undefined
    const photo = place?.source.kind === 'photo-caption' ? place.source.photoId : null
    const url = previewEditUrl(book.id, g.itemId, { photo })
    navigate(as === MASTER ? url : `${url}&as=${encodeURIComponent(as)}`)
  }

  return (
    <div className="pb-24 max-w-2xl mx-auto" data-proofread>
      <div className="flex items-center gap-2 mb-3">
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
        <div className="flex-1 min-w-0">
          <h1 className="text-xl font-bold truncate" style={{ fontFamily: "'Playfair Display', serif", color: 'var(--text-primary)' }}>
            Proofread
          </h1>
          <div className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{book.title}</div>
        </div>
      </div>

      <div className="rounded-xl border p-4 mb-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}>
        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }} data-proof-summary>
          {status.state === 'loading'
            ? 'Loading the dictionary...'
            : status.state === 'error'
              ? 'The dictionary did not load.'
              : issueCount === 0
                ? 'No spelling problems found.'
                : `${issueCount} ${issueCount === 1 ? 'word' : 'words'} to check`}
        </div>
        {choices.length > 1 && (
          <label className="flex flex-wrap items-center gap-2 mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Proofread as
            <select
              value={as}
              onChange={(e) => setAs(e.target.value)}
              className="px-2 rounded-lg border text-sm"
              style={{ minHeight: 44, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
              data-proofread-as
            >
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {version && <span>{`This version's own wording and page text are fixed in this version; everything else in the master.`}</span>}
          </label>
        )}
        <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
          Checks the spelling (US English, no grammar) of everything this book prints: {placeCount} pieces of text in the
          included pages, titles, date lines, captions and the book's wording. A suggestion changes this book only; the
          journal is never changed.
        </p>
        {status.state === 'error' && (
          <div className="flex gap-2 mt-2">
            <button onClick={retry} className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer" style={{ borderColor: 'var(--border-card)', color: 'var(--accent)' }}>
              Try again
            </button>
            <button onClick={() => window.location.reload()} className="px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer" style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }}>
              Reload
            </button>
          </div>
        )}
        {dictQ.isError && (
          <p className="text-xs mt-2" style={{ color: '#B23A35' }}>
            The household dictionary did not load, so its words show as unknown.
          </p>
        )}
        {failed && (
          <p className="text-xs mt-2" style={{ color: '#B23A35' }} role="alert">
            {failed}
          </p>
        )}
      </div>

      {groups.map((g) => (
        <section key={g.key} className="rounded-xl border mb-3 overflow-hidden" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }} data-proof-group={g.itemId ?? g.key}>
          <button
            onClick={() => open(g)}
            className="w-full flex items-center gap-2 px-4 py-3 text-left cursor-pointer border-b"
            style={{ borderColor: 'var(--border-card)' }}
            title={g.itemId ? 'Open in the preview editor' : g.key === 'book' ? 'Open book settings' : 'Open the preview'}
          >
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{g.title}</span>
                {g.edited && <EditedTag />}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {g.subtitle}, {g.issues.length} {g.issues.length === 1 ? 'word' : 'words'}
              </div>
            </div>
            <span className="text-xs flex-shrink-0" style={{ color: 'var(--accent)' }}>
              {g.itemId ? 'Open' : g.key === 'book' ? 'Settings' : ''}
            </span>
          </button>
          <ul>
            {g.issues.map((issue) => {
              const place = placeByKey.get(issue.placeKey)!
              return (
                <IssueRow
                  key={issue.key}
                  issue={issue}
                  place={place}
                  suggestions={suggestions.get(issue.word)}
                  busy={busy}
                  onFix={(repl) => applyFix(issue, place, repl)}
                  onIgnore={() => accept(issue.word, 'book')}
                  onAdd={() => accept(issue.word, 'household')}
                  onOpen={() => open(g, issue)}
                />
              )
            })}
          </ul>
        </section>
      ))}

      <Accepted household={household} ignored={ignored} onRemove={(w) => removeWord.mutate(w.id)} />

      {toast && <UndoToast message={toast.message} onUndo={toast.undo} onDone={() => setToast(null)} />}
    </div>
  )
}

const pill = 'px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer disabled:opacity-50 disabled:cursor-default'

function IssueRow({
  issue,
  place,
  suggestions,
  busy,
  onFix,
  onIgnore,
  onAdd,
  onOpen,
}: {
  issue: ProofIssue
  place: ProofPlace
  suggestions: string[] | undefined
  busy: boolean
  onFix: (repl: string) => void
  onIgnore: () => void
  onAdd: () => void
  onOpen: () => void
}) {
  return (
    <li className="px-4 py-3 border-b last:border-b-0" style={{ borderColor: 'var(--border-card)' }} data-proof-issue={issue.word}>
      <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>{place.label}</div>
      <button onClick={onOpen} className="block text-left text-sm cursor-pointer" style={{ fontFamily: 'Lora, Georgia, serif', color: 'var(--text-primary)' }} title="Open this page">
        {issue.before}
        <mark className="px-0.5 rounded" style={{ backgroundColor: 'rgba(178,58,53,0.14)', color: '#B23A35', textDecoration: 'underline wavy', textUnderlineOffset: 3 }}>
          {issue.word}
        </mark>
        {issue.after}
      </button>
      <div className="flex flex-wrap items-center gap-1.5 mt-2">
        {place.readOnly ? (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }} data-read-only>
            This prints from the journal; Proofread never changes the journal.
            {suggestions && suggestions.length > 0 ? ` Maybe: ${suggestions.join(', ')}.` : ''}
          </span>
        ) : suggestions === undefined ? (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Finding suggestions...</span>
        ) : suggestions.length === 0 ? (
          <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>No suggestions. Open the page to change it.</span>
        ) : (
          suggestions.map((s) => (
            <button
              key={s}
              onClick={() => onFix(s)}
              disabled={busy}
              className={pill}
              style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
              data-suggestion={s}
            >
              {s}
            </button>
          ))
        )}
        <span className="flex-1" />
        <button onClick={onIgnore} className={pill} style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }} title="Ignore this word in this book" data-ignore>
          Ignore
        </button>
        <button onClick={onAdd} className={pill} style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }} title="Accept this word in every book" data-add-word>
          Add to dictionary
        </button>
      </div>
    </li>
  )
}

/** The household's words and this book's ignored ones, each removable. */
function Accepted({
  household,
  ignored,
  onRemove,
}: {
  household: BookDictionaryWord[]
  ignored: BookDictionaryWord[]
  onRemove: (w: BookDictionaryWord) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border p-4 mt-6" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)' }}>
      <button onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between text-left cursor-pointer" aria-expanded={open}>
        <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Accepted words</span>
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
          {household.length} in the dictionary, {ignored.length} ignored in this book
        </span>
      </button>
      {open && (
        <div className="mt-3 space-y-3" data-accepted>
          <WordList title="Household dictionary (every book)" words={household} onRemove={onRemove} />
          <WordList title="Ignored in this book" words={ignored} onRemove={onRemove} />
        </div>
      )}
    </div>
  )
}

function WordList({ title, words, onRemove }: { title: string; words: BookDictionaryWord[]; onRemove: (w: BookDictionaryWord) => void }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide mb-1.5" style={{ color: 'var(--text-muted)' }}>{title}</div>
      {words.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>None yet.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {words.map((w) => (
            <span key={w.id} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-xs border" style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}>
              {w.word}
              <button onClick={() => onRemove(w)} className="w-5 h-5 rounded-full cursor-pointer" style={{ color: 'var(--text-muted)' }} aria-label={`Remove ${w.word}`} disabled={w.id.startsWith('pending-')}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
