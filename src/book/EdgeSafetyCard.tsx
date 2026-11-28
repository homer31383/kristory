import { useMemo, type ReactNode } from 'react'
import { BookPageView, type CoverData } from './layouts'
import { PAGE_PX } from './layouts/parts'
import { PhotoSourceContext } from './layouts/measure'
import { PreviewBoundary } from '../components/ErrorBoundary'
import { EDGE_OPTIONS, type EdgeSafety } from './edge'
import { SafeLine } from './SafeLine'
import { samplePage } from './WordingForm'
import { useElementWidth } from './useElementWidth'
import type { BookPhoto } from './model'
import type { BookPage, PagePhoto } from './paginate'

/**
 * Book settings: Edge safety (048, src/book/edge.ts). Off, Safe margins or
 * Strict, with two sample pages in the chosen mode and the safe line drawn
 * on them. Saved with the settings form.
 */
export function EdgeSafetyCard({
  value,
  onChange,
  cover,
  photo,
}: {
  value: EdgeSafety
  onChange: (v: EdgeSafety) => void
  cover: CoverData
  /** A photo of the book for the samples; none: empty photo boxes. */
  photo: BookPhoto | null
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>()
  const samples = useMemo(() => {
    const base = samplePage(cover.marks)
    if (!base) return []
    const photos: PagePhoto[] = photo ? [{ photo, focalX: 0.5, focalY: 0.5, zoom: 1 }] : []
    const ids = photos.map((p) => p.photo.id)
    const split: BookPage = { ...base, layout: 'split-day', side: 'right', number: 7, photos, photoIds: ids, facts: [], dropCap: false, edge: value }
    const top: BookPage = { ...base, layout: 'navy-top', side: 'left', number: 8, photos, photoIds: ids, facts: [], dropCap: false, edge: value }
    const full: BookPage = { ...base, layout: 'full-bleed', side: 'right', number: 9, photos, photoIds: ids, blocks: [], facts: [], dropCap: false, edge: value }
    return [
      { key: 'split', label: 'Split photo', page: split },
      { key: 'top', label: 'Navy photo top', page: top },
      { key: 'full', label: 'Full photo', page: full },
    ]
  }, [cover.marks, photo, value])
  const gap = 10
  const size = Math.max(90, Math.min(200, Math.floor((width - gap * (samples.length - 1)) / Math.max(1, samples.length))))

  return (
    <div className="space-y-3" data-edge-card>
      <div className="space-y-2" role="radiogroup" aria-label="Edge safety">
        {EDGE_OPTIONS.map((o) => (
          <label key={o.value} className="flex items-start gap-2 cursor-pointer" style={{ color: 'var(--text-primary)' }}>
            <input
              type="radio"
              name="edge-safety"
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="mt-0.5 w-4 h-4 flex-shrink-0"
              style={{ accentColor: 'var(--accent)' }}
              data-edge-option={o.value}
            />
            <span className="min-w-0">
              <span className="text-sm font-medium">{o.label}</span>
              <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{o.note}</span>
            </span>
          </label>
        ))}
      </div>
      <div ref={ref}>
        <div className="flex flex-wrap" style={{ gap }}>
          {width > 0 &&
            samples.map((s) => (
              <div key={s.key}>
                <PreviewBoundary size={size}>
                  <Scaled size={size}>
                    <BookPageView page={s.page} cover={cover} />
                    <SafeLine side={s.page.side} />
                  </Scaled>
                </PreviewBoundary>
                <div className="text-[11px] mt-1 text-center" style={{ color: 'var(--text-muted)' }}>{s.label}</div>
              </div>
            ))}
        </div>
      </div>
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        The pink dashed line is 0.25 in from the trim; the blue dotted line is 0.5 in from the binding, where photos stop. Turn on Safe line in Preview to check every page.
      </p>
    </div>
  )
}

function Scaled({ size, children }: { size: number; children: ReactNode }) {
  const scale = size / PAGE_PX
  return (
    <div style={{ width: size, height: size, overflow: 'hidden', flexShrink: 0, boxShadow: '0 1px 6px rgba(0,0,0,0.22)' }}>
      <div style={{ position: 'relative', width: PAGE_PX, height: PAGE_PX, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        <PhotoSourceContext.Provider value="screen">{children}</PhotoSourceContext.Provider>
      </div>
    </div>
  )
}
