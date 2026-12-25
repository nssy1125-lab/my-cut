// 风格包和别人的剪辑 skill 装进学员自己的 styles：zip、下载下来的整个文件夹、单个文件夹都收。
// 只复制档案，里面的程序一个都不跑。装到一半出错，原本装好的不动。

import { existsSync } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { packKind, skillOf, styleFolders } from './asks'
import { rename } from './os'
import { config, Refused, saveConfig } from './store'
import { entries, junk, MAX_BYTES, MAX_FILES, safePart, unzip } from './zip'

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 跟 MY CUT 一起来的，装包不碰它们：换掉就不能自己更新了 */
const BUILT_IN = ['style-2', 'clean-talk', 'red-glass', 'editorial-grid', 'lifestyle']

export interface Item {
  id: string
  name: string
  other?: boolean
  dir: string
}
export interface Result {
  /** 装好了（新的，或换了新版） */
  installed: Item[]
  /** 本来就是这个版本 */
  same: Item[]
  /** 装过不一样的版本，还没换；要换就带它的 id 再装一次 */
  exists: Item[]
  /** 没装成的，一句一个 */
  problems: string[]
  /** 旧版备份在哪里 */
  backups: string[]
}

/** 装到哪里：学员自己的 my-cut；从下载的文件夹直接跑（Windows）就是那里。绝不装进 App 里面，更新会被洗掉 */
export function installTarget(): string {
  if (process.env.MYCUT_STYLES) return process.env.MYCUT_STYLES
  for (const d of ['my-cut', 'MY CUT']) if (existsSync(path.join(os.homedir(), d))) return path.join(os.homedir(), d, 'styles')
  if (existsSync(path.join(APP, 'bin', 'mycut')) && !APP.includes(`.app${path.sep}`)) return path.join(APP, 'styles')
  return path.join(os.homedir(), 'my-cut', 'styles')
}

/** every file of a folder, by its path inside it; links are not followed */
async function files(dir: string, at = '', seen = { n: 0, bytes: 0 }): Promise<string[]> {
  const out: string[] = []
  for (const d of await readdir(path.join(dir, at), { withFileTypes: true })) {
    const rel = at ? `${at}/${d.name}` : d.name
    if (junk(rel) || d.isSymbolicLink()) continue
    if (d.isDirectory()) out.push(...(await files(dir, rel, seen)))
    else if (d.isFile()) {
      seen.bytes += (await lstat(path.join(dir, rel))).size
      if (++seen.n > MAX_FILES || seen.bytes > MAX_BYTES) throw new Refused('里面的东西太多太大，不像风格包')
      out.push(rel)
    }
  }
  return out
}

/** the packs in what was given, however many folders they are wrapped in */
async function search(dir: string, depth = 4, seen = { n: 0 }): Promise<string[]> {
  if (await packKind(dir, true)) return [dir]
  if (!depth || ++seen.n > 3000) return []
  const out: string[] = []
  for (const d of await readdir(dir, { withFileTypes: true }).catch(() => []))
    if (d.isDirectory() && !d.name.startsWith('.') && !junk(d.name)) out.push(...(await search(path.join(dir, d.name), depth - 1, seen)))
  return out.sort((a, b) => a.localeCompare(b, 'zh'))
}

/** what was dropped, as a folder to look in; a zip is opened into `tmp` first */
async function open(source: string, tmp: string): Promise<string> {
  const what = path.basename(source)
  const st = await lstat(source).catch(() => null)
  if (!st) throw new Refused(`找不到「${what}」`)
  if (st.isDirectory()) return source
  if (/\.zip$/i.test(source)) {
    if (!(await entries(source)).some((e) => !junk(e.name) && /(^|\/)(README|SKILL)\.md$/i.test(e.name))) throw new Refused(`「${what}」不是风格包：里面没有风格的说明（README.md 或 SKILL.md）`)
    // a zip with the pack at its top takes the zip's own name
    const into = path.join(tmp, safePart(path.parse(source).name) || 'pack')
    await unzip(source, into)
    return into
  }
  if (what === 'SKILL.md') {
    const into = path.join(tmp, safePart(path.basename(path.dirname(source))) || 'skill')
    await mkdir(into, { recursive: true })
    await copyFile(source, path.join(into, what))
    return into
  }
  throw new Refused(`「${what}」不是风格包。要拖进来的是下载的 zip，或解压出来的文件夹`)
}

const same = async (from: string, to: string, list: string[]) => {
  for (const f of list) {
    const [a, b] = await Promise.all([readFile(path.join(from, f)), readFile(path.join(to, f)).catch(() => null)])
    if (!b || !a.equals(b)) return false
  }
  return true
}

/** the folder under a styles folder that holds this style now, also inside one wrapper */
async function installed(id: string, folders: string[]): Promise<string | undefined> {
  // what was built into the app is a copy: it is replaced by putting a newer one in front of it
  for (const f of folders.filter((x) => !x.includes(`.app${path.sep}`))) {
    if (existsSync(path.join(f, id))) return path.join(f, id)
    for (const d of await readdir(f, { withFileTypes: true }).catch(() => []))
      if (d.isDirectory() && !d.name.startsWith('.') && !(await packKind(path.join(f, d.name))) && (await packKind(path.join(f, d.name, id)))) return path.join(f, d.name, id)
  }
}

