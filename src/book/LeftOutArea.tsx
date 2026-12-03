import { useMemo, useState } from 'react'
import type { Book, BookItem } from '../types'
import type { CoverData } from './layouts'
import { heroIdFor, withItem, type BookPhoto, type ItemView } from './model'
import { paginate, type BookPage, type Pagination } from './paginate'
import type { useTextFitter } from './fit'
import { ScaledPage } from './ScaledPage'
import { applyCrops } from './editing'
import { applySizes } from './sizes'
import { addBackPage, leaveFieldsOf, leaveKind, takePhotoPage } from './leaveOut'
import { moveItem, orderItemOf, undoMoves, type KeyMove } from './reorder'
import { itemLabel } from './editor/baseline'
import { undoFields, type PanelUndo } from './editor/panelUndo'
import type { ItemDraft } from './editor/useItemDraft'
import { useCreateCustomItem, useDeleteCustomItem, useMoveBookItems } from '../hooks/useBooks'
import { photoThumbUrl } from '../lib/helpers'
import { putBackReplaced, replacedPhotos, type ReplacedEntry } from './replacePhoto'
import { isBookPhotoId } from './model'

const THUMB = 132
const START = '__start'

/** One thing in the area: an item with Include off, or one page left out of an item that prints. */
type Card =
  | { kind: 'item'; key: string; view: ItemView; pages: BookPage[]; after: number }
  | { kind: 'page'; key: string; view: ItemView; page: BookPage; index: number; all: BookPage[]; after: number }

/**
 * The "Left out (not printed)" area at the end of the Preview, after the back
 * cover (050): every item with Include off and every page left out of an item
 * that prints, in book order, each with Add back (8 second Undo) and, for
 * entries, custom pages and left-out photo pages, Move to... (a left-out
 * photo page moves to a new photo page there). A left-out text page has Add
 * back only: its text stays with its entry. Screen only: it is never in
 * print, the proof PDF, the page count or the spread numbers. Its buttons
 * are the one place outside the edit panel that changes a book item (rule 16
 * exception): Edit opens the panel. Only book_items is written.
 */
