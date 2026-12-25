// Where projects live and how they are saved. A project is a folder with a
// cut.json; everything the app makes from it goes into <project>/.cut, finished
// films into <project>/out. Saving needs the version you read, so two editors
// (the window and Claude) cannot overwrite each other unnoticed.

import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rename, WIN } from './os'
import { findLine, linesOf, putView, usedIn, viewOf, type CutFile, type Line } from '../shared/lines'
import { allStyles, check, duration, newProject, type Project } from '../shared/model'

export const FILE = 'cut.json'

export interface Library {
  id: string
  name: string
  path: string
  kind: 'music' | 'sfx' | 'video'
}
export interface Config {
  /** folder whose subfolders are projects */
  root: string
  libraries: Library[]
  /** folders with font files */
  fonts: string[]
  /** the look of texts in a new project */
  styles?: Project['styles']
  /** false: do not look on GitHub whether there is a newer version */
  updates?: boolean
}

export const HOME_DIR = process.env.MYCUT_HOME || path.join(os.homedir(), '.mycut')
const configFile = () => path.join(HOME_DIR, 'config.json')

export function config(): Config {
  const base: Config = { root: path.join(os.homedir(), WIN ? 'Videos' : 'Movies', 'MY CUT'), libraries: [], fonts: [] }
  try {
    return { ...base, ...(JSON.parse(readFileSync(configFile(), 'utf8')) as Partial<Config>) }
  } catch {
    return base
  }
}

/** the music and sounds that come with the app; kept out of config.json, so a moved or updated app still finds them */
const SOUNDS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sounds')
export function builtin(at = SOUNDS): Library[] {
  const all: Library[] = [
    { id: 'mycut-music', name: '内建音乐', path: path.join(at, 'music'), kind: 'music' },
    { id: 'mycut-sfx', name: '内建音效', path: path.join(at, 'sfx'), kind: 'sfx' },
  ]
  return all.filter((l) => existsSync(l.path) && readdirSync(l.path).some((f) => /\.(mp3|m4a|wav)$/i.test(f)))
}
/** his own folders first, then what comes with the app */
export const libraries = () => [...config().libraries, ...builtin()]

export async function saveConfig(patch: Partial<Config>): Promise<Config> {
  const next = { ...config(), ...patch }
  await mkdir(HOME_DIR, { recursive: true })
  await writeFile(configFile(), JSON.stringify(next, null, 2))
  return next
}

export class Refused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

export const inside = (dir: string, file: string) => {
  const rel = path.relative(dir, file)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** a project folder by its name under the root (or by its full path, if that is under the root) */
export function projectDir(name: string): string {
  const root = path.resolve(config().root)
  const dir = path.resolve(root, name)
  if (!name || !inside(root, dir)) throw new Refused('项目要在项目文件夹里面')
  return dir
}

const hash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16)
/** what a timeline looks like, then what the whole file looks like: work on two timelines does not collide */
const etagOf = (f: CutFile, id: string, text: string) => {
  const { name: _n, assets: _a, ...own } = viewOf(f, id)
  return `${hash(JSON.stringify(own))}-${hash(text)}`
}

export interface LineInfo extends Line {
  dur: number
  width: number
  height: number
  /** the assets it shows */
  uses: string[]
  /** notes that are not done yet */
  notes: number
}
export interface Read {
  /** the asked timeline, as if it were the only one */
  project: Project
  etag: string
  line: Line
  lines: LineInfo[]
}

async function open(dir: string): Promise<{ text: string; file: CutFile }> {
  const at = path.join(dir, FILE)
  if (!existsSync(at)) throw new Refused(`这里没有项目：${dir}`, 404)
  const text = await readFile(at, 'utf8')
  let file: CutFile
  try {
    file = JSON.parse(text)
  } catch (e) {
    throw new Refused(`cut.json 不是正确的 JSON：${(e as Error).message}`, 422)
  }
  if (file.app !== 'my-cut' || !Array.isArray(file.tracks) || file.timelines?.some((l) => !Array.isArray(l.tracks))) throw new Refused('cut.json 不是 MY CUT 的项目', 422)
  return { text, file }
}
const lineIn = (f: CutFile, tl?: string | null): Line => {
  const l = findLine(f, tl ?? undefined)
  if (!l) throw new Refused(`没有「${tl}」这条时间线，现在有：${linesOf(f).map((x) => `${x.id} ${x.name}`).join('、')}`, 404)
  return l
}
const tell = (f: CutFile, line: Line, text: string): Read => ({
  project: viewOf(f, line.id),
  etag: etagOf(f, line.id, text),
  line,
  lines: linesOf(f).map((l) => {
    const p = viewOf(f, l.id)
    return { ...l, dur: duration(p), width: p.width, height: p.height, uses: usedIn(p), notes: (p.notes ?? []).filter((n) => !n.done).length }
  }),
})

/** one timeline of a project, by its id or name; the first one if not said */
export async function read(dir: string, tl?: string | null): Promise<Read> {
  const { text, file } = await open(dir)
  return tell(file, lineIn(file, tl), text)
}

const queue = new Map<string, Promise<unknown>>()
/** one write at a time per project */
function serial<T>(dir: string, work: () => Promise<T>): Promise<T> {
  const next = (queue.get(dir) ?? Promise.resolve()).catch(() => {}).then(work)
  queue.set(dir, next)
  return next
}

const HISTORY_EVERY = 3 * 60_000
const HISTORY_KEEP = 80

