import type { BookPhotoSlot } from '../../types'
import type { BookPhoto } from '../model'
import { cutCaptions, type BookPage } from '../paginate'
import { CAPTION_MAX_CHARS, clockOf, photoCaption, photoTime, timeOn, withHandTime, withPhotoCaption, withShowTime } from '../captions'
import { FlagChip } from '../components'
import { Section, smallButton } from './parts'

/**
 * The selected photo's caption and time of day (Batch C item 13), right
 * under its crop in the preview panel. Both live on the photo's slot in
 * book_items.photo_ids and save with the draft; the journal is never
 * written. Show time follows the book's "Show time on all photos" unless
 * this photo overrides it. The time is the camera's capture time ("Camera
 * time") or one set by hand in the book ("Set by hand", the slot's `time`);
 * Clear goes back to the camera's. Show time is greyed out only when the
 * photo has neither.
 */
export function PhotoCaption({
  slot,
  photo,
  bookTimes,
  page,
  measured,
  onChange,
}: {
  slot: BookPhotoSlot
  photo: BookPhoto | null
  /** book_books.show_photo_times */
  bookTimes: boolean
  /** The page the photo prints on, when it is placed. */
  page: BookPage | undefined
  /** Whether the book fonts have loaded (captions measured, not estimated). */
  measured: boolean
  onChange: (next: (slot: BookPhotoSlot) => BookPhotoSlot) => void
}) {
  const pt = photoTime(slot, photo)
  const time = pt?.text ?? null
  const camera = clockOf(photo?.taken_at)
  const on = timeOn(slot, bookTimes)
  const overridden = typeof slot.show_time === 'boolean'
  const printed = photo ? photoCaption(slot, photo, bookTimes) : null
  const index = page ? page.photos.findIndex((p) => p.photo.id === slot.photo_id) : -1
  const cut = !!page && index >= 0 && cutCaptions(page, measured).includes(index)

  return (
    <Section title="This photo: caption and time" name="photo-caption">
      <div data-photo-caption>
        <label
          className={`flex items-center gap-2 text-sm ${time ? 'cursor-pointer' : 'cursor-default'}`}
          style={{ color: time ? 'var(--text-primary)' : 'var(--text-muted)', opacity: time ? 1 : 0.6 }}
        >
          <input
            type="checkbox"
            checked={!!time && on}
            disabled={!time}
            onChange={(e) => onChange((s) => withShowTime(s, e.target.checked, bookTimes))}
            className="w-4 h-4"
            style={{ accentColor: 'var(--accent)' }}
            data-show-time
          />
          Show time{time ? ` (${time})` : ''}
        </label>
        {!time ? (
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }} data-no-time>
            This photo has no capture time (journal photos added before times were kept, or a file without camera data). Set one by hand below.
          </p>
        ) : (
          <p className="text-[11px] mt-1 flex flex-wrap items-center gap-x-2" style={{ color: 'var(--text-muted)' }}>
            {overridden ? `Set for this photo; the book's setting is ${bookTimes ? 'on' : 'off'}.` : `Follows the book's setting (${bookTimes ? 'on' : 'off'}).`}
            {overridden && (
              <button type="button" onClick={() => onChange((s) => withShowTime(s, bookTimes, bookTimes))} className="underline cursor-pointer" style={{ color: 'var(--accent)' }}>
                Use the book's setting
              </button>
            )}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 mt-2.5 text-sm" data-set-time>
          <label htmlFor={`time-${slot.photo_id}`}>Set time</label>
          <input
            id={`time-${slot.photo_id}`}
            type="time"
            value={pt?.clock ?? ''}
            onChange={(e) => {
              const v = e.target.value
              // A first time on a photo that had none also switches it on for this photo.
              onChange((s) => {
                const next = withHandTime(s, v, camera)
                return !pt && next.time && !timeOn(next, bookTimes) ? withShowTime(next, true, bookTimes) : next
              })
            }}
            className="px-2 py-1 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
            data-time-input
          />
          {pt && (
            <span className="text-[11px] px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--border-card)', color: 'var(--text-secondary)' }} data-time-source={pt.source}>
              {pt.source === 'hand' ? 'Set by hand' : 'Camera time'}
            </span>
          )}
          {pt?.source === 'hand' && (
            <button
              type="button"
              onClick={() => onChange((s) => withHandTime(s, '', camera))}
              className={smallButton}
              style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
              title={camera ? 'Back to the camera time' : 'Remove the time'}
              data-time-clear
            >
              Clear
            </button>
          )}
        </div>
        {pt?.source === 'hand' && (
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
            {camera ? `Clear goes back to the camera time (${photoTime(undefined, photo)?.text}).` : 'Saved in the book only; the journal photo is not changed.'}
          </p>
        )}

        <input
          type="text"
          value={slot.caption ?? ''}
          onChange={(e) => onChange((s) => withPhotoCaption(s, e.target.value))}
          maxLength={CAPTION_MAX_CHARS}
          placeholder="A caption for this photo (optional)"
          spellCheck
          lang="en-US"
          className="w-full mt-3 px-3 py-2 rounded-lg border text-sm"
          style={{ backgroundColor: 'var(--input-bg)', borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}
          aria-label="Photo caption"
          data-caption-input
        />
        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          <span data-caption-prints>{printed ? `Prints: "${printed}"` : 'Nothing prints with this photo.'}</span>
          {cut && <FlagChip flag={{ kind: 'caption-cut', severity: 'soft', label: 'Caption shortened' }} />}
          {slot.caption && (
            <button type="button" onClick={() => onChange((s) => withPhotoCaption(s, ''))} className={smallButton} style={{ borderColor: 'var(--border-card)', color: 'var(--text-primary)' }}>
              Clear caption
            </button>
          )}
        </div>
        {cut && (
          <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
            It is too long for this spot and ends in "..." on the page. A shorter caption, or a layout with a wider photo, prints it whole.
          </p>
        )}
      </div>
    </Section>
  )
}
