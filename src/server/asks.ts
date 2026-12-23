// 「丢片进来、选风格、等 AI 剪」。风格就是一个文件夹（README.md + 可以有 demo.mp4）；
// 排队记在项目自己的 ask.json 里，每条时间线一项。App 写，Claude / Codex 经命令行或 MCP 读。

import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rename } from './os'
import { newProject } from '../shared/model'
import { addLine, viewOf, type CutFile, type Line } from '../shared/lines'
import type { Input, Needs } from '../shared/needs'

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 学员自己装进去的先认，没有才用 App 里带的 */
export const styleFolders = () =>
  process.env.MYCUT_STYLES ? [process.env.MYCUT_STYLES] : [path.join(os.homedir(), 'my-cut', 'styles'), path.join(os.homedir(), 'MY CUT', 'styles'), path.join(APP, 'styles')]

export interface Style extends Needs {
  id: string
  name: string
  /** 一句适合什么片 */
  fit: string
  /** 给 AI 读的做法 */
  page: string
  demo?: string
}

/** 风格包里的 style.json；没有就当讲话片、直的 */
export function needsOf(json: string): Needs {
  let x: Partial<Needs> = {}
  try {
    x = JSON.parse(json.replace(/^\uFEFF/, '')) as Partial<Needs>
  } catch {
    // 没有或写坏了都照默认
  }
  return {
    input: x?.input === 'voice' || x?.input === 'clips' ? x.input : 'talk',
    size: /^\d{3,4}x\d{3,4}$/.test(x?.size ?? '') ? x.size! : '1080x1920',
    ...(typeof x?.need === 'string' ? { need: x.need } : {}),
    ...(x?.min ? { min: x.min } : {}),
  }
}

/** README 的第一行是名字；「适合…」那一句是说明 */
export function styleOf(id: string, readme: string): { name: string; fit: string } | undefined {
  const title = /^# +(.+)$/m.exec(readme)?.[1].trim()
  if (!title) return
  // 「风格 1：精简口播」整个是名字；冒号后面是一串形容的（黑底、青柠色…）就只要前面
  const [head, ...rest] = title.split(/[：:]/)
  const name = rest.join('：').includes('、') ? head.trim() : title
  const intro = readme.slice(readme.indexOf(title) + title.length).split(/\n(?:##|---|>)/)[0].replace(/\*\*/g, '')
  const lines = intro.split(/(?<=。)|\n/).map((s) => s.trim()).filter(Boolean)
  const fit = (lines.find((s) => s.startsWith('适合')) ?? lines.find((s) => s.includes('适合')) ?? lines[0] ?? '').replace(/。$/, '')
  return { name, fit }
}

export async function listStyles(folders = styleFolders()): Promise<Style[]> {
  const found = new Map<string, Style>()
  for (const f of folders)
    for (const d of await readdir(f, { withFileTypes: true }).catch(() => [])) {
      if (!d.isDirectory() || found.has(d.name)) continue
      const page = path.join(f, d.name, 'README.md')
      const s = styleOf(d.name, await readFile(page, 'utf8').catch(() => ''))
      if (!s) continue
      const demo = ['demo.mp4', 'demo.webm'].map((x) => path.join(f, d.name, x)).find((x) => existsSync(x))
      found.set(d.name, { id: d.name, ...s, ...needsOf(await readFile(path.join(f, d.name, 'style.json'), 'utf8').catch(() => '')), page, demo })
    }
  const nr = (s: Style) => Number(/\d+/.exec(s.name)?.[0] ?? 999)
  return [...found.values()].sort((a, b) => nr(a) - nr(b) || a.name.localeCompare(b.name, 'zh'))
}

// ---------- 排队 ----------

export interface Ask {
  line: string
  style: string
  name: string
  page: string
  state: 'waiting' | 'doing' | 'done'
  /** 材料是哪一种；旧的没写就是讲话片 */
  input?: Input
  /** 最近做到哪里 */
  step?: string
  asked: string
  at: string
  /** 成片 */
  out?: string
}

const file = (dir: string) => path.join(dir, 'ask.json')

export function asks(dir: string): Ask[] {
  try {
    const x = JSON.parse(readFileSync(file(dir), 'utf8')) as { asks?: Ask[] }
    return Array.isArray(x.asks) ? x.asks : []
  } catch {
    return []
  }
}
async function save(dir: string, list: Ask[]): Promise<void> {
  const tmp = `${file(dir)}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify({ asks: list }, null, 1))
  await rename(tmp, file(dir))
}
export async function addAsk(dir: string, line: string, s: Style): Promise<Ask> {
  const now = new Date().toISOString()
  const a: Ask = { line, style: s.id, name: s.name, page: s.page, input: s.input, state: 'waiting', asked: now, at: now }
  await save(dir, [...asks(dir).filter((x) => x.line !== line), a])
  return a
}
export async function dropAsk(dir: string, line: string): Promise<void> {
  await save(dir, asks(dir).filter((x) => x.line !== line))
}
/** AI 做了一步。没有排队的项目什么都不做 */
export async function noteStep(dir: string, line: string, step: string, more: { done?: boolean; keepDone?: boolean; out?: string } = {}): Promise<void> {
  const list = asks(dir)
  const a = list.find((x) => x.line === line)
  if (!a || (a.state === 'done' && more.keepDone)) return
  Object.assign(a, { state: more.done ? 'done' : 'doing', step, at: new Date().toISOString(), ...(more.out ? { out: more.out } : {}) })
  await save(dir, list)
}

/**
 * 换风格用的新时间线：只带剪好的讲话过去。卡片、字幕、大字、音乐、音效照新风格重做，
 * 人画面上一套风格加的推近和放大拿掉。原本的时间线不动。
 */
export function restyle(f: CutFile, from: string, name: string): { file: CutFile; line: Line } {
  const { file: next, line } = addLine(f, { from, name })
  const view = viewOf(next, line.id)
  const tracks = view.tracks.map((t) => ({
    ...t,
    clips: !t.main
      ? []
      : t.clips
          .filter((c) => !c.id.startsWith('snd-'))
          .map((c) => {
            if (c.type !== 'media') return c
            const { scale: _s, zoomTo: _z, x: _x, y: _y, ...rest } = c
            return rest
          }),
  }))
  const body = { tracks, styles: newProject('').styles }
  return {
    line,
    file: { ...next, timelines: next.timelines!.map((l) => (l.id === line.id ? { ...l, ...body } : l)) },
  }
}
