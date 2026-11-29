import { useEffect, useMemo, useState } from 'react'
import type { Book, BookItem } from '../../types'
import type { CoverData } from '../layouts'
import type { ItemView } from '../model'
import type { Pagination } from '../paginate'
import { ScaledPage } from '../ScaledPage'
import {
  checkDays,
  combineBlock,
  combinePatches,
  dayName,
  groupOf,
  hasPageBreaks,
  keepPagesPatches,
  keepRestPatches,
  MAX_COMBINED_DAYS,
  namesText,
  separatePatches,
  splitPatches,
  takeOffPatches,
  undoPatches,
  withPatches,
  type CombinePatch,
} from '../combine'
import { Section } from './parts'
import type { PanelUndo } from './panelUndo'
import type { ItemDraft } from './useItemDraft'

const THUMB = 132
const button = 'px-3 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const tall = { minHeight: 44 }

/**
 * "Days on this page" in the edit panel (051, src/book/combine.ts). A day on
 * its own: Combine with next day and Combine selected days, both through a
 * preview of the combined page in the book (the fit, any page it runs onto,
 * Apply and Cancel). A combined day: the days on the page, the notices for
 * text that runs on (Keep 2 pages, Split, Separate days) and for days that
 * no longer follow (Keep the rest combined, Separate days), Add the next
 * day, Take the first or last day off the page, Split after a day, and
 * Separate days. Every change saves at once with an 8 second Undo outside
 * the panel, and Revert page edits covers it (writeOther gives each row a
 * baseline). Only book_items.combine is written.
 */
