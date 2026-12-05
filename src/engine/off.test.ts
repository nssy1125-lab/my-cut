import { expect, test } from 'vitest'
import { newProject, split, type MediaClip, type Project } from '../shared/model'

// compose draws text, which needs a canvas; nothing here draws
;(globalThis as Record<string, unknown>).OffscreenCanvas ??= class {
  getContext() {
    return {}
  }
}
const { visible } = await import('./compose')

const clip = (id: string, start: number, off?: boolean): MediaClip => ({ id, type: 'media', asset: 'v', start, dur: 2, in: 0, ...(off ? { off } : {}) })
const film = (): Project => {
  const p = newProject('t')
  const main = p.tracks.find((t) => t.main)!
  main.clips = [clip('a', 0), clip('b', 2, true)]
  return p
}

test('a switched-off clip is not seen', () => {
  const p = film()
  expect(visible(p, 0).map((c) => c.id)).toEqual(['a'])
  expect(visible(p, Math.round(2.5 * p.fps))).toEqual([])
})

test('both halves of a switched-off clip stay off', () => {
  const p = split(film(), 3, ['b'])
  const main = p.tracks.find((t) => t.main)!
  expect(main.clips.filter((c) => c.off).length).toBe(2)
})
