// Film the project: every frame through the same compositor as the preview, into
// H.264, and the same sound graph rendered to a file. The server does the rest.

import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, getFirstEncodableVideoCodec } from 'mediabunny'
import type { Derived } from '../server/media'
import type { ExportOptions, ExportResult } from '../server/finish'
import { duration, frame, isAdjust, isMedia, safeZones, type MediaClip, type Project } from '../shared/model'
import { duckCurve, schedule, wav } from './audio'
import { forgetTexts, layers, visible } from './compose'
import { pretty } from './face'
import { DeepReader, Reader, type Planes } from './frames'
import { Compositor } from './gl'
import { fileLut, lutError } from './grade'
import { Media, meet, pictureOf } from './player'
import { coveredTexts } from './safe'

const send = async (url: string, method: string, b: BodyInit) => {
  const r = await fetch(url, { method, headers: { 'x-mycut': '1' }, body: b })
  const j = await r.json()
  if (!r.ok) throw new Error(j.error ?? '导出失败')
  return j
}

/** frames k0..k1 in order, drawn on the canvas; `each` is awaited before the next one */
export async function film(p: Project, media: Media, gl: Compositor, k0: number, k1: number, each: (k: number) => Promise<void>, cancelled: () => boolean = () => false) {
  const readers = new Map<string, Reader>()
  // log footage is read again from the original, with all its bits; the copy if that fails
  const deep = new Map<string, DeepReader>()
  const shallow = new Set<string>()
  const full = (c: MediaClip) => !!media.derived[c.asset]?.deep && !pretty(c.beauty) && !shallow.has(c.id)
  try {
    for (let k = k0; k < k1; k++) {
      if (cancelled()) throw new Error('已取消')
      const now = visible(p, k).filter((c): c is MediaClip => isMedia(c) && p.assets[c.asset]?.kind === 'video')
      const ids = new Set(now.map((c) => c.id))
      for (const [id, r] of readers)
        if (!ids.has(id)) {
          r.close()
          readers.delete(id)
        }
      for (const [id, r] of deep)
        if (!ids.has(id)) {
          r.close()
          deep.delete(id)
        }
      const planes = new Map<string, { planes: Planes; key: string }>()
      for (const c of now) {
        if (!full(c)) continue
        if (!deep.has(c.id)) deep.set(c.id, new DeepReader(media.folder, p, c, k))
        const got = await deep
          .get(c.id)!
          .frame(k)
          .catch((e: Error) => {
            console.warn(`「${p.assets[c.asset]?.name}」读不到原片，改用预览档：${e.message}`)
            return null
          })
        if (got) planes.set(c.id, got)
        else {
          deep.get(c.id)!.close()
          deep.delete(c.id)
          shallow.add(c.id)
        }
      }
      for (const c of now) {
        const u = media.url(c.asset)
        if (!planes.has(c.id) && !readers.has(c.id) && u) readers.set(c.id, new Reader(u, p, c, k, (s) => void meet(media, c, p, s)))
      }
      const got = new Map(await Promise.all(now.filter((c) => !planes.has(c.id)).map(async (c) => [c.id, (await readers.get(c.id)?.at(k)) ?? null] as const)))
      for (const c of now) if (!planes.has(c.id) && !got.get(c.id)) throw new Error(`第 ${(k / p.fps).toFixed(2)} 秒读不到「${p.assets[c.asset]?.name}」的画面`)
      await Promise.all(visible(p, k).filter(isMedia).filter((c) => !planes.has(c.id)).map((c) => meet(media, c, p, got.get(c.id) ?? null)))
      const open: VideoFrame[] = []
      gl.draw(
        p.width,
        p.height,
        layers(p, k, (c) => {
          const d = planes.get(c.id)
          return d ? { src: d.planes, key: d.key, w: d.planes.w, h: d.planes.h } : pictureOf(media, c, p, got.get(c.id) ?? null, open)
        }),
        {},
        k,
      )
      for (const f of open) f.close()
      await each(k)
    }
  } finally {
    for (const r of readers.values()) r.close()
    for (const r of deep.values()) r.close()
  }
}

export async function mix(p: Project, media: Media, noMusic: boolean): Promise<Blob> {
  const len = Math.round(duration(p) * 48000)
  const ctx = new OfflineAudioContext(2, len, 48000)
  const heard = (a: string) => media.derived[a]
  schedule(ctx, ctx.destination, p, media.sound, heard, duckCurve(p, heard), 0, 0, { noMusic })
  return wav(await ctx.startRendering())
}

