// The app's own little web server. Only this computer can reach it, only pages it
// served itself can use it, and it only hands out files that belong to a project,
// a library folder or the font folders.

import { connectWays } from './connect'
import { createReadStream, createWriteStream, existsSync, watch, type FSWatcher } from 'node:fs'
import { mkdir, mkdtemp, readdir, stat, unlink } from 'node:fs/promises'
import os from 'node:os'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { execFile } from 'node:child_process'
import { addLine, coverFile, dropLine, findLine, linesOf, renameLine, viewOf, type CutFile, fits } from '../shared/lines'
import { check, duration, insert, q, type Project } from '../shared/model'
import { addAsk, asks, dropAsk, listStyles, restyle } from './asks'
import { intake } from './intake'
import { count, kindOf, lacking } from '../shared/needs'
import { finish, saveReplay, type ExportOptions } from './finish'
import { fonts, forgetFonts } from './fonts'
import { install } from './install'
import { canListen } from './listen'
import { assetFor, deepRead, ensure, setWords, sourceOf, stretch, transcribe, treat, type Derived } from './media'
import { baked } from '../shared/voice'
import { HOW, MAC, rename, tool, WIN } from './os'
import type { Updater } from './update'
import { config, create, FILE, inside, list, projectDir, read, rearrange, Refused, saveConfig, write, libraries } from './store'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.wasm': 'application/wasm', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.ttf': 'font/ttf', '.otf': 'font/otf',
}
const MEDIA = /\.(mp4|mov|m4v|webm|mkv|avi|gif|mp3|wav|m4a|aac|flac|ogg|aiff?|png|jpe?g|webp|heic)$/i

async function sendFile(req: IncomingMessage, res: ServerResponse, file: string, cache = 'no-cache') {
  const s = await stat(file).catch(() => null)
  if (!s?.isFile()) throw new Refused('没有这个文件', 404)
  const tag = `"${s.size}-${Math.round(s.mtimeMs)}"`
  const head: Record<string, string | number> = { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'accept-ranges': 'bytes', etag: tag, 'cache-control': cache, 'x-content-type-options': 'nosniff' }
  // a worker does not follow the rules in index.html: nothing it loads may talk to anyone else (MediaPipe would send statistics)
  if (file.endsWith('.js')) head['content-security-policy'] = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'"
  if (req.headers['if-none-match'] === tag) return void res.writeHead(304, head).end()
  const m = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  let a = 0
  let b = s.size - 1
  if (m && (m[1] || m[2])) {
    a = m[1] ? +m[1] : Math.max(0, s.size - +m[2])
    b = m[1] && m[2] ? Math.min(+m[2], b) : b
    if (a > b) return void res.writeHead(416, { 'content-range': `bytes */${s.size}` }).end()
    head['content-range'] = `bytes ${a}-${b}/${s.size}`
  }
  head['content-length'] = s.size ? b - a + 1 : 0
  res.writeHead(m ? 206 : 200, head)
  if (req.method === 'HEAD' || !s.size) return void res.end()
  await pipeline(createReadStream(file, { start: a, end: b }), res).catch(() => {}) // the reader went away
}

async function body<T>(req: IncomingMessage, max = 64 << 20): Promise<T> {
  const parts: Buffer[] = []
  let n = 0
  for await (const c of req) {
    n += (c as Buffer).length
    if (n > max) throw new Refused('内容太大', 413)
    parts.push(c as Buffer)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString() || '{}') as T
  } catch {
    throw new Refused('内容不是 JSON')
  }
}

export interface ServerOptions {
  port?: number
  /** the built pages */
  ui: string
  /** in the app: native dialogs */
  pickFiles?: () => Promise<string[]>
  /** in the app: choose downloaded style packs */
  pickStyles?: () => Promise<string[]>
  pickFolder?: () => Promise<string | null>
  /** in the app: move a folder to the Trash, where it can be taken back */
  trash?: (dir: string) => Promise<void>
  /** render a project without a window */
  render?: (folder: string, o: ExportOptions, tl?: string) => Promise<unknown>
  /** in the app: newer versions */
  updater?: Updater
}

/** a side of the picture that was asked for, when one was */
const size = (n?: number) => n === undefined || fits(n)

