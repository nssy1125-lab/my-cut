import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { builtin } from './store'

it('shows the sounds that come with the app, and nothing when a folder has none', async () => {
  const at = await mkdtemp(path.join(os.tmpdir(), 'mycut-sounds-'))
  try {
    expect(builtin(at)).toEqual([])
    await mkdir(path.join(at, 'music'))
    await mkdir(path.join(at, 'sfx'))
    await writeFile(path.join(at, 'music', 'README.md'), 'x')
    await writeFile(path.join(at, 'sfx', 'pop 弹出.mp3'), 'x')
    expect(builtin(at).map((l) => [l.id, l.kind, l.path])).toEqual([['mycut-sfx', 'sfx', path.join(at, 'sfx')]])
  } finally {
    await rm(at, { recursive: true, force: true })
  }
})
