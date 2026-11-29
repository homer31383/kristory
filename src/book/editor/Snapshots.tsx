import { useState } from 'react'
import { fetchPanelOthers, useBookSnapshots, useSnapshotWrites, type PanelOther } from '../../hooks/useBookSnapshots'
import { useKristoryUsers } from '../../hooks/useBooks'
import type { Book, BookSnapshot } from '../../types'
import type { PanelUndo } from './panelUndo'
import { defaultSnapshotName, othersLine, snapshotProblem as problemOf, snapshotSummary, snapshotWhen as when } from '../snapshots'

/**
 * Snapshots in the Preview panel (055, Stage 5): take one by name, list
 * them, restore one (a snapshot of the book as it is is taken first, so the
 * restore has an Undo), delete one. Automatic ones (before bulk tagging,
 * before a restore) keep the last 10. Restore warns when the other person
 * has the editing panel open: an open page saves its edits and could save
 * over the restored book.
 */

const TAP = 44
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const muted = { color: 'var(--text-secondary)' }
const card = { background: 'var(--bg-card)', border: '1px solid var(--border-card)' }
const button = 'px-3 rounded-lg border text-sm font-medium cursor-pointer disabled:opacity-40 disabled:cursor-default'
const buttonStyle = { minHeight: TAP, borderColor: 'var(--border-card)', color: 'var(--text-primary)', background: 'var(--bg-card)' }
const primary = { minHeight: TAP, borderColor: 'var(--accent)', color: '#fff', background: 'var(--accent)' }
const danger = { ...primary, borderColor: '#B3261E', background: '#B3261E' }
const warn = { background: '#FFF4E5', border: '1px solid #F0C987', color: '#5A3B00' }

/** "Take a snapshot first" before a bulk change (tagging, deleting an audience). */
export function SnapshotFirst({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ minHeight: TAP }} data-snapshot-first>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ width: 20, height: 20 }} />
      <span>
        Take a snapshot first <span style={muted}>(automatic: the last 10 are kept, Snapshots can restore it)</span>
      </span>
    </label>
  )
}

