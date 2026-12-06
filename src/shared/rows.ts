// The rows of the timeline: which tracks are shown, in which order, and where a clip
// goes when it is let go of. A track with nothing on it is not shown; a clip that is
// put where there is no room, or between two rows, gets a row of its own.

import { LOOK, lookOf, type Look } from './look'
import { accepts, end, findClip, insert, isMedia, isText, move, remove, uid, type Clip, type Project, type Track } from './model'

/** front picture on top, sound under the main picture */
export const rows = (p: Project): Track[] => [...p.tracks.filter((t) => t.kind !== 'audio').reverse(), ...p.tracks.filter((t) => t.kind === 'audio')]
/** without the empty ones; a locked, hidden or muted one stays, or nobody could undo that */
export const shownRows = (p: Project, also?: ReadonlySet<string>): Track[] => rows(p).filter((t) => t.main || t.clips.length || t.locked || t.hidden || t.muted || also?.has(t.id))

/** on a row, or in front of a row (`null` = after the last one of its kind) */
export type Spot = { on: string } | { before: string | null }

export const isSound = (p: Project, c: Clip, from?: Track) => from?.kind === 'audio' || (isMedia(c) && p.assets[c.asset]?.kind === 'audio')
const free = (t: Track, c: Clip) => t.clips.every((o) => o.id === c.id || c.start + c.dur <= o.start + 1e-4 || c.start >= end(o) - 1e-4)

/** a new row in front of `before`; an empty track of the same kind is used again */
export function makeRow(p: Project, look: Look, before: string | null): { p: Project; id: string } {
  const kind: Track['kind'] = look === 'music' || look === 'sfx' || look === 'voice' ? 'audio' : look === 'title' || look === 'caption' ? 'text' : 'video'
  const idle = (t: Track) => !t.main && !t.clips.length && !t.locked && !t.hidden && !t.muted && t.kind === kind && t.id !== before
  const old = p.tracks.find((t) => idle(t) && lookOf(t) === look) ?? (kind === 'text' ? p.tracks.find(idle) : undefined)
  const names = new Set(p.tracks.map((t) => t.name))
  let n = 1
  const name = () => (n === 1 ? LOOK[look].name : `${LOOK[look].name} ${n}`)
  while (names.has(name())) n++
  const t: Track = old ?? { id: uid('t'), name: name(), kind, ...(look === 'music' ? { music: true } : {}), clips: [] }
  const rest = p.tracks.filter((x) => x !== t)
  const i = rest.findIndex((x) => x.id === before)
  // pictures are listed from the back to the front, so above is after
  const at = kind === 'audio' ? (i < 0 ? rest.length : i) : i < 0 ? rest.findIndex((x) => x.main) + 1 : i + 1
  return { p: { ...p, tracks: [...rest.slice(0, at), t, ...rest.slice(at)] }, id: t.id }
}

/** put a clip that is not on the timeline yet where it was let go of */
export function land(p: Project, c: Clip, spot: Spot, look: Look): Project {
  if ('on' in spot) {
    const t = p.tracks.find((x) => x.id === spot.on)
    const fits = t && !t.locked && accepts(t, c, p) && (t.kind !== 'audio' || !!t.music === (look === 'music'))
    if (t && fits && (t.main || free(t, c))) return insert(p, t.id, c)
    // no room here: pictures get a row above, sound a row below
    const order = p.tracks.filter((x) => x.kind === 'audio')
    const before = t?.kind === 'audio' ? (order[order.indexOf(t) + 1]?.id ?? null) : (t?.id ?? null)
    return land(p, c, { before }, look)
  }
  const made = makeRow(p, look, spot.before)
  return insert(made.p, made.id, c)
}

/** take a clip to another place */
export function carry(p: Project, id: string, start: number, spot: Spot): Project {
  const f = findClip(p, id)
  if (!f || f.track.locked) return p
  const to = 'on' in spot ? p.tracks.find((t) => t.id === spot.on) : undefined
  if (to?.main) return accepts(to, f.clip, p) ? move(p, id, start, to.id) : p
  const clip = { ...f.clip, start: Math.max(0, start) }
  const without = f.track.main ? remove(p, [id], true) : { ...p, tracks: p.tracks.map((t) => (t === f.track ? { ...t, clips: t.clips.filter((c) => c.id !== id) } : t)) }
  const look = f.track.main ? 'broll' : lookOf(f.track)
  // going on to somebody else's row keeps that row; only a new row needs a kind
  if (to && !to.locked && accepts(to, clip, p) && free(to, clip)) return insert(without, to.id, clip)
  return land(without, clip, spot, look)
}
