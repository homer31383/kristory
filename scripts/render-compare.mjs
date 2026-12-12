// Byte-for-byte render comparison: renders the test fixture's pages and
// covers (tests/render/render-pages.tsx) with this checkout's src and with
// another checkout's (say a worktree of HEAD), and compares the HTML.
// Usage: node scripts/render-compare.mjs <other checkout> [base|replaced|imported|placed]
// 'replaced' renders this checkout with a photo replaced on Jul 3 and
// expects every page that does not hold that entry to match.
// 'imported' (Add photos, 057): new photos in the tray; everything must match.
// 'placed': those photos placed with "Keep my existing pages as they are"
// on; every existing page, on the side it prints on now with its old
// number, and the covers must match; the new photo pages are counted apart.
import { build } from 'esbuild'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const other = resolve(process.argv[2] ?? '')
const variant = process.argv[3] ?? 'base'
const out = join(root, 'node_modules', '.cache', 'kristory-render')
mkdirSync(out, { recursive: true })

async function render(src, name, arg) {
  const outfile = join(out, `${name}.mjs`)
  const entry = arg === 'imported' || arg === 'placed' ? 'render-placed.tsx' : 'render-pages.tsx'
  await build({
    entryPoints: [join(root, 'tests', 'render', entry)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    jsx: 'automatic',
    packages: 'external',
    loader: { '.css': 'empty' },
    alias: { '@src': join(src, 'src'), dompurify: join(root, 'tests', 'dompurify-stub.ts') },
    define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'http://localhost', VITE_SUPABASE_ANON_KEY: 'test' }) },
    logLevel: 'error',
  })
  return JSON.parse(execFileSync(process.execPath, [outfile, arg], { cwd: root, maxBuffer: 1 << 28 }).toString())
}

const a = await render(other, 'other', 'base')
const b = await render(root, 'this', variant)
const stats = b.__stats ? JSON.parse(b.__stats) : null
const endBlanks = b.__endBlanks ? JSON.parse(b.__endBlanks) : []
delete b.__stats
delete b.__endBlanks
// 'placed': the page rule's blank pages at the end follow the page count, so they are counted, not compared.
for (const k of endBlanks) delete a[k]
// The extra cover renders (photo-only covers) and dedication books (front matter, 061) are only in the base render.
if (variant === 'imported' || variant === 'placed') for (const k of Object.keys(a)) if (/^(cover|front)-extra:/.test(k)) delete a[k]
let fresh = 0
for (const k of Object.keys(b)) if (k.includes(':new:')) {
  fresh++
  delete b[k]
}
const keys = new Set([...Object.keys(a), ...Object.keys(b)])
let same = 0
let changed = 0
const diff = []
for (const k of keys) {
  if (variant === 'replaced' && /(^|[:,])i3([,:]|$)/.test(k)) {
    if (a[k] !== b[k]) changed++
    continue
  }
  if (a[k] === b[k]) same++
  else diff.push(k)
}
console.log(`${same} identical, ${diff.length} different (${variant}).${variant === 'replaced' ? ` Pages of the entry with the replaced photo: ${changed} changed, as they should.` : ''}`)
if (variant === 'placed') console.log(`New photo pages (not compared): ${fresh}. Blank pages at the end before (not compared): ${endBlanks.length}. Plan totals over the four settings: ${JSON.stringify(stats)}.`)
for (const k of diff.slice(0, 20)) console.log('  differs:', k)
process.exit(diff.length ? 1 : 0)
