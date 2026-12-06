// Shows the project at any moment and plays it. Sound is the clock; the picture
// follows it and skips a frame rather than fall behind.

import type { VideoSample } from 'mediabunny'
import type { Derived } from '../server/media'
import { duration, frame, isAdjust, isMedia, speedOf, styleOf, isText, type MediaClip, type Project } from '../shared/model'
import { duckCurve, schedule } from './audio'
import { baked, bakeKey, type Baked } from '../shared/voice'
import { forgetTexts, layers, visible, type Picture } from './compose'
import { faceOf, findFace, loadFinder, pretty } from './face'
import { Reader, sinkFor, sourceTime } from './frames'
import { Compositor, type View } from './gl'
import { loadLut } from './grade'
import { loadFont } from './text'

export const fileUrl = (folder: string, f: string) => `/api/file?p=${encodeURIComponent(folder)}&f=${encodeURIComponent(f)}`

/** everything the engine loads for one project folder */
export class Media {
  images = new Map<string, ImageBitmap>()
  private imageJobs = new Map<string, Promise<void>>()
  private buffers = new Map<string, AudioBuffer>()
  private bufferJobs = new Map<string, Promise<void>>()
  derived: Record<string, Derived> = {}
  constructor(
    readonly folder: string,
    private decode: BaseAudioContext,
  ) {}

  url(asset: string): string | null {
    const d = this.derived[asset]
    if (d?.play && d.state === 'ready') return `${fileUrl(this.folder, d.play)}&v=${d.stamp}`
    return this.draft(asset) ? `/api/source?p=${encodeURIComponent(this.folder)}&asset=${encodeURIComponent(asset)}` : null
  }
  /** its playing copy is still being made: the original itself is shown, roughly right */
  draft = (asset: string) => this.derived[asset]?.state === 'working' && !!this.derived[asset].raw
  image(asset: string): Promise<void> {
    const u = this.url(asset)
    if (!u) return Promise.resolve()
    if (!this.imageJobs.has(u))
      this.imageJobs.set(
        u,
        fetch(u)
          .then((r) => r.blob())
          .then((b) => createImageBitmap(b, { premultiplyAlpha: 'premultiply' }))
          .then((b) => void this.images.set(asset, b)),
      )
    return this.imageJobs.get(u)!
  }
  private key = (asset: string, speed: number, b: Baked | null) => `${asset}@${speed}@${this.derived[asset]?.stamp}@${bakeKey(b)}`
  /** the sound of a clip, at its speed and through what is baked into it */
  sound = (c: MediaClip) => this.buffers.get(this.key(c.asset, speedOf(c), baked(c.voice))) ?? null
  loadSound(asset: string, speed: number, b: Baked | null = null): Promise<void> {
    const f = this.derived[asset]?.audio
    const key = this.key(asset, speed, b)
    if (!f) return Promise.resolve()
    if (!this.bufferJobs.has(key)) {
      const u =
        speed === 1 && !b
          ? `${fileUrl(this.folder, f)}&v=${this.derived[asset].stamp}`
          : `/api/treat?p=${encodeURIComponent(this.folder)}&asset=${asset}&speed=${speed}${b ? `&v=${encodeURIComponent(JSON.stringify(b))}` : ''}`
      const job = fetch(u)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`声音读不到：${asset}`))))
        .then((x) => this.decode.decodeAudioData(x))
        .then((x) => void this.buffers.set(key, x))
      job.catch(() => this.bufferJobs.delete(key))
      this.bufferJobs.set(key, job)
    }
    return this.bufferJobs.get(key)!
  }
  /** load what the project needs; resolves when it is all there */
  async prepare(p: Project): Promise<void> {
    const jobs: Promise<unknown>[] = []
    for (const t of p.tracks)
      for (const c of t.clips) {
        if (isText(c)) {
          const s = styleOf(p, c)
          jobs.push(loadFont(s.font), loadFont(s.subFont))
        } else if (isMedia(c) && p.assets[c.asset]?.kind === 'image') jobs.push(this.image(c.asset))
        if (isMedia(c) && pretty(c.beauty)) jobs.push(loadFinder())
        if (isMedia(c) && this.derived[c.asset]?.audio) jobs.push(this.loadSound(c.asset, speedOf(c), baked(c.voice)))
        const lut = (isMedia(c) || isAdjust(c)) && c.color?.lut?.file
        if (lut) jobs.push(loadLut(this.folder, lut))
      }
    await Promise.all(jobs)
  }
}

