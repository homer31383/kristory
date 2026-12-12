import { savesLine } from '../frontMatter'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { bookChecks, checkLine, LEVEL_LOOK, money, nextProblem, versionCount, type CheckInput, type CheckItem, type VersionCount } from '../checks'
import { buildVersion, MASTER, type AudienceData, type MasterParts, type Version, type VersionId } from '../versions'
import type { Book } from '../../types'
import { buildCoverData } from '../cover'

/**
 * Book check in the Preview panel (Stage 5): pages, photos and the print
 * estimate for the master and every version (worked out one version at a
 * time in the background), then the review list of the version shown, with
 * Go to page and Next problem, and Print this version. Reads only.
 */

const TAP = 44
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const muted = { color: 'var(--text-secondary)' }
const card = { background: 'var(--bg-card)', border: '1px solid var(--border-card)' }
const button = 'px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const buttonStyle = { minHeight: TAP, borderColor: 'var(--border-card)', color: 'var(--text-primary)', background: 'var(--bg-card)' }
const primary = { minHeight: TAP, borderColor: 'var(--accent)', color: '#fff', background: 'var(--accent)' }

/** One line of the review list: the level, what it is, why, and Go to page. */
export function CheckRow({ c, current, onGo }: { c: CheckItem; current?: boolean; onGo?: (page: number) => void }) {
  const look = LEVEL_LOOK[c.level]
  return (
    <li
      className="rounded-lg p-2 mb-1.5 flex items-start gap-2"
      style={{ ...card, outline: current ? '2px solid var(--accent)' : undefined }}
      data-check-item={c.kind}
      data-check-level={c.level}
      data-check-page={c.page ?? ''}
      data-check-current={current ? 'true' : undefined}
    >
      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0 mt-0.5" style={{ background: look.bg, color: look.fg }}>
        {look.label}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium break-words">{c.label}</div>
        {c.detail && <div className="text-[11px] break-words" style={muted}>{c.detail}</div>}
        {c.link && (
          <Link
            to={c.link.href}
            className="inline-flex items-center text-xs font-medium underline"
            style={{ minHeight: 44, color: 'var(--accent)' }}
            data-check-link={c.kind}
          >
            {c.link.label}
          </Link>
        )}
      </div>
      {c.page !== null && onGo && (
        <button onClick={() => onGo(c.page!)} className={`${button} flex-shrink-0 text-xs`} style={buttonStyle} data-check-go={c.page}>
          Page {c.page}
        </button>
      )}
    </li>
  )
}

/** The check's input for one version (null: the master). */
function checkInput(master: MasterParts, as: VersionId, v: Version | null, audData: AudienceData, measured: boolean): CheckInput {
  return {
    as,
    measured,
    audiences: audData.audiences,
    photoTags: audData.photoTags,
    itemAudiences: audData.itemAudiences,
    book: v?.book ?? master.book,
    pagination: v?.pagination ?? master.pagination,
    views: v?.views ?? master.views,
    masterViews: master.views,
    gaps: v?.gaps,
    cover: v?.cover ?? buildCoverData(master.book, master.views, master.photoById, master.pagination),
  }
}

export interface ShownVersion {
  as: VersionId
  name: string
  version: Version | null
}

