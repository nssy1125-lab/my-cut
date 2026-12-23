// Turning any source file into what the editor can play exactly: a film with a
// key frame every half second at the project's frame rate, lossless sound, a
// loudness curve and a strip of small pictures. Originals are only read.

import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { uid, type Asset, type Project, type Word } from '../shared/model'
import { bakeKey, filters, FILTERS, type Baked } from '../shared/voice'
import { listen, madeUp, NO_VOICE } from './listen'
import { deep, deepFrames, picture, PLAY_VERSION } from './picture'
import { ENV, HOW, MAC, rename, tool } from './os'
import { Refused } from './store'

const run = promisify(execFile)

export const need = (name: string) => {
  const t = tool(name)
  if (!t) throw new Refused(`找不到 ${name}。请先安装 ffmpeg（终端机：${HOW.ffmpeg}）`, 500)
  return t
}

export async function ffmpeg(args: string[], onTime?: (seconds: number) => void, cwd?: string): Promise<string> {
  return new Promise((ok, no) => {
    const p = spawn(need('ffmpeg'), ['-hide_banner', '-nostdin', '-y', ...args], { cwd, env: ENV, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let log = ''
    p.stderr.on('data', (d: Buffer) => {
      const s = d.toString()
      log = (log + s).slice(-60_000)
      const m = s.match(/time=(\d+):(\d+):([\d.]+)/)
      if (m && onTime) onTime(+m[1] * 3600 + +m[2] * 60 + +m[3])
    })
    p.on('error', no)
    p.on('close', (code) => (code === 0 ? ok(log) : no(new Error(`ffmpeg：${log.trim().split('\n').slice(-3).join(' / ')}`))))
  })
}

export interface Probe {
  kind: Asset['kind']
  dur: number
  width?: number
  height?: number
  hasAudio: boolean
  alpha: boolean
  hdr: boolean
  hlg: boolean
  /** quarter turns to the right to see it upright; null = mirrored too */
  turn: number | null
  codec?: string
  /** bits per colour: 8, or 10 and more (log footage, HDR) */
  bits: number
  /** how brightness and colour are packed, e.g. bt709, bt2020nc */
  matrix?: string
  /** 0..255 rather than 16..235 */
  full: boolean
}

const IMAGE = /\.(png|jpe?g|webp|heic|avif|bmp|tiff?)$/i

export async function probe(file: string): Promise<Probe> {
  if (!existsSync(file)) throw new Refused(`找不到文件：${file}`)
  const { stdout } = await run(need('ffprobe'), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { env: ENV, windowsHide: true, maxBuffer: 1 << 24 }).catch(() => {
    throw new Refused(`读不了这个文件：${path.basename(file)}`)
  })
  const j = JSON.parse(stdout) as { streams: Record<string, any>[]; format: { duration?: string } }
  const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = j.streams.find((s) => s.codec_type === 'audio')
  if (!v && !a) throw new Refused(`里面没有画面也没有声音：${path.basename(file)}`)
  const rot = Math.abs(Number(v?.side_data_list?.find((s: any) => s.rotation !== undefined)?.rotation ?? 0)) % 180 === 90
  const m = [...String(v?.side_data_list?.find((s: any) => s.displaymatrix)?.displaymatrix ?? '').matchAll(/^\s*\d+:\s*(-?\d+)\s+(-?\d+)/gm)].slice(0, 2).map((r) => [+r[1], +r[2]])
  const size = v ? { width: rot ? v.height : v.width, height: rot ? v.width : v.height } : {}
  const still = !!v && IMAGE.test(file)
  return {
    kind: still ? 'image' : v ? 'video' : 'audio',
    dur: still ? 0 : Number(j.format.duration ?? v?.duration ?? a?.duration ?? 0),
    ...size,
    hasAudio: !!a && !still,
    alpha: !!v && (/yuva|rgba|bgra|argb|gbrap|ya/.test(v.pix_fmt ?? '') || v.tags?.alpha_mode === '1' || v.tags?.ALPHA_MODE === '1'),
    hdr: ['smpte2084', 'arib-std-b67'].includes(v?.color_transfer),
    hlg: v?.color_transfer === 'arib-std-b67' && v?.color_primaries === 'bt2020',
    turn: m.length < 2 ? 0 : m[0][0] * m[1][1] - m[0][1] * m[1][0] <= 0 ? null : (Math.round(Math.atan2(m[0][1], m[0][0]) / (Math.PI / 2)) + 4) % 4,
    codec: v?.codec_name,
    bits: Math.max(8, Number(v?.bits_per_raw_sample) || 0, /p01|1[026](le|be)?$/.test(v?.pix_fmt ?? '') ? 10 : 8),
    matrix: v?.color_space,
    full: v?.color_range === 'pc' || /^yuvj/.test(v?.pix_fmt ?? ''),
  }
}

/** raw 10-bit frames of a log video, read again from the original: for a film made with all its bits */
export async function deepRead(file: string, o: { fps: number; maxW: number; maxH: number; from: number; to: number }) {
  const info = await probe(file)
  if (!deep(info) || !info.width || !info.height) throw new Refused('这段素材不是 10-bit')
  const { w, h, args } = deepFrames(file, info, o)
  const p = spawn(need('ffmpeg'), ['-v', 'error', '-nostdin', ...args], { env: ENV, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
  return { w, h, out: p.stdout, stop: () => void p.kill('SIGKILL') }
}

/** a new asset for a file; nothing is converted yet */
export async function assetFor(dir: string, file: string, name = path.basename(file)): Promise<Asset> {
  const p = await probe(file)
  const rel = path.relative(dir, file)
  return {
    id: uid('a'),
    name,
    kind: p.kind,
    path: rel.startsWith('..') || path.isAbsolute(rel) ? file : rel,
    dur: +p.dur.toFixed(4),
    ...(p.width ? { width: p.width, height: p.height } : {}),
    ...(p.hasAudio ? { hasAudio: true } : {}),
    ...(p.alpha ? { alpha: true } : {}),
  }
}

/** what the app made from an asset; file names are relative to the project folder */
export interface Derived {
  state: 'working' | 'ready' | 'error'
  /** 0..1 */
  progress?: number
  error?: string
  play?: string
  /** the original can be shown while `play` is being made */
  raw?: boolean
  audio?: string
  strip?: { file: string; every: number; width: number; height: number; count: number }
  /** 100 per second, 0..255 */
  peaks?: number[]
  rms?: number[]
  /** loudness of the whole sound */
  lufs?: number
  words?: Word[]
  transcribing?: boolean
  stamp?: string
  /** bits per colour of `play`; missing = made before 10-bit copies */
  bits?: number
  /** the original has more than 8 bits: the film reads it again rather than the copy */
  deep?: boolean
  /** how `play` was made (PLAY_VERSION) */
  made?: number
}

export const derivedDir = (dir: string) => path.join(dir, '.cut', 'media')
const sidecar = (dir: string, id: string) => path.join(derivedDir(dir), `${id}.json`)
/** built-in songs that had the wrong speed in their file name: a project that already uses one still finds it */
const RENAMED: Record<string, string> = { 'Eat 96bpm.mp3': 'Eat 120bpm.mp3', 'Make Money 129bpm.mp3': 'Make Money 97bpm.mp3', 'Bouncing 117bpm.mp3': 'Bouncing 120bpm.mp3' }
export function sourceOf(dir: string, a: Asset): string {
  const p = path.resolve(dir, a.path)
  const now = RENAMED[path.basename(p)]
  return now && path.basename(path.dirname(p)) === 'music' && !existsSync(p) ? path.join(path.dirname(p), now) : p
}

export async function readDerived(dir: string, id: string): Promise<Derived | null> {
  try {
    return JSON.parse(await readFile(sidecar(dir, id), 'utf8')) as Derived
  } catch {
    return null
  }
}
async function saveDerived(dir: string, id: string, d: Derived) {
  const f = sidecar(dir, id)
  const tmp = `${f}.${uid('t')}.tmp`
  await writeFile(tmp, JSON.stringify(d))
  await rename(tmp, f)
}

const PEAKS = 100
async function loudness(flac: string): Promise<{ peaks: number[]; rms: number[] }> {
  const rate = 8000
  const p = spawn(need('ffmpeg'), ['-v', 'error', '-nostdin', '-i', flac, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { env: ENV, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
  const peaks: number[] = []
  const rms: number[] = []
  const n = rate / PEAKS
  let left = Buffer.alloc(0)
  let max = 0
  let sum = 0
  let i = 0
  for await (const chunk of p.stdout) {
    const b = Buffer.concat([left, chunk as Buffer])
    const whole = b.length - (b.length % 4)
    for (let o = 0; o < whole; o += 4) {
      const v = Math.abs(b.readFloatLE(o))
      if (v > max) max = v
      sum += v * v
      if (++i === n) {
        peaks.push(Math.min(255, Math.round(max * 255)))
        rms.push(Math.min(255, Math.round(Math.sqrt(sum / n) * 255)))
        i = max = sum = 0
      }
    }
    left = b.subarray(whole)
  }
  return { peaks, rms }
}

export async function measure(file: string): Promise<{ lufs: number; peak: number }> {
  const log = await ffmpeg(['-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'])
  const sum = log.slice(log.lastIndexOf('Summary:'))
  // a peak of exactly 0.0 is a number, "-inf" is not
  const num = (v = '') => (v && Number.isFinite(Number(v)) ? Number(v) : -70)
  return { lufs: num(sum.match(/I:\s+(-?[\d.]+|-inf)/)?.[1]), peak: num(sum.match(/Peak:\s+(-?[\d.]+|-inf)/)?.[1]) }
}

const STRIP_H = 72

async function build(dir: string, p: Project, a: Asset, tell: (d: Derived) => void, stamp: string) {
  const src = sourceOf(dir, a)
  const info = await probe(src)
  const out = derivedDir(dir)
  const rel = (f: string) => path.relative(dir, f)
  const d: Derived = { state: 'working', progress: 0, stamp, words: (await readDerived(dir, a.id))?.words }
  const last = { t: 0 }
  const progress = (f: number) => {
    if (Date.now() - last.t < 400) return
    last.t = Date.now()
    d.words = live.get(`${dir}\0${a.id}`)?.words ?? d.words
    tell({ ...d, progress: Math.min(0.99, f) })
  }
  if (a.kind === 'video' && !a.alpha && ['h264', 'hevc', 'vp9', 'av1'].includes(info.codec ?? '')) d.raw = true
  tell(d)
  /** write next to the final name, then move: a file under its name is always whole */
  const make = async (name: string, args: (f: string) => string[], onTime?: (s: number) => void, cwd?: string) => {
    const f = path.join(out, name)
    const tmp = path.join(out, `tmp-${process.pid}-${name}`)
    await ffmpeg(args(tmp), onTime, cwd)
    await rename(tmp, f)
    return f
  }

  if (a.kind === 'audio' || a.hasAudio) {
    const flac = await make(`${a.id}.flac`, (f) => ['-i', src, '-vn', '-map', '0:a:0', '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '2', '-sample_fmt', 's16', f])
    d.audio = rel(flac)
    Object.assign(d, await loudness(flac))
    d.lufs = (await measure(flac)).lufs
      // the sound takes seconds: listening and cutting by words need not wait for the picture
    d.words = (await readDerived(dir, a.id))?.words
    await saveDerived(dir, a.id, d)
    tell(d)
  }

  if (a.kind === 'image') {
    if (/\.(png|jpe?g|webp)$/i.test(src)) {
      const f = path.join(out, `${a.id}${path.extname(src).toLowerCase()}`)
      await copyFile(src, f)
      d.play = rel(f)
    } else if (MAC && /\.heic$/i.test(src)) {
      const f = path.join(out, `${a.id}.jpg`)
      await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', src, '--out', f])
      d.play = rel(f)
    } else d.play = rel(await make(`${a.id}.png`, (f) => ['-i', src, '-frames:v', '1', f]))
    const strip = await make(`${a.id}.strip.jpg`, (f) => ['-i', path.join(dir, d.play!), '-vf', `scale=-2:${STRIP_H}`, '-frames:v', '1', '-q:v', '4', f])
    const s = await probe(strip)
    d.strip = { file: rel(strip), every: 1, width: s.width!, height: s.height!, count: 1 }
  }

  if (a.kind === 'video') {
    const fps = p.fps
    // half again the picture's size, so a 150% close-up stays sharp
    const maxW = Math.round(p.width * 1.5)
    const maxH = Math.round(p.height * 1.5)
    const box = `scale=w='min(iw,max(${maxW},trunc(${maxH}*iw/ih)))':h=-2:flags=lanczos`
    if (a.alpha) {
      const dec = info.codec === 'vp9' ? ['-c:v', 'libvpx-vp9'] : info.codec === 'vp8' ? ['-c:v', 'libvpx'] : []
      d.play = rel(
        await make(
          `${a.id}.webm`,
          (f) => [...dec, '-i', src, '-an', '-vf', `fps=${fps}:start_time=0,${box}`, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-g', String(Math.round(fps / 2)), '-crf', '16', '-b:v', '0', '-row-mt', '1', '-cpu-used', '4', '-auto-alt-ref', '0', f],
          (t) => progress((t / a.dur) * 0.9),
        ),
      )
    } else {
      const made = await picture(src, info, { fps, maxW, maxH, box }, (args, cwd) => make(`${a.id}.mp4`, args, (t) => progress((t / a.dur) * 0.97), cwd))
      d.play = rel(made.file)
      d.bits = made.bits
      d.made = PLAY_VERSION
      if (deep(info)) d.deep = true
    }
    const ratio = (a.width ?? 9) / (a.height ?? 16)
    const w = Math.max(2, Math.round((STRIP_H * ratio) / 2) * 2)
    const every = Math.max(1, Math.ceil((a.dur * w) / 60_000))
    const count = Math.max(1, Math.ceil(a.dur / every))
    const strip = await make(`${a.id}.strip.jpg`, (f) => ['-skip_frame', 'nokey', '-i', path.join(dir, d.play!), '-vf', `fps=1/${every}:start_time=0:round=up,scale=${w}:${STRIP_H},tile=${count}x1`, '-frames:v', '1', '-q:v', '5', f])
    d.strip = { file: rel(strip), every, width: w, height: STRIP_H, count }
  }

  delete d.progress
  delete d.raw
  d.state = 'ready'
  // listened to in the meantime
  d.words = (await readDerived(dir, a.id))?.words ?? d.words
  await saveDerived(dir, a.id, d)
  tell(d)
}

const jobs = new Map<string, Promise<void>>()
const live = new Map<string, Derived>()
/** being listened to, maybe while the picture is still being made */
const hearing = new Set<string>()
let chain: Promise<unknown> = Promise.resolve()

/** start making what is missing; `tell` hears about every step */
export async function ensure(dir: string, p: Project, tell: (id: string, d: Derived) => void): Promise<Record<string, Derived>> {
  await mkdir(derivedDir(dir), { recursive: true })
  const out: Record<string, Derived> = {}
  for (const a of Object.values(p.assets)) {
    const key = `${dir}\0${a.id}`
    if (jobs.has(key)) {
      out[a.id] = live.get(key) ?? { state: 'working', progress: 0 }
      continue
    }
    const had = await readDerived(dir, a.id)
    const st = await stat(sourceOf(dir, a)).catch(() => null)
    const stamp = st ? `${st.size}-${Math.round(st.mtimeMs)}-${p.fps}` : null
    const whole = had?.state === 'ready' && [had.play, had.audio, had.strip?.file].every((f) => !f || existsSync(path.join(dir, f)))
    // the original may be gone or on another disk: what was made from it still plays
    // a playing copy made the old way (too squeezed, 8 bits for log) is made again, once
    if (whole && stamp && had.stamp === stamp && a.kind === 'video' && !a.alpha && had.play && (had.made ?? 1) < PLAY_VERSION) had.state = 'working'
    if (whole && had.state === 'ready' && (!stamp || had.stamp === stamp)) {
      // made before loudness was measured
      if (had.audio && had.lufs === undefined) {
        const { lufs } = await measure(path.join(dir, had.audio)).catch(() => ({ lufs: -70 }))
        const now = (await readDerived(dir, a.id)) ?? had
        await saveDerived(dir, a.id, { ...now, lufs })
        out[a.id] = { ...now, lufs }
      } else out[a.id] = had
      continue
    }
    if (!stamp) {
      out[a.id] = { state: 'error', error: `找不到原文件：${sourceOf(dir, a)}` }
      continue
    }
    const say = (d: Derived) => {
      live.set(key, d)
      tell(a.id, hearing.has(key) ? { ...d, transcribing: true } : d)
    }
    out[a.id] = { state: 'working', progress: 0 }
    live.set(key, out[a.id])
    const job = chain
      .catch(() => {})
      .then(() => build(dir, p, a, say, stamp))
      .catch((e: Error) => say({ state: 'error', error: e.message }))
      .finally(() => {
        jobs.delete(key)
        live.delete(key)
      })
    chain = job
    jobs.set(key, job)
  }
  return out
}

/** wait until nothing is being made for a project */
export async function settled(dir: string): Promise<void> {
  for (;;) {
    const mine = [...jobs].filter(([k]) => k.startsWith(`${dir}\0`)).map(([, j]) => j)
    if (!mine.length) return
    await Promise.all(mine)
  }
}

/** delete what can be made again from the originals; words stay. Returns the bytes freed. */
export async function clean(dir: string): Promise<number> {
  let n = 0
  for (const f of await readdir(derivedDir(dir)).catch(() => [])) {
    if (!/\.(mp4|webm|flac)$/.test(f)) continue
    const at = path.join(derivedDir(dir), f)
    n += (await stat(at)).size
    await unlink(at)
  }
  return n
}

const stretching = new Map<string, Promise<string>>()
/** the sound at another speed with the same pitch */
export async function stretch(dir: string, id: string, speed: number): Promise<string> {
  return treat(dir, id, speed, null)
}

/** the sound of an asset at a speed, through what is baked into it; made once and kept */
export async function treat(dir: string, id: string, speed: number, b: Baked | null): Promise<string> {
  const d = await readDerived(dir, id)
  if (!d?.audio) throw new Refused('这个素材没有声音', 404)
  const key = bakeKey(b)
  const out = path.join(derivedDir(dir), `${id}.${d.stamp}.x${speed}${key ? `.${key}.${FILTERS}` : ''}.flac`)
  if (existsSync(out)) return out
  let job = stretching.get(out)
  if (!job) {
    const tmp = path.join(path.dirname(out), `tmp-${process.pid}-${path.basename(out)}`)
    job = ffmpeg(['-i', path.join(dir, d.audio), '-af', filters(speed, b), '-sample_fmt', 's16', tmp])
      .then(() => rename(tmp, out))
      .then(() => out)
      .finally(() => stretching.delete(out))
    stretching.set(out, job)
  }
  return job
}

// ---------- words ----------

/**
 * Whisper puts the first word after a pause up to 0.3 s early. Move such a start to
 * where the voice really begins, and an end back to where it stops.
 */
export function refine(words: Word[], rms: number[]): Word[] {
  const speech = [...rms].filter((v) => v > 3).sort((a, b) => a - b)
  const floor = Math.max(3, (speech[Math.floor(speech.length * 0.6)] ?? 10) * 0.14)
  const loud = (t: number) => (rms[Math.floor(t * PEAKS)] ?? 0) > floor
  return words.map((w, i) => {
    let { s, e } = w
    const prev = words[i - 1]
    if (!prev || s - prev.e > 0.02 || !loud(s)) {
      for (let t = s; t < Math.min(e - 0.06, s + 0.45); t += 0.01)
        if (loud(t) && loud(t + 0.02)) {
          s = t
          break
        }
    }
    while (e - s > 0.08 && !loud(e - 0.01)) e -= 0.01
    return { w: w.w, s: +s.toFixed(3), e: +e.toFixed(3) }
  })
}

/** whisper cuts latin words into pieces (" G", "P", "T"): a piece without a space before it belongs to the last one */
export function wholeWords(raw: Word[]): Word[] {
  const out: Word[] = []
  for (const w of raw) {
    const last = out.at(-1)
    if (last && /^[A-Za-z0-9.'%-]/.test(w.w) && /[A-Za-z0-9.'-]$/.test(last.w) && w.s - last.e < 0.25) {
      last.w += w.w
      last.e = w.e
    } else out.push({ ...w })
  }
  return out.map((w) => ({ ...w, w: w.w.trim() }))
}

export async function transcribe(dir: string, a: Asset, tell: (d: Derived) => void, language = 'zh'): Promise<Word[]> {
  const d = await readDerived(dir, a.id)
  if (!d?.audio) throw new Refused('这个素材没有声音，或还没处理完')
  const key = `${dir}\0${a.id}`
  hearing.add(key)
  tell({ ...(live.get(key) ?? d), transcribing: true })
  const base = path.join(derivedDir(dir), `whisper-${a.id}`)
  try {
    await ffmpeg(['-i', path.join(dir, d.audio), '-ac', '1', '-ar', '16000', `${base}.wav`])
    // silence gets "heard" as whole sentences nobody said
    const sound = await measure(`${base}.wav`)
    if (sound.lufs <= -55 && sound.peak < -40) throw new Refused(NO_VOICE)
    const raw = (await listen(base, language)).filter((w) => w.word.trim()).map((w) => ({ w: w.word, s: w.start, e: Math.max(w.end, w.start + 0.04) }))
    if (madeUp(raw.map((w) => w.w))) throw new Refused(NO_VOICE)
    const words = refine(wholeWords(raw), d.rms ?? [])
    hearing.delete(key)
    // the picture may have got ready in the meantime
    await saveDerived(dir, a.id, { ...((await readDerived(dir, a.id)) ?? d), words })
    const now = live.get(key)
    if (now) live.set(key, { ...now, words })
    tell(live.get(key) ?? { ...d, ...(await readDerived(dir, a.id)), words })
    return words
  } catch (e) {
    hearing.delete(key)
    tell(live.get(key) ?? (await readDerived(dir, a.id)) ?? d)
    if (e instanceof Refused) throw e
    throw new Refused(`听写失败：${(e as Error).message.slice(-300)}`, 500)
  } finally {
    await unlink(`${base}.wav`).catch(() => {})
  }
}

/** words written elsewhere (a corrected transcript) */
export async function setWords(dir: string, id: string, words: Word[]): Promise<Derived> {
  const d = await readDerived(dir, id)
  if (!d) throw new Refused('素材还没处理完')
  if (!Array.isArray(words) || words.some((w) => typeof w.w !== 'string' || !(w.e > w.s))) throw new Refused('逐字稿格式：[{"w":"字","s":开始秒,"e":结束秒}, …]')
  const next = { ...d, words: [...words].sort((a, b) => a.s - b.s) }
  await saveDerived(dir, id, next)
  return next
}
