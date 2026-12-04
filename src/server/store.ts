// Where projects live and how they are saved. A project is a folder with a
// cut.json; everything the app makes from it goes into <project>/.cut, finished
// films into <project>/out. Saving needs the version you read, so two editors
// (the window and Claude) cannot overwrite each other unnoticed.

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { rename, WIN } from './os'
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
}

const HOME_DIR = process.env.MYCUT_HOME || path.join(os.homedir(), '.mycut')
const configFile = () => path.join(HOME_DIR, 'config.json')

export function config(): Config {
  const base: Config = { root: path.join(os.homedir(), WIN ? 'Videos' : 'Movies', 'MY CUT'), libraries: [], fonts: [] }
  try {
    return { ...base, ...(JSON.parse(readFileSync(configFile(), 'utf8')) as Partial<Config>) }
  } catch {
    return base
  }
}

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

export const etagOf = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16)

export async function read(dir: string): Promise<{ project: Project; etag: string }> {
  const file = path.join(dir, FILE)
  if (!existsSync(file)) throw new Refused(`这里没有项目：${dir}`, 404)
  const text = await readFile(file, 'utf8')
  let project: Project
  try {
    project = JSON.parse(text)
  } catch (e) {
    throw new Refused(`cut.json 不是正确的 JSON：${(e as Error).message}`, 422)
  }
  if (project.app !== 'my-cut' || !Array.isArray(project.tracks)) throw new Refused('cut.json 不是 MY CUT 的项目', 422)
  return { project, etag: etagOf(text) }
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

async function keepHistory(dir: string, text: string) {
  const h = path.join(dir, '.cut', 'history')
  await mkdir(h, { recursive: true })
  const files = (await readdir(h)).filter((f) => f.endsWith('.json')).sort()
  const last = files.at(-1)
  if (last && Date.now() - (await stat(path.join(h, last))).mtimeMs < HISTORY_EVERY) return
  await writeFile(path.join(h, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`), text)
  for (const f of files.slice(0, Math.max(0, files.length + 1 - HISTORY_KEEP))) await unlink(path.join(h, f)).catch(() => {})
}

/** save; `base` is the version the edit started from (null = must not exist yet) */
export function write(dir: string, project: Project, base: string | null): Promise<string> {
  return serial(dir, async () => {
    const file = path.join(dir, FILE)
    const now = existsSync(file) ? await readFile(file, 'utf8') : null
    if (now === null ? base !== null : etagOf(now) !== base) throw new Refused('项目已经在别处改过了，请重新载入', 409)
    if (project?.app !== 'my-cut' || !Array.isArray(project.tracks)) throw new Refused('不是 MY CUT 的项目', 422)
    const text = JSON.stringify(project, null, 1) + '\n'
    if (now === text) return etagOf(text)
    if (now !== null) await keepHistory(dir, now)
    await mkdir(dir, { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await writeFile(tmp, text)
    await rename(tmp, file)
    return etagOf(text)
  })
}

/** read, change, save, again if somebody saved in between */
export async function update(dir: string, f: (p: Project) => Project): Promise<{ project: Project; etag: string }> {
  for (let i = 0; ; i++) {
    const { project, etag } = await read(dir)
    const next = f(structuredClone(project))
    try {
      return { project: next, etag: await write(dir, next, etag) }
    } catch (e) {
      if (!(e instanceof Refused && e.status === 409) || i > 5) throw e
    }
  }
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
  folder: string
  name: string
  dur: number
  width: number
  height: number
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
      const { project: p } = await read(path.join(root, d.name))
      out.push({
        folder: d.name,
        name: p.name,
        dur: duration(p),
        width: p.width,
        height: p.height,
        updated: (await stat(file)).mtimeMs,
        poster: (await stat(path.join(root, d.name, '.cut', 'poster.jpg')).catch(() => null))?.mtimeMs ?? 0,
        problems: check(p).length,
      })
    } catch {
      out.push({ folder: d.name, name: `${d.name}（cut.json 读不了）`, dur: 0, width: 0, height: 0, updated: 0, poster: 0, problems: 1 })
    }
  }
  return out.sort((a, b) => b.updated - a.updated)
}
