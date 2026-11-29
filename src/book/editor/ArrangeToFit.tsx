import type { BookPage } from '../paginate'

/**
 * "Arranged to fit" (053) for the selected photo's page, at the top of the
 * Layout section: shown only on a page whose photo template was chosen
 * automatically and whose photos print in another order than the stored one
 * ('arranged'), or that keeps the stored order because "Keep my order" is on
 * ('kept'). The switch sets or clears `keep_order` on the page's photos; the
 * order in Photos never changes.
 */
export function ArrangeToFit({ page, onKeep }: { page: BookPage | undefined; onKeep: (on: boolean) => void }) {
  if (!page?.arrange) return null
  const kept = page.arrange === 'kept'
  return (
    <div className="mb-3 rounded-lg px-3 py-2" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)' }} data-arrange={page.arrange}>
      <div className="flex items-center gap-2 flex-wrap">
        {!kept && (
          <span
            className="text-[11px] font-medium rounded-full px-2 py-0.5"
            style={{ background: 'var(--accent)', color: '#fff' }}
            data-arranged-label
          >
            Arranged to fit
          </span>
        )}
        <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ minHeight: 44 }}>
          <input
            type="checkbox"
            checked={kept}
            onChange={(e) => onKeep(e.target.checked)}
            style={{ accentColor: 'var(--accent)', width: 18, height: 18 }}
            data-keep-order
          />
          Keep my order
        </label>
      </div>
      <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {kept
          ? 'This page prints its photos in the order of Photos. Turn it off to let the book place them where they are cropped least.'
          : 'The photos on this page print in the slots that crop them least. The order in Photos does not change.'}
      </p>
    </div>
  )
}
