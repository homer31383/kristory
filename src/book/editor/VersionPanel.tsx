import { INTRO_MAX, introHtml, introText, isChapterPage } from '../chapterPage'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import RichTextEditor from '../../components/RichTextEditor'
import { sanitizeHtml } from '../../lib/helpers'
import { useAudienceWrites, useBookAudiences } from '../../hooks/useBookAudiences'
import { photoAudiences, sortAudiences, tagRowsToAdd, tagRowsToRemove, tagsByPhoto } from '../audiences'
import { lockBefore, lockPatch, lockState, unlockPatch } from '../lock'
import { sectionRich } from '../text'
import { cleanText } from '../str'
import { EVERYONE, photoInVersion, type VersionGap, type VersionId } from '../versions'
import type { BookPage } from '../paginate'
import type { PageLayoutState } from '../pageLayouts'
import type { BookPhoto, ItemView } from '../model'
import type { Book, BookAudience, BookItem } from '../../types'
import { Section, Thumb } from './parts'
import { WhoGetsThisPage } from './Audiences'
import { undoFields, type PanelUndo } from './panelUndo'
import { Switch } from './VersionWording'
import type { ItemDraft } from './useItemDraft'

/**
 * The panel while previewing a version of the book (Stage 4, Preview as):
 * layout and photo edits are blocked, so a change never reaches every version
 * by mistake, with a one-tap Switch to Master to edit. What still works here:
 * the photos' audience tags, Lock (a master setting: the page keeps its
 * layout in every version), this audience's own text for a custom page, and
 * Who gets this page. Nothing here writes the journal.
 */