export interface Drawable {
  sample: VideoSample | null
  key: string
}

/** VideoSample → something WebGL takes; the frame is closed after drawing */
export function pictureOf(media: Media, c: MediaClip, p: Project, sample: VideoSample | null, open: VideoFrame[]): Picture | null {
  const pic = plain(media, c, p, sample, open)
  return pic && pretty(c.beauty) ? { ...pic, face: faceOf(pic.key) } : pic
}

/** look for the face of a clip that is made up; before it is drawn, or (`late`) as far as there is time */
export async function meet(media: Media, c: MediaClip, p: Project, sample: VideoSample | null, late?: () => boolean) {
  if (!pretty(c.beauty)) return
  const open: VideoFrame[] = []
  const pic = plain(media, c, p, sample, open)
  const job = pic && findFace(pic.src as CanvasImageSource, pic.w, pic.h, pic.key, late)
  for (const f of open) f.close()
  await job
}

function plain(media: Media, c: MediaClip, p: Project, sample: VideoSample | null, open: VideoFrame[]): Picture | null {
  const a = p.assets[c.asset]
  if (a?.kind === 'image') {
    const b = media.images.get(c.asset)
    return b ? { src: b, key: `${c.asset}${media.derived[c.asset]?.stamp}`, w: b.width, h: b.height } : null
  }
  if (!sample) return null
  if (media.draft(c.asset)) {
    // as it comes out of a camera: turned, large, in other colours
    const k = Math.min(1, Math.max(p.width / sample.displayWidth, p.height / sample.displayHeight))
    const cv = new OffscreenCanvas(Math.round(sample.displayWidth * k), Math.round(sample.displayHeight * k))
    sample.draw(cv.getContext('2d', { alpha: false })!, 0, 0, cv.width, cv.height)
    return { src: cv, key: `${c.asset}~${sample.timestamp}`, w: cv.width, h: cv.height }
  }
  const f = sample.toVideoFrame()
  open.push(f)
  return { src: f, key: `${c.asset}@${sample.timestamp}`, w: sample.displayWidth, h: sample.displayHeight }
}

export class Player {
  readonly ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
  readonly media: Media
  private out = this.ctx.createGain()
  private heard: AudioNode
  private gl: Compositor
  private p: Project
  private t = 0
  private readers = new Map<string, Reader>()
  private stopSound: (() => void) | null = null
  private started = { ctx: 0, t: 0 }
  private raf = 0
  /** the window the picture is in: it may be on another monitor */
  private win: Window
  private playing = false
  private session = 0
  private stillBusy = false
  private stillAgain = false
  private lastK = -1
  onTime: (t: number) => void = () => {}
  onState: (playing: boolean) => void = () => {}
  onError: (e: Error) => void = () => {}

