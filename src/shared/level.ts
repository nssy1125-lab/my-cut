// How loud things are before anybody touches a slider: talking is brought to one
// loudness and music to another, so a quiet recording does not change the balance.

import { speedOf, isMedia, type Project, type Track } from './model'

export interface Heard {
  /** loudness of the whole file */
  lufs?: number
  /** 100 per second, 0..255 */
  rms?: number[]
}

/** rough loudness of some parts, in dB; only good for comparing parts of one file */
function rough(parts: ArrayLike<number>[]): number {
  const blocks: number[] = []
  for (const r of parts)
    for (let i = 0; i + 20 <= r.length; i += 20) {
      let s = 0
      for (let j = i; j < i + 20; j++) s += (r[j] / 255) ** 2
      if (s / 20 > 1e-6) blocks.push(s / 20)
    }
  const mean = (x: number[]) => x.reduce((n, v) => n + v, 0) / x.length
  if (!blocks.length) return -99
  const floor = mean(blocks) / 10
  return 10 * Math.log10(mean(blocks.filter((v) => v > floor)))
}
const wholes = new WeakMap<number[], number>()

/** dB added to every clip of this asset on this track, on top of the clip's own volume */
export function levelOf(p: Project, track: Track, asset: string, d: Heard | undefined): number {
  const a = p.assets[asset]
  if (!a || d?.lufs === undefined || d.lufs < -60) return 0
  const limit = (x: number) => +Math.min(24, Math.max(-24, x)).toFixed(1)
  if (!track.music) return a.speech && p.audio.voice !== undefined ? limit(p.audio.voice - d.lufs) : 0
  if (p.audio.bgm === undefined) return 0
  let lufs = d.lufs
  if (d.rms) {
    // songs begin softly: count the part that is in the film, not the whole song
    const used = p.tracks.filter((t) => t.music).flatMap((t) => t.clips.filter((c) => isMedia(c) && c.asset === asset).map((c) => (isMedia(c) ? d.rms!.slice(Math.floor(c.in * 100), Math.ceil((c.in + c.dur * speedOf(c)) * 100)) : [])))
    const part = rough(used)
    if (!wholes.has(d.rms)) wholes.set(d.rms, rough([d.rms]))
    const all = wholes.get(d.rms)!
    if (part > -60 && all > -60) lufs += part - all
  }
  return limit(p.audio.bgm - lufs)
}
