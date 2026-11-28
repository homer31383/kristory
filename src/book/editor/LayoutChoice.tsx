import { useMemo, useState } from 'react'
import type { Book, BookItem } from '../../types'
import { LAYOUTS, type LayoutId } from '../catalog'
import type { CoverData } from '../layouts'
import { withItem, type ItemView } from '../model'
import { paginate, type BookPage, type Pagination } from '../paginate'
import { itemPages } from '../editing'
import { ScaledPage } from '../ScaledPage'
import type { useTextFitter } from '../fit'
import {
  DEFAULT_CHOICE,
  describePick,
  finishPick,
  pickMessage,
  slotFit,
  stagePick,
  type ExtraPhotos,
  type PickChoice,
  type PickFields,
  type PickTarget,
} from '../layoutChoice'
import { applySizes, type EmptySlots } from '../sizes'
import { smallButton } from './parts'

/**
 * The layout picker's rows for layouts that do not match the page's photo
 * count (src/book/layoutChoice.ts): "Fewer slots" and "More slots", each
 * tile showing the page with the default choice. Tapping one opens a
 * preview: the choice (where the other photos go, or what the empty slots
 * do), the pages as they would print and one plain line per photo and slot.
 * Apply saves through the draft (book_items only) and offers an 8 second
 * Undo; Revert page edits covers it too. Also here: the empty slots' choice
 * for the page as it is (data-panel-field="empty-slots", where a tap on an
 * empty photo space lands).
 */