async function free(wanted: string): Promise<string> {
  let p = wanted
  for (let i = 2; existsSync(p); i++) p = `${wanted}-${i}`
  return p
}
const stamp = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')

/** register the folders with font files, keeping the ones already there */
async function fontsOf(dirs: string[], gone: string[]) {
  const more: string[] = []
  for (const dir of dirs)
    for (const f of await files(dir))
      if (/\.(ttf|otf)$/i.test(f)) more.push(path.join(dir, path.dirname(f)))
  const was = config().fonts
  const fonts = [...new Set([...was.filter((f) => existsSync(f) || !gone.some((g) => f.startsWith(g))), ...more])]
  if (fonts.join('\n') !== was.join('\n')) await saveConfig({ fonts })
}

export async function install(sources: string[], o: { replace?: boolean | string[]; target?: string; folders?: string[] } = {}): Promise<Result> {
  const target = o.target ?? installTarget()
  const folders = o.folders ?? [...new Set([target, ...styleFolders()])]
  const out: Result = { installed: [], same: [], exists: [], problems: [], backups: [] }
  const taken = new Set<string>()
  const replaced: string[] = []
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'mycut-style-'))
  try {
    for (const [n, source] of sources.entries()) {
      const what = path.basename(source)
      try {
        const root = await open(source, path.join(tmp, String(n)))
        const packs = await search(root)
        if (!packs.length) {
          const zips = (await readdir(root).catch(() => [])).filter((f) => /\.zip$/i.test(f))
          throw new Refused(zips.length ? `「${what}」里面只有压缩档（${zips.slice(0, 3).join('、')}），把 zip 直接拖进来` : `「${what}」里面没有风格包（要有风格的 README.md，或 SKILL.md）`)
        }
        for (const from of packs) {
          const other = (await packKind(from, true)) === 'other'
          const about = other ? skillOf(path.basename(from), await readFile(path.join(from, 'SKILL.md'), 'utf8')) : null
          // a style's page names its folder, so that stays; a skill goes by the name it gives itself
          const id = safePart((about?.slug || path.basename(from)).normalize('NFC').replace(/[\\/]/g, ' ').replace(/^\.+/, '')).trim().slice(0, 60) || 'style'
          const name = about?.name ?? /^# +(.+)$/m.exec(await readFile(path.join(from, 'README.md'), 'utf8'))?.[1].trim() ?? id
          if (BUILT_IN.includes(id)) {
            out.problems.push(`「${name}」MY CUT 本来就有，没有动`)
            continue
          }
          if (taken.has(id.toLowerCase())) {
            out.problems.push(`「${id}」有两份，只装了前面那一份`)
            continue
          }
          taken.add(id.toLowerCase())
          const list = await files(from)
          const was = await installed(id, folders)
          const to = was ?? path.join(target, id)
          const item: Item = { id, name, dir: to, ...(other ? { other } : {}) }
          if (was && (path.resolve(was) === path.resolve(from) || (await same(from, was, list)))) {
            out.same.push(item)
            continue
          }
          if (was && !(o.replace === true || (Array.isArray(o.replace) && o.replace.includes(id)))) {
            out.exists.push(item)
            continue
          }
          // whole or not at all: it is copied beside its place and only then moved into it
          await mkdir(path.dirname(to), { recursive: true })
          const next = path.join(path.dirname(to), `.new-${process.pid}-${id}`)
          await rm(next, { recursive: true, force: true })
          try {
            for (const f of list) {
              await mkdir(path.dirname(path.join(next, f)), { recursive: true })
              await copyFile(path.join(from, f), path.join(next, f))
            }
            if (was) {
              const shelf = path.join(path.dirname(target), 'styles-backup')
              await mkdir(shelf, { recursive: true })
              const old = await free(path.join(shelf, `${id} ${stamp()}`))
              await rename(was, old)
              try {
                await rename(next, to)
              } catch (e) {
                await rename(old, was)
                throw e
              }
              out.backups.push(old)
              replaced.push(to)
              // the preview cut from the first film stays, when the new copy brings none
              if (!list.some((f) => /^demo\.(mp4|webm)$/.test(f)) && existsSync(path.join(old, 'demo.mp4'))) await copyFile(path.join(old, 'demo.mp4'), path.join(to, 'demo.mp4'))
            } else await rename(next, to)
          } finally {
            await rm(next, { recursive: true, force: true })
          }
          out.installed.push(item)
        }
      } catch (e) {
        out.problems.push(e instanceof Refused ? e.message : `「${what}」装不了：${(e as Error).message}`)
      }
    }
    await fontsOf([...out.installed, ...out.same].map((x) => x.dir), replaced)
    return out
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

const names = (l: Item[]) => l.map((x) => `「${x.name}」${x.other ? '（别人的风格）' : ''}`).join('、')

/** what happened, in words */
export function told(r: Result): string {
  return [
    r.installed.length ? `装好了：${names(r.installed)}` : '',
    r.same.length ? `本来就装好了，一样的版本：${names(r.same)}` : '',
    r.exists.length ? `装过了、版本不一样，还没有换：${names(r.exists)}` : '',
    r.backups.length ? `旧版备份在：${path.dirname(r.backups[0])}` : '',
    ...r.problems,
  ]
    .filter(Boolean)
    .join('\n')
}
