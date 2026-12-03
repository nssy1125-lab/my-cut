import { describe, expect, it } from 'vitest'
import { levelOf } from './level'
import { captionsFromWords, check, cutRange, cutRanges, detachAudio, duration, end, findClip, insert, move, newProject, pauseCuts, remove, setSpeed, split, spoken, trim, wordCuts, type MediaClip, type Project, type TextClip, type Word } from './model'

const clip = (id: string, start: number, dur: number, inn = 0, asset = 'v'): MediaClip => ({ id, type: 'media', asset, start, dur, in: inn })
const text = (id: string, start: number, dur: number, t = 'hi'): TextClip => ({ id, type: 'text', text: t, start, dur, style: 'caption' })

function film(): Project {
  const p = newProject('t')
  p.assets = {
    v: { id: 'v', name: 'a.mp4', kind: 'video', path: 'a.mp4', dur: 60, hasAudio: true },
    m: { id: 'm', name: 'm.mp3', kind: 'audio', path: 'm.mp3', dur: 100 },
    s: { id: 's', name: 's.mp3', kind: 'audio', path: 's.mp3', dur: 3 },
  }
  const put = (t: string, ...c: (MediaClip | TextClip)[]) => (p.tracks.find((x) => x.id === t)!.clips = c)
  put('main', clip('a', 0, 4, 10), clip('b', 4, 4, 20), clip('c', 8, 4, 30))
  put('captions', text('t1', 1, 1), text('t2', 4.5, 1), text('t3', 9, 1))
  put('music', clip('mu', 0, 12, 0, 'm'))
  put('sfx', clip('fx', 3.5, 1, 0, 's'))
  return p
}
const at = (p: Project, id: string) => {
  const c = findClip(p, id)?.clip
  return c && [c.start, c.dur]
}

describe('cutting', () => {
  it('a range comes out of every track except music, and later things move forward', () => {
    const p = cutRange(film(), 3, 5)
    expect(check(p)).toEqual([])
    const main = p.tracks[0].clips as MediaClip[]
    expect(main.map((c) => [c.start, c.dur, c.in])).toEqual([[0, 3, 10], [3, 3, 21], [6, 4, 30]])
    expect(at(p, 't1')).toEqual([1, 1])
    expect(at(p, 't2')).toEqual([3, 0.5])
    expect(at(p, 't3')).toEqual([7, 1])
    expect(at(p, 'mu')).toEqual([0, 12])
    expect(at(p, 'fx')).toBeUndefined() // wholly inside
    expect(duration(p)).toBe(10)
  })
  it('a cut inside one clip leaves two pieces that still match the source', () => {
    const p = cutRange(film(), 1, 2)
    expect((p.tracks[0].clips as MediaClip[]).map((c) => [c.start, c.dur, c.in])).toEqual([[0, 1, 10], [1, 2, 12], [3, 4, 20], [7, 4, 30]])
    expect(new Set(p.tracks[0].clips.map((c) => c.id)).size).toBe(4)
  })
  it('several ranges give the same as one after the other from the back', () => {
    const p = film()
    expect(cutRanges(p, [[1, 2], [5, 6], [1.5, 2.5]])).toMatchObject({ tracks: [{ clips: [{ start: 0, dur: 1 }, { start: 1, dur: 1.5 }, { start: 2.5 }, {}, {}] }, {}, {}, {}, {}, {}] })
  })
  it('a sound effect that began before the cut plays on; speech on a sound track is cut', () => {
    let p = cutRange(film(), 4, 6)
    expect(at(p, 'fx')).toEqual([3.5, 1])
    p = detachAudio(film(), 'b')
    const voice = p.tracks.flatMap((t) => (t.kind === 'audio' ? t.clips : [])).find((c) => c.type === 'media' && c.asset === 'v')!
    expect(voice).toMatchObject({ start: 4, dur: 4, in: 20 })
    expect(findClip(p, 'b')!.clip).toMatchObject({ muted: true })
    p = cutRange(p, 5, 6)
    const parts = findClip(p, voice.id)!.track.clips as MediaClip[]
    expect(parts.filter((c) => c.asset === 'v').map((c) => [c.start, c.dur, c.in])).toEqual([[4, 1, 20], [5, 2, 22]])
  })
  it('locked tracks do not change', () => {
    const p = film()
    p.tracks[2].locked = true
    expect(cutRange(p, 0, 3).tracks[2]).toBe(p.tracks[2])
    expect(remove(p, ['t1']).tracks[2]).toBe(p.tracks[2])
  })
})