export function BookCheckPanel({
  book,
  master,
  audData,
  shown,
  choices,
  measured,
  shownPages,
  onPick,
  onGo,
  onPrint,
  onSettings,
  onSnapshots,
  onMix,
}: {
  book: Book
  master: MasterParts | null
  audData: AudienceData
  shown: ShownVersion
  choices: { id: VersionId; name: string; color: string | null }[]
  measured: boolean
  shownPages: number[]
  onPick: (as: VersionId) => void
  onGo: (page: number) => void
  onPrint: (as: VersionId) => void
  onSettings: () => void
  onSnapshots: () => void
  /** Mix up the colors (056), the master only. */
  onMix?: () => void
}) {
  // The review list of the version on screen.
  const list = useMemo(() => (master ? bookChecks(checkInput(master, shown.as, shown.version, audData, measured)) : []), [master, shown.version, shown.as, audData, measured])

  // Counts for every version, one at a time after the screen settles; the old numbers stay until each is redone.
  // `job` stands for the inputs: rows worked out for an older job are kept on screen but marked as working.
  const job = useMemo(() => ({ master, audData, measured, choices }), [master, audData, measured, choices])
  const [done, setDone] = useState<{ job: unknown; ids: Set<VersionId>; rows: Map<VersionId, VersionCount> }>(() => ({ job: null, ids: new Set(), rows: new Map() }))
  const counts = done.rows
  const working = done.job !== job || choices.some((c) => !done.ids.has(c.id))
  useEffect(() => {
    if (!master) return
    let stop = false
    let t = 0
    const queue = choices.map((c) => c)
    const step = () => {
      if (stop) return
      const c = queue.shift()
      if (!c) return
      const v = c.id === MASTER ? null : buildVersion(master, c.id, audData)
      const row = versionCount(checkInput(master, c.id, v, audData, measured), c.name)
      setDone((prev) => {
        const same = prev.job === job
        return { job, ids: new Set([...(same ? prev.ids : []), c.id]), rows: new Map(prev.rows).set(c.id, row) }
      })
      t = window.setTimeout(step, 0)
    }
    t = window.setTimeout(step, 250)
    return () => {
      stop = true
      window.clearTimeout(t)
    }
  }, [job, master, audData, measured, choices])

  const [current, setCurrent] = useState<string | null>(null)
  const go = (c: CheckItem) => {
    setCurrent(c.key)
    if (c.page !== null) onGo(c.page)
  }
  const next = nextProblem(list, current, shownPages)
  const priced = book.price_per_page != null || book.cover_price != null

  return (
    <div data-panel-check>
      <div className="mb-4" data-check-counts>
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide" style={muted}>
            Pages, photos and cost
          </h3>
          {working && (
            <span className="text-[11px]" style={muted} data-check-working>
              Working out...
            </span>
          )}
        </div>
        {choices.map((c) => {
          const n = counts.get(c.id)
          const on = c.id === shown.as
          return (
            <button
              key={c.id}
              onClick={() => onPick(c.id)}
              className="w-full text-left rounded-xl p-2.5 mb-1.5 cursor-pointer"
              style={{ ...card, minHeight: TAP, outline: on ? '2px solid var(--accent)' : undefined }}
              aria-pressed={on}
              data-check-version={c.id}
            >
              <div className="flex items-center gap-2">
                {c.color && <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: c.color, flexShrink: 0 }} />}
                <span className="text-sm font-medium flex-1 min-w-0 truncate">{c.name}</span>
                {n && n.cost.total !== null && (
                  <span className="text-sm font-semibold tabular-nums" data-check-cost>
                    {money(n.cost.total)}
                  </span>
                )}
              </div>
              <div className="text-[11px] tabular-nums" style={muted} data-check-figures>
                {n ? `${plural(n.pages, 'page')}, ${plural(n.photos, 'photo')}` : 'Working out...'}
                {n && n.saves > 0 ? ` · ${savesLine(n.saves)} (title and dedication)` : ''}
                {n && (n.fix || n.check) ? ` · ${[n.fix ? `${n.fix} to fix` : null, n.check ? `${n.check} to check` : null].filter(Boolean).join(', ')}` : ''}
              </div>
            </button>
          )
        })}
        <p className="text-[11px] mt-1" style={muted} data-check-price-note>
          {priced
            ? `Cost: pages x ${book.price_per_page != null ? money(Number(book.price_per_page)) : 'no price'} plus the cover, ${book.cover_price != null ? money(Number(book.cover_price)) : 'no price'}. Pages include the blank pages the page rule adds.`
            : 'No prices yet. Fill in the price per page and the cover price in book settings to see what each version costs.'}
        </p>
        <button onClick={onSettings} className={`${button} mt-1 w-full`} style={buttonStyle} data-check-settings>
          {priced ? 'Change the prices in book settings' : 'Set prices in book settings'}
        </button>
      </div>

      <div data-check-list>
        <h3 className="text-xs font-semibold uppercase tracking-wide mb-1" style={muted}>
          Before printing {shown.name}
        </h3>
        <p className="text-xs mb-2" data-check-summary>
          {checkLine(list)}
        </p>
        <button
          onClick={() => next && go(next)}
          disabled={!next}
          className={`${button} w-full mb-2`}
          style={primary}
          data-check-next
        >
          {next ? `Next problem (page ${next.page})` : 'No problems to go to'}
        </button>
        <ul>
          {list.map((c) => (
            <CheckRow key={c.key} c={c} current={c.key === current} onGo={() => go(c)} />
          ))}
        </ul>
      </div>

      <div className="mt-4 flex flex-col gap-2">
        <button onClick={() => onPrint(shown.as)} className={button} style={buttonStyle} data-check-print>
          Print {shown.name}
        </button>
        <p className="text-[11px]" style={muted}>
          Print shows the same pages as the Preview for this version, with the blank pages the page rule adds; use desktop Chrome.
        </p>
        <button onClick={onSnapshots} className={button} style={buttonStyle} data-open-snapshots>
          Snapshots
        </button>
        {onMix && (
          <>
            <button onClick={onMix} className={button} style={buttonStyle} data-open-mix>
              Mix up the colors
            </button>
            <p className="text-[11px]" style={muted}>
              Suggests page colors so long runs of white pages are broken up; shows what it will change first.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
