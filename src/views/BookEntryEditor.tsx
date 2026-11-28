import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { format, parse } from 'date-fns'
import { useBookItemsRealtime, useDeleteCustomItem } from '../hooks/useBooks'
import { BookThemeContext, bookTheme } from '../book/tokens'
import { useBookPagination } from '../hooks/useBookPagination'
import { LAYOUTS } from '../book/catalog'
import { FlagChip } from '../book/components'
import { BookDefs } from '../book/layouts'
import { ScaledPage } from '../book/ScaledPage'
import { useElementWidth } from '../book/useElementWidth'
import { useTextFitter } from '../book/fit'
import { applyCrops, itemFlags, itemPages } from '../book/editing'
import { CustomTag, Section, card, smallButton } from '../book/editor/parts'
import { ItemEditorPanel } from '../book/editor/ItemEditorPanel'
import { useItemDraft } from '../book/editor/useItemDraft'

/** Router state when the editor is opened from the preview: Back returns to that spread. */
export interface EditorFrom {
  from: 'preview'
}

/**
 * /book/:bookId/entry/:itemId: one entry's page in the book. Photos (order,
 * hero, crop directly below the selector, add from nearby days or the
 * library), layout, caption and hidden passages, through ItemEditorPanel.
 * Changes preview on the real pages and save on their own (last save wins);
 * the journal is never changed. Opened from the preview, Back returns to the
 * spread showing this item's first page.
 */
export default function BookEntryEditor() {
  const { bookId, itemId } = useParams<{ bookId: string; itemId: string }>()
  // A new item is a new editor, so the old one saves on its way out.
  return <Editor key={itemId} bookId={bookId ?? ''} itemId={itemId ?? ''} />
}

