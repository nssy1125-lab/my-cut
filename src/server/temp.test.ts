import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_PID, sweep } from './temp'

/** the number of a program that has finished */
const dead = () => spawnSync(process.execPath, ['-e', '']).pid!
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'mycut-sweep-'))
const folder = (root: string, name: string, app?: number) => {
  mkdirSync(path.join(root, name, 'profile', 'Cache'), { recursive: true })
  writeFileSync(path.join(root, name, 'profile', 'Cache', 'data'), 'x')
  if (app) writeFileSync(path.join(root, name, APP_PID), String(app))
}

describe('sweep', () => {
  it('removes what finished jobs left, old names and new', async () => {
    const root = tmp()
    folder(root, `mycut-cli-${dead()}`)
    folder(root, `mycut-cli-${dead()}-Ab12Cd`, dead())
    expect(await sweep(root)).toBe(2)
    expect(readdirSync(root)).toEqual([])
  })

  it('leaves a job that is still running, or whose app is', async () => {
    const root = tmp()
    folder(root, `mycut-cli-${process.pid}`)
    folder(root, `mycut-cli-${process.pid}-Ab12Cd`)
    folder(root, `mycut-cli-${dead()}-Ef34Gh`, process.pid)
    expect(await sweep(root)).toBe(0)
    expect(readdirSync(root)).toHaveLength(3)
  })

  it('touches no other name', async () => {
    const root = tmp()
    const others = ['mycut-cli-backup', 'mycut-cli-1x', `mycut-cli-${dead()}-toolongname`, `mycut-mcp-${dead()}`, 'mycut-Ab12Cd', `hashlly-cli-${dead()}`]
    for (const n of others) folder(root, n)
    expect(await sweep(root)).toBe(0)
    expect(readdirSync(root).sort()).toEqual([...others].sort())
  })

  it('stops when its time is up', async () => {
    const root = tmp()
    folder(root, `mycut-cli-${dead()}`)
    expect(await sweep(root, 0)).toBe(0)
  })

  it.skipIf(process.platform === 'win32')('removes a link, not what it points to', async () => {
    const root = tmp()
    const mine = tmp()
    writeFileSync(path.join(mine, 'film.mp4'), 'x')
    symlinkSync(mine, path.join(root, `mycut-cli-${dead()}`))
    await sweep(root)
    expect(existsSync(path.join(mine, 'film.mp4'))).toBe(true)
  })

  it('says nothing about a folder that is not there', async () => {
    expect(await sweep(path.join(tmp(), 'nowhere'))).toBe(0)
  })
})
