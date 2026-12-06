import { expect, test } from 'vitest'
import { addLine, dropLine, findLine, linesOf, putView, renameLine, resize, viewOf, type CutFile } from './lines'
import { check, insert, newProject, type Asset, type Project } from './model'

const film = (id: string): Asset => ({ id, name: `${id}.mp4`, kind: 'video', path: `${id}.mp4`, dur: 20, width: 1080, height: 1920 })
const clip = (asset: string, id = 'c1') => ({ id, type: 'media' as const, asset, start: 0, in: 0, dur: 4 })
const start = (): Project => insert({ ...newProject('片'), assets: { a1: film('a1'), b1: film('b1') } }, 'main', clip('a1'))

test('one timeline is saved as it always was', () => {
  const p = start()
  expect(linesOf(p)).toEqual([{ id: '1', name: '时间线01' }])
  expect(viewOf(p, '1')).toEqual(p)
  expect(putView(p, '1', p, true)).toEqual(p)
  expect('timeline' in putView(p, '1', p, true)).toBe(false)
})

test('a copy is its own film', () => {
  const { file, line } = addLine(start(), { from: '1', name: '钩子 B' })
  expect(linesOf(file).map((l) => l.name)).toEqual(['时间线01', '钩子 B'])
  const b = viewOf(file, line.id)
  const changed = putView(file, line.id, { ...b, tracks: b.tracks.map((t) => ({ ...t, clips: [] })), name: '新名字' }, true)
  expect(viewOf(changed, '1').tracks[0].clips).toHaveLength(1)
  expect(viewOf(changed, line.id).tracks[0].clips).toHaveLength(0)
  expect(viewOf(changed, '1').name).toBe('新名字')
  expect(findLine(changed, '钩子 B')?.id).toBe('2')
  expect(findLine(changed, '没有')).toBeUndefined()
  expect(check(viewOf(changed, '2'))).toEqual([])
})

test('an empty one has the look but nothing on it', () => {
  const p = { ...start(), cover: 2, notes: [{ id: 'n', t: 1, text: 'x' }] }
  const v = viewOf(addLine(p, {}).file, '2')
  expect(v.tracks.every((t) => !t.clips.length)).toBe(true)
  expect(v.styles).toEqual(p.styles)
  expect([v.cover, v.notes.length]).toEqual([undefined, 0])
  expect(Object.keys(v.assets)).toEqual(['a1', 'b1'])
})

test('files used by another timeline cannot be thrown out', () => {
  const { file } = addLine(start(), {})
  const v = viewOf(file, '2')
  expect(Object.keys(putView(file, '2', { ...v, assets: {} }, true).assets)).toEqual(['a1'])
  // somebody added a file while this view was open
  const more: CutFile = { ...file, assets: { ...file.assets, c1: film('c1') } }
  expect(Object.keys(putView(more, '2', v, false).assets)).toEqual(['a1', 'b1', 'c1'])
})

test('names stay apart, and the first one can go', () => {
  let f: CutFile = addLine(addLine(start(), { from: '1' }).file, { from: '1' }).file
  expect(linesOf(f).map((l) => l.name)).toEqual(['时间线01', '时间线02', '时间线03'])
  expect(renameLine(f, '2', '时间线03')).toBe(f)
  f = renameLine(renameLine(f, '1', '钩子 A'), '2', '钩子 B')
  f = dropLine(f, '1')
  expect(linesOf(f)).toEqual([{ id: '2', name: '钩子 B' }, { id: '3', name: '时间线03' }])
  expect(viewOf(f, '2').tracks[0].clips).toHaveLength(1)
  f = dropLine(f, '3')
  expect(linesOf(f)).toHaveLength(1)
  expect(dropLine(f, '2')).toBe(f)
  expect(addLine(f, {}).line.id).toBe('3')
})

test('another shape keeps everything in the picture', () => {
  let p = insert(start(), 'titles', { id: 't', type: 'text', text: '大', start: 0, dur: 2, style: 'title', y: -900 })
  p = resize(p, 1920, 1080)
  const c = p.tracks.find((t) => t.main)!.clips[0]
  expect(c).toMatchObject({ fit: 'contain', backdrop: 'blur' })
  expect((p.tracks.find((t) => t.id === 'titles')!.clips[0] as { y?: number }).y ?? 0).toBe(-420)
  expect(p.styles.caption.y).toBe(370)
  expect(check(p)).toEqual([])
  const square = resize(start(), 1080, 1080)
  expect(square.tracks[0].clips[0]).not.toHaveProperty('fit')
})