export function LayoutMismatch({
  itemId,
  view,
  book,
  fit,
  cover,
  target,
  pages,
  page,
  ids,
  fields,
  fewer,
  more,
  value,
  paginateWith,
  onApply,
  onEmpty,
}: {
  itemId: string
  view: ItemView
  book: Book
  fit: ReturnType<typeof useTextFitter>
  cover: CoverData
  target: PickTarget
  /** The item's pages now, in order. */
  pages: BookPage[]
  /** The target page as it prints now. */
  page: BookPage | undefined
  /** The photos meant for the target page (targetPhotos()). */
  ids: string[]
  fields: PickFields
  fewer: LayoutId[]
  more: LayoutId[]
  /** The layout picked for this page now, if any. */
  value: string | null
  paginateWith: (item: BookItem) => Pagination | null
  onApply: (fields: PickFields, select: string | null, message: string) => void
  onEmpty: (mode: EmptySlots) => void
}) {
  const [open, setOpen] = useState<{ layout: LayoutId; choice: PickChoice } | null>(null)
  const n = ids.length
  // The memos below key on these: the arrays are new on every render of the panel, their contents are not.
  const idsKey = ids.join(',')
  const tilesKey = `${fewer.join(',')}|${more.join(',')}`
  const { photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes } = fields
  const { seg, page: at } = target

  // Each tile: the target page with the default choice, laid out on its own (a thumbnail only).
  const tiles = useMemo(() => {
    const f: PickFields = { photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes }
    const t: PickTarget = { seg, page: at }
    const list = idsKey ? idsKey.split(',') : []
    const out = new Map<LayoutId, BookPage | null>()
    for (const layout of tilesKey.split(/[|,]/).filter(Boolean) as LayoutId[]) {
      const staged = stagePick(f, pages, t, list, layout, DEFAULT_CHOICE)
      // The item as the panel shows it: view.item leaves out crops and photo sizes, the fields bring them back.
      const item: BookItem = { ...view.item, ...staged, included: true }
      const own = paginate(book, [withItem(view, item)], null, fit).pages
      const found = list.length > 0 ? own.find((p) => p.photoIds.includes(list[0])) : undefined
      // A later page's pick is counted against the new pages only on Apply; the thumbnail shows it in place.
      out.set(layout, found ? (found.layout === layout ? found : applySizes({ ...found, layout, sizes: null, emptySlots: null }, item.photo_sizes, fit?.room)) : null)
    }
    return out
  }, [tilesKey, photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes, pages, seg, at, idsKey, view, book, fit])

  // The preview: the whole book with the pick, the later pages' picks carried, and what happens in words.
  const preview = useMemo(() => {
    if (!open) return null
    const f: PickFields = { photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes }
    const t: PickTarget = { seg, page: at }
    const list = idsKey ? idsKey.split(',') : []
    const staged = stagePick(f, pages, t, list, open.layout, open.choice)
    const first = paginateWith({ ...view.item, ...staged })
    if (!first) return null
    const { fields: final, paused } = finishPick(staged, t, pages, itemPages(first, itemId))
    const after = itemPages(paginateWith({ ...view.item, ...final }) ?? first, itemId)
    return { final, ...describePick({ book, layout: open.layout, choice: open.choice, ids: list, t, before: pages, after, paused }) }
  }, [open, photo_ids, hero_photo_id, layout_override, page_layouts, photo_sizes, pages, seg, at, idsKey, paginateWith, itemId, book, view])

  const mode = page?.emptySlots ?? null
  const slots = page ? LAYOUTS[page.layout].slots.length : 0
  const openFit = open ? slotFit(open.layout, n) : null

  const tile = (layout: LayoutId, kind: 'fewer' | 'more') => {
    const p = tiles.get(layout) ?? null
    const active = layout === value
    const chosen = open?.layout === layout
    const k = LAYOUTS[layout].slots.length
    return (
      <button
        key={layout}
        onClick={() => setOpen(chosen ? null : { layout, choice: DEFAULT_CHOICE })}
        className="flex flex-col items-center gap-1 cursor-pointer flex-shrink-0"
        style={{ width: 120 }}
        data-layout-tile={layout}
        data-fit={kind}
        aria-pressed={chosen}
      >
        <div className="rounded" style={{ outline: active || chosen ? `2px ${chosen && !active ? 'dashed' : 'solid'} var(--accent)` : 'none', outlineOffset: 3 }}>
          {p ? <ScaledPage page={p} cover={cover} size={120} /> : <div style={{ width: 120, height: 120 }} />}
        </div>
        <span className="text-[11px] text-center leading-tight" style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}>
          {LAYOUTS[layout].label}, {k} slot{k === 1 ? '' : 's'}
        </span>
      </button>
    )
  }

  const radio = <T extends string>(name: string, current: T, options: { value: T; label: string; hint: string }[], onPick: (v: T) => void) => (
    <div role="radiogroup" className="grid gap-1.5">
      {options.map((o) => (
        <label
          key={o.value}
          className="flex items-start gap-2 px-2.5 py-2 rounded-lg border cursor-pointer"
          style={{ borderColor: current === o.value ? 'var(--accent)' : 'var(--border-card)', backgroundColor: 'var(--input-bg)', minHeight: 44 }}
        >
          <input type="radio" name={name} value={o.value} checked={current === o.value} onChange={() => onPick(o.value)} className="mt-0.5" />
          <span>
            <span className="block text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
              {o.label}
            </span>
            <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {o.hint}
            </span>
          </span>
        </label>
      ))}
    </div>
  )

  const EMPTY_OPTIONS: { value: EmptySlots; label: string; hint: string }[] = [
    { value: 'share', label: 'Share the space (recommended)', hint: 'The photo beside each empty slot takes its space; drag the dividers under Photo sizes to change it.' },
    { value: 'blank', label: 'Leave them empty', hint: 'The space prints in the page color. The entry gets the soft flag Empty photo space.' },
  ]
  const EXTRA_OPTIONS: { value: ExtraPhotos; label: string; hint: string }[] = [
    { value: 'next', label: 'New page after this one', hint: 'They go on a new photo page right after this page (after any text that continues from it).' },
    { value: 'off', label: 'Keep with this entry, off the page', hint: 'They stay with the entry but do not print. Photos lists them under Not on a page, with Put back.' },
  ]

  return (
    <div data-layout-mismatch>
      {mode && (
        <div className="mt-3 mb-1" data-panel-field="empty-slots">
          <div className="text-[11px] font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
            This page has {slots - n} photo spot{slots - n === 1 ? '' : 's'} with no photo
          </div>
          {radio('empty-now', mode, EMPTY_OPTIONS, (v) => v !== mode && onEmpty(v))}
        </div>
      )}

      {fewer.length > 0 && (
        <>
          <div className="text-[11px] font-medium mt-3 mb-1" style={{ color: 'var(--text-secondary)' }}>
            Fewer slots than the {n} photos for this page
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1" data-fewer-slots>
            {fewer.map((id) => tile(id, 'fewer'))}
          </div>
        </>
      )}
      {more.length > 0 && (
        <>
          <div className="text-[11px] font-medium mt-3 mb-1" style={{ color: 'var(--text-secondary)' }}>
            More slots than the {n} photo{n === 1 ? '' : 's'} for this page
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1" data-more-slots>
            {more.map((id) => tile(id, 'more'))}
          </div>
        </>
      )}

      {open && (
        <div className="mt-3 p-3 rounded-lg border space-y-2" style={{ borderColor: 'var(--accent)' }} data-layout-preview={open.layout}>
          <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            {LAYOUTS[open.layout].label} on this page: what happens
          </div>
          {openFit === 'fewer' && (
            <div data-choice="extra">
              <div className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                It has {LAYOUTS[open.layout].slots.length} slot{LAYOUTS[open.layout].slots.length === 1 ? '' : 's'}. The other {n - LAYOUTS[open.layout].slots.length}{' '}
                photo{n - LAYOUTS[open.layout].slots.length === 1 ? '' : 's'}:
              </div>
              {radio('extra', open.choice.extra, EXTRA_OPTIONS, (v) => setOpen({ ...open, choice: { ...open.choice, extra: v } }))}
            </div>
          )}
          {openFit === 'more' && (
            <div data-choice="empty">
              <div className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                It has {LAYOUTS[open.layout].slots.length} slots for {n} photo{n === 1 ? '' : 's'}. The slots with no photo:
              </div>
              {radio('empty', open.choice.empty, EMPTY_OPTIONS, (v) => setOpen({ ...open, choice: { ...open.choice, empty: v } }))}
            </div>
          )}
          {preview ? (
            <>
              <div className="flex gap-3 overflow-x-auto pb-1" data-preview-pages>
                {[preview.page, ...preview.moved].map((p, i) =>
                  p ? (
                    <div key={i} className="flex flex-col items-center gap-1 flex-shrink-0">
                      <ScaledPage page={p} cover={cover} size={150} />
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {i === 0 ? 'This page' : 'New page'}
                      </span>
                    </div>
                  ) : null,
                )}
              </div>
              <ul className="text-[11px] space-y-0.5 list-disc pl-4" style={{ color: 'var(--text-secondary)' }} data-preview-lines>
                {preview.lines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="flex gap-2">
                <button
                  className="flex-1 px-3 rounded-lg text-xs font-semibold cursor-pointer"
                  style={{ backgroundColor: 'var(--accent)', color: 'white', minHeight: 44 }}
                  data-apply-layout
                  onClick={() => {
                    onApply(preview.final, ids[0] ?? null, pickMessage(open.layout, ids, open.choice))
                    setOpen(null)
                  }}
                >
                  Apply
                </button>
                <button className={smallButton} style={{ borderColor: 'var(--border-card)', minHeight: 44 }} onClick={() => setOpen(null)}>
                  Cancel
                </button>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Undo for 8 seconds after you apply; Revert page edits covers it too. Nothing is written to the journal.
              </p>
            </>
          ) : (
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Working out the pages...
            </p>
          )}
        </div>
      )}
    </div>
  )
}
