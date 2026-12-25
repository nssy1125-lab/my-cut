// Every folder the tests make goes into one, which goes when they are done.
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export default function () {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mycut-tests-'))
  const was = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP }
  Object.assign(process.env, { TMPDIR: dir, TEMP: dir, TMP: dir })
  return () => {
    for (const [k, v] of Object.entries(was)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}
