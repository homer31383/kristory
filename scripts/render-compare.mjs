// Byte-for-byte render comparison: renders the test fixture's pages and
// covers (tests/render/render-pages.tsx) with this checkout's src and with
// another checkout's (say a worktree of HEAD), and compares the HTML.
// Usage: node scripts/render-compare.mjs <other checkout> [base|replaced]
// 'replaced' renders this checkout with a photo replaced on Jul 3 and
// expects every page that does not hold that entry to match.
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
  await build({
    entryPoints: [join(root, 'tests', 'render', 'render-pages.tsx')],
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
for (const k of diff.slice(0, 20)) console.log('  differs:', k)
process.exit(diff.length ? 1 : 0)