export function LeftOutArea({
  book,
  views,
  items,
  pagination,
  cover,
  fit,
  photoById,
  draft,
  editingId,
  onOpen,
  onUndoable,
}: {
  book: Book
  views: ItemView[]
  items: BookItem[]
  pagination: Pagination
  cover: CoverData
  fit: ReturnType<typeof useTextFitter>
  photoById: Map<string, BookPhoto>
  draft: ItemDraft
  editingId: string | null
  /** Opens the item in the edit panel, at a section (its `name`). */
  onOpen: (itemId: string, section: string) => void
  onUndoable: (undo: PanelUndo) => void
}) {
  const moveItems = useMoveBookItems(book.id)
  const createCustom = useCreateCustomItem(book.id)
  const deleteCustom = useDeleteCustomItem(book.id)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<{ key: string; text: string } | null>(null)
  const [picking, setPicking] = useState<{ key: string; value: string } | null>(null)

  const cards = useMemo(() => {
    const out: Card[] = []
    let lastPrinted = 0
    for (const v of views) {
      const id = v.item.id
      if (!v.item.included) {
        // Laid out alone as it would print; marked left out, so no page number shows.
        const alone = paginate(book, [withItem(v, { ...v.item, included: true }, photoById)], null, fit)
        const pages = (alone.allByItem.get(id) ?? []).filter((p) => !p.leftOut).map((p) => ({ ...p, leftOut: true }))
        out.push({ kind: 'item', key: `item:${id}`, view: v, pages, after: lastPrinted })
        continue
      }
      const all = pagination.allByItem.get(id) ?? []
      const firstPrinted = all.find((p) => !p.leftOut)?.number ?? lastPrinted + 1
      let before = firstPrinted - 1
      all.forEach((p, i) => {
        if (!p.leftOut) before = p.number
        else out.push({ kind: 'page', key: `page:${id}:${i}`, view: v, page: p, index: i, all, after: before })
      })
      const nums = pagination.pagesByItem.get(id)
      if (nums?.length) lastPrinted = nums[nums.length - 1]
    }
    return out
  }, [views, pagination, book, fit, photoById])

  // Photos replaced on a page (Replace photo) whose old photo is on no page now.
  const replaced = useMemo(() => replacedPhotos(views.map((v) => (v.item.id === editingId && draft.current ? { ...v.item, ...draft.current } : v.item))), [views, editingId, draft])

  const order = useMemo(() => views.map((v) => orderItemOf(v.item, v.entry.entry_date)), [views])
  // Where a moved item or page can go: after any item that prints, or at the start.
  const targets = useMemo(
    () =>
      views
        .filter((v) => v.item.included && (pagination.pagesByItem.get(v.item.id)?.length ?? 0) > 0)
        .map((v) => {
          const nums = pagination.pagesByItem.get(v.item.id) ?? []
          return { id: v.item.id, label: `After ${itemLabel(v.item, v.entry.entry_date)} (page ${nums[nums.length - 1]})` }
        }),
    [views, pagination],
  )

  /** The item's fields as the panel has them when it is open (crops included), else its saved row. */
  const fieldsOf = (id: string): BookItem | undefined => (editingId === id && draft.current ? { ...draft.saved!, ...draft.current } : items.find((i) => i.id === id))

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    setError(null)
    try {
      await fn()
      setPicking(null)
    } catch (e) {
      setError({ key, text: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) })
    } finally {
      setBusy(null)
    }
  }
  /** Saves fields on one item: through the draft when it is open in the panel, else straight to book_items. */
  const save = async (id: string, patch: Partial<BookItem>) => {
    if (editingId === id && draft.current) await draft.commit((f) => ({ ...f, ...patch }))
    else await draft.updateItems.mutateAsync({ ids: [id], patch })
  }
  const setIncluded = (d: ItemDraft, open: string | null, id: string, included: boolean) =>
    open === id && d.current ? d.setFlag({ included }) : d.updateItems.mutate({ ids: [id], patch: { included } })
  const writeKeys = (moves: KeyMove[]) =>
    moves.length === 0 ? Promise.resolve() : editingId && moves.some((m) => m.id === editingId) ? draft.writeKeys(moves) : moveItems.mutateAsync(moves)

  const addBackItem = (c: Extract<Card, { kind: 'item' }>) =>
    run(c.key, async () => {
      const id = c.view.item.id
      setIncluded(draft, editingId, id, true)
      onUndoable({ message: `${itemLabel(c.view.item, c.view.entry.entry_date)} added back.`, run: ({ draft: d, editingId: e }) => setIncluded(d, e, id, false) })
    })
  const moveItemTo = (c: Extract<Card, { kind: 'item' }>, value: string) =>
    run(c.key, async () => {
      const id = c.view.item.id
      const first = targets.find((t) => t.id !== id)?.id
      const target = value === START ? (first ? { before: first } : null) : { after: value }
      const moves = target ? moveItem(order, id, target) : []
      if (moves === null) throw new Error('Could not find room to move it there. Try a nearby spot.')
      const back = undoMoves(order, moves)
      await writeKeys(moves)
      setIncluded(draft, editingId, id, true)
      onUndoable({
        message: `${itemLabel(c.view.item, c.view.entry.entry_date)} added back and moved.`,
        run: async ({ draft: d, editingId: e }) => {
          setIncluded(d, e, id, false)
          if (back.length) await moveItems.mutateAsync(back)
        },
      })
    })
  const addBackPageOf = (c: Extract<Card, { kind: 'page' }>) =>
    run(c.key, async () => {
      const id = c.view.item.id
      const row = fieldsOf(id)
      if (!row) return
      const texts = c.view.sections.map((s) => ({ id: s.section.id, text: s.text }))
      const next = addBackPage(leaveFieldsOf(row), texts, c.all, c.index)
      if (!next) return
      await save(id, next)
      onUndoable(undoFields(id, leaveFieldsOf(row), 'Page added back.'))
    })
  const movePageTo = (c: Extract<Card, { kind: 'page' }>, value: string) =>
    run(c.key, async () => {
      const id = c.view.item.id
      const row = fieldsOf(id)
      const taken = row ? takePhotoPage(leaveFieldsOf(row), c.page) : null
      if (!row || !taken) return
      // A new photo page there first, with the photos (crops, captions and times kept); then they leave the item.
      const created = await createCustom.mutateAsync({ type: 'photo', place: value === START ? { at: 'start' } : { at: 'after', itemId: value }, items })
      await draft.updateItems.mutateAsync({ ids: [created.id], patch: { photo_ids: taken.slots, hero_photo_id: heroIdFor(taken.slots) } })
      await save(id, taken.item)
      const before = leaveFieldsOf(row)
      onUndoable({
        message: 'Photos moved to a new photo page.',
        run: async (ctx) => {
          await undoFields(id, before, '').run(ctx)
          await deleteCustom.mutateAsync(created.id)
        },
      })
    })

  const putBackOld = (r: ReplacedEntry) =>
    run(`replaced:${r.itemId}:${r.photoId}`, async () => {
      const row = fieldsOf(r.itemId)
      const patch = row ? putBackReplaced(row, r.photoId) : null
      if (!row || !patch) throw new Error('That spot changed since; open the page to see it.')
      const before: Partial<BookItem> = {}
      for (const k of Object.keys(patch) as (keyof BookItem)[]) (before as Record<string, unknown>)[k] = row[k]
      await save(r.itemId, patch)
      onUndoable(undoFields(r.itemId, before, 'Replaced photo put back.'))
    })

  const button = (primary = false) =>
    ({
      minHeight: 44,
      padding: '0 14px',
      borderRadius: 10,
      border: `1px solid ${primary ? '#D4A24C' : 'rgba(242,232,213,0.35)'}`,
      background: primary ? '#D4A24C' : 'transparent',
      color: primary ? '#14204A' : '#F2E8D5',
      fontSize: 13,
      fontWeight: 600,
      cursor: 'pointer',
    }) as const

  const picker = (c: Card, apply: (value: string) => void) =>
    picking?.key === c.key && (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 8 }} data-leftout-picker>
        <select
          value={picking.value}
          onChange={(e) => setPicking({ key: c.key, value: e.target.value })}
          style={{ minHeight: 44, maxWidth: '100%', flex: '1 1 14rem', borderRadius: 10, padding: '0 10px', background: '#1F2433', color: '#F2E8D5', border: '1px solid rgba(242,232,213,0.35)', fontSize: 13 }}
          aria-label="Where to put it"
        >
          <option value="">Choose where it goes</option>
          <option value={START}>At the start of the book</option>
          {targets
            .filter((t) => t.id !== c.view.item.id || c.kind === 'page')
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
        </select>
        <button style={button(true)} disabled={!picking.value || busy === c.key} onClick={() => picking.value && apply(picking.value)}>
          {c.kind === 'page' ? 'Move' : 'Add back here'}
        </button>
        <button style={button()} onClick={() => setPicking(null)}>
          Cancel
        </button>
      </div>
    )

  const whereText = (after: number) => (after > 0 ? `After page ${after}` : 'At the start of the book')

  return (
    <div style={{ width: '100%', maxWidth: 960, margin: '0 auto', padding: '8px 0 24px' }} data-leftout-area>
      <h2 style={{ fontFamily: "'Playfair Display', serif", fontSize: 22, margin: '4px 0 4px' }}>Left out (not printed)</h2>
      <p style={{ fontSize: 13, opacity: 0.8, margin: '0 0 16px', lineHeight: 1.45 }}>
        These entries and pages are not in the printed book, the PDF or the page count. Add one back to print it again.
      </p>
      {cards.length === 0 && replaced.length === 0 && <p style={{ fontSize: 13, opacity: 0.8 }}>Nothing is left out.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: 12 }}>
        {cards.map((c) => {
          const v = c.view
          const label = itemLabel(v.item, v.entry.entry_date)
          const empty = c.kind === 'item' && (c.pages.length === 0 || (v.words === 0 && v.photos.length === 0))
          const raw = c.kind === 'item' ? c.pages[0] : c.page
          // The open item's unsaved crops and photo sizes, as on its printed pages.
          const thumb = raw && v.item.id === editingId ? applyCrops(applySizes(raw, draft.sizes, fit?.room), draft.crops) : raw
          const kind = c.kind === 'page' ? (leaveKind(c.page) === 'photos' ? 'photos' : 'text') : null
          const chapter = v.custom && v.item.custom_style === 'chapter'
          return (
            <div
              key={c.key}
              style={{
                display: 'flex',
                gap: 12,
                padding: 12,
                borderRadius: 14,
                background: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(242,232,213,0.18)',
                contentVisibility: 'auto',
                containIntrinsicSize: `auto ${THUMB + 80}px`,
              }}
              data-leftout-card={c.kind}
              data-item={v.item.id}
            >
              <div style={{ flexShrink: 0, opacity: 0.85 }}>
                {thumb ? (
                  <ScaledPage page={thumb} cover={cover} size={THUMB} />
                ) : (
                  <div style={{ width: THUMB, height: THUMB, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px dashed rgba(242,232,213,0.35)', fontSize: 12, opacity: 0.7, textAlign: 'center', padding: 8 }}>
                    Nothing to print
                  </div>
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{label}</div>
                <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.4 }}>
                  {c.kind === 'item'
                    ? `${chapter ? 'Chapter divider' : v.custom ? 'Custom page' : 'Whole entry'}, Include off. ${empty ? 'Nothing to print.' : `${c.pages.length} page${c.pages.length === 1 ? '' : 's'}.`} ${whereText(c.after)}.`
                    : `${kind === 'photos' ? 'Photo page' : 'Text page'} of this ${v.custom ? 'page' : 'entry'}. ${whereText(c.after)}.`}
                </div>
                {kind === 'text' && <div style={{ fontSize: 12, opacity: 0.75 }}>Text stays with its entry.</div>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>
                  <button
                    style={button(true)}
                    disabled={busy === c.key}
                    onClick={() => void (c.kind === 'item' ? addBackItem(c) : addBackPageOf(c))}
                    data-leftout-add-back
                  >
                    Add back
                  </button>
                  {(c.kind === 'item' || kind === 'photos') && (
                    <button style={button()} disabled={busy === c.key} onClick={() => setPicking(picking?.key === c.key ? null : { key: c.key, value: '' })} aria-expanded={picking?.key === c.key} data-leftout-move>
                      Move to...
                    </button>
                  )}
                  <button style={button()} onClick={() => onOpen(v.item.id, c.kind === 'item' ? 'in-book' : 'pages')} data-leftout-edit>
                    Edit
                  </button>
                </div>
                {picker(c, (value) => void (c.kind === 'item' ? moveItemTo(c, value) : movePageTo(c, value)))}
                {error?.key === c.key && <div style={{ fontSize: 12, color: '#F0A09C' }}>Could not save: {error.text}</div>}
              </div>
            </div>
          )
        })}
      </div>
      {replaced.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, fontWeight: 600, margin: '20px 0 4px' }}>Replaced photos ({replaced.length})</h3>
          <p style={{ fontSize: 13, opacity: 0.8, margin: '0 0 12px', lineHeight: 1.45 }}>
            Photos taken off a page by Replace photo. Book photos are in the photo tray; journal photos are back with their day. Put back returns one
            to its spot, with its own crop, caption and time.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: 12 }}>
            {replaced.map((r) => {
              const key = `replaced:${r.itemId}:${r.photoId}`
              const v = views.find((x) => x.item.id === r.itemId)
              const oldPhoto = photoById.get(r.old.photo_id)
              const newPhoto = photoById.get(r.photoId)
              const pageNo = pagination.pages.find((p) => p.photoIds.includes(r.photoId))?.number
              const thumb = (p: typeof oldPhoto, label: string) => (
                <div style={{ width: 64, textAlign: 'center', fontSize: 11, opacity: 0.85 }}>
                  {p ? (
                    <img src={photoThumbUrl(p)} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6, display: 'block' }} />
                  ) : (
                    <div style={{ width: 64, height: 64, border: '1px dashed rgba(242,232,213,0.35)', borderRadius: 6 }} />
                  )}
                  {label}
                </div>
              )
              return (
                <div
                  key={key}
                  style={{ display: 'flex', gap: 12, padding: 12, borderRadius: 14, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(242,232,213,0.18)' }}
                  data-leftout-card="replaced"
                  data-item={r.itemId}
                >
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexShrink: 0 }}>
                    {thumb(oldPhoto, 'Old')}
                    <span style={{ alignSelf: 'center', opacity: 0.7 }}>to</span>
                    {thumb(newPhoto, 'Now')}
                  </div>
                  <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{v ? itemLabel(v.item, v.entry.entry_date) : 'Page'}</div>
                    <div style={{ fontSize: 12, opacity: 0.75, lineHeight: 1.4 }}>
                      {pageNo ? `Replaced on page ${pageNo}. ` : 'Replaced on a page that does not print now. '}
                      {isBookPhotoId(r.old.photo_id) ? 'In the photo tray.' : 'Back with its day in the journal.'}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 'auto' }}>
                      <button style={button(true)} disabled={busy === key} onClick={() => void putBackOld(r)} data-leftout-put-back>
                        Put back
                      </button>
                      <button style={button()} onClick={() => onOpen(r.itemId, 'replace')} data-leftout-edit>
                        Edit
                      </button>
                    </div>
                    {error?.key === key && <div style={{ fontSize: 12, color: '#F0A09C' }}>Could not save: {error.text}</div>}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
