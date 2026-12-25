import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const HOME = vi.hoisted(() => (process.env.MYCUT_HOME = `${process.env.TMPDIR ?? process.env.TEMP ?? '/tmp'}/mycut-update-home-${process.pid}`))
import { built, newer, newerToday, pull, updateNow, Updater, type Built } from './update'
import { working } from './temp'

const git = (at: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...a], { cwd: at, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
const save = (at: string, f: string, text: string) => (writeFileSync(path.join(at, f), text), git(at, 'add', '-A'), git(at, 'commit', '-qm', text), git(at, 'rev-parse', 'HEAD'))

let online: string
let mine: string
let b: Built
beforeEach(() => {
  rmSync(HOME, { recursive: true, force: true })
  const at = mkdtempSync(path.join(os.tmpdir(), '更新 测试-'))
  online = path.join(at, 'online')
  mine = path.join(at, '我的 my-cut')
  mkdirSync(online)
  git(online, 'init', '-q', '-b', 'main')
  save(online, 'a.txt', 'one')
  git(at, 'clone', '-q', online, mine)
  b = { commit: git(mine, 'rev-parse', 'HEAD'), from: mine, node: '' }
})

describe('a newer version', () => {
  it('is found when there is one, and pulled', async () => {
    expect(await newer(b)).toBe(null)
    const c = save(online, 'a.txt', 'two')
    expect(await newer(b)).toBe(c)
    await pull(b)
    expect(readFileSync(path.join(mine, 'a.txt'), 'utf8')).toBe('two')
    // downloaded but not built yet: still new to the app that is running
    expect(await newer(b)).toBe(c)
    expect(await newer({ ...b, commit: c })).toBe(null)
  })
  it('is never offered to a version with work of its own', async () => {
    const own = save(mine, 'mine.txt', 'my own')
    save(online, 'a.txt', 'two')
    expect(await newer({ ...b, commit: own })).toBe(null)
    // the app is the plain one, the folder is not
    expect(await newer(b)).toBe(null)
    expect(await updateNow({ ...b, commit: own }, () => {})).toBe(false)
    expect(git(mine, 'rev-parse', 'HEAD')).toBe(own)
  })
  it('leaves a changed file alone and says what to do', async () => {
    save(online, 'a.txt', 'two')
    writeFileSync(path.join(mine, 'a.txt'), 'changed by hand')
    await expect(pull(b)).rejects.toThrow(/帮我更新 MY CUT/)
    expect(readFileSync(path.join(mine, 'a.txt'), 'utf8')).toBe('changed by hand')
  })
  it('is no trouble without a connection', async () => {
    save(online, 'a.txt', 'two')
    rmSync(online, { recursive: true, force: true })
    expect(await newer(b)).toBe(null)
    await expect(pull(b)).rejects.toThrow('网络')
  })
  it('is asked for twice a day, however many chats are open', async () => {
    const now = Date.now()
    expect(await newerToday(b, now)).toBe(null)
    const c = save(online, 'a.txt', 'two')
    expect(await newerToday(b, now + 3_600_000)).toBe(null)
    expect(await newerToday(b, now + 13 * 3_600_000)).toBe(c)
    // after the update the old answer does not count
    expect(await newerToday({ ...b, commit: c }, now + 13.1 * 3_600_000)).toBe(null)
  })
  it('knows where it came from only when it was built from a clone', () => {
    const dist = mkdtempSync(path.join(os.tmpdir(), 'dist-'))
    expect(built(dist)).toBe(null)
    writeFileSync(path.join(dist, 'built.json'), JSON.stringify(b))
    expect(built(dist)).toEqual(b)
    writeFileSync(path.join(dist, 'built.json'), JSON.stringify({ ...b, from: online + '-gone' }))
    expect(built(dist)).toBe(null)
    writeFileSync(path.join(dist, 'built.json'), JSON.stringify({ ...b, commit: '' }))
    expect(built(dist)).toBe(null)
  })
  it('shows in the window, and what goes wrong is told there', async () => {
    const quit = vi.fn()
    const u = new Updater(b, { quit, busy: async () => false })
    await u.look()
    expect(u.news.state).toBe('none')
    await expect(u.start()).rejects.toThrow('现在没有新版')
    save(online, 'a.txt', 'two')
    await u.look()
    expect(u.news.state).toBe('new')
    await expect(u.reopen()).rejects.toThrow('还没准备好')
    writeFileSync(path.join(mine, 'a.txt'), 'changed by hand')
    await u.start()
    expect(u.news.state).toBe('working')
    await vi.waitFor(() => expect(u.news.state).toBe('failed'), 15_000)
    expect(u.news.note).toContain('没有动到它们')
    expect(quit).not.toHaveBeenCalled()
  })
  it('waits for a film that is being exported', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'busy-'))
    expect(await working(tmp)).toBe(false)
    mkdirSync(path.join(tmp, 'mycut-cli-999999999-abcdef'))
    expect(await working(tmp)).toBe(false)
    mkdirSync(path.join(tmp, `mycut-cli-${process.pid}-abcdef`))
    expect(await working(tmp)).toBe(true)
  })
}, 60_000)