export async function serve(o: ServerOptions): Promise<{ port: number; close: () => void }> {
  const listeners = new Map<string, Set<ServerResponse>>()
  const watchers = new Map<string, FSWatcher>()
  const emit = (dir: string, event: string, data: unknown) => {
    for (const r of listeners.get(dir) ?? []) r.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }
  // an asset is asked for before the project with it is saved
  const sources = new Map<string, string>()
  const derive = (dir: string, p: Project) => {
    for (const a of Object.values(p.assets)) if (a.kind === 'video') sources.set(`${dir}\0${a.id}`, sourceOf(dir, a))
    return ensure(dir, p, (id, d) => emit(dir, 'derived', { id, d }))
  }
  const exportsDir = (dir: string) => path.join(dir, '.cut', 'export')
  const part = (dir: string, job: string, what: string) => {
    if (!/^[a-z0-9]{6,40}$/.test(job) || !['video.mp4', 'mix.wav', 'nobgm.wav'].includes(what)) throw new Refused('导出编号不对')
    return path.join(exportsDir(dir), `${job}-${what}`)
  }

  let port = 0
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e: Error) => {
      if (res.headersSent) return void res.end()
      const status = e instanceof Refused ? e.status : 500
      if (status === 500) console.error(e)
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message }))
    })
  })

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // another website cannot reach in by pointing its own name at this address
    const host = req.headers.host ?? ''
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new Refused('只能从本机打开', 403)
    const origin = req.headers.origin
    if (origin && origin !== `http://${host}`) throw new Refused('只能从 MY CUT 自己的页面使用', 403)
    const u = new URL(req.url ?? '/', `http://${host}`)
    const at = u.pathname
    const get = req.method === 'GET' || req.method === 'HEAD'
    if (!get && req.headers['x-mycut'] !== '1') throw new Refused('缺少 x-mycut', 403)
    const json = (data: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(data))
    const dir = () => projectDir(u.searchParams.get('p') ?? '')
    const tl = u.searchParams.get('tl') || null

    if (!at.startsWith('/api/')) {
      if (!get) throw new Refused('不支持', 405)
      const f = path.join(o.ui, path.normalize(decodeURIComponent(at)))
      const file = inside(o.ui, f) && existsSync(f) && (await stat(f)).isFile() ? f : path.join(o.ui, 'index.html')
      return sendFile(req, res, file, file.includes(`${path.sep}assets${path.sep}`) ? 'max-age=31536000, immutable' : 'no-cache')
    }

    const route = `${get ? 'GET' : req.method} ${at.slice(5)}`
    switch (route) {
      case 'GET home':
        return json({ app: 'my-cut', config: config(), libraries: libraries(), projects: (await list()).map((x) => ({ ...x, ask: asks(path.join(config().root, x.folder)).sort((a, b) => b.at.localeCompare(a.at))[0] })), native: !!o.pickFiles, update: o.updater?.news, tools: { ffmpeg: !!tool('ffmpeg'), words: canListen(), how: HOW } })
      case 'POST config':
        return json(await saveConfig(await body(req)))
      case 'POST update':
        if (!o.updater) throw new Refused('要在 MY CUT App 里才能更新')
        await ((await body<{ do: string }>(req)).do === 'reopen' ? o.updater.reopen() : o.updater.start())
        return json({ ok: true })
      case 'GET connect':
        return json({ ways: connectWays() })
      case 'POST pick-folder':
        return json({ path: (await o.pickFolder?.()) ?? null })
      case 'POST pick-files':
        return json({ paths: (await o.pickFiles?.()) ?? [] })
      case 'POST projects': {
        const b = await body<{ name: string; width?: number; height?: number; fps?: number }>(req)
        if (!size(b.width) || !size(b.height)) throw new Refused('画面大小不对')
        return json({ folder: path.relative(config().root, await create(b.name ?? '', b)) }, 201)
      }
      case 'GET styles':
        return json({ styles: (await listStyles()).map(({ page: _, demo, ...x }) => ({ ...x, demo: !!demo })) })
      case 'POST pick-style':
        return json({ paths: (await o.pickStyles?.()) ?? [] })
      case 'PUT style-upload': {
        // in a browser there is no path: the zip itself is sent, and installed from a passing folder
        const name = path.basename(u.searchParams.get('name') ?? '').replace(/^\.+/, '')
        if (!/\.zip$/i.test(name)) throw new Refused('网页里只能拖 zip。文件夹请在 MY CUT App 里拖')
        const f = path.join(await mkdtemp(path.join(os.tmpdir(), 'mycut-upload-')), name)
        await pipeline(req, createWriteStream(f))
        return json({ path: f }, 201)
      }
      case 'POST styles-install': {
        const b = await body<{ paths: string[]; replace?: string[] }>(req)
        if (!Array.isArray(b.paths) || !b.paths.length || !b.paths.every((x) => typeof x === 'string' && path.isAbsolute(x))) throw new Refused('没有选风格包')
        const r = await install(b.paths, { replace: Array.isArray(b.replace) ? b.replace : [] })
        forgetFonts()
        return json(r)
      }
      case 'GET style-demo': {
        const s = (await listStyles()).find((x) => x.id === u.searchParams.get('id'))
        if (!s?.demo) throw new Refused('没有示范', 404)
        return sendFile(req, res, s.demo)
      }
      case 'GET asks':
        return json({ asks: asks(dir()) })
      case 'POST ask': {
        // a new film to be cut: `paths` go onto the first timeline; or `from`: another look, on a timeline of its own
        const d = dir()
        const b = await body<{ style: string; paths?: string[]; from?: string }>(req)
        const style = (await listStyles()).find((x) => x.id === b.style)
        if (!style) throw new Refused('没有装这个风格', 404)
        if (b.from !== undefined) {
          const was = asks(d).find((x) => x.line === b.from)?.input ?? 'talk'
          if (style.input === 'clips' || was === 'clips') throw new Refused(`「${style.input === 'clips' ? style.name : '这个项目'}」用的是另一种材料，请回首页重新拖进来`)
          if (style.input === 'talk' && was === 'voice') throw new Refused('这个项目只有录音，没有你的画面，换不了讲话片的风格')
          const r = await rearrange(d, (f) => {
            if (!linesOf(f).some((l) => l.id === b.from)) throw new Refused('没有这条时间线', 404)
            if (`${viewOf(f, b.from!).width}x${viewOf(f, b.from!).height}` !== style.size) throw new Refused('这个风格的画面尺寸不一样，请回首页重新拖进来')
            const photos = Object.values(f.assets).filter((a) => a.kind === 'image').length
            const no = lacking(style, { video: 1, audio: 0, image: photos })
            if (no) throw new Refused(no)
            const x = restyle(f, b.from!, style.name)
            if (!viewOf(x.file, x.line.id).tracks.some((t) => t.main && t.clips.length)) throw new Refused('这条时间线上还没有影片')
            return { file: x.file, line: x.line.id }
          })
          await addAsk(d, r.line.id, style)
          emit(d, 'saved', { etag: r.etag, by: '' })
          return json({ line: r.line.id })
        }
        if (!Array.isArray(b.paths) || !b.paths.length) throw new Refused('没有选档案')
        if (!b.paths.every((x) => kindOf(x))) throw new Refused('这里只能放影片、录音和照片')
        const no = lacking(style, count(b.paths))
        if (no) throw new Refused(no)
        const { project, etag, line } = await read(d)
        const p = await intake(d, project, style, b.paths)
        const bad = check(p)
        if (bad.length) throw new Refused(bad.join('；'))
        await write(d, p, etag, line.id)
        await addAsk(d, line.id, style)
        void derive(d, p)
        return json({ line: line.id })
      }
      case 'POST ask-cancel': {
        const d = dir()
        await dropAsk(d, (await body<{ line: string }>(req)).line)
        return json({ ok: true })
      }
      case 'POST project-trash': {
        const d = dir()
        if (!existsSync(path.join(d, FILE))) throw new Refused('找不到这个项目', 404)
        if (!o.trash) throw new Refused('要在 MY CUT App 里才能删除项目')
        await o.trash(d)
        return json({ ok: true })
      }
      case 'GET project': {
        const d = dir()
        const r = await read(d, tl)
        return json({ ...r, derived: await derive(d, r.project), problems: check(r.project), dir: d })
      }
      case 'PUT project': {
        const d = dir()
        const r = await write(d, await body<CutFile>(req), u.searchParams.get('etag'), tl)
        emit(d, 'saved', { etag: r.etag, by: req.headers['x-client'] ?? '' })
        return json(r)
      }
      case 'POST timelines': {
        const d = dir()
        const b = await body<{ do: 'add' | 'rename' | 'delete'; id?: string; from?: string; name?: string; width?: number; height?: number }>(req)
        if (!size(b.width) || !size(b.height)) throw new Refused('画面大小不对')
        const r = await rearrange(d, (f) => {
          const has = (id?: string) => {
            if (!id || !linesOf(f).some((l) => l.id === id)) throw new Refused('没有这条时间线', 404)
            return id
          }
          if (b.do === 'add') {
            const x = addLine(f, { ...b, from: b.from === undefined ? undefined : has(b.from) })
            return { file: x.file, line: x.line.id }
          }
          const id = has(b.id)
          if (b.do === 'rename') {
            const file = renameLine(f, id, b.name ?? '')
            if (file === f && findLine(f, id)!.name !== b.name?.trim()) throw new Refused(b.name?.trim() ? '已经有同名的时间线了' : '时间线要有名字')
            return { file, line: id }
          }
          if (b.do !== 'delete') throw new Refused('没有这个功能')
          if (linesOf(f).length < 2) throw new Refused('最后一条时间线不能删')
          const at = linesOf(f).findIndex((l) => l.id === id)
          const file = dropLine(f, id)
          return { file, line: linesOf(file)[Math.max(0, at - 1)].id }
        })
        // the next new timeline may get the same number: nothing must be left waiting for it
        if (b.do === 'delete') await dropAsk(d, b.id!)
        emit(d, 'saved', { etag: r.etag, by: req.headers['x-client'] ?? '' })
        return json({ ...r, derived: await derive(d, r.project), problems: check(r.project), dir: d })
      }
      case 'GET events': {
        const d = dir()
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
        res.write(':\n\n')
        const set = listeners.get(d) ?? new Set()
        listeners.set(d, set.add(res))
        // changes made outside the window (Claude, a text editor)
        if (!watchers.has(d) && existsSync(d)) {
          let timer: NodeJS.Timeout | undefined
          watchers.set(
            d,
            watch(d, (_e, f) => {
              if (f !== FILE) return
              clearTimeout(timer)
              timer = setTimeout(() => void read(d).then((r) => emit(d, 'file', { etag: r.etag })).catch((e: Error) => emit(d, 'bad', { message: e.message })), 120)
            }),
          )
        }
        const beat = setInterval(() => res.write(':\n\n'), 25_000)
        req.on('close', () => {
          clearInterval(beat)
          set.delete(res)
          if (!set.size) {
            watchers.get(d)?.close()
            watchers.delete(d)
          }
        })
        return
      }
      case 'GET file': {
        const d = dir()
        const f = path.resolve(d, u.searchParams.get('f') ?? '')
        if (!['.cut', 'media', 'out'].some((s) => inside(path.join(d, s), f))) throw new Refused('不能看这个文件', 403)
        return sendFile(req, res, f, 'no-cache')
      }
      case 'GET source': {
        // the original, to look at while its playing copy is being made
        const d = dir()
        const f = sources.get(`${d}\0${u.searchParams.get('asset')}`)
        if (!f) throw new Refused('没有这个素材', 404)
        return sendFile(req, res, f, 'no-cache')
      }
      case 'GET deep': {
        // the original again, with all its bits, for the film
        const d = dir()
        const f = sources.get(`${d}\0${u.searchParams.get('asset')}`)
        if (!f) throw new Refused('没有这个素材', 404)
        const [from, to, fps, w, h] = ['from', 'to', 'fps', 'w', 'h'].map((k) => Number(u.searchParams.get(k)))
        if (![from, to, w, h].every(Number.isInteger) || !(fps >= 1 && fps <= 240) || from < 0 || to < from || !(w >= 2 && w <= 8192 && h >= 2 && h <= 8192)) throw new Refused('参数不对')
        const r = await deepRead(f, { fps, maxW: Math.round(w * 1.5), maxH: Math.round(h * 1.5), from, to })
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-width': String(r.w), 'x-height': String(r.h) })
        res.on('close', r.stop)
        r.out.pipe(res)
        return
      }
      case 'POST import': {
        const d = dir()
        const { paths } = await body<{ paths: string[] }>(req)
        if (!Array.isArray(paths) || !paths.length) throw new Refused('没有选文件')
        const added = []
        const errors: string[] = []
        for (const f of paths)
          try {
            added.push(await assetFor(d, path.resolve(f)))
          } catch (e) {
            errors.push((e as Error).message)
          }
        if (!added.length) throw new Refused(errors.join('；'))
        return json({ assets: added, errors, derived: await derive(d, { ...(await read(d)).project, assets: Object.fromEntries(added.map((a) => [a.id, a])) }) })
      }
      case 'PUT upload': {
        // in a browser there is no path, so the file itself is sent and kept in the project
        const d = dir()
        const name = path.basename(u.searchParams.get('name') ?? '').replace(/^\.+/, '')
        if (!MEDIA.test(name)) throw new Refused('只能放影片、图片和声音')
        const media = path.join(d, 'media')
        await mkdir(media, { recursive: true })
        let f = path.join(media, name)
        for (let i = 2; existsSync(f); i++) f = path.join(media, `${path.parse(name).name}-${i}${path.extname(name)}`)
        await pipeline(req, createWriteStream(f)).catch(async (e) => {
          await unlink(f).catch(() => {})
          throw e
        })
        return json({ path: f }, 201)
      }
      case 'PUT lut': {
        // a .cube look, kept with the project so the film exports the same anywhere
        const d = dir()
        const name = path.basename(u.searchParams.get('name') ?? '').replace(/^\.+/, '').replace(/[^\p{L}\p{N} ._()-]/gu, '_')
        if (!/\.cube$/i.test(name)) throw new Refused('只能放 .cube 的 LUT')
        if (Number(req.headers['content-length'] ?? 0) > 64 * 1024 * 1024) throw new Refused('LUT 太大了（最多 64 MB）')
        const luts = path.join(d, '.cut', 'luts')
        await mkdir(luts, { recursive: true })
        const f = path.join(luts, name)
        await pipeline(req, createWriteStream(`${f}.tmp`))
        await rename(`${f}.tmp`, f)
        return json({ file: name }, 201)
      }
      case 'GET luts': {
        const luts = path.join(dir(), '.cut', 'luts')
        const files = existsSync(luts) ? (await readdir(luts)).filter((x) => /\.cube$/i.test(x)).sort() : []
        return json({ files })
      }
      case 'POST transcribe': {
        const d = dir()
        const b = await body<{ asset: string; language?: string }>(req)
        const { project } = await read(d)
        const a = project.assets[b.asset]
        if (!a) throw new Refused('没有这个素材', 404)
        const words = await transcribe(d, a, (x: Derived) => emit(d, 'derived', { id: a.id, d: x }), /^[a-z]{2}$/.test(b.language ?? '') ? b.language : 'zh')
        return json({ words })
      }
      case 'PUT words': {
        const d = dir()
        const id = u.searchParams.get('asset') ?? ''
        if (!/^\w+$/.test(id)) throw new Refused('没有这个素材', 404)
        const x = await setWords(d, id, await body(req))
        emit(d, 'derived', { id, d: x })
        return json({ ok: true })
      }
      case 'GET library': {
        const l = libraries().find((x) => x.id === u.searchParams.get('id'))
        if (!l) throw new Refused('没有这个资料夹', 404)
        const out: { file: string; name: string }[] = []
        const walk = async (d: string, depth: number) => {
          for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
            if (e.name.startsWith('.') || out.length > 2000) continue
            const f = path.join(d, e.name)
            if (e.isDirectory()) depth < 3 && (await walk(f, depth + 1))
            else if (MEDIA.test(e.name)) out.push({ file: f, name: path.relative(l.path, f) })
          }
        }
        await walk(l.path, 0)
        return json({ files: out.sort((a, b) => a.name.localeCompare(b.name, 'zh')) })
      }
      case 'GET library-file': {
        const f = path.resolve(u.searchParams.get('f') ?? '')
        if (!libraries().some((l) => inside(path.resolve(l.path), f)) || !MEDIA.test(f)) throw new Refused('不能看这个文件', 403)
        return sendFile(req, res, f)
      }
      case 'GET fonts':
        return json({ fonts: (await fonts()).map((f, i) => ({ family: f.family, weight: f.weight, italic: f.italic, i })) })
      case 'GET font': {
        const f = (await fonts())[Number(u.searchParams.get('i'))]
        if (!f) throw new Refused('没有这个字体', 404)
        return sendFile(req, res, f.file, 'max-age=86400')
      }
      case 'PUT export': {
        const d = dir()
        await mkdir(exportsDir(d), { recursive: true })
        await pipeline(req, createWriteStream(part(d, u.searchParams.get('job') ?? '', u.searchParams.get('what') ?? '')))
        return json({ ok: true })
      }
      case 'POST export': {
        const d = dir()
        const b = await body<{ job: string; options: ExportOptions; project: Project }>(req)
        const f = (w: string) => part(d, b.job, w)
        try {
          const r = await finish(d, b.project, b.options ?? {}, { video: f('video.mp4'), mix: f('mix.wav'), nobgm: existsSync(f('nobgm.wav')) ? f('nobgm.wav') : undefined }, (step, x) => emit(d, 'export', { job: b.job, step, f: x }))
          return json(r)
        } finally {
          for (const w of ['video.mp4', 'mix.wav', 'nobgm.wav']) await unlink(f(w)).catch(() => {})
        }
      }
      case 'POST replay': {
        const d = dir()
        await mkdir(exportsDir(d), { recursive: true })
        const part = u.searchParams.get('part')?.split(',').map(Number)
        if (part && (part.length !== 4 || part.some((n) => !(n >= 0 && n <= 1)))) throw new Refused('画面范围不对')
        const raw = path.join(exportsDir(d), `replay-${process.pid}-${Date.now()}`)
        try {
          await pipeline(req, createWriteStream(raw))
          return json({ path: await saveReplay(d, u.searchParams.get('name') ?? '', raw, part) })
        } finally {
          await unlink(raw).catch(() => {})
        }
      }
      case 'POST render': {
        // asked by the command line: film it without a window
        if (!o.render) throw new Refused('这里不能在后台导出，请打开 MY CUT App', 501)
        const d = dir()
        return json(await o.render(path.relative(config().root, d), await body(req), tl ?? undefined))
      }
      case 'POST reveal': {
        const f = path.resolve((await body<{ path: string }>(req)).path ?? '')
        if (!inside(path.resolve(config().root), f) || !existsSync(f)) throw new Refused('没有这个文件', 404)
        if (MAC) execFile('/usr/bin/open', ['-R', f])
        // explorer reads its own command line and answers 1 when all is well
        else if (WIN) execFile('explorer.exe', [`/select,"${f}"`], { windowsVerbatimArguments: true }, () => {})
        return json({ ok: true })
      }
      case 'PUT cover':
      case 'PUT poster': {
        // the cover, or the picture on the first page
        const d = dir()
        const { line } = await read(d, tl)
        const f = u.pathname.endsWith('/cover') ? path.join(d, 'out', coverFile(line.id)) : path.join(d, '.cut', 'poster.jpg')
        await mkdir(path.dirname(f), { recursive: true })
        await pipeline(req, createWriteStream(`${f}.tmp`))
        await rename(`${f}.tmp`, f)
        return json({ ok: true })
      }
      case 'GET stretch': {
        const d = dir()
        const id = u.searchParams.get('asset') ?? ''
        const speed = Number(u.searchParams.get('speed'))
        if (!/^\w+$/.test(id) || !(speed >= 0.25 && speed <= 8)) throw new Refused('速度不对')
        return sendFile(req, res, await stretch(d, id, speed))
      }
      case 'GET treat': {
        const d = dir()
        const id = u.searchParams.get('asset') ?? ''
        const speed = Number(u.searchParams.get('speed'))
        if (!/^\w+$/.test(id) || !(speed >= 0.25 && speed <= 8)) throw new Refused('速度不对')
        let v: unknown = null
        try {
          v = JSON.parse(u.searchParams.get('v') ?? 'null')
        } catch {
          throw new Refused('声音设定不对')
        }
        return sendFile(req, res, await treat(d, id, speed, baked(v)))
      }
    }
    throw new Refused('没有这个功能', 404)
  }

  server.requestTimeout = 0
  const want = o.port ?? 4747
  port = await new Promise<number>((ok, no) => {
    server.once('error', no)
    server.listen(want, '127.0.0.1', () => ok((server.address() as { port: number }).port))
  })
  return {
    port,
    close: () => {
      for (const w of watchers.values()) w.close()
      server.closeAllConnections()
      server.close()
    },
  }
}
