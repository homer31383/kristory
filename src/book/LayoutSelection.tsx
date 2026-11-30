import { useMemo, useState } from 'react'
import { format, parse } from 'date-fns'
import { LAYOUTS, type LayoutId } from './catalog'
import { DEFAULT_CHOICE, batchOptions, type BatchItem, type BatchPlan, type ExtraPhotos, type PickChoice } from './layoutChoice'
import type { EmptySlots } from './sizes'
import { PAGE_COLORS, swatchOf, type PageColor } from './pageColor'

/**
 * Review: one layout for the first page of several selected pages at once.
 * Layouts with a slot for every photo on each first page apply at once
 * (layout_override), as does Auto. Layouts every selected page can take but
 * some only with fewer or more slots (src/book/layoutChoice.ts) open a
 * summary first: one choice for all (where the photos past the slots go,
 * what the empty slots do) and one line per page; Apply, then Undo. Fill the
 * page (on or off) applies to every page of the selected items whose photos
 * can grow. "Combine these days" (051) opens the preview panel's Days on
 * this page with the selected days ticked; nothing is written here. Every
 * write is to book_items alone.
 */
export function LayoutSelectionBar({
  selected,
  items,
  plan,
  onApply,
  onApplyPlans,
  onFill,
  onColor,
  onClear,
  onDone,
  combine,
}: {
  selected: BatchItem['view'][]
  /** The selected items with their pages now. */
  items: BatchItem[]
  /** The plan for a layout and a choice (planBatch()); null while the book is not laid out. */
  plan: (layout: LayoutId, choice: PickChoice) => BatchPlan[] | null
  onApply: (layout: LayoutId | null) => void
  onApplyPlans: (plans: BatchPlan[], layout: LayoutId) => void
  onFill: (on: boolean) => void
  /** Page color (056) on every page of the selected items; null: as designed. */
  onColor?: (color: PageColor | null) => void
  onClear: () => void
  onDone: () => void
  /** Combined days (051): whether the selected days can share a page, and opening the panel's preview of them. */
  combine?: { ok: boolean; reason: string | null; onCombine: () => void } | null
}) {
  const { fitsAll, mixed } = useMemo(() => batchOptions(items), [items])
  const [open, setOpen] = useState<{ layout: LayoutId; choice: PickChoice } | null>(null)
  const plans = useMemo(() => (open ? plan(open.layout, open.choice) : null), [open, plan])
  const chip = 'px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border disabled:opacity-40'
  const name = (id: string) => {
    const v = selected.find((x) => x.item.id === id)
    if (!v) return ''
    if (v.custom) return v.item.custom_title?.trim() || 'Custom page'
    return format(parse(v.entry.entry_date, 'yyyy-MM-dd', new Date()), 'MMM d')
  }
  const anyFewer = !!plans?.some((p) => p.fit === 'fewer')
  const anyMore = !!plans?.some((p) => p.fit === 'more')
  const radio = <T extends string>(group: string, current: T, options: { value: T; label: string }[], onPick: (v: T) => void) => (
    <div role="radiogroup" className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <label
          key={o.value}
          className="flex items-center gap-1.5 px-2.5 rounded-lg border cursor-pointer text-xs"
          style={{ borderColor: current === o.value ? 'var(--accent)' : 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }}
        >
          <input type="radio" name={group} checked={current === o.value} onChange={() => onPick(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  )

  return (
    <div
      className="fixed left-0 right-0 bottom-0 z-40 border-t px-3 pt-2 pb-3"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', paddingBottom: 'max(12px, env(safe-area-inset-bottom))' }}
      data-layout-selection
    >
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {selected.length} selected
          </span>
          <span className="text-[11px] flex-1" style={{ color: 'var(--text-muted)' }}>
            {selected.length === 0
              ? 'Tick pages to give their first pages one layout.'
              : 'Layout for the first page of each. Layouts with fewer or more slots than some pages have photos show what happens first.'}
          </span>
          {selected.length > 0 && (
            <button className="text-xs underline cursor-pointer" style={{ color: 'var(--text-secondary)' }} onClick={onClear}>
              Clear
            </button>
          )}
          <button className={chip} style={{ borderColor: 'var(--border-card)' }} onClick={onDone}>
            Done
          </button>
        </div>

        {open && (
          <div className="mb-2 p-2.5 rounded-lg border space-y-2" style={{ borderColor: 'var(--accent)' }} data-batch-preview={open.layout}>
            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              {LAYOUTS[open.layout].label} on the first page of each: what happens
            </div>
            {anyFewer &&
              radio<ExtraPhotos>(
                'batch-extra',
                open.choice.extra,
                [
                  { value: 'next', label: 'Photos past its slots: new page after' },
                  { value: 'off', label: 'Keep them with the entry, off the page' },
                ],
                (v) => setOpen({ ...open, choice: { ...open.choice, extra: v } }),
              )}
            {anyMore &&
              radio<EmptySlots>(
                'batch-empty',
                open.choice.empty,
                [
                  { value: 'share', label: 'Empty slots: share the space (recommended)' },
                  { value: 'blank', label: 'Leave them empty' },
                ],
                (v) => setOpen({ ...open, choice: { ...open.choice, empty: v } }),
              )}
            {plans ? (
              <ul className="text-[11px] space-y-0.5 max-h-40 overflow-y-auto" style={{ color: 'var(--text-secondary)' }} data-batch-lines>
                {plans.map((p) => (
                  <li key={p.itemId}>
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {name(p.itemId)}:
                    </span>{' '}
                    {p.summary}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Working out the pages...
              </p>
            )}
            <div className="flex gap-2">
              <button
                className="flex-1 px-3 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)', color: 'white', minHeight: 44 }}
                disabled={!plans}
                data-apply-batch
                onClick={() => {
                  if (!plans) return
                  onApplyPlans(plans, open.layout)
                  setOpen(null)
                }}
              >
                Apply to {selected.length} page{selected.length === 1 ? '' : 's'}
              </button>
              <button className={chip} style={{ borderColor: 'var(--border-card)', minHeight: 44 }} onClick={() => setOpen(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="flex gap-1.5 overflow-x-auto pb-1 items-center">
          <button className={chip} style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }} disabled={selected.length === 0} onClick={() => onApply(null)}>
            Auto
          </button>
          {fitsAll.map((id) => (
            <button key={id} className={chip} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }} onClick={() => onApply(id)}>
              {LAYOUTS[id].label}
            </button>
          ))}
          {mixed.length > 0 && (
            <span className="text-[11px] whitespace-nowrap pl-1" style={{ color: 'var(--text-muted)' }}>
              Fewer or more slots for some:
            </span>
          )}
          {mixed.map((id) => (
            <button
              key={id}
              className={chip}
              data-batch-layout={id}
              style={{ borderColor: open?.layout === id ? 'var(--accent)' : 'var(--border-card)', borderStyle: 'dashed', color: 'var(--text-primary)' }}
              onClick={() => setOpen(open?.layout === id ? null : { layout: id, choice: DEFAULT_CHOICE })}
            >
              {LAYOUTS[id].label}
            </button>
          ))}
          {selected.length > 0 && fitsAll.length === 0 && mixed.length === 0 && (
            <span className="text-[11px] self-center" style={{ color: 'var(--text-muted)' }}>
              No layout suits all of them; only Auto applies to every one.
            </span>
          )}
        </div>
        {combine && (
          <div className="flex gap-1.5 pt-1 items-center flex-wrap" data-combine-row>
            <span className="text-[11px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              Days:
            </span>
            <button className={chip} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }} disabled={!combine.ok} onClick={combine.onCombine} data-combine-these>
              Combine these days
            </button>
            {!combine.ok && combine.reason && (
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }} data-combine-reason>
                {combine.reason}
              </span>
            )}
          </div>
        )}
        {selected.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto pt-1 items-center">
            <span className="text-[11px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              Photo sizes, every page:
            </span>
            <button className={chip} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }} data-fill-all onClick={() => onFill(true)}>
              Fill the page
            </button>
            <button className={chip} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }} data-unfill-all onClick={() => onFill(false)}>
              Designed height
            </button>
          </div>
        )}
        {selected.length > 0 && onColor && (
          <div className="flex gap-1.5 overflow-x-auto pt-1 items-center" data-color-all-row>
            <span className="text-[11px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              Page color, every page:
            </span>
            <button className={chip} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }} data-color-all="auto" onClick={() => onColor(null)}>
              As designed
            </button>
            {PAGE_COLORS.map((c) => (
              <button
                key={c.value}
                className={`${chip} flex items-center gap-1.5`}
                style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)', minHeight: 44 }}
                data-color-all={c.value}
                onClick={() => onColor(c.value)}
              >
                <span aria-hidden="true" className="inline-block rounded-full" style={{ width: 12, height: 12, background: swatchOf(c.value), border: '1px solid var(--border-card)' }} />
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
