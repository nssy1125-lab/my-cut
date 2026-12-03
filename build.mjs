import { build } from 'esbuild'
const common = { bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'warning', external: ['electron'], banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } }
await build({ ...common, entryPoints: { main: 'src/app/main.ts', cli: 'src/cli.ts', dev: 'src/dev.ts' }, outdir: 'dist', outExtension: { '.js': '.mjs' } })
await build({ ...common, entryPoints: { preload: 'src/app/preload.ts' }, format: 'cjs', banner: {}, outdir: 'dist', outExtension: { '.js': '.cjs' } })