export async function exportFilm(folder: string, p: Project, derived: Record<string, Derived>, o: ExportOptions, say: (step: string, f: number) => void, cancelled: () => boolean = () => false): Promise<ExportResult> {
  const total = frame(p, duration(p))
  if (!total) throw new Error('时间轴是空的')
  const used = new Set(p.tracks.flatMap((t) => t.clips.filter(isMedia).map((c) => c.asset)))
  for (const id of used) if (derived[id]?.state !== 'ready') throw new Error(`「${p.assets[id]?.name ?? id}」还没处理好：${derived[id]?.error ?? '请等它跑完'}`)
  const job = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const at = `/api/export?p=${encodeURIComponent(folder)}&job=${job}`
  const decode = new OfflineAudioContext(2, 48000, 48000)
  const media = new Media(folder, decode)
  media.derived = derived
  say('载入素材', 0)
  await media.prepare(p)
  for (const t of p.tracks)
    for (const c of t.clips) {
      const file = (isMedia(c) || isAdjust(c)) && c.color?.lut?.file
      if (file && !fileLut(folder, file)) throw new Error(lutError(folder, file) ?? `LUT「${file}」读不到`)
    }
  await document.fonts.ready
  forgetTexts()

  const canvas = new OffscreenCanvas(p.width, p.height)
  const gl = new Compositor(canvas)
  gl.folder = folder
  const bitrate = Math.round(p.width * p.height * p.fps * 0.26)
  const codec = await getFirstEncodableVideoCodec(['avc'], { width: p.width, height: p.height, bitrate })
  if (!codec) throw new Error('这里不能编码 H.264')
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const video = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 1, latencyMode: 'quality' })
  output.addVideoTrack(video, { frameRate: p.fps })
  await output.start()
  try {
    await film(
      p,
      media,
      gl,
      0,
      total,
      async (k) => {
        await video.add(k / p.fps, 1 / p.fps)
        if (k % 10 === 0) say('画面', 0.02 + (k / total) * 0.68)
      },
      cancelled,
    )
    await output.finalize()
  } catch (e) {
    await output.cancel().catch(() => {})
    throw e
  } finally {
    gl.dispose()
  }
  say('声音', 0.71)
  await send(`${at}&what=video.mp4`, 'PUT', new Blob([output.target.buffer!], { type: 'video/mp4' }))
  await send(`${at}&what=mix.wav`, 'PUT', await mix(p, media, false))
  if (o.nobgm) await send(`${at}&what=nobgm.wav`, 'PUT', await mix(p, media, true))
  say('合成', 0.75)
  const done: ExportResult = await send(`/api/export?p=${encodeURIComponent(folder)}`, 'POST', JSON.stringify({ job, options: o, project: p }))
  const hid = await coveredTexts(p)
  return { ...done, warnings: [...done.warnings, ...hid.slice(0, 6), ...(hid.length > 6 ? [`还有 ${hid.length - 6} 条文字也会被挡住`] : [])] }
}

/** single frames as PNG, for the command line */
export async function stills(folder: string, p: Project, derived: Record<string, Derived>, times: number[], width = 540, type = 'image/png', zones = false): Promise<string[]> {
  const media = new Media(folder, new OfflineAudioContext(2, 48000, 48000))
  media.derived = derived
  await media.prepare(p)
  await document.fonts.ready
  forgetTexts()
  const canvas = new OffscreenCanvas(p.width, p.height)
  const gl = new Compositor(canvas)
  gl.folder = folder
  const out: string[] = []
  const small = document.createElement('canvas')
  small.width = width
  small.height = Math.round((width * p.height) / p.width)
  for (const t of times) {
    const k = Math.min(Math.max(0, frame(p, duration(p)) - 1), Math.max(0, Math.floor(t * p.fps + 1e-3)))
    await film(p, media, gl, k, k + 1, async () => {
      const g = small.getContext('2d')!
      g.imageSmoothingQuality = 'high'
      g.drawImage(canvas, 0, 0, small.width, small.height)
      if (zones) {
        g.fillStyle = 'rgba(255,40,40,0.22)'
        for (const z of safeZones(p)) g.fillRect((z.l * small.width) / p.width, (z.t * small.height) / p.height, ((z.r - z.l) * small.width) / p.width, ((z.b - z.t) * small.height) / p.height)
      }
      out.push(small.toDataURL(type, 0.85))
    })
  }
  gl.dispose()
  return out
}