  constructor(
    canvas: HTMLCanvasElement,
    folder: string,
    p: Project,
  ) {
    this.gl = new Compositor(canvas)
    this.gl.folder = folder
    this.win = canvas.ownerDocument.defaultView ?? window
    this.media = new Media(folder, this.ctx)
    // the file gets a limiter; here loud peaks are only rounded off
    const low = this.ctx.createGain()
    low.gain.value = 1 / 4
    const round = this.ctx.createWaveShaper()
    round.curve = Float32Array.from({ length: 8193 }, (_, i) => {
      const x = (i / 4096 - 1) * 4
      const a = Math.abs(x)
      return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28))
    })
    this.out.connect(low).connect(round).connect(this.ctx.destination)
    this.heard = round
    this.p = p
  }

  get time() {
    return this.t
  }
  get isPlaying() {
    return this.playing
  }
  setVolume(v: number) {
    this.out.gain.value = v
  }

  /** a new version of the project; while playing, sound and picture pick it up at once */
  set(p: Project, derived: Record<string, Derived>) {
    const before = this.p
    this.p = p
    this.media.derived = derived
    void this.media
      .prepare(p)
      .then(() => {
        forgetTextsOnNewFonts()
        if (this.p !== p) return
        if (this.playing) this.restart()
        else void this.still()
      })
      .catch((e) => this.onError(e as Error))
    if (this.t > duration(p)) this.seek(duration(p))
    else if (!this.playing && before !== p) void this.still()
  }

  /** the moment shown while the mouse runs over the timeline (预览轴); the playhead stays */
  private peek: number | null = null
  skim(t: number | null) {
    if (this.playing || t === this.peek) return
    this.peek = t === null ? null : Math.min(Math.max(0, t), Math.max(0, duration(this.p)))
    void this.still()
  }

  seek(t: number) {
    this.peek = null
    this.t = Math.min(Math.max(0, t), Math.max(0, duration(this.p)))
    this.onTime(this.t)
    if (this.playing) this.restart()
    else void this.still()
  }

  /** draw the current moment exactly; only the newest request matters while one is running */
  async still(): Promise<void> {
    if (this.stillBusy) {
      this.stillAgain = true
      return
    }
    this.stillBusy = true
    try {
      do {
        this.stillAgain = false
        const p = this.p
        const last = Math.max(0, frame(p, duration(p)) - 1)
        const k = Math.min(last, Math.floor((this.peek ?? this.t) * p.fps + 1e-3))
        const got = new Map<string, VideoSample | null>()
        await Promise.all(
          visible(p, k)
            .filter(isMedia)
            .map(async (c) => {
              const u = this.media.url(c.asset)
              if (p.assets[c.asset]?.kind === 'image') await this.media.image(c.asset)
              else if (u) {
                const s = sinkFor(u).then((x) => x?.getSample(sourceTime(p, c, k)))
                got.set(c.id, (await (this.media.draft(c.asset) ? s.catch(() => null) : s)) ?? null)
              }
            }),
        )
        await Promise.all(visible(p, k).filter(isMedia).map((c) => meet(this.media, c, p, got.get(c.id) ?? null)))
        if (!this.playing) this.draw(p, k, (c) => got.get(c.id) ?? null)
        for (const s of got.values()) s?.close()
      } while (this.stillAgain && !this.playing)
    } catch (e) {
      this.onError(e as Error)
    } finally {
      this.stillBusy = false
    }
  }

  /** how the preview is looked at: before/after, the local selection */
  private view: View = {}
  setView(v: View) {
    this.view = v
    this.gl.again(v)
  }
  get canvas() {
    return this.gl.canvas
  }
  /** the colour at (x, y) px of the picture, as it is before any grade */
  pickColor(x: number, y: number): [number, number, number] {
    this.gl.again({ raw: true })
    const c = this.gl.pixel(x, y)
    this.gl.again(this.view)
    return c
  }
  /** a small copy of a clip's own picture (no grade) at a moment inside it, for white balance and shot match */
  async grab(c: MediaClip, t: number): Promise<Uint8ClampedArray | null> {
    const p = this.p
    const k = Math.min(frame(p, c.start + c.dur) - 1, Math.max(frame(p, c.start), Math.floor(t * p.fps + 1e-3)))
    const a = p.assets[c.asset]
    const ratio = a?.width && a.height ? a.width / a.height : 9 / 16
    const cv = new OffscreenCanvas(ratio >= 1 ? 192 : Math.round(192 * ratio), ratio >= 1 ? Math.round(192 / ratio) : 192)
    const g = cv.getContext('2d', { willReadFrequently: true })!
    if (a?.kind === 'image') {
      await this.media.image(c.asset)
      const b = this.media.images.get(c.asset)
      if (!b) return null
      g.drawImage(b, 0, 0, cv.width, cv.height)
    } else {
      const u = this.media.url(c.asset)
      if (!u) return null
      const sample = await (await sinkFor(u))?.getSample(sourceTime(p, c, k))
      if (!sample) return null
      sample.draw(g, 0, 0, cv.width, cv.height)
      sample.close()
    }
    return g.getImageData(0, 0, cv.width, cv.height).data
  }

  /** resolves when no picture is being made */
  async quiet() {
    while (this.stillBusy) await new Promise((r) => setTimeout(r, 4))
  }

  private draw(p: Project, k: number, sample: (c: MediaClip) => VideoSample | null) {
    const open: VideoFrame[] = []
    this.gl.draw(
      p.width,
      p.height,
      layers(p, k, (c) => pictureOf(this.media, c, p, sample(c), open)),
      this.view,
      k,
    )
    for (const f of open) f.close()
  }

  private tend(k: number) {
    const p = this.p
    const my = this.session
    const soon = k + Math.round(p.fps * 1.0)
    const keep = new Set<string>()
    for (const t of p.tracks) {
      if (t.kind !== 'video' || t.hidden) continue
      for (const c of t.clips) {
        if (!isMedia(c)) continue
        const a = frame(p, c.start)
        const b = frame(p, c.start + c.dur)
        if (b <= k || a > soon) continue
        if (p.assets[c.asset]?.kind === 'image') void meet(this.media, c, p, null)
        if (p.assets[c.asset]?.kind !== 'video') continue
        keep.add(c.id)
        const u = this.media.url(c.asset)
        if (!this.readers.has(c.id) && u) this.readers.set(c.id, new Reader(u, p, c, Math.max(a, k), (s, at) => void meet(this.media, c, p, s, () => my !== this.session || at < this.lastK)))
      }
    }
    for (const [id, r] of this.readers)
      if (!keep.has(id)) {
        r.close()
        this.readers.delete(id)
      }
  }

  private drop() {
    for (const r of this.readers.values()) r.close()
    this.readers.clear()
    this.stopSound?.()
    this.stopSound = null
    this.win.cancelAnimationFrame(this.raf)
  }

  async play() {
    if (this.playing) return
    if (this.t >= duration(this.p) - 1.5 / this.p.fps) this.t = 0
    this.peek = null
    this.playing = true
    this.onState(true)
    await this.begin()
  }
  private restart() {
    void this.begin()
  }

  private async begin() {
    const my = ++this.session
    this.drop()
    void this.ctx.resume()
    const p = this.p
    const from = this.t
    const k0 = Math.floor(from * p.fps + 1e-3)
    this.tend(k0)
    // wait for the first pictures, but not forever
    const until = performance.now() + 1500
    const here = new Set(visible(p, k0).map((c) => c.id))
    while ([...this.readers].some(([id, r]) => here.has(id) && !r.ready(k0)) && performance.now() < until) await new Promise((r) => setTimeout(r, 8))
    const faces = visible(p, k0).filter(isMedia).map((c) => meet(this.media, c, p, this.readers.get(c.id)?.peek(k0) ?? null))
    await Promise.race([Promise.all(faces), new Promise((r) => setTimeout(r, 400))])
    if (my !== this.session || !this.playing) return
    const heard = (a: string) => this.media.derived[a]
    const duck = duckCurve(p, heard)
    const at = this.ctx.currentTime + 0.06
    this.stopSound = schedule(this.ctx, this.out, p, this.media.sound, heard, duck, from, at)
    this.started = { ctx: at, t: from }
    this.lastK = -1
    const total = duration(p)
    const loop = () => {
      if (my !== this.session || !this.playing) return
      const heard = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0)
      const t = this.started.t + Math.max(0, heard - this.started.ctx)
      if (t >= total) {
        this.t = total
        this.pause()
        return
      }
      this.t = t
      const k = Math.floor(t * p.fps + 1e-3)
      if (k !== this.lastK) {
        this.lastK = k
        this.tend(k)
        // on a slow computer a clip can start before its first picture is there: rather the last picture than black
        if (!visible(p, k).some((c) => this.readers.get(c.id)?.waiting(k))) this.draw(p, k, (c) => this.readers.get(c.id)?.peek(k) ?? null)
        this.onTime(t)
      }
      this.raf = this.win.requestAnimationFrame(loop)
    }
    this.raf = this.win.requestAnimationFrame(loop)
  }

  pause() {
    if (!this.playing) return
    this.playing = false
    this.session++
    this.drop()
    // stop on a whole frame
    this.t = Math.floor(this.t * this.p.fps + 1e-3) / this.p.fps
    this.onTime(this.t)
    this.onState(false)
    void this.still()
  }

  /** what one hears, for a recording */
  listen(): MediaStream {
    const to = this.ctx.createMediaStreamDestination()
    this.heard.connect(to)
    void this.ctx.resume()
    return to.stream
  }

  dispose() {
    this.playing = false
    this.session++
    this.drop()
    if (this.ctx.state !== 'closed') void this.ctx.close()
    this.gl.dispose()
  }
}

let seenFonts = 0
function forgetTextsOnNewFonts() {
  if (document.fonts.size === seenFonts) return
  seenFonts = document.fonts.size
  forgetTexts()
}
