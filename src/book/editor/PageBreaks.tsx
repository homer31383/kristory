import { Fragment, useState } from 'react'
import type { ItemView } from '../model'
import { breakPoints } from '../breaks'
import { insideLeftOut } from '../leftOutRanges'
import { resolveHiddenRanges } from '../text'
import type { BookHiddenRange, BookPageBreak } from '../../types'
import { Section, smallButton } from './parts'

/**
 * Page breaks in the preview panel (044). The book's text (the copy when a
 * section has one) is shown with a small mark at every paragraph or
 * sentence start; tapping one offers "Start a new page here". Breaks in
 * force show as a divider with Remove (confirmed: the part merges back).
 * Lost breaks are listed with Remove. Callbacks only; the panel saves
 * through the draft (book_items only).
 */
export function PageBreaks({
  view,
  breaks,
  hiddenText,
  onAdd,
  onRemove,
}: {
  view: ItemView
  breaks: BookPageBreak[]
  hiddenText: BookHiddenRange[]
  onAdd: (sectionId: string, offset: number) => void
  onRemove: (index: number) => void
}) {
  const [pending, setPending] = useState<{ sectionId: string; offset: number } | null>(null)
  const [confirm, setConfirm] = useState<number | null>(null)
  const applied = view.breaks.applied
  const sections = view.sections.filter((s) => s.text)
  if (sections.length === 0) return null

  const removeButton = (index: number, label: string) =>
    confirm === index ? (
      <span className="inline-flex gap-1.5 items-center">
        <button className={smallButton} style={{ borderColor: '#E0504A', color: '#B23A35' }} onClick={() => (setConfirm(null), onRemove(index))}>
          Remove: part {index + 2} joins part {index + 1}
        </button>
        <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setConfirm(null)}>
          Keep
        </button>
      </span>
    ) : (
      <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setConfirm(index)}>
        {label}
      </button>
    )

  return (
    <Section title="Page breaks" name="breaks">
      <p className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>
        Tap a + between sentences or paragraphs, then Start a new page here. Each part gets its own pages, photos, layouts and caption; removing a
        break joins its part to the one before. To give a part photos, select a photo and use Move to next page (or previous) at the edge of its
        part. The journal is not changed.
      </p>
      {view.breaks.lost.length > 0 && (
        <div className="space-y-1.5 mb-2" data-lost-breaks>
          {view.breaks.lost.map((seg) => {
            const b = breaks[seg - 1]
            return (
              <div key={seg} className="flex flex-wrap items-center gap-2 text-[11px] px-2 py-1.5 rounded-lg" style={{ backgroundColor: 'rgba(224,80,74,0.1)', color: '#B23A35' }}>
                Page break lost its place: the text after it ("{b?.snippet.trim()}...") is no longer there, so part {seg + 1} prints with the part before.
                {removeButton(seg - 1, 'Remove')}
              </div>
            )
          })}
        </div>
      )}
      <div className="space-y-4" data-break-text>
        {sections.map((s, k) => {
          const text = s.text
          const hidden = s.copy ? [] : resolveHiddenRanges(text, hiddenText.filter((r) => r.section_id === s.section.id))
          const inHidden = (i: number) => hidden.some((h) => i > h.start && i < h.end)
          const mine = applied.filter((b) => b.sectionId === s.section.id)
          // No break inside text left out of the book (050): it would cut a left-out page.
          const sec = view.sections.indexOf(s)
          const points = [
            ...new Set([...breakPoints(text, k > 0).filter((i) => !inHidden(i) && !insideLeftOut(view.leftOut, { sec, offset: i })), ...mine.map((b) => b.offset)]),
          ].sort((a, b) => a - b)
          const cuts = [0, ...points.filter((i) => i > 0), text.length]
          const piece = (from: number, to: number) => {
            // Hidden passages are shown struck through, as in the text view.
            const out: { t: string; hidden: boolean }[] = []
            let i = from
            for (const h of hidden) {
              if (h.end <= from || h.start >= to) continue
              if (h.start > i) out.push({ t: text.slice(i, h.start), hidden: false })
              out.push({ t: text.slice(Math.max(h.start, from), Math.min(h.end, to)), hidden: true })
              i = Math.min(h.end, to)
            }
            if (i < to) out.push({ t: text.slice(i, to), hidden: false })
            return out.map((p, j) =>
              p.hidden ? (
                <span key={j} style={{ textDecoration: 'line-through', opacity: 0.45 }}>
                  {p.t}
                </span>
              ) : (
                <Fragment key={j}>{p.t}</Fragment>
              ),
            )
          }
          const marker = (offset: number) => {
            const b = mine.find((x) => x.offset === offset)
            if (b) {
              return (
                <span key={`b${offset}`} className="flex flex-wrap items-center gap-2 my-2 py-1 border-y border-dashed text-[11px]" style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }} data-break>
                  New page: part {applied.findIndex((x) => x.seg === b.seg) + 2} starts here
                  {removeButton(b.seg - 1, 'Remove break')}
                </span>
              )
            }
            const open = pending?.sectionId === s.section.id && pending.offset === offset
            return open ? (
              <span key={`p${offset}`} className="inline-flex items-center gap-1.5 mx-1 align-middle">
                <button
                  className={smallButton}
                  style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                  onClick={() => {
                    setPending(null)
                    onAdd(s.section.id, offset)
                  }}
                >
                  Start a new page here
                </button>
                <button className={smallButton} style={{ borderColor: 'var(--border-card)' }} onClick={() => setPending(null)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button
                key={`m${offset}`}
                aria-label="Possible page break"
                title="Start a new page here"
                onClick={() => setPending({ sectionId: s.section.id, offset })}
                className="inline-flex items-center justify-center mx-0.5 rounded-full border align-middle cursor-pointer"
                style={{ width: 16, height: 16, fontSize: 11, lineHeight: 1, borderColor: 'var(--border-card)', color: 'var(--text-muted)' }}
                data-break-point={offset}
              >
                +
              </button>
            )
          }
          return (
            <div key={s.section.id} data-section-id={s.section.id}>
              {s.name && (
                <div className="text-xs font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>
                  {s.name}
                </div>
              )}
              <div className="text-sm leading-relaxed whitespace-pre-wrap" style={{ fontFamily: 'Lora, Georgia, serif', color: 'var(--text-primary)' }}>
                {cuts.slice(0, -1).map((from, j) => (
                  <Fragment key={from}>
                    {(from > 0 || points.includes(0)) && marker(from)}
                    {piece(from, cuts[j + 1])}
                  </Fragment>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </Section>
  )
}
