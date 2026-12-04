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