function Editor({ bookId, itemId }: { bookId: string; itemId: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const fromPreview = (location.state as EditorFrom | null)?.from === 'preview'
  const fit = useTextFitter()
  useBookItemsRealtime(bookId)

  const draft = useItemDraft(bookId, itemId)
  const { saved, current, crops } = draft
  const { book, isLoading, error, views, viewById, pagination, coverData, photoById, entryById, bookPhotos } =
    useBookPagination(bookId, draft.structural)
  const deleteCustom = useDeleteCustomItem(bookId)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [previewRef, previewWidth] = useElementWidth<HTMLDivElement>()
  const pages = itemPages(pagination, itemId).map((p) => applyCrops(p, crops))
  const flags = book ? itemFlags(book, pagination, itemId, pages) : []
  const firstPage = pages[0]?.number ?? null

  const back = () =>
    fromPreview
      ? navigate(`/book/${bookId}/preview${firstPage ? `?page=${firstPage}` : ''}`, { replace: true })
      : navigate(`/book/${bookId}`)
  const backRef = useRef(back)
  backRef.current = back
  useEffect(() => {
    // Escape leaves the editor the same way as Back (not while typing).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if ((e.target as HTMLElement | null)?.closest?.('input,textarea,select,[contenteditable="true"]')) return
      backRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (isLoading || (!!book && !draft.itemsQ.data)) return <Shell>Loading...</Shell>
  if (error) return <Shell>Could not load the book: {error.message}</Shell>
  if (!book) return <Shell>This book does not exist.</Shell>
  if (!saved || !current || !coverData) return <Shell>This entry is not in the book.</Shell>

  const isCustom = saved.kind === 'custom'
  const isChapter = isCustom && saved.custom_style === 'chapter'
  const entry = saved.entry_id ? entryById.get(saved.entry_id) : undefined
  const dayStr = isCustom ? current.custom_date : entry?.entry_date ?? null
  const date = dayStr ? parse(dayStr, 'yyyy-MM-dd', new Date()) : null
  const heading = isCustom
    ? current.custom_title?.trim() || (date ? format(date, 'EEE, MMM d, yyyy') : isChapter ? 'Chapter' : 'Custom page')
    : date
      ? format(date, 'EEE, MMM d, yyyy')
      : 'Entry'
  const order = views.map((v) => v.item.id)
  const at = order.indexOf(itemId)
  const prev = at > 0 ? order[at - 1] : null
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null
  const goTo = (id: string) => navigate(`/book/${bookId}/entry/${id}`, { replace: true, state: location.state })
  const pageSize = Math.min(previewWidth, 560)

  return (
    <BookThemeContext.Provider value={bookTheme(book.theme)}>
      <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-primary)' }}>
        <BookDefs />
        {/* Header */}
        <div className="sticky top-0 z-20 border-b" style={{ ...card }}>
          <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-2 flex-wrap">
            <button
              onClick={back}
              className="w-9 h-9 flex items-center justify-center rounded-lg cursor-pointer flex-shrink-0"
              style={{ color: 'var(--text-secondary)' }}
              aria-label={fromPreview ? 'Back to the preview' : 'Back to the book'}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold truncate flex items-center gap-1.5">
                {isCustom && <CustomTag />}
                <span className="truncate">{heading}</span>
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                {book.title}
                {pages.length > 0 && ` · p. ${pages[0].number}${pages.length > 1 ? `-${pages[pages.length - 1].number}` : ''}`}
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer">
              <input type="checkbox" checked={saved.included} onChange={(e) => draft.setFlag({ included: e.target.checked })} style={{ accentColor: 'var(--accent)' }} />
              In book
            </label>
            <label className="flex items-center gap-1.5 text-xs cursor-pointer">
              <input type="checkbox" checked={saved.done} onChange={(e) => draft.setFlag({ done: e.target.checked })} style={{ accentColor: 'var(--accent)' }} />
              Done
            </label>
            <button onClick={() => prev && goTo(prev)} disabled={!prev} className={smallButton} style={{ borderColor: 'var(--border-card)' }}>
              Previous
            </button>
            <button onClick={() => next && goTo(next)} disabled={!next} className={smallButton} style={{ borderColor: 'var(--border-card)' }}>
              Next
            </button>
          </div>
        </div>

        <div className="max-w-6xl mx-auto px-4 py-4 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6">
          {/* Live pages */}
          <div className="md:sticky md:top-16 md:self-start mb-4 md:mb-0">
            <div ref={previewRef} className="w-full">
              {pageSize > 0 && pages.length > 0 && (
                <div className="flex flex-col items-center gap-3">
                  {pages.map((p) => (
                    <div key={p.number} className="flex flex-col items-center gap-1">
                      <ScaledPage page={p} cover={coverData.cover} size={pageSize} />
                      <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Page {p.number} · {LAYOUTS[p.layout].label}
                        {p.textScale && p.textScale < 1 ? ' · smaller type' : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {flags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2 justify-center">
                {flags.map((f) => (
                  <FlagChip key={f.kind} flag={f} />
                ))}
              </div>
            )}
          </div>

          <ItemEditorPanel
            bookId={bookId}
            book={book}
            itemId={itemId}
            draft={draft}
            view={viewById.get(itemId)}
            entry={entry}
            pagination={pagination}
            cover={coverData.cover}
            photoById={photoById}
            bookPhotos={bookPhotos ?? []}
            fit={fit}
            selectedId={selected}
            onSelect={setSelected}
            toggles={false}
            footer={
              isCustom && (
                <Section title={isChapter ? 'Delete this chapter' : 'Delete this page'}>
                  <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
                    Removes it from this book only. Its photos stay in the book's photo tray.
                  </p>
                  {confirmDelete ? (
                    <div className="flex gap-2">
                      <button
                        onClick={() => deleteCustom.mutate(itemId, { onSuccess: () => navigate(`/book/${bookId}`, { replace: true }) })}
                        disabled={deleteCustom.isPending}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                        style={{ backgroundColor: '#E0504A' }}
                      >
                        {deleteCustom.isPending ? 'Deleting...' : 'Delete for good'}
                      </button>
                      <button onClick={() => setConfirmDelete(false)} className={smallButton} style={{ borderColor: 'var(--border-card)' }}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmDelete(true)} className={smallButton} style={{ borderColor: 'var(--border-card)', color: '#E0504A' }}>
                      Delete
                    </button>
                  )}
                  {deleteCustom.isError && <p className="text-[11px] mt-1" style={{ color: '#B23A35' }}>{(deleteCustom.error as Error).message}</p>}
                </Section>
              )
            }
          />
        </div>
      </div>
    </BookThemeContext.Provider>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen p-6 text-sm" style={{ backgroundColor: 'var(--bg-page)', color: 'var(--text-secondary)' }}>
      {children}
    </div>
  )
}

