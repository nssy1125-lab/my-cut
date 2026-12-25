// The real command line, several times over: the temp folder must not grow.
// It starts the app, so it runs only when asked: npm run build && MYCUT_E2E=1 npm test
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

const cli = fileURLToPath(new URL('../dist/cli.mjs', import.meta.url))

/** a plain grey picture */
function png(w: number, h: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0])
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  const rows = Buffer.alloc((w * 3 + 1) * h, 128)
  for (let y = 0; y < h; y++) rows[y * (w * 3 + 1)] = 0
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

describe.skipIf(process.env.MYCUT_E2E !== '1')('mycut in the temp folder', () => {
  it('leaves it as it found it, run after run', () => {
    const work = mkdtempSync(path.join(os.tmpdir(), 'mycut-e2e-'))
    const temp = mkdtempSync(path.join(work, 'temp-'))
    writeFileSync(path.join(work, 'a.png'), png(96, 160))
    writeFileSync(path.join(work, 'list.txt'), `${path.join(work, 'a.png')}\t${path.join(work, 'out.png')}\n`)
    // TMPDIR is what a Mac looks at, TEMP and TMP what Windows does
    const env = { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp, MYCUT_HOME: path.join(work, 'home'), MYCUT_NO_OPEN: '1' }
    const mine = () => readdirSync(temp).filter((n) => n.startsWith('mycut'))
    // the app on a Mac does not listen to TMPDIR, so look in the system's own temp too
    // (an older MY CUT filming at the same moment would show up here)
    const system = process.platform === 'darwin' ? spawnSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).stdout.trim() : temp
    const profiles = () => readdirSync(system).filter((n) => /^mycut-cli-\d+$/.test(n))
    const had = new Set(profiles())
    for (let i = 0; i < 3; i++) {
      const r = spawnSync(process.execPath, [cli, 'cutout', path.join(work, 'list.txt')], { env, encoding: 'utf8' })
      expect(r.status, r.stderr).toBe(0)
      expect(mine()).toEqual([])
      expect(profiles().filter((n) => !had.has(n))).toEqual([])
    }
  }, 120_000)
})
