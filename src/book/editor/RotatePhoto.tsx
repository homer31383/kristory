import type { BookPhotoSlot } from '../../types'
import { STRAIGHTEN_MAX, STRAIGHTEN_STEP, quarterOf, straightenOf, straightenSlot, turnSlot } from '../rotate'
import { Section } from './parts'

const BTN = 'min-h-[44px] px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const border = { borderColor: 'var(--border-card)', color: 'var(--text-primary)' }

/**
 * Rotate and Straighten for the selected photo (rotate.ts), under its crop in
 * the preview panel. Rotate 90 turns it clockwise (0, 90, 180, 270); a
 * quarter turn swaps landscape and portrait, so the page's automatic layout,
 * photo templates and Arrange photos to fit are worked out again (a layout
 * picked by hand or locked stays). Straighten tilts it -15 to +15 degrees and
 * the photo is scaled up just enough to cover its frame. Both are keys on the
 * photo's slot in book_items.photo_ids, saved with the draft; the journal
 * photo and its file never change. Lazy (ItemEditorPanel).
 */
export function RotatePhoto({
  slot,
  hasFaces,
  locked,
  onChange,
}: {
  slot: BookPhotoSlot
  hasFaces: boolean
  /** The page's layout was picked by hand (or locked): a quarter turn keeps it. */
  locked: boolean
  onChange: (next: (slot: BookPhotoSlot) => BookPhotoSlot) => void
}) {
  const rotate = quarterOf(slot.rotate)
  const tilt = straightenOf(slot.straighten)
  return (
    <Section title="Rotate" name="rotate">
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" className={BTN} style={border} onClick={() => onChange((s) => turnSlot(s, hasFaces))} data-rotate-90>
          Rotate 90
        </button>
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }} data-rotate-value>
          {rotate ? `Turned ${rotate} degrees` : 'Not turned'}
        </span>
      </div>
      <label className="block mt-3 text-xs font-medium" style={{ color: 'var(--text-secondary)' }} htmlFor="straighten">
        Straighten: {tilt > 0 ? '+' : ''}
        {tilt} degrees
      </label>
      <div className="flex items-center gap-2 mt-1">
        <input
          id="straighten"
          type="range"
          min={-STRAIGHTEN_MAX}
          max={STRAIGHTEN_MAX}
          step={STRAIGHTEN_STEP}
          value={tilt}
          onChange={(e) => {
            const v = Number(e.target.value)
            onChange((s) => straightenSlot(s, v))
          }}
          className="flex-1 min-h-[44px]"
          style={{ accentColor: 'var(--accent)' }}
          data-straighten
        />
        <button type="button" className={BTN} style={border} disabled={!tilt} onClick={() => onChange((s) => straightenSlot(s, 0))} data-straighten-reset>
          Reset
        </button>
      </div>
      <p className="text-[11px] mt-2" style={{ color: 'var(--text-muted)' }}>
        The photo always fills its frame: a tilt scales it up just enough that no corner shows.{' '}
        {locked
          ? 'This page keeps the layout picked for it; a turn changes only how the photo sits in its spot.'
          : 'A quarter turn swaps landscape and portrait, so the page may get another layout.'}
        {hasFaces ? ' The crop centres on the faces again after a turn.' : ''} Only the book changes: the journal photo stays as it is.
      </p>
    </Section>
  )
}
