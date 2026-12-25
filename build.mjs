import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
const common = { bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'warning', external: ['electron'], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } }
await build({ ...common, entryPoints: { main: 'src/app/main.ts', cli: 'src/cli.ts', dev: 'src/dev.ts' }, outdir: 'dist', outExtension: { '.js': '.mjs' } })
await build({ ...common, entryPoints: { preload: 'src/app/preload.ts' }, format: 'cjs', banner: {}, outdir: 'dist', outExtension: { '.js': '.cjs' } })
// what this was made from, so that the app can tell when there is something newer (src/server/update.ts)
let commit = ''
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: import.meta.dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
} catch {} // downloaded without git: it cannot update itself
writeFileSync('dist/built.json', JSON.stringify({ commit, from: import.meta.dirname, node: path.dirname(process.execPath) }))
