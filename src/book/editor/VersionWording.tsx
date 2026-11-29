import { useCallback, useEffect, useRef, useState } from 'react'
import { useAudienceWrites } from '../../hooks/useBookAudiences'
import { wordingOf } from '../cover'
import { bookDateLine } from '../layouts/cover'
import { cleanText } from '../str'
import { WORDING_OVERRIDES, type WordingOverride } from '../versions'
import type { Book, BookAudience } from '../../types'

/** Per-audience wording (054, Stage 4), in the Audiences view and in Book wording while previewing as an audience. */

const TAP = 44
const SAVE_MS = 700
const muted = { color: 'var(--text-secondary)' }
const field = { minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }

/** A switch row, 44 px tall. */
export function Switch({ on, onChange, label, disabled, data }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; data?: string }) {
  return (
    <label className="flex items-center gap-3 cursor-pointer select-none" style={{ minHeight: TAP, opacity: disabled ? 0.5 : 1 }}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className="w-10 h-6 rounded-full relative flex-shrink-0 cursor-pointer transition-colors"
        style={{ backgroundColor: on ? 'var(--accent)' : 'var(--border-card)' }}
        {...(data ? { [data]: on ? 'on' : 'off' } : {})}
      >
        <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all" style={{ left: on ? 18 : 2 }} />
      </button>
      <span className="text-sm">{label}</span>
    </label>
  )
}

// ── An audience's own cover wording and dedication ───────────────────────────

const WORDING_LABEL: Record<WordingOverride, string> = {
  cover_title: 'Cover title',
  subtitle: 'Subtitle',
  byline: 'Byline',
  cover_date_line: 'Date line',
  dedication: 'Dedication',
}

/**
 * An audience's own cover title, subtitle, byline, date line and dedication
 * (054): each off (the master's, null) or its own text (empty prints
 * nothing; an empty cover title prints the book's name, as in the master).
 * Saved 700 ms after the last change and when it closes, last save wins.
 */
export function AudienceWording({ book, audience }: { book: Book; audience: BookAudience }) {
  const writes = useAudienceWrites(book.id)
  const master = wordingOf(book)
  const masterText: Record<WordingOverride, string> = {
    cover_title: cleanText(master.cover_title) || book.title,
    subtitle: cleanText(master.subtitle),
    byline: cleanText(master.byline),
    cover_date_line: master.cover_date_line == null ? bookDateLine(book.date_from, book.date_to) : cleanText(master.cover_date_line),
    dedication: cleanText(master.dedication),
  }
  const [value, setValue] = useState<Record<WordingOverride, string | null>>(() => {
    const out = {} as Record<WordingOverride, string | null>
    for (const k of WORDING_OVERRIDES) out[k] = audience[k] ?? null
    return out
  })
  const [status, setStatus] = useState('')
  const pending = useRef<Partial<Record<WordingOverride, string | null>> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { updateAudiences } = writes
  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    pending.current = null
    if (!patch) return
    const clean: Partial<Record<WordingOverride, string | null>> = {}
    for (const [k, v] of Object.entries(patch) as [WordingOverride, string | null][]) clean[k] = v === null ? null : v.trim()
    setStatus('Saving...')
    updateAudiences([{ id: audience.id, ...clean }]).then(
      () => setStatus('Saved.'),
      (e: { message?: string }) => setStatus(`Could not save: ${e?.message ?? 'unknown error'}`),
    )
  }, [updateAudiences, audience.id])
  useEffect(() => () => save(), [save])
  const change = (k: WordingOverride, v: string | null) => {
    setValue((old) => ({ ...old, [k]: v }))
    pending.current = { ...pending.current, [k]: v }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, SAVE_MS)
  }

  return (
    <div className="space-y-2" data-audience-wording={audience.id}>
      <p className="text-[11px]" style={muted}>
        Off: {audience.name}'s version prints the master's. On: its own text; empty prints nothing there.
      </p>
      {WORDING_OVERRIDES.map((k) => {
        const own = value[k] !== null
        return (
          <div key={k} data-audience-wording-field={k}>
            <Switch on={own} onChange={(on) => change(k, on ? masterText[k] : null)} label={WORDING_LABEL[k]} data="data-own-wording" />
            {own ? (
              k === 'dedication' ? (
                <textarea
                  spellCheck
                  lang="en-US"
                  value={value[k] ?? ''}
                  onChange={(e) => change(k, e.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="Empty: no dedication page"
                  className="w-full px-3 py-2 rounded-lg border text-sm"
                  style={field}
                />
              ) : (
                <input
                  spellCheck
                  lang="en-US"
                  value={value[k] ?? ''}
                  onChange={(e) => change(k, e.target.value)}
                  maxLength={k === 'subtitle' ? 300 : 200}
                  placeholder={k === 'cover_title' ? book.title : 'Empty prints nothing'}
                  className="w-full px-3 rounded-lg border text-sm"
                  style={field}
                />
              )
            ) : (
              <p className="text-xs pl-1" style={muted}>
                Master: {masterText[k] || 'none'}
              </p>
            )}
          </div>
        )
      })}
      <p className="text-[11px]" style={{ color: status.startsWith('Could') ? '#B3261E' : 'var(--text-muted)' }} data-audience-wording-status>
        {status}
      </p>
    </div>
  )
}