async function keepHistory(dir: string, text: string, always = false) {
  const h = path.join(dir, '.cut', 'history')
  await mkdir(h, { recursive: true })
  const files = (await readdir(h)).filter((f) => f.endsWith('.json')).sort()
  const last = files.at(-1)
  if (!always && last && Date.now() - (await stat(path.join(h, last))).mtimeMs < HISTORY_EVERY) return
  await writeFile(path.join(h, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`), text)
  for (const f of files.slice(0, Math.max(0, files.length + 1 - HISTORY_KEEP))) await unlink(path.join(h, f)).catch(() => {})
}

async function put(dir: string, text: string, was: string | null, always = false) {
  if (was === text) return
  if (was !== null) await keepHistory(dir, was, always)
  await mkdir(dir, { recursive: true })
  const tmp = `${path.join(dir, FILE)}.${process.pid}.tmp`
  await writeFile(tmp, text)
  await rename(tmp, path.join(dir, FILE))
}
const textOf = (f: CutFile) => JSON.stringify(f, null, 1) + '\n'

/**
 * save a timeline; `base` is the version the edit started from (null = must not exist yet).
 * `merged`: something else in the file had changed, and is kept
 */
export function write(dir: string, project: CutFile, base: string | null, tl?: string | null): Promise<{ etag: string; merged: boolean }> {
  return serial(dir, async () => {
    const gone = () => new Refused('项目已经在别处改过了，请重新载入', 409)
    if (project?.app !== 'my-cut' || !Array.isArray(project.tracks)) throw new Refused('不是 MY CUT 的项目', 422)
    if (base === null) {
      if (existsSync(path.join(dir, FILE))) throw gone()
      const text = textOf(project)
      await put(dir, text, null)
      return { etag: etagOf(project, linesOf(project)[0].id, text), merged: false }
    }
    if (!existsSync(path.join(dir, FILE))) throw gone()
    const { text: was, file } = await open(dir)
    const line = lineIn(file, tl)
    const [own, all] = etagOf(file, line.id, was).split('-')
    const [own0, all0] = base.split('-')
    const fresh = all === all0
    // the whole file, as it lies on disk, can only replace the one it was made from
    const whole = !!project.timelines || !!project.timeline
    if (own !== own0 || (whole && !fresh)) throw gone()
    const next = whole ? project : putView(file, line.id, project, fresh)
    const text = textOf(next)
    await put(dir, text, was)
    return { etag: etagOf(next, whole ? (findLine(next, line.id) ?? linesOf(next)[0]).id : line.id, text), merged: !fresh }
  })
}

/** read, change, save, again if somebody saved in between */
export async function update(dir: string, f: (p: Project) => Project, tl?: string | null): Promise<{ project: Project; etag: string }> {
  for (let i = 0; ; i++) {
    const { project, etag, line } = await read(dir, tl)
    const next = f(structuredClone(project))
    try {
      return { project: next, etag: (await write(dir, next, etag, line.id)).etag }
    } catch (e) {
      if (!(e instanceof Refused && e.status === 409) || i > 5) throw e
    }
  }
}

/** add, rename or remove timelines; gives back the one named by `f` */
export function rearrange(dir: string, f: (file: CutFile) => { file: CutFile; line: string }): Promise<Read> {
  return serial(dir, async () => {
    const { text: was, file } = await open(dir)
    const { file: next, line } = f(structuredClone(file))
    const text = textOf(next)
    // a removed timeline can be found back in .cut/history
    await put(dir, text, was, linesOf(next).length < linesOf(file).length)
    return tell(next, lineIn(next, line), text)
  })
}

export async function create(name: string, o: { width?: number; height?: number; fps?: number; folder?: string } = {}): Promise<string> {
  const clean = (o.folder ?? name).trim().replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+/, '')
  if (!clean) throw new Refused('项目要有名字')
  const dir = projectDir(clean)
  if (existsSync(path.join(dir, FILE))) throw new Refused(`已经有「${clean}」这个项目了`, 409)
  const p = newProject(name.trim() || clean, o)
  // what was not chosen in the settings follows the caption that was
  await write(dir, { ...p, styles: allStyles({ styles: { title: p.styles.title, label: p.styles.label, ...config().styles } }) }, null)
  return dir
}

export interface ProjectInfo {
  /** 排队给 AI 剪的最新一项 */
  ask?: import('./asks').Ask
  folder: string
  name: string
  dur: number
  width: number
  height: number
  /** how many timelines */
  lines: number
  updated: number
  /** when its picture was made, 0 = none yet */
  poster: number
  problems: number
}

export async function list(): Promise<ProjectInfo[]> {
  const root = config().root
  const out: ProjectInfo[] = []
  for (const d of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue
    const file = path.join(root, d.name, FILE)
    if (!existsSync(file)) continue
    try {
      const { project: p, lines } = await read(path.join(root, d.name))
      out.push({
        folder: d.name,
        name: p.name,
        dur: duration(p),
        width: p.width,
        height: p.height,
        lines: lines.length,
        updated: (await stat(file)).mtimeMs,
        poster: (await stat(path.join(root, d.name, '.cut', 'poster.jpg')).catch(() => null))?.mtimeMs ?? 0,
        problems: check(p).length,
      })
    } catch {
      out.push({ folder: d.name, name: `${d.name}（cut.json 读不了）`, dur: 0, width: 0, height: 0, lines: 1, updated: 0, poster: 0, problems: 1 })
    }
  }
  return out.sort((a, b) => b.updated - a.updated)
}
