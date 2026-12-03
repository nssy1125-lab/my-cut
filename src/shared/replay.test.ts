import { describe, expect, it } from 'vitest'
import { newProject, duration, check, type Clip, type Project } from './model'
import { momentAt, replay } from './replay'

const film = (): Project => {
  const p = newProject('片')
  p.assets.raw = { id: 'raw', name: 'raw', file: 'raw.mp4', kind: 'video', dur: 20, w: 1080, h: 1920, audio: true, speech: true } as never
  p.assets.b = { id: 'b', name: 'b', file: 'b.mp4', kind: 'video', dur: 5, w: 1080, h: 1920 } as never
  const put = (id: string, ...clips: Clip[]) => void p.tracks.find((t) => t.id === id)!.clips.push(...clips)
  put('main', { id: 'm1', type: 'media', asset: 'raw', start: 0, dur: 4, in: 1 }, { id: 'm2', type: 'media', asset: 'raw', start: 4, dur: 6, in: 8, scale: 1.2, color: { contrast: 20 } })
  put('captions', { id: 'c1', type: 'text', text: '一', start: 0, dur: 2, style: 'caption' }, { id: 'c2', type: 'text', text: '二', start: 2, dur: 2, style: 'caption' })
  put('broll', { id: 'b1', type: 'media', asset: 'b', start: 3, dur: 2, in: 0 })
  put('titles', { id: 't1', type: 'text', text: '大', start: 0, dur: 1, style: 'title' })
  return p
}

describe('replay', () => {
  const p = film()
  const kept = JSON.stringify(p)
  const list = replay(p, 30)
  it('starts with the whole recording and ends with the film', () => {
    expect(list[0].p.tracks.flatMap((t) => t.clips)).toHaveLength(1)
    expect(duration(list[0].p)).toBeGreaterThan(19.9)
    expect(Object.keys(list[0].p.assets)).toEqual(['raw'])
    expect(list.at(-1)!.p.tracks).toEqual(p.tracks)
    expect(list.at(-1)!.at).toBe(30)
    expect(JSON.stringify(p)).toBe(kept)
  })
  it('never shows an impossible timeline, and times only go forward', () => {
    for (const m of list) expect(check(m.p)).toEqual([])
    list.forEach((m, i) => i && expect(m.at).toBeGreaterThan(list[i - 1].at))
  })
  it('marks each piece before it goes', () => {
    const gone = list.filter((m) => m.phase === 'cut' && m.sel.length)
    expect(gone).toHaveLength(3)
    expect(gone.map((m) => Math.round(m.p.tracks.find((t) => t.main)!.clips.find((c) => c.id === m.sel[0])!.dur))).toEqual([1, 3, 6])
  })
  it('has every step, and the same step gives the same project', () => {
    expect([...new Set(list.map((m) => m.phase))]).toEqual(['raw', 'words', 'cut', 'captions', 'broll', 'titles', 'look', 'done'])
    expect(momentAt(list, 12).p).toBe(momentAt(list, 12.001).p)
    expect(momentAt(list, 99)).toBe(list.at(-1))
  })
  it('an empty project has nothing to show', () => expect(replay(newProject('x'), 30)).toEqual([]))
})
