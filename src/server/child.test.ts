import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { answer } from './child'

let dir = ''
beforeAll(async () => void (dir = await mkdtemp(path.join(os.tmpdir(), 'mycut-child-'))))
afterAll(() => rm(dir, { recursive: true, force: true }))

const run = (code: string, name: string, o: { idle?: number; grace?: number } = {}, lines: string[] = []) => {
  const file = path.join(dir, name)
  const c = spawn(process.execPath, ['-e', code, file], { stdio: ['ignore', 'ignore', 'pipe'] })
  return { c, done: answer(c, file, { what: '做卡片', onLine: (l) => lines.push(l), grace: 300, idle: 20_000, ...o }) }
}
const WRITE = "require('fs').writeFileSync(process.argv[1], JSON.stringify({ ok: true }))"
const STAY = 'setInterval(() => {}, 1000)'

test('a child that leaves gives its answer', async () => {
  const lines: string[] = []
  expect(await run(`process.stderr.write('50% 卡片\\n'); ${WRITE}`, 'a.json', {}, lines).done).toBe('{"ok":true}')
  expect(lines).toEqual(['50% 卡片'])
})
test('a child that wrote its answer and stays is ended, and the answer counts', async () => {
  const { c, done } = run(`${WRITE}; ${STAY}`, 'b.json')
  expect(await done).toBe('{"ok":true}')
  await new Promise((ok) => (c.exitCode === null && c.signalCode === null ? c.on('exit', ok) : ok(0)))
  expect(c.signalCode).toBe('SIGKILL')
})
test('a helper still holding the pipe does not keep us waiting', async () => {
  const helper = `require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 4000)'], { stdio: ['ignore', 'ignore', 'inherit'], detached: true }).unref()`
  const t = Date.now()
  expect(await run(`${helper}; ${WRITE}`, 'c.json').done).toBe('{"ok":true}')
  expect(Date.now() - t).toBeLessThan(3000)
})
test('no progress at all is stopped and says where', async () => {
  await expect(run(`process.stderr.write('40% 卡片 2/5\\n'); ${STAY}`, 'd.json', { idle: 800 }).done).rejects.toThrow('做卡片停住了')
})
test('leaving without an answer', async () => {
  expect(await run('0', 'e.json').done).toBeUndefined()
})
