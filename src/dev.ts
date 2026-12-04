// the same server without the app, for a browser
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from './server/http'

const s = await serve({ port: Number(process.argv[2] ?? process.env.PORT ?? 4747), ui: path.join(path.dirname(fileURLToPath(import.meta.url)), 'ui') })
console.log(`MY CUT: http://127.0.0.1:${s.port}`)
