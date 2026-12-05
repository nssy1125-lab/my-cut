// The last step of an export: the window sends the finished picture and the mixed
// sound, this brings the sound to its loudness and writes the files.

import { existsSync } from 'node:fs'
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isText, type Project } from '../shared/model'
import { ffmpeg, measure, probe } from './media'
import { rename } from './os'
import { Refused } from './store'

export interface ExportOptions {
  name?: string
  /** also a version without the music */
  nobgm?: boolean
  /** also small versions for sending (under 30 MB) */
  share?: boolean
  srt?: boolean
}
export interface ExportResult {
  files: { path: string; what: string; bytes: number; lufs?: number; peak?: number }[]
  warnings: string[]
}

const PEAK = -1

/** AAC can come out louder than what went in: measure the result, press harder until it fits */
async function mux(video: string, wav: string, out: string, target: number, vArgs: string[], aRate: string): Promise<{ lufs: number; peak: number }> {
  const raw = await measure(wav)
  let gain = raw.lufs > -60 ? target - raw.lufs : 0
  let limit = 0.84
  for (let i = 0; ; i++) {
    const af = `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=${limit.toFixed(3)}:level=0:attack=1:release=50,aresample=48000`
    const src = i === 0 ? video : out + '.v.mp4'
    const tmp = `${out}.tmp.mp4`
    await ffmpeg(['-i', src, '-i', wav, '-map', '0:v:0', '-map', '1:a:0', ...(i === 0 ? vArgs : ['-c:v', 'copy']), '-af', af, '-c:a', 'aac', '-b:a', aRate, '-ar', '48000', '-movflags', '+faststart', tmp])
    const got = await measure(tmp)
    const off = target - got.lufs
    const silent = raw.lufs <= -60
    if ((got.peak <= PEAK && (Math.abs(off) <= 0.5 || silent)) || i >= 4) {
      await rename(tmp, out)
      await unlink(out + '.v.mp4').catch(() => {})
      return got
    }
    if (got.peak > PEAK) limit *= 10 ** ((PEAK - 0.2 - got.peak) / 20)
    if (!silent) gain += off
    await rename(tmp, out + '.v.mp4')
  }
}

const srtTime = (t: number) => {
  const ms = Math.round(t * 1000)
  const p = (n: number, l = 2) => String(n).padStart(l, '0')
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`
}
export function srt(p: Project): string {
  const lines = p.tracks.filter((t) => t.kind === 'text' && !t.hidden).flatMap((t) => t.clips.filter(isText).filter((c) => !c.off && (c.style ?? 'caption').startsWith('caption'))).sort((a, b) => a.start - b.start)
  return lines.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.start + c.dur)}\n${c.text}${c.sub ? `\n${c.sub}` : ''}\n`).join('\n')
}

/** <name>_v1, _v2 …: an export never replaces an earlier one */
export function nextName(dir: string, name: string): string {
  for (let i = 1; ; i++) if (!existsSync(path.join(dir, 'out', `${name}_v${i}.mp4`))) return `${name}_v${i}`
}

/** the recording of a replay as a film; `part`: the piece of the page to keep, as shares of it (upright) */
export async function saveReplay(dir: string, name: string, raw: string, part?: number[]): Promise<string> {
  await mkdir(path.join(dir, 'out'), { recursive: true })
  const to = path.join(dir, 'out', `${nextName(dir, `${fileName(name)}_重播`)}.mp4`)
  const size = part ? `crop=iw*${part[2]}:ih*${part[3]}:iw*${part[0]}:ih*${part[1]},scale=1080:1920:flags=lanczos` : 'scale=trunc(iw/2)*2:trunc(ih/2)*2'
  const tmp = `${to}.tmp.mp4`
  try {
    // a page sends a picture only when something moved
    await ffmpeg(['-y', '-i', raw, '-vf', `fps=30,${size}:out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p`, '-c:v', 'libx264', '-preset', 'fast', '-crf', '17', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-af', 'aresample=48000:async=1', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', tmp])
    await rename(tmp, to)
  } finally {
    await unlink(tmp).catch(() => {})
  }
  return to
}

const fileName = (s: string) => s.trim().replace(/[/\\:*?"<>|\s]+/g, '_') || 'film'

export async function finish(dir: string, p: Project, o: ExportOptions, parts: { video: string; mix: string; nobgm?: string }, say: (step: string, f: number) => void): Promise<ExportResult> {
  const out = path.join(dir, 'out')
  await mkdir(out, { recursive: true })
  const clean = fileName(o.name || p.name)
  const base = path.join(out, nextName(dir, clean))
  const files: ExportResult['files'] = []
  const warnings: string[] = []
  const v = await probe(parts.video)
  if (!v.dur) throw new Refused('画面是空的', 500)
  const versions = [{ wav: parts.mix, tag: '', what: '成片' }, ...(o.nobgm && parts.nobgm ? [{ wav: parts.nobgm, tag: '_nobgm', what: '无音乐版' }] : [])]
  const bitrate = Math.min(2600, Math.floor((27 * 8 * 1000) / v.dur - 170))
  const steps = versions.length * (o.share ? 2 : 1)
  let n = 0
  const add = async (file: string, what: string, m: { lufs: number; peak: number }) => {
    files.push({ path: file, what, bytes: (await stat(file)).size, lufs: m.lufs, peak: m.peak })
    if (m.lufs > -60 && Math.abs(m.lufs - p.audio.loudness) > 1) warnings.push(`${what}的响度是 ${m.lufs} LUFS，目标 ${p.audio.loudness}`)
    if (m.peak > PEAK) warnings.push(`${what}的最高点是 ${m.peak} dB，上传后可能破音`)
  }
  for (const x of versions) {
    const master = `${base}${x.tag}.mp4`
    say(`合成${x.what}`, n++ / steps)
    await add(master, x.what, await mux(parts.video, x.wav, master, p.audio.loudness, ['-c:v', 'copy'], '256k'))
    if (o.share) {
      const small = `${base}${x.tag}_share.mp4`
      say(`压缩${x.what}的手机版`, n++ / steps)
      await add(small, `${x.what}（手机版）`, await mux(parts.video, x.wav, small, p.audio.loudness, ['-c:v', 'libx264', '-preset', 'slow', '-b:v', `${bitrate}k`, '-maxrate', `${Math.round(bitrate * 1.35)}k`, '-bufsize', `${bitrate * 2}k`, '-pix_fmt', 'yuv420p'], '160k'))
    }
  }
  if (o.srt && !srt(p)) warnings.push('没有字幕，所以没有 .srt')
  else if (o.srt) {
    await writeFile(`${base}.srt`, srt(p))
    files.push({ path: `${base}.srt`, what: '字幕档', bytes: (await stat(`${base}.srt`)).size })
  }
  return { files, warnings }
}
