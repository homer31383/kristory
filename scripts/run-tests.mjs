// Runs tests/*.test.ts with Node's test runner: each file is bundled by
// esbuild (already a dependency through Vite) into node_modules/.cache first.
// Usage: npm test
import { build } from 'esbuild'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const dir = join(root, 'tests')
// Inside the project, so the bundles find node_modules.
const out = join(root, 'node_modules', '.cache', 'kristory-tests')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const files = readdirSync(dir).filter((f) => f.endsWith('.test.ts') || f.endsWith('.test.tsx'))
const bundles = []
for (const f of files) {
  const outfile = join(out, f.replace(/\.tsx?$/, '.mjs'))
  await build({
    entryPoints: [join(dir, f)],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    jsx: 'automatic',
    packages: 'external',
    loader: { '.css': 'empty' },
    // DOMPurify needs a window: the fixtures' clean HTML passes through a stub.
    alias: { dompurify: join(dir, 'dompurify-stub.ts') },
    define: { 'import.meta.env': JSON.stringify({ VITE_SUPABASE_URL: 'http://localhost', VITE_SUPABASE_ANON_KEY: 'test' }) },
    logLevel: 'error',
  })
  bundles.push(outfile)
}
const run = spawnSync(process.execPath, ['--test', ...bundles], { stdio: 'inherit', cwd: root })
rmSync(out, { recursive: true, force: true })
process.exit(run.status ?? 1)
