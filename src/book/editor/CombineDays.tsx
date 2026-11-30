import { useEffect, useMemo, useState } from 'react'
import type { Book, BookItem } from '../../types'
import type { CoverData } from '../layouts'
import type { ItemView } from '../model'
import type { Pagination } from '../paginate'
import { ScaledPage } from '../ScaledPage'
import { photoThumbUrl } from '../../lib/helpers'
import {
  canUseB,
  checkDays,
  combineBlock,
  combinePatches,
  dayName,
  dayStart,
  groupOf,
  hasPageBreaks,
  keepPagesPatches,
  keepRestPatches,
  lookPatches,
  MAX_COMBINED_DAYS,
  namesText,
  photosPatches,
  restPatches,
  separatePatches,
  splitPatches,
  takeOffPatches,
  togglePhoto,
  undoPatches,
  unitAt,
  withPatches,
  type CombinedGroup,
  type CombinePatch,
} from '../combine'
import { MAX_B_DAYS } from '../combinedLook'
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
 * Apply and Cancel). A combined day: the days on the page, the look (photos
 * on top, or a row per day for three days or fewer), the photos on the page
 * (by day; Automatic), where the days' other photos go, the notices for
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
  const combined = !!group && group.days.length >= 2 && group.members.includes(itemId)
  const at0 = printed.findIndex((v) => v.item.id === itemId)
  // A photo page that joins a day stands for that day.
  const at = at0 >= 0 ? dayStart(printed, at0) : at0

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
    // Up to three days each side of this one; a photo page that joins a day is listed with it, not on its own.
    const days: ItemView[][] = []
    for (let k = 0; k < printed.length; ) {
      const unit = unitAt(printed, k)
      days.push(unit)
      k += unit.length
    }
    const here = Math.max(0, days.findIndex((u) => u.some((x) => x.item.id === itemId)))
    const window = days.slice(Math.max(0, here - (MAX_COMBINED_DAYS - 1)), here + MAX_COMBINED_DAYS)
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
          {window.map((unit) => {
            const v = unit[0]
            const why = combineBlock(v)
            const on = picking.includes(v.item.id)
            const photos = unit.reduce((n, x) => n + x.photos.length, 0)
            const words = unit.reduce((n, x) => n + x.words, 0)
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
                    {why ?? [`${words} words`, photos ? `${photos} photo${photos === 1 ? '' : 's'}` : null, unit.length > 1 ? `with ${unit.length - 1} photo page${unit.length > 2 ? 's' : ''}` : null].filter(Boolean).join(', ')}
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
              {g?.look === 'p'
                ? photoOnlyLine(namesText(pickIds.map(name)), g)
                : g && g.pages > 1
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
    const lastMember = group.members[group.members.length - 1] ?? days[days.length - 1]
    const next = printed[printed.findIndex((v) => v.item.id === lastMember) + 1]
    const canAdd = next && days.length < MAX_COMBINED_DAYS ? checkDays(printed, [...days, next.item.id], tripBook) : null
    return (
      <Section title="Days on this page" name="combine">
        <p className="text-sm mb-2" style={{ color: 'var(--text-primary)' }} data-combine-days>
          {`This page holds ${days.length} days: ${namesText(days.map(name))}.`}
        </p>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {days.map((id) =>
            id === itemId || (group.members.includes(itemId) && !days.includes(itemId) && id === dayOf(group, itemId, printed)) ? (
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
        <PagePhotos group={group} byId={byId} items={items} lead={lead} busy={busy} write={write} name={name} />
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

/** The day (its first item) a photo page that joins it belongs to. */
function dayOf(group: CombinedGroup, itemId: string, printed: ItemView[]): string | null {
  const k = printed.findIndex((v) => v.item.id === itemId)
  if (k < 0) return null
  const start = printed[dayStart(printed, k)]?.item.id ?? null
  return start && group.days.includes(start) ? start : null
}

const chip = 'px-3 rounded-lg border text-xs cursor-pointer disabled:opacity-40 disabled:cursor-default'
const THUMB_PX = 56

/**
 * The combined page's look and photos: Photos on top (the band) or A row per
 * day (three days or fewer); the photos by day, tapped on or off (style A:
 * up to the band's photos, in the days' order; style B: one a day);
 * Automatic; and where the days' other photos go. Each tap saves at once
 * with an Undo, as every change here.
 */
/** What a photo-only page holds (look 'p'): one page, or the photos that continue on the pages after it. */
function photoOnlyLine(names: string, g: CombinedGroup): string {
  const on = `${names} share one page, each under its own date`
  if (g.carried <= 0) return `${on}.`
  const more = g.pages - 1
  return `${on}; ${g.carried} ${g.carried === 1 ? 'photo continues' : 'photos continue'} on ${more === 1 ? 'the next page' : `the next ${more} pages`}, under the same dates.`
}

function PagePhotos({
  group,
  byId,
  items,
  lead,
  busy,
  write,
  name,
}: {
  group: CombinedGroup
  byId: Map<string, ItemView>
  items: BookItem[]
  lead: string
  busy: boolean
  write: (list: CombinePatch[], message: string) => Promise<boolean | undefined>
  name: (id: string) => string
}) {
  // Days with no text: every photo prints, each day under its own heading; nothing to choose here.
  if (group.look === 'p') {
    return (
      <div className="mb-3" data-combine-photo-only>
        <p className="text-xs" style={{ color: 'var(--text-primary)' }}>
          {photoOnlyLine('These days', group)}
        </p>
        <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
          No day here has text, so each day prints under its own date with all its photos, in rows that suit their shapes, none under 1.5 in. To leave a photo out, select it and use Remove from this page.
        </p>
      </div>
    )
  }
  const photo = (item: string, id: string) => byId.get(item)?.photos.find((p) => p.photo.id === id)?.photo ?? null
  const any = group.pools.some((d) => d.photos.length > 0)
  const b = group.look === 'b'
  const onPage = (item: string, id: string) => group.photos.some((p) => p.item === item && p.photo === id)
  const tap = (item: string, id: string) => {
    const next = togglePhoto(group, { item, photo: id })
    if (JSON.stringify(next) === JSON.stringify(group.photos)) return
    void write(photosPatches(items, lead, next), next.length > group.photos.length ? 'Photo put on the page.' : 'Photo taken off the page.')
  }
  return (
    <div className="mb-3" data-combine-look>
      <p className="text-xs font-medium mb-1.5" style={{ color: 'var(--text-primary)' }}>
        Look
      </p>
      <div className="flex flex-wrap gap-2 mb-1">
        <button
          className={chip}
          style={{ ...tall, borderColor: !b ? 'var(--accent)' : 'var(--border-card)', color: !b ? 'var(--accent)' : 'var(--text-primary)', borderWidth: !b ? 2 : 1 }}
          aria-pressed={!b}
          disabled={busy}
          onClick={() => (b ? void write(lookPatches(items, lead, 'a'), 'Photos on top.') : undefined)}
          data-combine-look-a
        >
          Photos on top
        </button>
        <button
          className={chip}
          style={{ ...tall, borderColor: b ? 'var(--accent)' : 'var(--border-card)', color: b ? 'var(--accent)' : 'var(--text-primary)', borderWidth: b ? 2 : 1 }}
          aria-pressed={b}
          disabled={busy || !canUseB(group.days.length)}
          onClick={() => (!b ? void write(lookPatches(items, lead, 'b'), 'A row per day.') : undefined)}
          data-combine-look-b
        >
          A row per day
        </button>
      </div>
      {!canUseB(group.days.length) && (
        <p className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }} data-combine-b-note>
          A row per day holds up to {MAX_B_DAYS} days.
        </p>
      )}
      {any ? (
        <div className="mt-2" data-combine-photos>
          <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
            Photos on this page{b ? '' : ` (${group.photos.length} of ${group.cap})`}
          </p>
          <p className="text-[11px] mb-1.5" style={{ color: 'var(--text-secondary)' }}>
            {b
              ? "Tap a photo to make it the day's photo; tap it again for none."
              : `Tap photos to put them on the page or take them off, up to ${group.cap}. They print in the days' order, each with its date.`}
            {group.auto ? ' Picked automatically for now.' : ''}
          </p>
          {group.pools.map((d) => (
            <div key={d.day} className="mb-2">
              <p className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                {name(d.day)}
                {d.photos.length === 0 ? ': no photos' : ''}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {d.photos.map((p) => {
                  const ph = photo(p.item, p.photo)
                  const on = onPage(p.item, p.photo)
                  const full = !b && !on && group.photos.length >= group.cap
                  return (
                    <button
                      key={p.item + p.photo}
                      className="rounded-md overflow-hidden cursor-pointer disabled:cursor-default disabled:opacity-40"
                      style={{ width: THUMB_PX, height: THUMB_PX, minWidth: 44, minHeight: 44, outline: on ? '3px solid var(--accent)' : '1px solid var(--border-card)', outlineOffset: on ? -3 : -1 }}
                      aria-pressed={on}
                      aria-label={`${on ? 'On the page' : 'Not on the page'}: photo from ${name(d.day)}`}
                      title={full ? `The page holds ${group.cap} photos. Take one off first.` : undefined}
                      disabled={busy || full}
                      onClick={() => tap(p.item, p.photo)}
                      data-combine-photo={p.photo}
                    >
                      {ph && <img src={photoThumbUrl(ph)} alt="" className="w-full h-full object-cover" loading="lazy" decoding="async" />}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {!group.auto && (
              <button className={chip} style={{ ...tall, borderColor: 'var(--border-card)' }} disabled={busy} onClick={() => void write(photosPatches(items, lead, null), 'Photos picked automatically.')} data-combine-auto>
                Automatic
              </button>
            )}
            {!b && group.photos.length > 0 && (
              <button className={chip} style={{ ...tall, borderColor: 'var(--border-card)' }} disabled={busy} onClick={() => void write(photosPatches(items, lead, []), 'No photos on this page.')} data-combine-none>
                No photos on this page
              </button>
            )}
          </div>
          {(group.restCount > 0 || group.rest === 'off') && (
            <div className="mt-2" data-combine-rest>
              <p className="text-xs font-medium mb-1" style={{ color: 'var(--text-primary)' }}>
                The days' other photos ({group.restCount})
              </p>
              <div className="flex flex-col gap-1">
                {(
                  [
                    ['page', 'On a photo page after this page'],
                    ['off', 'Leave them off while combined'],
                  ] as const
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 px-2 rounded-lg border text-xs cursor-pointer" style={{ ...tall, borderColor: group.rest === value ? 'var(--accent)' : 'var(--border-card)' }}>
                    <input
                      type="radio"
                      name={`combine-rest-${lead}`}
                      checked={group.rest === value}
                      disabled={busy}
                      onChange={() => void write(restPatches(items, lead, value), value === 'off' ? 'Other photos left off while combined.' : 'Other photos on a photo page after this page.')}
                      data-combine-rest-choice={value}
                    />
                    {label}
                  </label>
                ))}
              </div>
              {group.rest === 'off' && (
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  They stay with their days and print again when the days are separated.
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
          None of these days has a photo before a page break.
        </p>
      )}
    </div>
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
