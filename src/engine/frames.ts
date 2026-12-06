// Exact frames out of the prepared films.

import { ALL_FORMATS, Input, UrlSource, VideoSampleSink, type VideoSample } from 'mediabunny'
import { speedOf, type MediaClip, type Project } from '../shared/model'

const sinks = new Map<string, Promise<VideoSampleSink | null>>()
export function sinkFor(url: string): Promise<VideoSampleSink | null> {
  let s = sinks.get(url)
  if (!s) {
    s = (async () => {
      const input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url, { maxCacheSize: 96 << 20 }) })
      const track = await input.getPrimaryVideoTrack()
      return track && (await track.canDecode()) ? new VideoSampleSink(track) : null
    })()
    s.catch(() => sinks.delete(url))
    sinks.set(url, s)
  }
  return s
}

/** source seconds shown at a timeline frame (a little inside the frame, so rounding cannot pick its neighbour) */
export const sourceTime = (p: Project, c: MediaClip, k: number) => Math.max(0, c.in + (k / p.fps - c.start) * speedOf(c) + 0.3 / p.fps)

/** one clip's frames in order, a few decoded ahead */
export class Reader {
  private q: { k: number; s: VideoSample | null }[] = []
  private held: { k: number; s: VideoSample | null } | null = null
  private wake: (() => void)[] = []
  private stop = false
  private next: number
  ended = false
  failed: Error | null = null

  constructor(
    url: string,
    p: Project,
    readonly clip: MediaClip,
    from: number,
    /** called with each frame as soon as it is decoded */
    private seen?: (s: VideoSample, k: number) => void,
    private ahead = 8,
  ) {
    const last = Math.round((clip.start + clip.dur) * p.fps)
    this.next = from
    void this.pump(url, p, last).catch((e: Error) => {
      this.failed = e
      this.ended = true
      this.ping()
    })
  }

  private ping() {
    for (const f of this.wake.splice(0)) f()
  }
  private change = () => new Promise<void>((r) => this.wake.push(r))

  private async pump(url: string, p: Project, last: number) {
    const sink = await sinkFor(url)
    const self = this
    if (sink) {
      let k = this.next
      function* times() {
        for (let i = self.next; i < last; i++) yield sourceTime(p, self.clip, i)
      }
      for await (const s of sink.samplesAtTimestamps(times())) {
        if (this.stop) {
          s?.close()
          return
        }
        if (s) this.seen?.(s, k)
        this.q.push({ k: k++, s })
        this.ping()
        while (this.q.length >= this.ahead && !this.stop) await this.change()
        if (this.stop) return
      }
    }
    this.ended = true
    this.ping()
  }

  /** the newest decoded frame that is not later than k (may be an older one, or null) */
  peek(k: number): VideoSample | null {
    let moved = false
    while (this.q.length && this.q[0].k <= k) {
      this.held?.s?.close()
      this.held = this.q.shift()!
      moved = true
    }
    if (moved) this.ping()
    return this.held?.s ?? null
  }
  /** nothing to show yet, but it is coming */
  waiting(k: number) {
    return !this.ended && !this.held && !(this.q[0]?.k <= k)
  }
  ready(k: number) {
    return this.ended || (this.held?.k ?? -1) >= k || this.q.some((x) => x.k >= k)
  }
  /** exactly frame k */
  async at(k: number): Promise<VideoSample | null> {
    for (;;) {
      const s = this.peek(k)
      if (this.failed) throw this.failed
      if (this.ended ? !this.q.length : (this.held?.k ?? -1) >= k) return s
      if ((this.held?.k ?? -1) >= k) return s
      await this.change()
    }
  }
  close() {
    this.stop = true
    this.held?.s?.close()
    for (const x of this.q) x.s?.close()
    this.q = []
    this.held = null
    this.ping()
  }
}

/** one 10-bit 4:2:0 frame as it comes out of ffmpeg: Y, then U and V at half size */
export interface Planes {
  planes: true
  w: number
  h: number
  data: Uint16Array
}
export const isPlanes = (s: unknown): s is Planes => !!s && (s as Planes).planes === true

/** the playing copy's frame number shown at timeline frame k */
export const copyFrame = (p: Project, c: MediaClip, k: number) => Math.floor(sourceTime(p, c, k) * p.fps + 1e-6)

/**
 * One clip's frames in order, read again from the original with all their bits (log footage):
 * for the film only, the preview plays the copy.
 */
export class DeepReader {
  private body: ReadableStreamDefaultReader<Uint8Array> | null = null
  private left: Uint8Array | null = null
  private at = -1
  private now: Planes | null = null
  private abort = new AbortController()

  constructor(
    private folder: string,
    private p: Project,
    readonly clip: MediaClip,
    private from: number,
  ) {}

  private async open() {
    const { p, clip: c } = this
    const last = Math.round((c.start + c.dur) * p.fps) - 1
    const j0 = copyFrame(p, c, this.from)
    const j1 = Math.max(j0, copyFrame(p, c, Math.max(this.from, last)))
    const q = new URLSearchParams({ p: this.folder, asset: c.asset, from: String(j0), to: String(j1), fps: String(p.fps), w: String(p.width), h: String(p.height) })
    const r = await fetch(`/api/deep?${q}`, { signal: this.abort.signal })
    if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? '读不到原片')
    this.w = Number(r.headers.get('x-width'))
    this.h = Number(r.headers.get('x-height'))
    this.body = r.body.getReader()
    this.at = j0 - 1
  }
  w = 0
  h = 0

  /** the next whole frame, or null at the end */
  private async next(): Promise<Planes | null> {
    const size = this.w * this.h * 3
    const buf = new Uint8Array(size)
    let got = 0
    while (got < size) {
      if (!this.left?.length) {
        const { value, done } = await this.body!.read()
        if (done) return null
        this.left = value
      }
      const n = Math.min(size - got, this.left.length)
      buf.set(this.left.subarray(0, n), got)
      this.left = this.left.subarray(n)
      got += n
    }
    return { planes: true, w: this.w, h: this.h, data: new Uint16Array(buf.buffer) }
  }

  /** exactly frame k of the timeline (the last one there is, past the end of the original) */
  async frame(k: number): Promise<{ planes: Planes; key: string } | null> {
    if (!this.body) await this.open()
    const j = copyFrame(this.p, this.clip, k)
    while (this.at < j) {
      const f = await this.next()
      if (!f) break
      this.now = f
      this.at++
    }
    return this.now && { planes: this.now, key: `${this.clip.asset}#${this.at}` }
  }

  close() {
    this.abort.abort()
    void this.body?.cancel().catch(() => {})
    this.now = null
  }
}
