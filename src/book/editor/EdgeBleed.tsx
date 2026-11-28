import type { BookPhotoSlot } from '../../types'
import { LAYOUTS } from '../catalog'
import { canMarkBleed, withBleed, type EdgeSafety } from '../edge'
import type { BookPage } from '../paginate'
import { Section } from './parts'

/**
 * Edge safety (src/book/edge.ts) for the selected photo, under its crop in
 * the preview panel: "Bleed on purpose" for a photo that its layout runs off
 * the edge (Split photo, Navy photo top, Banded text). Shown only when the
 * book uses Safe margins or Strict and the photo is in such a slot. The mark
 * lives on the photo's slot in book_items.photo_ids and saves with the
 * draft; Strict ignores it.
 */
export function EdgeBleed({
  edge,
  page,
  photoId,
  slot,
  onChange,
}: {
  edge: EdgeSafety
  /** The page the photo prints on, when it is placed. */
  page: BookPage | undefined
  photoId: string
  slot: BookPhotoSlot
  onChange: (next: (slot: BookPhotoSlot) => BookPhotoSlot) => void
}) {
  if (edge === 'off' || !page) return null
  const index = page.photoIds.indexOf(photoId)
  if (index < 0 || !canMarkBleed(page.layout, index)) return null
  const label = LAYOUTS[page.layout].label
  return (
    <Section title="Edge" name="edge">
      {edge === 'strict' ? (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }} data-edge-note>
          This book uses Strict, so this photo keeps 0.25 in from the trim. To run it off the edge as {label} is designed, choose Safe margins in book settings and mark it here.
        </p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: 'var(--text-primary)' }}>
            <input
              type="checkbox"
              checked={!!slot.bleed}
              onChange={(e) => {
                const on = e.target.checked
                onChange((s) => withBleed(s, on))
              }}
              className="w-4 h-4"
              style={{ accentColor: 'var(--accent)' }}
              data-bleed-toggle
            />
            Bleed on purpose
          </label>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            {slot.bleed
              ? `Runs off the edge as ${label} is designed. The printer may trim up to 1/8 in, so keep faces and anything important away from the photo's outer edges.`
              : `Safe margins keeps this photo 0.25 in from the trim (0.5 in from the binding). Mark it to run it off the edge as ${label} is designed.`}
          </p>
        </>
      )}
    </Section>
  )
}
