// The sound of the film as Web Audio nodes. Playing and exporting build the same
// graph, so the balance you hear is the one in the file. (The export then brings
// the whole to its loudness.)

import { duration, end, isMedia, speedOf, type MediaClip, type Project, type Track } from '../shared/model'
import { levelOf, type Heard } from '../shared/level'
import { live } from './voicefx'

/** the prepared sound of a clip: at its speed, through what ffmpeg did to it */
export type Sounds = (c: MediaClip) => AudioBuffer | null

const db = (x: number) => 10 ** (x / 20)

export function audible(p: Project): { track: Track; clip: MediaClip }[] {
  return p.tracks
    .filter((t) => t.kind !== 'text' && !t.muted)
    .flatMap((track) => track.clips.filter(isMedia).filter((c) => !c.muted && !c.off && (p.assets[c.asset]?.hasAudio || p.assets[c.asset]?.kind === 'audio')).map((clip) => ({ track, clip })))
}

export const DUCK_RATE = 50
/**
 * How far music is down at every 1/50 s, 0..1. It goes down just before somebody
 * speaks, stays down over short pauses, and comes back slowly.
 */
export function duckCurve(p: Project, heard: (asset: string) => Heard | undefined): Float32Array {
  const n = Math.ceil(duration(p) * DUCK_RATE) + 1
  const speech = new Uint8Array(n)
  for (const { track, clip: c } of audible(p)) {
    const a = p.assets[c.asset]
    if (track.music || !a || !(a.speech || (a.kind === 'video' && track.main))) continue
    const r = heard(c.asset)?.rms
    if (!r) continue
    const g = db((c.gain ?? 0) + levelOf(p, track, c.asset, heard(c.asset)))
    for (let i = Math.max(0, Math.floor(c.start * DUCK_RATE)); i < Math.min(n, end(c) * DUCK_RATE); i++) {
      const t = c.in + (i / DUCK_RATE - c.start) * speedOf(c)
      if ((r[Math.floor(t * 100)] ?? 0) * g > 6) speech[i] = 1
    }
  }
  const look = Math.round(0.12 * DUCK_RATE)
  const hold = Math.round(0.35 * DUCK_RATE)
  const out = new Float32Array(n)
  let v = 0
  let until = -1
  for (let i = 0; i < n; i++) {
    if (speech[Math.min(n - 1, i + look)]) until = i + look + hold
    const target = i <= until ? 1 : 0
    v += (target - v) * (target > v ? 0.28 : 0.055)
    out[i] = v
  }
  return out
}

/**
 * Schedule everything from `from` on. `at` is the context time of that moment.
 * Returns a function that stops it all.
 */
export function schedule(ctx: BaseAudioContext, dest: AudioNode, p: Project, sounds: Sounds, heard: (asset: string) => Heard | undefined, duck: Float32Array, from: number, at: number, o: { noMusic?: boolean } = {}): () => void {
  const total = duration(p)
  const playing: AudioScheduledSourceNode[] = []
  const music = ctx.createGain()
  music.connect(dest)
  if (p.audio.duck > 0 && duck.length > 1) {
    const i0 = Math.min(duck.length - 1, Math.floor(from * DUCK_RATE))
    const rest = duck.subarray(i0)
    const curve = new Float32Array(Math.max(2, rest.length))
    for (let i = 0; i < curve.length; i++) curve[i] = db(-p.audio.duck * rest[Math.min(i, rest.length - 1)])
    music.gain.value = curve[0]
    music.gain.setValueCurveAtTime(curve, at, (curve.length - 1) / DUCK_RATE)
  }
  for (const { track, clip: c } of audible(p)) {
    if (track.music && o.noMusic) continue
    const stop = Math.min(end(c), total)
    if (stop <= from + 0.001) continue
    const sp = speedOf(c)
    const buf = sounds(c)
    if (!buf) continue
    const a = Math.max(c.start, from)
    const src = ctx.createBufferSource()
    src.buffer = buf
    const g = ctx.createGain()
    const when = at + (a - from)
    const len = stop - a
    const level = db((c.gain ?? 0) + levelOf(p, track, c.asset, heard(c.asset)))
    // a few milliseconds at each edge so a cut does not click
    const fin = Math.max(c.fadeIn ?? 0, 0.004)
    const fout = Math.max(c.fadeOut ?? 0, 0.004)
    const v = (t: number) => level * Math.min(1, Math.max(0, (t - c.start) / fin), Math.max(0, (stop - t) / fout))
    g.gain.setValueAtTime(v(a), when)
    const points = [c.start + fin, stop - fout, stop].filter((t) => t > a).sort((x, y) => x - y)
    for (const t of points) g.gain.linearRampToValueAtTime(v(t), at + (t - from))
    const fx = live(ctx, buf, c.voice, when, when + len, playing)
    if (fx) src.connect(fx.input), fx.output.connect(g)
    else src.connect(g)
    g.connect(track.music ? music : dest)
    // a stretched buffer already runs at the clip's speed
    src.start(when, Math.max(0, c.in / sp + (a - c.start)), len)
    playing.push(src)
  }
  return () => {
    for (const s of playing)
      try {
        s.stop()
        s.disconnect()
      } catch {
        /* never started */
      }
    music.disconnect()
  }
}

/** 32-bit float WAV */
export function wav(b: AudioBuffer): Blob {
  const ch = b.numberOfChannels
  const head = new DataView(new ArrayBuffer(44))
  const str = (o: number, s: string) => [...s].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)))
  const bytes = b.length * ch * 4
  str(0, 'RIFF')
  head.setUint32(4, 36 + bytes, true)
  str(8, 'WAVEfmt ')
  head.setUint32(16, 16, true)
  head.setUint16(20, 3, true)
  head.setUint16(22, ch, true)
  head.setUint32(24, b.sampleRate, true)
  head.setUint32(28, b.sampleRate * ch * 4, true)
  head.setUint16(32, ch * 4, true)
  head.setUint16(34, 32, true)
  str(36, 'data')
  head.setUint32(40, bytes, true)
  const data = new Float32Array(b.length * ch)
  for (let c = 0; c < ch; c++) {
    const d = b.getChannelData(c)
    for (let i = 0; i < d.length; i++) data[i * ch + c] = d[i]
  }
  return new Blob([head.buffer, data.buffer], { type: 'audio/wav' })
}