describe('editing clips', () => {
  it('split then delete the second half closes the hole', () => {
    let p = split(film(), 5)
    expect(p.tracks[0].clips).toHaveLength(4)
    p = remove(p, [p.tracks[0].clips[2].id])
    expect(p.tracks[0].clips.map((c) => [c.start, c.dur])).toEqual([[0, 4], [4, 1], [5, 4]])
    expect(check(p)).toEqual([])
  })
  it('trimming the main track moves the rest, and never past the source', () => {
    let p = trim(film(), 'a', 'r', 3)
    expect(at(p, 'b')).toEqual([3, 4])
    expect(at(p, 't3')).toEqual([8, 1])
    p = trim(p, 'a', 'r', 5)
    expect(at(p, 'b')).toEqual([5, 4])
    p = trim(film(), 'b', 'l', 5)
    expect(p.tracks[0].clips[1]).toMatchObject({ id: 'b', start: 4, dur: 3, in: 21 })
    p = trim(film(), 'a', 'l', -30)
    expect(findClip(p, 'a')!.clip).toMatchObject({ start: 0, dur: 14, in: 0 })
    expect(check(p)).toEqual([])
    p = trim(film(), 'c', 'r', 999)
    expect(end(findClip(p, 'c')!.clip)).toBe(38) // 60 s of source, from 30
  })
  it('trimming elsewhere stops at the neighbour', () => {
    expect(at(trim(film(), 't1', 'r', 20), 't1')).toEqual([1, 3.5])
    expect(at(trim(film(), 't2', 'l', 0), 't2')).toEqual([2, 3.5])
  })
  it('reordering the main track takes the captions along', () => {
    const p = move(film(), 'c', 0)
    expect(p.tracks[0].clips.map((c) => [c.id, c.start])).toEqual([['c', 0], ['a', 4], ['b', 8]])
    expect(at(p, 't3')).toEqual([1, 1])
    expect(at(p, 't1')).toEqual([5, 1])
    expect(check(p)).toEqual([])
  })
  it('inserting on the main track makes room; elsewhere it finds a free place', () => {
    let p = insert(film(), 'main', clip('n', 3.9, 2, 0))
    expect(p.tracks[0].clips.map((c) => c.id)).toEqual(['a', 'n', 'b', 'c'])
    expect(at(p, 't2')).toEqual([6.5, 1])
    p = insert(film(), 'captions', text('n', 1.2, 1))
    expect(at(p, 'n')).toEqual([2, 1])
    expect(check(p)).toEqual([])
  })
  it('a main clip moved up becomes an overlay and the hole closes', () => {
    const p = move(film(), 'b', 1, 'broll')
    expect(p.tracks[0].clips.map((c) => c.id)).toEqual(['a', 'c'])
    expect(at(p, 'b')).toEqual([1, 4])
  })
  it('speed changes the length, not the piece of source', () => {
    const p = setSpeed(film(), 'a', 2)
    expect(at(p, 'a')).toEqual([0, 2])
    expect(at(p, 'b')).toEqual([2, 4])
    expect(at(p, 't3')).toEqual([7, 1])
    expect(check(p)).toEqual([])
  })
})

describe('transcript', () => {
  const words: Word[] = [
    { w: '大', s: 10.2, e: 10.4 }, { w: '家', s: 10.4, e: 10.6 }, { w: '好，', s: 10.6, e: 10.9 },
    { w: '呃', s: 11.5, e: 11.8 },
    { w: ' GPT', s: 12.4, e: 12.8 }, { w: ' Image', s: 12.8, e: 13.2 }, { w: '很', s: 13.2, e: 13.4 }, { w: '强', s: 13.4, e: 13.7 },
    { w: '外', s: 15, e: 15.2 }, { w: '面', s: 20.5, e: 20.8 },
  ]
  it('follows the cuts', () => {
    const s = spoken(film(), { v: words })
    expect(s.map((w) => w.w.trim())).toEqual(['大', '家', '好，', '呃', 'GPT', 'Image', '很', '强', '面'])
    expect(s[0].ts).toBeCloseTo(0.2)
    expect(s.at(-1)!.ts).toBeCloseTo(4.5)
  })
  it('deleting a word cuts it and its pause, not its neighbours', () => {
    const p = film()
    const s = spoken(p, { v: words })
    const cuts = wordCuts(s, new Set([3]))
    expect(cuts).toHaveLength(1)
    const after = cutRanges(p, cuts)
    const s2 = spoken(after, { v: words })
    expect(s2.map((w) => w.w.trim())).toEqual(['大', '家', '好，', 'GPT', 'Image', '很', '强', '面'])
    const gpt = s2[3]
    expect(gpt.te - gpt.ts).toBeCloseTo(0.4, 1)
    expect(check(after)).toEqual([])
  })
  it('long pauses become short ones', () => {
    const p = film()
    const after = cutRanges(p, pauseCuts(p, spoken(p, { v: words }), 0.4, 0.1))
    const s = spoken(after, { v: words })
    for (let i = 1; i < s.length; i++) expect(s[i].ts - s[i - 1].te).toBeLessThan(0.17)
    expect(s).toHaveLength(9)
  })
  it('captions: short lines, latin words keep their space, no overlap', () => {
    const p = film()
    const c = captionsFromWords(p, spoken(p, { v: words }))
    expect(c.map((x) => x.text)).toEqual(['大家好', '呃', 'GPT Image很强', '面'])
    p.tracks[2].clips = c
    expect(check(p)).toEqual([])
  })
})