export function CombineDays({
  itemId,
  book,
  views,
  pagination,
  draft,
  cover,
  paginateWith,
  onUndoable,
  onOpenItem,
  pick,
  onPickDone,
}: {
  itemId: string
  book: Book
  /** Every item of the book in book order (the open item with its draft). */
  views: ItemView[]
  pagination: Pagination | null
  draft: ItemDraft
  cover: CoverData
  /** The whole book with these items changed (the preview before Apply). */
  paginateWith: (items: BookItem | BookItem[]) => Pagination | null
  onUndoable: (undo: PanelUndo) => void
  onOpenItem: (itemId: string) => void
  /** Days to preview combining when the panel opens (Review's "Combine these days"). */
  pick?: string[] | null
  onPickDone?: () => void
}) {
  const [picking, setPicking] = useState<string[] | null>(pick && pick.length ? pick : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (pick && pick.length) {
      setPicking(pick)
      onPickDone?.()
    }
    // Only a new pick from the URL opens the preview again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick?.join(',')])

  const printed = useMemo(() => views.filter((v) => v.item.included), [views])
  const byId = useMemo(() => new Map(views.map((v) => [v.item.id, v])), [views])
  const items = useMemo(() => views.map((v) => v.item), [views])
  const tripBook = !!book.trip_id
  const name = (id: string) => {
    const v = byId.get(id)
    return v ? dayName(v) : 'a deleted page'
  }
  const self = byId.get(itemId)
  const group = groupOf(pagination?.combined, itemId)
  const combined = !!group && group.days.length >= 2 && group.days.includes(itemId)
  const at = printed.findIndex((v) => v.item.id === itemId)

  // The preview: the book with the picked days combined, laid out whole.
  const check = picking ? checkDays(printed, picking, tripBook) : null
  const pickIds = check?.ok ? check.ordered.map((v) => v.item.id) : null
  const pickPatches = useMemo(() => (pickIds ? combinePatches(items, pickIds) : null), [items, pickIds?.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const preview = useMemo(() => {
    if (!pickPatches) return null
    const changed = withPatches(items, pickPatches).filter((i) => pickPatches.some((p) => p.id === i.id))
    return paginateWith(changed)
  }, [pickPatches, items, paginateWith])

  if (!self) return null
  if (!self.item.included && !group) return null

  const write = async (list: CombinePatch[], message: string) => {
    if (list.length === 0) return
    setBusy(true)
    setError(null)
    const done: CombinePatch[] = []
    try {
      for (const p of list) {
        await draft.writeOther([p.id], { combine: p.after })
        done.push(p)
      }
    } catch (e) {
      setError(`Not saved: ${(e as { message?: string })?.message ?? 'try again'}`)
    } finally {
      setBusy(false)
    }
    if (done.length) {
      onUndoable({
        message: done.length === list.length ? message : 'Partly saved.',
        run: async ({ draft: d }) => {
          for (const u of undoPatches(done)) await d.writeOther([u.id], { combine: u.after })
        },
      })
    }
    return done.length === list.length
  }

  // ── The preview of days to combine ──
  if (picking) {
    const from = Math.max(0, (at < 0 ? 0 : at) - (MAX_COMBINED_DAYS - 1))
    const window = printed.slice(from, Math.min(printed.length, (at < 0 ? 0 : at) + MAX_COMBINED_DAYS))
    const toggle = (id: string) => setPicking((p) => (p ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : p))
    const g = preview && pickIds ? preview.combined.get(pickIds[0]) : null
    const shown = preview && pickIds ? preview.pages.filter((p) => p.layout === 'combined-days' && p.itemIds.some((id) => pickIds.includes(id))) : []
    const smaller = shown.length === 1 && (shown[0].textScale ?? 1) < 1
    const leaving = pickIds
      ? pickIds.filter((id) => items.some((i) => i.id !== pickIds[0] && ((i.combine?.with ?? []).includes(id) || (i.id === id && (i.combine?.with ?? []).length > 0))))
      : []
    const last = pickIds ? byId.get(pickIds[pickIds.length - 1]) : undefined
    const apply = async () => {
      if (!pickPatches || !pickIds) return
      if (await write(pickPatches, 'Days combined.')) setPicking(null)
    }
    return (
      <Section title="Days on this page" name="combine">
        <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
          Tick 2 to {MAX_COMBINED_DAYS} days that follow each other. They print on one page, each with its own heading and text.
        </p>
        <div className="flex flex-col gap-1 mb-3" data-combine-pick>
          {window.map((v) => {
            const why = combineBlock(v)
            const on = picking.includes(v.item.id)
            return (
              <label
                key={v.item.id}
                className="flex items-center gap-2 px-2 rounded-lg border text-sm"
                style={{ ...tall, borderColor: on ? 'var(--accent)' : 'var(--border-card)', opacity: why && !on ? 0.55 : 1, cursor: why && !on ? 'default' : 'pointer' }}
                data-combine-day={v.item.id}
              >
                <input type="checkbox" checked={on} disabled={!!why && !on} onChange={() => toggle(v.item.id)} className="w-4 h-4" />
                <span className="flex-1 min-w-0">
                  <span className="font-medium">{dayName(v)}</span>
                  <span className="text-[11px] ml-2" style={{ color: 'var(--text-muted)' }}>
                    {why ?? `${v.words} words`}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
        {check && !check.ok && (
          <p className="text-xs mb-2" style={{ color: '#B23A35' }} data-combine-reason>
            {check.reason}
          </p>
        )}
        {check?.ok && pickIds && (
          <div className="mb-2" data-combine-preview>
            <p className="text-xs mb-2" style={{ color: 'var(--text-primary)' }} data-combine-fit>
              {g && g.pages > 1
                ? `${namesText(pickIds.map(name))} run onto ${g.pages} pages.${g.fitsFirst ? ` ${namesText(pickIds.slice(0, g.fitsFirst).map(name))} fit on one page.` : ''}`
                : smaller
                  ? `${namesText(pickIds.map(name))} fit on one page, with the text set slightly smaller.`
                  : `${namesText(pickIds.map(name))} fit on one page.`}
            </p>
            {last && hasPageBreaks(last.item) && (
              <p className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                {dayName(last)}'s text after its first page break follows on its own pages.
              </p>
            )}
            {leaving.map((id) => (
              <p key={id} className="text-[11px] mb-1" style={{ color: 'var(--text-secondary)' }}>
                {name(id)} leaves the combined page it is on now.
              </p>
            ))}
            <div className="flex flex-wrap gap-2 mt-2">
              {shown.map((p) => (
                <div key={p.number} className="flex flex-col items-center gap-1">
                  <ScaledPage page={p} cover={cover} size={THUMB} />
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Page {p.number}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        {error && (
          <p className="text-xs mb-2" style={{ color: '#B23A35' }}>
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <button
            className={button}
            style={{ ...tall, flex: 1, backgroundColor: 'var(--accent)', borderColor: 'var(--accent)', color: 'white' }}
            disabled={!check?.ok || busy}
            onClick={() => void apply()}
            data-combine-apply
          >
            {busy ? 'Saving...' : 'Apply'}
          </button>
          <button className={button} style={{ ...tall, flex: 1, borderColor: 'var(--border-card)' }} onClick={() => setPicking(null)} data-combine-cancel>
            Cancel
          </button>
        </div>
      </Section>
    )
  }

  // ── A combined day ──
  if (group && combined) {
    const days = group.days
    const lead = group.lead
    const leadItem = byId.get(lead)?.item
    const kept = leadItem?.combine?.overflow === 'continue'
    const next = printed[printed.findIndex((v) => v.item.id === days[days.length - 1]) + 1]
    const canAdd = next && days.length < MAX_COMBINED_DAYS ? checkDays(printed, [...days, next.item.id], tripBook) : null
    return (
      <Section title="Days on this page" name="combine">
        <p className="text-sm mb-2" style={{ color: 'var(--text-primary)' }} data-combine-days>
          {`This page holds ${days.length} days: ${namesText(days.map(name))}.`}
        </p>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {days.map((id) =>
            id === itemId ? (
              <span key={id} className="px-2.5 rounded-lg border text-xs font-medium inline-flex items-center" style={{ ...tall, borderColor: 'var(--accent)', color: 'var(--accent)' }}>
                {name(id)}
              </span>
            ) : (
              <button key={id} className="px-2.5 rounded-lg border text-xs cursor-pointer" style={{ ...tall, borderColor: 'var(--border-card)' }} onClick={() => onOpenItem(id)} title={`Edit ${name(id)}`}>
                {name(id)}
              </button>
            ),
          )}
        </div>
        {group.overflow && (
          <div className="rounded-lg border p-2.5 mb-3" style={{ borderColor: kept ? 'var(--border-card)' : '#D4A24C' }} data-combine-overflow>
            <p className="text-xs mb-2" style={{ color: 'var(--text-primary)' }}>
              {kept
                ? `The text runs onto ${group.pages} pages, as you chose.`
                : `The text does not fit on one page: it runs onto ${group.pages} pages.`}
            </p>
            <div className="flex flex-wrap gap-2">
              {!kept && (
                <button className={button} style={{ ...tall, borderColor: 'var(--border-card)' }} disabled={busy} onClick={() => void write(keepPagesPatches(items, lead), `Keeping ${group.pages} pages.`)} data-combine-keep>
                  Keep {group.pages} pages
                </button>
              )}
              {group.fitsFirst && (
                <button
                  className={button}
                  style={{ ...tall, borderColor: 'var(--border-card)' }}
                  disabled={busy}
                  onClick={() => void write(splitPatches(items, days, group.fitsFirst!), 'Days split onto two pages.')}
                  data-combine-split-fit
                >
                  {`Split: ${namesText(days.slice(0, group.fitsFirst).map(name))} on one page, ${namesText(days.slice(group.fitsFirst).map(name))} ${days.length - group.fitsFirst === 1 ? 'on its own' : 'on the next'}`}
                </button>
              )}
              <button className={button} style={{ ...tall, borderColor: 'var(--border-card)', color: '#B23A35' }} disabled={busy} onClick={() => void write(separatePatches(items, lead), 'Days separated.')}>
                Separate days
              </button>
            </div>
          </div>
        )}
        {group.apart.length > 0 && (
          <ApartNotice
            names={group.apart.map(name)}
            busy={busy}
            onKeep={() => void write(keepRestPatches(items, days), 'Kept the rest combined.')}
            onSeparate={() => void write(separatePatches(items, lead), 'Days separated.')}
          />
        )}
        {error && (
          <p className="text-xs mb-2" style={{ color: '#B23A35' }}>
            {error}
          </p>
        )}
        <div className="flex flex-col gap-2">
          {next && days.length < MAX_COMBINED_DAYS && (
            <button
              className={button}
              style={{ ...tall, borderColor: 'var(--border-card)', textAlign: 'left' }}
              disabled={busy || !canAdd?.ok}
              title={canAdd?.reason ?? undefined}
              onClick={() => setPicking([...days, next.item.id])}
              data-combine-add-next
            >
              Add the next day: {dayName(next)}
              {canAdd && !canAdd.ok && <span className="block text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>{canAdd.reason}</span>}
            </button>
          )}
          {days.length > 2 && (
            <div className="flex flex-wrap gap-2">
              <button className={button} style={{ ...tall, borderColor: 'var(--border-card)' }} disabled={busy} onClick={() => void write(takeOffPatches(items, days, days[0]), `${name(days[0])} is on its own page again.`)} data-combine-take-first>
                Take {name(days[0])} off the page
              </button>
              <button
                className={button}
                style={{ ...tall, borderColor: 'var(--border-card)' }}
                disabled={busy}
                onClick={() => void write(takeOffPatches(items, days, days[days.length - 1]), `${name(days[days.length - 1])} is on its own page again.`)}
                data-combine-take-last
              >
                Take {name(days[days.length - 1])} off the page
              </button>
            </div>
          )}
          {days.length > 2 && (
            <div className="flex flex-wrap gap-2">
              {days.slice(0, -1).map((id, k) =>
                k === 0 ? null : (
                  <button key={id} className={button} style={{ ...tall, borderColor: 'var(--border-card)' }} disabled={busy} onClick={() => void write(splitPatches(items, days, k + 1), 'Days split onto two pages.')} data-combine-split={k + 1}>
                    Split after {name(id)}
                  </button>
                ),
              )}
            </div>
          )}
          <button className={button} style={{ ...tall, borderColor: 'var(--border-card)', color: '#B23A35' }} disabled={busy} onClick={() => void write(separatePatches(items, lead), 'Days separated.')} data-combine-separate>
            Separate days
          </button>
        </div>
      </Section>
    )
  }

  // ── A group that does not print together now ──
  if (group && group.lead === itemId) {
    return (
      <Section title="Days on this page" name="combine">
        <ApartNotice
          names={group.apart.map(name)}
          busy={busy}
          alone
          excluded={!self.item.included}
          onSeparate={() => void write(separatePatches(items, itemId), 'Days separated.')}
        />
        {error && (
          <p className="text-xs" style={{ color: '#B23A35' }}>
            {error}
          </p>
        )}
      </Section>
    )
  }

  // ── A day on its own ──
  const next = at >= 0 ? printed[at + 1] : undefined
  const withNext = next ? checkDays(printed, [itemId, next.item.id], tripBook) : null
  const own = combineBlock(self)
  return (
    <Section title="Days on this page" name="combine">
      <p className="text-xs mb-2" style={{ color: 'var(--text-secondary)' }}>
        {own ?? 'This day prints on its own pages. Short days that follow each other can share a page, each with its own heading and text.'}
      </p>
      {!own && (
        <div className="flex flex-col gap-2">
          {next && (
            <button
              className={button}
              style={{ ...tall, borderColor: 'var(--border-card)', textAlign: 'left' }}
              disabled={!withNext?.ok}
              onClick={() => setPicking([itemId, next.item.id])}
              data-combine-next
            >
              Combine with next day: {dayName(next)}
              {withNext && !withNext.ok && <span className="block text-[11px] font-normal" style={{ color: 'var(--text-muted)' }}>{withNext.reason}</span>}
            </button>
          )}
          <button className={button} style={{ ...tall, borderColor: 'var(--border-card)', textAlign: 'left' }} onClick={() => setPicking([itemId])} data-combine-selected>
            Combine selected days...
          </button>
        </div>
      )}
    </Section>
  )
}

function ApartNotice({
  names,
  busy,
  alone = false,
  excluded = false,
  onKeep,
  onSeparate,
}: {
  names: string[]
  busy: boolean
  /** No day follows this one now: the group prints nothing together. */
  alone?: boolean
  /** The group's first day is switched off (In the book). */
  excluded?: boolean
  onKeep?: () => void
  onSeparate: () => void
}) {
  const what = names.length === 1 ? `${names[0]} no longer follows this day` : `${namesText(names)} no longer follow this day`
  return (
    <div className="rounded-lg border p-2.5 mb-3" style={{ borderColor: '#D4A24C' }} data-combine-apart>
      <p className="text-xs mb-2" style={{ color: 'var(--text-primary)' }}>
        {excluded
          ? 'This day is switched off, so the days combined with it print on their own pages.'
          : `${what}: moved, switched off, deleted, or it cannot be combined now.${alone ? ' The days print on their own pages.' : ''}`}
      </p>
      <div className="flex flex-wrap gap-2">
        {onKeep && (
          <button className={button} style={{ ...tall, borderColor: 'var(--border-card)' }} disabled={busy} onClick={onKeep} data-combine-keep-rest>
            Keep the rest combined
          </button>
        )}
        <button className={button} style={{ ...tall, borderColor: 'var(--border-card)', color: '#B23A35' }} disabled={busy} onClick={onSeparate} data-combine-separate>
          Separate days
        </button>
      </div>
    </div>
  )
}
