// Show how a film was made: from the untouched recording to the finished timeline,
// one change after the other. It is put together from the finished project, so it
// works for every film; nothing is saved.

import { duration, end, isMedia, isText, q, speedOf, type Asset, type Clip, type MediaClip, type Project, type Track } from './model'

export type Phase = 'raw' | 'words' | 'cut' | 'captions' | 'broll' | 'titles' | 'sound' | 'look' | 'done'
export interface Moment {
  /** seconds into the replay */
  at: number
  phase: Phase
  p: Project
  /** where the playhead is */
  t: number
  sel: string[]
  /** how many seconds of film fill the timeline */
  span: number
  say: string
  note: string
}

const WEIGHT: Record<Phase, number> = { raw: 6, words: 9, cut: 27, captions: 17, broll: 12, titles: 12, sound: 8, look: 9, done: 0 }
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const plain = (c: MediaClip): MediaClip => {
  const { color: _c, scale: _s, zoomTo: _z, x: _x, y: _y, rot: _r, ...rest } = c
  return rest
}

export function replay(film: Project, seconds: number): Moment[] {
  const main = film.tracks.find((t) => t.main)
  if (!main?.clips.length) return []
  const pieces = [...main.clips].sort((a, b) => a.start - b.start).filter(isMedia)
  const talks = pieces.some((c) => film.assets[c.asset]?.speech)
  const isRaw = (c: MediaClip) => (talks ? !!film.assets[c.asset]?.speech : film.assets[c.asset]?.kind === 'video')
  const raws = [...new Set(pieces.filter(isRaw).map((c) => c.asset))]
  const other = film.tracks.filter((t) => !t.main && !t.hidden && t.clips.length)
  const usedBy = (tracks: Track[]) => new Set(tracks.flatMap((t) => t.clips.filter(isMedia).map((c) => c.asset)))

  /** the project with only these clips; tracks that are still empty stay, so the rows do not jump */
  const shown = new Map<string, Clip[]>()
  const build = (): Project => {
    const tracks = film.tracks.map((t) => ({ ...t, clips: shown.get(t.id) ?? [] }))
    const used = usedBy(tracks)
    const assets: Record<string, Asset> = {}
    for (const [id, a] of Object.entries(film.assets)) if (used.has(id) || raws.includes(id)) assets[id] = a
    return { ...film, assets, tracks, notes: [] }
  }

  /** `slow`: how much longer than the others in its part this one stays */
  type Beat = Omit<Moment, 'at'> & { slow?: number }
  const beats: Beat[][] = []
  let now: Beat[] = []
  const phase = () => {
    if (now.length) beats.push(now)
    now = []
  }

  // ---- the recording
  const pos = new Map(raws.map((id) => [id, 0]))
  const lay = (done: MediaClip[], gap?: [string, number, number]): Clip[] => {
    let t = 0
    const out: Clip[] = []
    const put = (c: MediaClip) => {
      const dur = q(film, c.dur)
      if (dur < 2 / film.fps) return
      out.push({ ...c, start: q(film, t), dur })
      t = q(film, t + dur)
    }
    done.forEach(put)
    for (const id of raws) {
      let from = pos.get(id)!
      if (gap && gap[0] === id) {
        put({ id: `gone-${id}`, type: 'media', asset: id, start: 0, in: gap[1], dur: gap[2] - gap[1] })
        from = gap[2]
      }
      put({ id: `raw-${id}`, type: 'media', asset: id, start: 0, in: from, dur: Math.max(0, film.assets[id].dur - from - 1 / film.fps) })
    }
    return out
  }
  shown.set(main.id, lay([]))
  const raw = build()
  const long = duration(raw)
  const short = duration(film)
  const span = Math.max(long, short)
  now.push({ phase: 'raw', p: raw, t: 0, sel: [], span, say: '原片', note: clock(long) })
  now.push({ phase: 'raw', p: raw, t: long * 0.3, sel: [], span, say: '原片', note: clock(long) })
  phase()
  if (talks) {
    now.push({ phase: 'words', p: raw, t: 0, sel: [], span, say: '听写每一个字', note: clock(long) })
    now.push({ phase: 'words', p: raw, t: long * 0.98, sel: [], span, say: '听写每一个字', note: clock(long) })
    phase()
  }

  // ---- the cut
  const done: MediaClip[] = []
  let n = 0
  const drop = (id: string, a: number, b: number) => {
    shown.set(main.id, lay(done, [id, a, b]))
    const p = build()
    const gone = p.tracks.find((t) => t.main)!.clips.find((c) => c.id === `gone-${id}`)
    pos.set(id, b)
    if (!gone) return
    n++
    const say = '剪掉停顿和讲错的'
    now.push({ phase: 'cut', p, t: gone.start, sel: [gone.id], span, say, note: `${n} 刀，${clock(duration(p))}`, slow: 1 + Math.min(4, (b - a) / 3) })
    shown.set(main.id, lay(done))
    const after = build()
    now.push({ phase: 'cut', p: after, t: Math.min(gone.start, duration(after)), sel: [], span, say, note: `${n} 刀，${clock(duration(after))}` })
  }
  for (const c of pieces) {
    if (isRaw(c)) {
      const at = pos.get(c.asset)!
      if (c.in > at + 1.5 / film.fps) drop(c.asset, at, c.in)
      pos.set(c.asset, Math.max(at, c.in + c.dur * speedOf(c)))
    }
    done.push(plain(c))
  }
  for (const id of raws) if (film.assets[id].dur - pos.get(id)! > 2.5 / film.fps) drop(id, pos.get(id)!, film.assets[id].dur)
  shown.set(main.id, pieces.map(plain))
  const cut = build()
  now.push({ phase: 'cut', p: cut, t: 0, sel: [], span: short, say: '剪掉停顿和讲错的', note: `${n} 刀，${clock(short)}` })
  phase()

  // ---- everything that is laid on top, clip by clip
  const add = (ph: Phase, tracks: Track[], say: string, unit: string) => {
    const clips = tracks.flatMap((t) => t.clips.map((c) => ({ t, c }))).sort((a, b) => a.c.start - b.c.start)
    clips.forEach(({ t, c }, i) => {
      shown.set(t.id, [...(shown.get(t.id) ?? []), c])
      now.push({ phase: ph, p: build(), t: c.start + Math.min(c.dur * 0.6, 1.2), sel: ph === 'captions' ? [] : [c.id], span: short, say, note: `${i + 1} ${unit}` })
    })
    phase()
  }
  const isCaption = (t: Track) => t.kind === 'text' && t.clips.filter((c) => isText(c) && (c.style ?? 'caption').startsWith('caption')).length * 2 > t.clips.length
  const fx = (t: Track) => t.kind === 'video' && /特效|动效|fx|抠像|cutout/i.test(`${t.name} ${t.id}`)
  add('captions', other.filter(isCaption), '上字幕', '条')
  add('broll', other.filter((t) => t.kind === 'video' && !fx(t)), '放 B-roll', '段')
  add('titles', other.filter((t) => (t.kind === 'text' && !isCaption(t)) || fx(t)), '加大字和特效', '个')
  add('sound', other.filter((t) => t.kind === 'audio').sort((a, b) => +!!a.music - +!!b.music), '音效和音乐', '段')

  // ---- close-ups, then colour
  const moved = pieces.filter((c) => (c.scale ?? 1) !== 1 || (c.zoomTo ?? 1) !== 1 || c.x || c.y || c.rot)
  const set = new Set<string>()
  const tint = (u: number) => pieces.map((c) => ({ ...(set.has(c.id) ? { ...c, color: undefined } : plain(c)), ...(c.color && u > 0 ? { color: Object.fromEntries(Object.entries(c.color).map(([k, v]) => [k, Math.round((v ?? 0) * u)])) } : {}) }))
  for (const c of moved) {
    set.add(c.id)
    shown.set(main.id, tint(0))
    now.push({ phase: 'look', p: build(), t: c.start + c.dur * 0.7, sel: [c.id], span: short, say: '推近、调色', note: `${set.size} 个镜头` })
  }
  const graded = pieces.filter((c) => c.color && Object.values(c.color).some((v) => v))
  if (graded.length) {
    // where the colour can be seen: the longest stretch with nothing laid over it
    const over = other.filter((t) => t.kind === 'video').flatMap((t) => t.clips)
    let best = { clip: graded[0], t: graded[0].start, free: -1 }
    for (const c of graded) {
      const edges = [c.start, ...over.map(end).filter((x) => x > c.start && x < end(c))]
      for (const a of edges) {
        if (over.some((o) => o.start <= a + 1e-3 && end(o) > a + 1e-3)) continue
        const b = Math.min(end(c), ...over.map((o) => o.start).filter((x) => x > a))
        if (b - a > best.free) best = { clip: c, t: (a + b) / 2, free: b - a }
      }
    }
    for (let i = 1; i <= 12; i++) {
      shown.set(main.id, tint(i / 12))
      now.push({ phase: 'look', p: build(), t: best.t, sel: [best.clip.id], span: short, say: '推近、调色', note: '调色' })
    }
  }
  phase()

  // ---- how long each part gets
  const all = beats.reduce((s, b) => s + WEIGHT[b[0].phase], 0)
  const out: Moment[] = []
  let t = 0
  for (const b of beats) {
    const len = (seconds * WEIGHT[b[0].phase]) / all
    const sum = b.reduce((s, m) => s + (m.slow ?? 1), 0)
    let x = 0
    for (const { slow = 1, ...m } of b) {
      out.push({ ...m, at: t + (len * x) / sum })
      x += slow
    }
    t += len
  }
  return [...out, { at: seconds, phase: 'done', p: { ...film, notes: [] }, t: 0, sel: [], span: short, say: '成片', note: `${clock(long)} → ${clock(short)}` }]
}

/** the moment at a time, with the playhead and the zoom on their way to the next one */
export function momentAt(list: Moment[], at: number): Moment {
  let i = list.findLastIndex((m) => m.at <= at)
  if (i < 0) i = 0
  const a = list[i]
  const b = list[i + 1]
  if (!b) return a
  const u = Math.min(1, Math.max(0, (at - a.at) / Math.max(0.001, b.at - a.at)))
  const glide = a.phase === 'raw' || a.phase === 'words'
  const ease = u * u * (3 - 2 * u)
  return { ...a, t: glide && b.phase === a.phase ? a.t + (b.t - a.t) * ease : a.t, span: a.span + (b.span - a.span) * ease }
}