const TAP = 44
const SAVE_MS = 700
const muted = { color: 'var(--text-secondary)' }
const card = { background: 'var(--bg-card)', border: '1px solid var(--border-card)' }
const button = 'px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const buttonStyle = { minHeight: TAP, borderColor: 'var(--border-card)', color: 'var(--text-primary)', background: 'var(--bg-card)' }
const primary = { minHeight: TAP, borderColor: 'var(--accent)', color: '#fff', background: 'var(--accent)' }
const field = { minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const pagesLabel = (nums: number[]) => (nums.length === 1 ? `page ${nums[0]}` : `pages ${nums[0]} to ${nums[nums.length - 1]}`)

// ── Lock ─────────────────────────────────────────────────────────────────────

/**
 * Lock for one page of the master (Layout in the panel, and the version
 * panel): a locked page keeps its layout in every version of the book and
 * the photos a version leaves out share the space. Lock stores the layout
 * the page prints now as its hand pick; Unlock clears the pick. A draft edit
 * with an 8 second Undo.
 */
export function LockToggle({
  page,
  item,
  state,
  draft,
  onUndoable,
  compact,
}: {
  page: BookPage | undefined
  item: BookItem
  state: PageLayoutState | undefined
  draft: ItemDraft
  onUndoable: (u: PanelUndo) => void
  /** In the version panel's list: the page number in the label. */
  compact?: boolean
}) {
  const lock = lockState(page, item, state)
  if (!page || !lock.can) return null
  const set = (on: boolean) => {
    const patch = on ? lockPatch(item, page, state) : unlockPatch(item, page, state)
    const before = lockBefore(item, patch)
    draft.edit((f) => ({ ...f, ...patch }))
    onUndoable(undoFields(item.id, before, on ? `Page ${page.number} locked.` : `Page ${page.number} unlocked.`))
  }
  return (
    <div className={compact ? 'py-1' : 'mb-3 rounded-lg px-3 py-1'} style={compact ? undefined : card} data-lock={lock.locked ? 'on' : 'off'} data-lock-page={page.number}>
      <Switch on={lock.locked} onChange={set} label={compact ? `Page ${page.number}: ${lock.label}` : `Lock this page (${lock.label})`} data="data-lock-switch" />
      <p className="text-[11px] pb-1" style={muted}>
        {lock.locked
          ? 'Locked: keeps this layout in every version. When a version leaves out some of its photos, the others share the space.'
          : 'Automatic: when a version leaves out some of its photos, this page gets the best layout for the photos left.'}
      </p>
    </div>
  )
}

// ── The version panel ────────────────────────────────────────────────────────

export function VersionPanel({
  book,
  as,
  name,
  item,
  masterView,
  masterPages,
  versionPages,
  state,
  gaps,
  photoById,
  draft,
  title,
  onMaster,
  onUndoable,
  onOpenAudiences,
}: {
  book: Book
  as: VersionId
  name: string
  /** The item as the master has it (the panel's draft when it has one). */
  item: BookItem
  masterView: ItemView | undefined
  /** The item's printed pages in the master and in this version. */
  masterPages: BookPage[]
  versionPages: BookPage[]
  state: PageLayoutState | undefined
  gaps: Map<number, VersionGap>
  photoById: Map<string, BookPhoto>
  draft: ItemDraft
  title: string
  onMaster: () => void
  onUndoable: (u: PanelUndo) => void
  onOpenAudiences: () => void
}) {
  const { audiences, photoTags, itemAudiences, textsError } = useBookAudiences(book.id)
  const writes = useAudienceWrites(book.id)
  const list = useMemo(() => sortAudiences(audiences), [audiences])
  const tags = useMemo(() => tagsByPhoto(photoTags), [photoTags])
  const audience = list.find((a) => a.id === as) ?? null
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const inVersion = versionPages.length > 0
  const restricted = itemAudiences.filter((r) => r.item_id === item.id).map((r) => list.find((a) => a.id === r.audience_id)?.name).filter(Boolean)
  const why = !item.included
    ? 'Include is off in the master.'
    : restricted.length && !(audience && itemAudiences.some((r) => r.item_id === item.id && r.audience_id === audience.id))
      ? `It is only for ${restricted.join(', ')}.`
      : `Nothing of it is for ${as === EVERYONE ? 'everyone' : name}: its photos are tagged for other audiences and it has no words.`
  const status = inVersion ? `Prints on ${pagesLabel(versionPages.map((p) => p.number))} of this version.` : `Not in this version. ${why}`
  const shared = versionPages.filter((p) => gaps.has(p.number))

  const photos = masterView?.photos ?? []
  const toggleTag = async (key: string, a: BookAudience) => {
    const on = !!tags.get(key)?.has(a.id)
    setBusy(true)
    setProblem(null)
    try {
      if (on) {
        const rows = tagRowsToRemove(a.id, [key], photoTags)
        await writes.removeTags(rows)
        onUndoable({ message: `${a.name} taken off the photo.`, run: () => writes.addTags(rows) })
      } else {
        const rows = tagRowsToAdd(book.id, a.id, [key], tags, writes.userId)
        await writes.addTags(rows)
        onUndoable({ message: `Photo tagged for ${a.name}.`, run: () => writes.removeTags(rows) })
      }
    } catch (e) {
      setProblem((e as { message?: string })?.message ?? 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 min-w-0" data-version-panel={as}>
      <Section title={`Previewing as ${name}`} name="version">
        <p className="text-sm mb-2" data-version-status={inVersion ? 'in' : 'out'}>
          {status}
        </p>
        {shared.length > 0 && (
          <p className="text-xs mb-2" style={muted} data-version-shared>
            {shared.map((p) => `Page ${p.number} is locked and misses ${plural(gaps.get(p.number)!.missing, 'photo')} here; the others share the space.`).join(' ')}
          </p>
        )}
        <div className="rounded-lg p-3" style={card} data-version-blocked>
          <p className="text-xs mb-2" style={muted}>
            Layout and photo edits (crops, Replace photo and Swap among them) are blocked while you preview a version, so a change never reaches every version by mistake. Tags, Lock, Who gets
            this page and this version's own text still work here.
          </p>
          <button onClick={onMaster} className={`${button} w-full`} style={primary} data-switch-master>
            Switch to Master to edit
          </button>
        </div>
      </Section>

      {photos.length > 0 && (
        <Section title="Photos and their audiences" name="version-photos">
          <p className="text-[11px] mb-2" style={muted}>
            No tag: the photo prints in every version. Tagged: it prints in the master and only in the audiences it is tagged for, not in Everyone only
            or the other audiences.
          </p>
          {list.length === 0 && (
            <button onClick={onOpenAudiences} className={button} style={buttonStyle}>
              Audiences
            </button>
          )}
          <div className="space-y-2">
            {photos.map(({ photo }) => {
              const here = photoInVersion(photo.id, as, tags)
              const mine = photoAudiences(photo.id, tags, list)
              return (
                <div key={photo.id} className="flex gap-2 items-start" data-version-photo={photo.id} data-in-version={here ? 'yes' : 'no'}>
                  <div style={{ opacity: here ? 1 : 0.45 }}>
                    <Thumb photo={photoById.get(photo.id) ?? photo} size={56} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] mb-1" style={muted}>
                      {here ? 'In this version' : 'Not in this version'}
                      {mine.length === 0 ? ' · every version' : ''}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {list.map((a) => {
                        const on = mine.some((m) => m.id === a.id)
                        return (
                          <button
                            key={a.id}
                            disabled={busy}
                            onClick={() => void toggleTag(photo.id, a)}
                            className="px-2.5 rounded-full border text-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                            style={{ minHeight: TAP, borderColor: on ? a.color : 'var(--border-card)', boxShadow: on ? `inset 0 0 0 1px ${a.color}` : 'none', background: 'var(--bg-card)' }}
                            aria-pressed={on}
                            data-version-tag={a.id}
                          >
                            <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: '50%', background: on ? a.color : 'transparent', border: `2px solid ${a.color}` }} />
                            {a.name}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          {problem && (
            <p className="text-xs mt-2" style={{ color: '#B3261E' }}>
              {problem}
            </p>
          )}
        </Section>
      )}

      {masterPages.some((p) => lockState(p, item, state).can) && (
        <Section title="Lock pages" name="version-lock">
          <p className="text-[11px] mb-1" style={muted}>
            A lock is set in the master and holds in every version. Pages whose layout you picked by hand are locked already.
          </p>
          {masterPages.map((p) => (
            <LockToggle key={p.number} page={p} item={item} state={state} draft={draft} onUndoable={onUndoable} compact />
          ))}
        </Section>
      )}

      {audience && item.kind === 'custom' && (
        <VersionText key={`${audience.id}:${item.id}`} book={book} audience={audience} item={item} unavailable={!!textsError} />
      )}

      <Section title="In the book" name="in-book">
        <WhoGetsThisPage book={book} itemId={item.id} title={title} pageCount={masterPages.length} onManage={onOpenAudiences} onUndoable={onUndoable} />
      </Section>
    </div>
  )
}

// ── This audience's own custom page text ─────────────────────────────────────

function VersionText({ book, audience, item, unavailable }: { book: Book; audience: BookAudience; item: BookItem; unavailable: boolean }) {
  const { itemTexts } = useBookAudiences(book.id)
  const writes = useAudienceWrites(book.id)
  const row = itemTexts.find((r) => r.audience_id === audience.id && r.item_id === item.id) ?? null
  const chapter = item.custom_style === 'chapter'
  // A chapter page (059) also has its own subtitle line and its intro (custom_body, plain).
  const chapterPage = isChapterPage(item)
  const [value, setValue] = useState<{ custom_title: string | null; custom_body: string | null; custom_subtitle?: string | null }>(() => ({
    custom_title: row?.custom_title ?? null,
    custom_body: row?.custom_body ?? null,
    ...(chapterPage ? { custom_subtitle: row?.custom_subtitle ?? null } : {}),
  }))
  const [status, setStatus] = useState<string>('')
  const pending = useRef<typeof value | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { setItemText } = writes
  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const next = pending.current
    pending.current = null
    if (!next) return
    setStatus('Saving...')
    setItemText(audience.id, item.id, next).then(
      () => setStatus('Saved.'),
      (e: { message?: string }) => setStatus(`Could not save: ${e?.message ?? 'unknown error'}`),
    )
  }, [setItemText, audience.id, item.id])
  useEffect(() => () => save(), [save])
  const change = (patch: Partial<typeof value>) => {
    const next = { ...value, ...patch }
    setValue(next)
    pending.current = next
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, SAVE_MS)
  }

  return (
    <Section title={`${chapter ? 'Chapter' : 'Page'} text for ${audience.name}`} name="version-text">
      <p className="text-[11px] mb-2" style={muted}>
        Only {audience.name}'s version prints this. Off: the master's text.
      </p>
      {unavailable && (
        <p className="text-xs mb-2" style={{ color: '#B3261E' }}>
          This needs the 054 migration before it can be saved.
        </p>
      )}
      <Switch on={value.custom_title !== null} onChange={(on) => change({ custom_title: on ? item.custom_title ?? '' : null })} label="Own title" data="data-own-title" />
      {value.custom_title !== null ? (
        <input
          spellCheck
          lang="en-US"
          value={value.custom_title}
          onChange={(e) => change({ custom_title: e.target.value })}
          placeholder="Empty prints no title"
          maxLength={200}
          className="w-full px-3 rounded-lg border text-sm mb-2"
          style={field}
          data-version-title
        />
      ) : (
        <p className="text-xs mb-2" style={muted}>
          Master: {cleanText(item.custom_title) || 'no title'}
        </p>
      )}
      {chapterPage && (
        <>
          <Switch
            on={value.custom_subtitle != null}
            onChange={(on) => change({ custom_subtitle: on ? item.chapter_page?.subtitle ?? '' : null })}
            label="Own line under the title"
            data="data-own-subtitle"
          />
          {value.custom_subtitle != null ? (
            <input
              spellCheck
              lang="en-US"
              value={value.custom_subtitle}
              onChange={(e) => change({ custom_subtitle: e.target.value })}
              placeholder="Empty prints no line"
              maxLength={200}
              className="w-full px-3 rounded-lg border text-sm mb-2"
              style={field}
              data-version-subtitle
            />
          ) : (
            <p className="text-xs mb-2" style={muted}>
              Master: {item.chapter_page?.subtitle != null ? cleanText(item.chapter_page.subtitle) || 'no line' : 'the dates that follow in this version'}
            </p>
          )}
          <Switch on={value.custom_body !== null} onChange={(on) => change({ custom_body: on ? item.custom_body ?? '' : null })} label="Own intro" data="data-own-body" />
          {value.custom_body !== null ? (
            <textarea
              spellCheck
              lang="en-US"
              defaultValue={introText(value.custom_body)}
              onChange={(e) => change({ custom_body: introHtml(e.target.value) ?? '' })}
              placeholder="Empty prints no intro"
              maxLength={INTRO_MAX}
              rows={3}
              className="w-full px-3 py-2 rounded-lg border text-sm"
              style={field}
              data-version-intro
            />
          ) : (
            <p className="text-xs" style={muted}>
              Master: {introText(item.custom_body).slice(0, 140) || 'no intro'}
            </p>
          )}
        </>
      )}
      {!chapter && (
        <>
          <Switch on={value.custom_body !== null} onChange={(on) => change({ custom_body: on ? item.custom_body ?? '' : null })} label="Own text" data="data-own-body" />
          {value.custom_body !== null ? (
            <div data-version-body>
              <RichTextEditor
                content={value.custom_body}
                placeholder="Empty prints no text"
                onChange={(html) => {
                  const clean = sanitizeHtml(html)
                  change({ custom_body: sectionRich(clean).text ? clean : '' })
                }}
              />
            </div>
          ) : (
            <p className="text-xs" style={muted}>
              Master: {sectionRich(item.custom_body ?? '').text.slice(0, 140) || 'no text'}
            </p>
          )}
        </>
      )}
      <p className="text-[11px] mt-2" style={{ color: status.startsWith('Could') ? '#B3261E' : 'var(--text-muted)' }} data-version-text-status>
        {status}
      </p>
    </Section>
  )
}