describe('real speech', () => {
  const talk = (t: string, step = 0.15): Word[] => t.split('|').map((w, i) => ({ w, s: 4 + i * step, e: 4 + (i + 1) * step }))
  const lines = (t: string) => {
    const p = newProject('t')
    p.assets = { v: { id: 'v', name: 'a.mp4', kind: 'video', path: 'a.mp4', dur: 60, hasAudio: true } }
    p.tracks[0].clips = [clip('a', 0, 60)]
    const c = captionsFromWords(p, spoken(p, { v: talk(t) }))
    p.tracks[2].clips = c
    expect(check(p)).toEqual([])
    return c.map((x) => x.text)
  }
  it('a caption never ends inside a word', () => {
    const a = lines('告诉|你的|AI|用|Blender|搭|建|你要|的|场|景')
    expect(a.join('')).toBe('告诉你的AI用Blender搭建你要的场景')
    expect(a.some((x) => x.endsWith('搭') || x.startsWith('建'))).toBe(false)
    const b = lines('全部|你|自由|发挥|第三|步|把|视频|的|prompt|写|出来|在|同一个|chat')
    expect(b).toContain('全部你自由发挥')
    expect(b.some((x) => x.endsWith('第三') || x === '步')).toBe(false)
  })
  it('the silence before and after speech is a pause too, but a clip without speech is not', () => {
    const p = film()
    p.tracks[0].clips = [{ ...clip('x', 0, 3, 40), muted: true }, clip('a', 3, 10, 0)]
    const said = spoken(p, { v: [{ w: '你好', s: 4, e: 5 }, { w: '再见', s: 5.1, e: 6 }] })
    const cuts = pauseCuts(p, said)
    expect(cuts).toHaveLength(2)
    expect(cuts[0][0]).toBeCloseTo(3.06)
    expect(cuts[0][1]).toBeCloseTo(6.94)
    expect(cuts[1][1]).toBe(13)
  })
})

describe('check', () => {
  it('says what is wrong in a file written by hand', () => {
    const p = film()
    p.tracks[0].clips[1].start = 4.5
    ;(p.tracks[2].clips[0] as TextClip).hl = '没有的字'
    ;(p.tracks[0].clips[2] as MediaClip).in = 58
    p.tracks[1].clips = [clip('z', 1.011, 1, 0, 'nope')]
    const bad = check(p).join('\n')
    for (const s of ['空隙', '高亮', '超出素材长度', '整帧', '找不到素材']) expect(bad).toContain(s)
  })
})

it('after a reorder nothing on another track overlaps', () => {
  const p = film()
  p.tracks.find((t) => t.id === 'captions')!.clips = [text('x', 0, 0.5), text('y', 7.8, 0.5)]
  const moved = move(p, 'b', 0)
  expect(moved.tracks[0].clips[0].id).toBe('b')
  expect(check(moved)).toEqual([])
  expect(at(moved, 'y')).toEqual([3.8, 0.2])
})

describe('levels', () => {
  const p = () => {
    const x = film()
    x.assets.v.speech = true
    return x
  }
  const track = (x: Project, id: string) => x.tracks.find((t) => t.id === id)!
  it('talking and music come to their loudness; sound effects stay as they are', () => {
    const x = p()
    expect(levelOf(x, track(x, 'main'), 'v', { lufs: -23.5 })).toBe(9.5)
    expect(levelOf(x, track(x, 'music'), 'm', { lufs: -7.1 })).toBe(-12.3)
    expect(levelOf(x, track(x, 'sfx'), 's', { lufs: -20 })).toBe(0)
    expect(levelOf(x, track(x, 'main'), 'v', undefined)).toBe(0)
  })
  it('a song counts by the part that is used, however it is cut up', () => {
    const x = p()
    const rms = [...Array(5000).fill(25), ...Array(5000).fill(100)] // 12 dB louder after 50 s
    const a = levelOf(x, track(x, 'music'), 'm', { lufs: -10, rms })
    expect(a).toBeGreaterThan(-1)
    track(x, 'music').clips = [clip('m1', 0, 5, 0, 'm'), clip('m2', 5, 7, 5, 'm')]
    expect(levelOf(x, track(x, 'music'), 'm', { lufs: -10, rms })).toBe(a)
  })
  it('an older project plays as it did', () => {
    const x = p()
    x.audio = { duck: 8, loudness: -14 }
    expect(levelOf(x, track(x, 'main'), 'v', { lufs: -30 })).toBe(0)
    expect(levelOf(x, track(x, 'music'), 'm', { lufs: -7 })).toBe(0)
  })
})
