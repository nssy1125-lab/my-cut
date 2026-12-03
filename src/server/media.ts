// Turning any source file into what the editor can play exactly: a film with a
// key frame every half second at the project's frame rate, lossless sound, a
// loudness curve and a strip of small pictures. Originals are only read.

import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { uid, type Asset, type Project, type Word } from '../shared/model'
import { Refused } from './store'

const run = promisify(execFile)

// an app started from the Dock has almost no PATH
const PATHS = [path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH ?? '').split(':'), '/usr/bin', '/bin']
export const ENV = { ...process.env, PATH: [...new Set(PATHS)].join(':') }
export function tool(name: string): string | null {
  for (const p of PATHS) if (p && existsSync(path.join(p, name))) return path.join(p, name)
  return null
}
const need = (name: string) => {
  const t = tool(name)
  if (!t) throw new Refused(`找不到 ${name}。请先安装 ffmpeg（终端机：brew install ffmpeg）`, 500)
  return t
}

export async function ffmpeg(args: string[], onTime?: (seconds: number) => void): Promise<string> {
  return new Promise((ok, no) => {
    const p = spawn(need('ffmpeg'), ['-hide_banner', '-nostdin', '-y', ...args], { env: ENV, stdio: ['ignore', 'ignore', 'pipe'] })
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
  codec?: string
}

const IMAGE = /\.(png|jpe?g|webp|heic|avif|bmp|tiff?)$/i

export async function probe(file: string): Promise<Probe> {
  if (!existsSync(file)) throw new Refused(`找不到文件：${file}`)
  const { stdout } = await run(need('ffprobe'), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { env: ENV, maxBuffer: 1 << 24 }).catch(() => {
    throw new Refused(`读不了这个文件：${path.basename(file)}`)
  })
  const j = JSON.parse(stdout) as { streams: Record<string, any>[]; format: { duration?: string } }
  const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = j.streams.find((s) => s.codec_type === 'audio')
  if (!v && !a) throw new Refused(`里面没有画面也没有声音：${path.basename(file)}`)
  const rot = Math.abs(Number(v?.side_data_list?.find((s: any) => s.rotation !== undefined)?.rotation ?? 0)) % 180 === 90
  const size = v ? { width: rot ? v.height : v.width, height: rot ? v.width : v.height } : {}
  const still = !!v && IMAGE.test(file)
  return {
    kind: still ? 'image' : v ? 'video' : 'audio',
    dur: still ? 0 : Number(j.format.duration ?? v?.duration ?? a?.duration ?? 0),
    ...size,
    hasAudio: !!a && !still,
    alpha: !!v && (/yuva|rgba|bgra|argb|gbrap|ya/.test(v.pix_fmt ?? '') || v.tags?.alpha_mode === '1' || v.tags?.ALPHA_MODE === '1'),
    hdr: ['smpte2084', 'arib-std-b67'].includes(v?.color_transfer),
    codec: v?.codec_name,
  }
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
}

export const derivedDir = (dir: string) => path.join(dir, '.cut', 'media')
const sidecar = (dir: string, id: string) => path.join(derivedDir(dir), `${id}.json`)
export const sourceOf = (dir: string, a: Asset) => path.resolve(dir, a.path)

export async function readDerived(dir: string, id: string): Promise<Derived | null> {
  try {
    return JSON.parse(await readFile(sidecar(dir, id), 'utf8')) as Derived
  } catch {
    return null
  }
}
async function saveDerived(dir: string, id: string, d: Derived) {
  const f = sidecar(dir, id)
  await writeFile(`${f}.tmp`, JSON.stringify(d))
  await rename(`${f}.tmp`, f)
}

const PEAKS = 100
async function loudness(flac: string): Promise<{ peaks: number[]; rms: number[] }> {
  const rate = 8000
  const p = spawn(need('ffmpeg'), ['-v', 'error', '-nostdin', '-i', flac, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { env: ENV, stdio: ['ignore', 'pipe', 'ignore'] })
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
  return { lufs: Number(sum.match(/I:\s+(-?[\d.]+|-inf)/)?.[1] ?? -70) || -70, peak: Number(sum.match(/Peak:\s+(-?[\d.]+|-inf)/)?.[1] ?? -70) || -70 }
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
    tell({ ...d, progress: Math.min(0.99, f) })
  }
  tell(d)
  /** write next to the final name, then move: a file under its name is always whole */
  const make = async (name: string, args: (f: string) => string[], onTime?: (s: number) => void) => {
    const f = path.join(out, name)
    const tmp = path.join(out, `tmp-${process.pid}-${name}`)
    await ffmpeg(args(tmp), onTime)
    await rename(tmp, f)
    return f
  }

  if (a.kind === 'image') {
    if (/\.(png|jpe?g|webp)$/i.test(src)) {
      const f = path.join(out, `${a.id}${path.extname(src).toLowerCase()}`)
      await copyFile(src, f)
      d.play = rel(f)
    } else if (process.platform === 'darwin' && /\.heic$/i.test(src)) {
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
      const sdr = info.hdr ? 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv,' : ''
      d.play = rel(
        await make(
          `${a.id}.mp4`,
          (f) => ['-i', src, '-an', '-vf', `fps=${fps}:start_time=0,${sdr}${box},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', String(Math.round(fps / 2)), '-bf', '0', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', f],
          (t) => progress((t / a.dur) * 0.9),
        ),
      )
    }
    const ratio = (a.width ?? 9) / (a.height ?? 16)
    const w = Math.max(2, Math.round((STRIP_H * ratio) / 2) * 2)
    const every = Math.max(1, Math.ceil((a.dur * w) / 60_000))
    const count = Math.max(1, Math.ceil(a.dur / every))
    const strip = await make(`${a.id}.strip.jpg`, (f) => ['-skip_frame', 'nokey', '-i', path.join(dir, d.play!), '-vf', `fps=1/${every}:start_time=0:round=up,scale=${w}:${STRIP_H},tile=${count}x1`, '-frames:v', '1', '-q:v', '5', f])
    d.strip = { file: rel(strip), every, width: w, height: STRIP_H, count }
  }

  if (a.kind === 'audio' || a.hasAudio) {
    const flac = await make(`${a.id}.flac`, (f) => ['-i', src, '-vn', '-map', '0:a:0', '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '2', '-sample_fmt', 's16', f])
    d.audio = rel(flac)
    Object.assign(d, await loudness(flac))
    d.lufs = (await measure(flac)).lufs
  }
  delete d.progress
  d.state = 'ready'
  await saveDerived(dir, a.id, d)
  tell(d)
}

const jobs = new Map<string, Promise<void>>()
const live = new Map<string, Derived>()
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
    if (whole && (!stamp || had.stamp === stamp)) {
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
      tell(a.id, d)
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
  const d = await readDerived(dir, id)
  if (!d?.audio) throw new Refused('这个素材没有声音', 404)
  const out = path.join(derivedDir(dir), `${id}.${d.stamp}.x${speed}.flac`)
  if (existsSync(out)) return out
  let job = stretching.get(out)
  if (!job) {
    const steps: number[] = []
    let s = speed
    for (; s < 0.5; s /= 0.5) steps.push(0.5)
    for (; s > 2; s /= 2) steps.push(2)
    steps.push(s)
    const tmp = path.join(path.dirname(out), `tmp-${process.pid}-${path.basename(out)}`)
    job = ffmpeg(['-i', path.join(dir, d.audio), '-af', steps.map((x) => `atempo=${x}`).join(','), '-sample_fmt', 's16', tmp])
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
  const uvx = tool('uvx')
  if (!uvx || process.arch !== 'arm64' || process.platform !== 'darwin') throw new Refused('自动听写要 Apple 芯片的 Mac，并安装 uv（终端机：brew install uv）')
  tell({ ...d, transcribing: true })
  const base = path.join(derivedDir(dir), `whisper-${a.id}`)
  try {
    await ffmpeg(['-i', path.join(dir, d.audio), '-ac', '1', '-ar', '16000', `${base}.wav`])
    await run(uvx, ['--from', 'mlx-whisper', 'mlx_whisper', `${base}.wav`, '--model', 'mlx-community/whisper-large-v3-mlx', '--language', language, '--word-timestamps', 'True', '--condition-on-previous-text', 'False', '--output-format', 'json', '--output-dir', path.dirname(base), '--output-name', path.basename(base)], { env: ENV, maxBuffer: 1 << 26 })
    const j = JSON.parse(await readFile(`${base}.json`, 'utf8')) as { segments: { words?: { word: string; start: number; end: number }[] }[] }
    const raw = j.segments.flatMap((s) => s.words ?? []).filter((w) => w.word.trim()).map((w) => ({ w: w.word, s: w.start, e: Math.max(w.end, w.start + 0.04) }))
    const words = refine(wholeWords(raw), d.rms ?? [])
    const done = { ...d, words }
    await saveDerived(dir, a.id, done)
    tell(done)
    return words
  } catch (e) {
    tell(d)
    if (e instanceof Refused) throw e
    throw new Refused(`听写失败：${(e as Error).message.slice(-300)}`, 500)
  } finally {
    for (const x of ['.wav', '.json']) await unlink(base + x).catch(() => {})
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