export function SnapshotsPanel({ book, onUndoable }: { book: Book; onUndoable: (u: PanelUndo) => void }) {
  const { snapshots, loading, error } = useBookSnapshots(book.id)
  const writes = useSnapshotWrites(book.id)
  const users = useKristoryUsers()
  const names = new Map((users.data ?? []).map((u) => [u.id, u.name]))
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ id: string; kind: 'restore' | 'delete' } | null>(null)
  const [others, setOthers] = useState<PanelOther[] | 'checking' | 'unknown'>('checking')

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    setProblem(null)
    setDone(null)
    try {
      await fn()
    } catch (e) {
      setProblem(problemOf(e))
    } finally {
      setBusy(false)
    }
  }

  const take = () =>
    run(async () => {
      const n = name.trim() || defaultSnapshotName()
      await writes.take(n, 'manual')
      setName('')
      setDone(`Took "${n}".`)
    })

  const askRestore = (s: BookSnapshot) => {
    setConfirm({ id: s.id, kind: 'restore' })
    setOthers('checking')
    fetchPanelOthers(book.id, writes.userId).then(setOthers, () => setOthers('unknown'))
  }

  const restore = (s: BookSnapshot) =>
    run(async () => {
      const before = await writes.restore(s.id)
      setConfirm(null)
      setDone(`Restored "${s.name}". The book as it was is kept as "Before restoring".`)
      onUndoable({
        message: `Restored "${s.name}".`,
        run: async () => {
          await writes.restore(before)
        },
      })
    })

  const remove = (s: BookSnapshot) =>
    run(async () => {
      await writes.remove(s.id)
      setConfirm(null)
      setDone(`Deleted "${s.name}".`)
    })

  const manual = snapshots.filter((s) => s.kind === 'manual').length
  const auto = snapshots.length - manual
  const busyOthers = Array.isArray(others) && others.length > 0

  return (
    <div data-panel-snapshots>
      <p className="text-xs mb-3" style={muted}>
        A snapshot keeps this book's settings and wording, every entry's and page's choices (photos, crops, layouts, text for the book, left out,
        combined days), the audiences, tags and page restrictions. Restoring one puts all of that back at once. The journal, the photo files and
        the photo tray are never changed. Automatic snapshots are taken before bulk tagging and before every restore; the last 10 are kept.
      </p>
      <form
        className="flex gap-2 mb-3"
        onSubmit={(e) => {
          e.preventDefault()
          void take()
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={defaultSnapshotName()}
          maxLength={120}
          className="flex-1 min-w-0 px-3 rounded-lg border text-sm"
          style={{ minHeight: TAP, borderColor: 'var(--border-card)', background: 'var(--bg-page)', color: 'var(--text-primary)' }}
          aria-label="Snapshot name"
          data-snapshot-name
        />
        <button type="submit" disabled={busy || !!error} className={button} style={primary} data-snapshot-take>
          Take snapshot
        </button>
      </form>
      {problem && (
        <p className="text-xs mb-2" style={{ color: '#B3261E' }} data-snapshot-problem>
          {problem}
        </p>
      )}
      {error && !problem && (
        <p className="text-xs mb-2" style={{ color: '#B3261E' }} data-snapshot-problem>
          {problemOf(error)}
        </p>
      )}
      {done && (
        <p className="text-xs mb-2" data-snapshot-done>
          {done}
        </p>
      )}
      {loading && <p className="text-xs" style={muted}>Loading...</p>}
      {!loading && !error && snapshots.length === 0 && (
        <p className="text-xs" style={muted} data-snapshot-empty>
          No snapshots yet.
        </p>
      )}
      {snapshots.length > 0 && (
        <p className="text-[11px] mb-2" style={muted} data-snapshot-count>
          {plural(manual, 'snapshot')} taken by hand, {plural(auto, 'automatic one')}.
        </p>
      )}
      {snapshots.map((s) => {
        const open = confirm?.id === s.id ? confirm.kind : null
        return (
          <div key={s.id} className="rounded-xl p-3 mb-2" style={card} data-snapshot-row={s.id} data-snapshot-kind={s.kind}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium break-words">
                  {s.name}
                  {s.kind === 'auto' && (
                    <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded-full align-middle" style={{ background: 'var(--bg-page)', color: 'var(--text-secondary)' }}>
                      Automatic
                    </span>
                  )}
                </div>
                <div className="text-[11px]" style={muted}>
                  {when(s.created_at)}
                  {s.created_by && names.get(s.created_by) ? `, ${names.get(s.created_by)}` : ''}
                </div>
                <div className="text-[11px]" style={muted}>
                  {snapshotSummary(s)}
                </div>
              </div>
            </div>
            {!open && (
              <div className="flex gap-2 mt-2">
                <button onClick={() => askRestore(s)} disabled={busy} className={`${button} flex-1`} style={buttonStyle} data-snapshot-restore>
                  Restore
                </button>
                <button onClick={() => setConfirm({ id: s.id, kind: 'delete' })} disabled={busy} className={button} style={buttonStyle} data-snapshot-delete>
                  Delete
                </button>
              </div>
            )}
            {open === 'restore' && (
              <div className="mt-2 p-2 rounded-lg" style={{ background: 'var(--bg-page)' }} data-snapshot-restore-confirm>
                <p className="text-xs mb-2">
                  Restore "{s.name}"? The book goes back to how it was then. Photos imported since stay in the photo tray. A snapshot of the book as it
                  is now is taken first, so this can be undone.
                </p>
                {others === 'checking' && (
                  <p className="text-[11px] mb-2" style={muted}>
                    Checking whether anyone else is editing...
                  </p>
                )}
                {busyOthers && (
                  <p className="text-xs mb-2 p-2 rounded-lg" style={warn} data-snapshot-presence>
                    {othersLine(others, names)} An open page saves its changes as they are made and could save over the restored book. Ask them to
                    close the panel first, or restore anyway and check their pages after.
                  </p>
                )}
                <div className="flex gap-2">
                  <button onClick={() => void restore(s)} disabled={busy || others === 'checking'} className={`${button} flex-1`} style={busyOthers ? danger : primary} data-snapshot-restore-yes>
                    {busyOthers ? 'Restore anyway' : 'Restore'}
                  </button>
                  <button onClick={() => setConfirm(null)} className={button} style={buttonStyle}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {open === 'delete' && (
              <div className="mt-2 p-2 rounded-lg" style={{ background: 'var(--bg-page)' }} data-snapshot-delete-confirm>
                <p className="text-xs mb-2">Delete "{s.name}"? It cannot be restored after this.</p>
                <div className="flex gap-2">
                  <button onClick={() => void remove(s)} disabled={busy} className={`${button} flex-1`} style={danger} data-snapshot-delete-yes>
                    Delete
                  </button>
                  <button onClick={() => setConfirm(null)} className={button} style={buttonStyle}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
