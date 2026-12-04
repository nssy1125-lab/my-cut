import { expect, test } from 'vitest'
import { newProject, type MediaClip, type Project } from './model'
import { carry, land, rows, shownRows } from './rows'

const clip = (id: string, start: number, dur = 2, asset = 'v'): MediaClip => ({ id, type: 'media', asset, start, dur, in: 0 })
const film = (): Project => {
  const p = newProject('片')
  p.assets = { v: { id: 'v', name: 'v.mp4', kind: 'video', path: 'v.mp4', dur: 60 }, s: { id: 's', name: 's.mp3', kind: 'audio', path: 's.mp3', dur: 60 } }
  return p
}
const shape = (p: Project) => shownRows(p).map((t) => `${t.id.length > 8 ? 'new' : t.id}:${t.clips.map((c) => `${c.id}@${c.start}`)}`)

test('empty rows are not shown', () => {
  expect(shape(film())).toEqual(['main:'])
  const p = film()
  p.tracks.find((t) => t.id === 'sfx')!.muted = true
  expect(shownRows(p).map((t) => t.id)).toEqual(['main', 'sfx'])
})

test('a film let go of on the main row pushes the rest back', () => {
  let p = land(film(), clip('a', 0, 4), { on: 'main' }, 'broll')
  p = land(p, clip('b', 5, 3), { on: 'main' }, 'broll')
  p = land(p, clip('c', 3.5, 1), { on: 'main' }, 'broll')
  expect(shape(p)).toEqual(['main:a@0,c@4,b@5'])
})

test('above the main row it gets a row of its own, and where there is no room another one', () => {
  let p = land(film(), clip('a', 0, 9), { on: 'main' }, 'broll')
  p = land(p, clip('b', 2), { before: 'main' }, 'broll')
  expect(shape(p)).toEqual(['broll:b@2', 'main:a@0'])
  p = land(p, clip('c', 3), { on: 'broll' }, 'broll')
  expect(shape(p).map((x) => x.split(':')[1])).toEqual(['c@3', 'b@2', 'a@0'])
  p = land(p, clip('d', 6), { on: 'broll' }, 'broll')
  expect(p.tracks.find((t) => t.id === 'broll')!.clips.map((c) => c.id)).toEqual(['b', 'd'])
})

test('sound goes under the picture, music and effects apart', () => {
  let p = land(film(), clip('m', 0, 30, 's'), { before: null }, 'music')
  expect(p.tracks.find((t) => t.id === 'music')!.clips).toHaveLength(1)
  p = land(p, clip('x', 1, 1, 's'), { on: 'music' }, 'sfx')
  expect(p.tracks.find((t) => t.id === 'sfx')!.clips).toHaveLength(1)
  expect(rows(p).slice(-2).map((t) => t.id)).toEqual(['music', 'sfx'])
})

test('a clip can be carried off the main row and back', () => {
  let p = land(land(film(), clip('a', 0, 4), { on: 'main' }, 'broll'), clip('b', 4, 4), { on: 'main' }, 'broll')
  p = carry(p, 'a', 1, { before: 'main' })
  expect(shape(p)).toEqual(['broll:a@1', 'main:b@0'])
  p = carry(p, 'a', 0, { on: 'main' })
  expect(shape(p)).toEqual(['main:a@0,b@4'])
})

test('carried over a neighbour it goes one row up; nothing is lost', () => {
  let p = land(land(film(), clip('a', 0, 3), { before: 'main' }, 'broll'), clip('b', 4, 3), { on: 'broll' }, 'broll')
  p = carry(p, 'a', 3, { on: 'broll' })
  expect(shape(p).slice(0, 2).map((x) => x.split(':')[1])).toEqual(['a@3', 'b@4'])
  expect(p.tracks.flatMap((t) => t.clips)).toHaveLength(2)
})
