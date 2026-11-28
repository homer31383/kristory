import { LAYOUTS, type LayoutId } from './catalog'
import type { ItemView } from './model'
import { sharedFirstPageOptions } from './pageLayouts'

/**
 * Review: one layout for the first page of several selected pages at once
 * (writes layout_override on each). Only layouts that fit the first page of
 * every selected page are listed, plus Auto to clear.
 */
export function LayoutSelectionBar({
  selected,
  onApply,
  onClear,
  onDone,
}: {
  selected: ItemView[]
  onApply: (layout: LayoutId | null) => void
  onClear: () => void
  onDone: () => void
}) {
  const options = sharedFirstPageOptions(selected)
  const chip = 'px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer border disabled:opacity-40'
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
              : 'Layout for the first page of each. Only layouts that fit every selected page are listed.'}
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
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button className={chip} style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }} disabled={selected.length === 0} onClick={() => onApply(null)}>
            Auto
          </button>
          {options.map((id) => (
            <button key={id} className={chip} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }} onClick={() => onApply(id)}>
              {LAYOUTS[id].label}
            </button>
          ))}
          {selected.length > 0 && options.length === 0 && (
            <span className="text-[11px] self-center" style={{ color: 'var(--text-muted)' }}>
              No layout fits all of them; only Auto applies to every one.
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
