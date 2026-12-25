import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { newProject, insert } from '../shared/model'
import { linesOf, viewOf, type CutFile } from '../shared/lines'
import { addAsk, asks, dropAsk, listStyles, noteStep, restyle, styleOf } from './asks'
import { sourceOf } from './media'

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'mycut-asks-'))

describe('styles', () => {
  it('takes the name and the line saying what it suits', () => {
    expect(styleOf('x', '# 绿色大字\n\n深绿底。适合**讲工具**的片。\n\n## 做法')).toEqual({ name: '绿色大字', fit: '适合讲工具的片' })
    expect(styleOf('x', '# 剪辑风格 2：黑底、青柠色\n\n教学短片用的整套风格。\n')?.name).toBe('剪辑风格 2')
    expect(styleOf('x', '# 风格 1：精简口播\n')?.name).toBe('风格 1：精简口播')
    expect(styleOf('x', '没有标题')).toBeUndefined()
  })
  it('comes with five styles, each with its page, film and fonts', async () => {
    const got = await listStyles([path.join(import.meta.dirname, '../../styles')])
    const own = got.filter((s) => ['clean-talk', 'style-2', 'red-glass', 'editorial-grid', 'lifestyle'].includes(s.id))
    expect(own.map((s) => /^风格 (\d+)/.exec(s.name)?.[1])).toEqual(['1', '2', '3', '8', '9'])
    for (const s of own) {
      expect(s.demo).toBeTruthy()
      expect(existsSync(path.join(path.dirname(s.page), 'fonts/OFL.txt'))).toBe(true)
    }
  })
  it('lists only installed ones, his own copy first', async () => {
    const mine = tmp()
    const app = tmp()
    for (const [dir, id, name] of [[mine, 'a', '我的'], [app, 'a', '内建'], [app, 'b', '另一个']]) {
      mkdirSync(path.join(dir, id), { recursive: true })
      writeFileSync(path.join(dir, id, 'README.md'), `# ${name}\n`)
    }
    mkdirSync(path.join(app, 'no-readme'))
    const got = await listStyles([mine, app])
    expect(got.map((s) => s.id).sort()).toEqual(['a', 'b'])
    expect(got.find((s) => s.id === 'a')?.name).toBe('我的')
  })
})

describe('asks', () => {
  const style = { id: 'g', name: '绿色大字', fit: '', page: '/x/README.md', input: 'talk' as const, size: '1080x1920' }
  it('waits, moves on, and is done', async () => {
    const d = tmp()
    await noteStep(d, '1', '上字幕')
    expect(asks(d)).toEqual([])
    await addAsk(d, '1', style)
    expect(asks(d)[0].state).toBe('waiting')
    await noteStep(d, '1', '上字幕')
    expect(asks(d)[0]).toMatchObject({ state: 'doing', step: '上字幕' })
    await noteStep(d, '1', '剪好了', { done: true, out: '/a.mp4' })
    await noteStep(d, '1', '检查画面', { keepDone: true })
    expect(asks(d)[0]).toMatchObject({ state: 'done', out: '/a.mp4' })
    await dropAsk(d, '1')
    expect(asks(d)).toEqual([])
  })
  it('another look keeps only the talking, and leaves the old timeline as it was', () => {
    let p = newProject('片')
    p = { ...p, assets: { v: { id: 'v', type: 'video', name: 'v.mp4', path: 'v.mp4', dur: 10, width: 1080, height: 1920 } as never } }
    p = insert(p, 'main', { id: 'main-v', type: 'media', asset: 'v', start: 0, in: 0, dur: 5, scale: 1.2 } as never)
    p = insert(p, 'main', { id: 'snd-black', type: 'media', asset: 'v', start: 5, in: 0, dur: 1 } as never)
    p = insert(p, 'titles', { id: 't', type: 'text', text: '大字', start: 0, dur: 1 } as never)
    const before = JSON.stringify(viewOf(p as CutFile, linesOf(p as CutFile)[0].id).tracks)
    const x = restyle(p as CutFile, linesOf(p as CutFile)[0].id, '白纸黑格')
    const now = viewOf(x.file, x.line.id)
    expect(now.tracks.flatMap((t) => t.clips.map((c) => c.id))).toHaveLength(1)
    expect(now.tracks.find((t) => t.main)!.clips[0]).not.toHaveProperty('scale')
    expect(JSON.stringify(viewOf(x.file, linesOf(x.file)[0].id).tracks)).toBe(before)
  })
})

describe('renamed built-in songs', () => {
  it('still plays in a project that has the old file name', () => {
    const music = path.join(tmp(), 'music')
    mkdirSync(music)
    writeFileSync(path.join(music, 'Eat 120bpm.mp3'), '')
    expect(sourceOf('/', { path: path.join(music, 'Eat 96bpm.mp3') } as never)).toBe(path.join(music, 'Eat 120bpm.mp3'))
    expect(sourceOf('/', { path: '/his/own/Eat 96bpm.mp3' } as never)).toBe(path.resolve('/his/own/Eat 96bpm.mp3'))
  })
})
