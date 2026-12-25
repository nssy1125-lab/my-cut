// mycut: everything the window does, for Claude and for scripts. Edits go through
// the same functions and the same save check as the window, and a window that has
// the project open shows the change at once.

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile, readdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as model from './shared/model'
import { cardJob, type Card } from './server/cards'
import { answer } from './server/child'
import { assetFor, clean, ensure, sourceOf, readDerived, settled, setWords, transcribe, type Derived } from './server/media'
import { config, create, list, projectDir, read as readLine, rearrange, Refused, saveConfig, update as updateLine, write, libraries } from './server/store'
import { addLine, findLine, linesOf, renameLine, viewOf, type CutFile } from './shared/lines'
import { cutList } from './shared/cutout'
import type { Asset, Project, Word } from './shared/model'
import { serveMcp } from './mcp'
import { built, SENTENCE, updateNow } from './server/update'
import { asks, listStyles, makePreview, noteStep, otherNote } from './server/asks'
import { install, told } from './server/install'
import { APP_PID, sweep } from './server/temp'

const here = path.dirname(fileURLToPath(import.meta.url))
const HELP = `mycut：MY CUT 的命令行（项目写文件夹名字就好，完整路径要在项目文件夹里面）

看
  mycut list                               所有项目
  mycut show <项目>                        轨道和每一段（编号、时间、内容）
  mycut words <项目> [--asset a1]          成片逐字稿（带时间轴秒数）；--asset 看素材原本的逐字稿
  mycut check <项目>                       检查格式，还有文字会不会被 IG / FB 的界面挡住
  mycut snapshot <项目> 1.5 3 8.2 [--safe] [--out 文件夹]   把那几秒的画面存成 PNG；--safe 用红色标出会被挡住的地方

时间线（一个项目可以有几条：不同的开头、不同的画面比例；素材共用）
  mycut tl <项目>                                    列出来
  mycut tl <项目> add [名字] [--from 1] [--size 1080x1080]   复制一条（预设复制第 1 条）；--empty = 空白的
  mycut tl <项目> rename <编号或名字> <新名字>
  其他命令都可以加 --tl <编号或名字>，不写就是第 1 条，例如 mycut cut <项目> 1.2 3.4 --tl 2

改（每次都先检查，有错就不存；打开着的窗口会立刻更新）
  mycut new <名字> [--size 1080x1920] [--fps 30]
  mycut import <项目> <文件…> [--speech] [--id a1]   加素材并处理好；--speech = 里面有人讲话
  mycut transcribe <项目> <素材> [--lang zh]         本机听写，带每个字的时间
  mycut set-words <项目> <素材> <words.json>         换成校对过的逐字稿
  mycut cut <项目> <开始秒> <结束秒> [更多成对的秒数]  剪掉，后面自动接上
  mycut pauses <项目> [--over 0.35] [--keep 0.12] [--head]    去掉停顿（开头没讲话超过 1.5 秒先留着，--head 才剪）
  mycut captions <项目> [--max 8]                    用逐字稿重出整条字幕（取代字幕轨）
  mycut look <项目> [default|style-2]                换整套文字样式；不写就列出有哪些
  mycut cards <项目> <cards.json>                    做动效卡片放上时间轴（写法：styles/style-2/README.md）
  mycut sound <项目> [--song 歌名的一部分] [--style 风格] [--no-tail]   自己放好音效和音乐：看有什么卡片、大字、B-roll，先用他自己的，没有才用内建的；再跑一次就是重新放
  mycut run <项目> <script.mjs>                      用程序改：export default (p, m, ctx) => 新项目
                                                     m = 编辑函数（insert、move、trim、patchClip…），ctx.words、ctx.asset(名字)
  mycut write <项目> <cut.json> --base <etag>        整份换掉（etag 看 show 第一行）

出片
  mycut export <项目> [--name 名字] [--nobgm] [--share] [--srt] [--style 风格]   → <项目>/out/<名字>_v1.mp4、_v2 …

风格
  mycut styles                             装了哪些风格、做法在哪里
  mycut add-style <zip 或文件夹…> [--replace]   装下载的风格包或别人的剪辑 skill；装过不同版本的，加 --replace 才换（旧的留备份）

抠人（风格包在 Windows 上用；Mac 有自己的做法）
  mycut cutout <清单.txt>                   清单一行一张：原图<Tab>输出.png。全在本机做，不上传；--all 抠得粗的也留着

整理
  mycut clean <项目>                       删掉可以重新生成的播放用档（原片、逐字稿、成片都留着），下次打开会重做

等 AI 剪的片（在 App 里拖片进来、选了风格的）
  mycut queue                              有哪几条在等、各要怎么剪

接给 AI（MCP）
  mycut mcp --how                          怎么接 Claude Code、Codex、Claude 桌面 App

更新
  mycut update                             有新版就下载、装好（先关掉 MY CUT 的窗口）

设定
  mycut config [--root 文件夹] [--library 名字=文件夹=music|sfx|video]… [--fonts 文件夹]…
`

const args = process.argv.slice(2)
const flags = new Map<string, string[]>()
const rest: string[] = []
const BOOL = new Set(['empty', 'safe', 'speech', 'nobgm', 'share', 'srt', 'json', 'help', 'head', 'how', 'replace', 'all'])
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (!a.startsWith('--')) {
    rest.push(a)
    continue
  }
  const [k, v] = a.slice(2).split(/=(.*)/s)
  const val = BOOL.has(k) ? 'true' : (v ?? args[++i] ?? '')
  flags.set(k, [...(flags.get(k) ?? []), val])
}
const flag = (k: string) => flags.get(k)?.at(-1)
// `| head` closes its end early
process.stdout.on('error', () => process.exit(0))
const say = (s: string) => void process.stdout.write(s + '\n')
const note = (s: string) => void process.stderr.write(s + '\n')
const num = (s: string | undefined, d: number) => (s === undefined ? d : Number.isFinite(+s) ? +s : fail(`不是数字：${s}`))
function fail(m: string): never {
  throw new Refused(m)
}
/** --tl: which timeline of the project; the first one if not said */
const read = (dir: string) => readLine(dir, flag('tl'))
const update = (dir: string, f: (p: Project) => Project) => updateLine(dir, f, flag('tl'))
const sec = (t: number) => t.toFixed(2).padStart(6)

const dirOf = (name: string | undefined) => {
  if (!name) fail('要写项目名字（看有哪些：mycut list）')
  return projectDir(existsSync(path.join(path.resolve(name), 'cut.json')) ? path.resolve(name) : name)
}
const findAsset = (p: Project, name: string | undefined): Asset =>
  Object.values(p.assets).find((a) => a.id === name || a.name === name || path.parse(a.name).name === name) ?? fail(`没有素材「${name ?? ''}」。有：${Object.values(p.assets).map((a) => `${a.id}=${a.name}`).join('、') || '（还没有）'}`)

async function derivedOf(dir: string, p: Project): Promise<Record<string, Derived>> {
  let last = 0
  await ensure(dir, p, (id, d) => {
    if (d.state === 'working' && Date.now() - last > 4000) {
      last = Date.now()
      note(`处理 ${p.assets[id]?.name ?? id}：${Math.round((d.progress ?? 0) * 100)}%`)
    }
  })
  await settled(dir)
  const out: Record<string, Derived> = {}
  for (const id of Object.keys(p.assets)) out[id] = (await readDerived(dir, id)) ?? { state: 'error', error: '没有处理成功' }
  return out
}
const wordsOf = (d: Record<string, Derived>) => Object.fromEntries(Object.entries(d).flatMap(([id, x]) => (x.words ? [[id, x.words] as const] : [])))

/** why there is nothing to read: not listened to yet, or listened to and nobody speaks */
async function noWords(dir: string, p: Project): Promise<string> {
  const used = p.tracks.find((t) => t.main)?.clips ?? []
  const heard = await Promise.all(used.map(async (c) => !!(c.type === 'media' && (await readDerived(dir, c.asset))?.words)))
  return heard.length && heard.every(Boolean) ? '逐字稿是空的：听写过了，这条片里听不到讲话，不用再听写。' : '主轨道还没有逐字稿（mycut transcribe）'
}
/** change and save, refusing a result that is worse than before */
async function edit(dir: string, f: (p: Project) => Project | Promise<Project>): Promise<{ before: Project; project: Project; etag: string }> {
  for (let i = 0; ; i++) {
    const { project: before, etag, line } = await read(dir)
    const was = new Set(model.check(before))
    const project = await f(structuredClone(before))
    const bad = model.check(project ?? ({} as Project)).filter((b) => !was.has(b))
    if (bad.length) fail(`没有存，改完会有问题：\n- ${bad.slice(0, 20).join('\n- ')}`)
    try {
      return { before, project, etag: (await write(dir, project, etag, line.id)).etag }
    } catch (e) {
      if (!(e instanceof Refused && e.status === 409) || i > 4) throw e
    }
  }
}
const changed = (r: { before: Project; project: Project; etag: string }) => say(`已存（${model.duration(r.before).toFixed(2)} 秒 → ${model.duration(r.project).toFixed(2)} 秒），etag ${r.etag}`)

const JOBS: Record<string, string> = { export: '导出', stills: '截画面', covered: '检查画面', cards: '做卡片', cutout: '抠人' }
/** filming needs the app's own browser */
async function app<T>(job: object): Promise<T> {
  // what cut-off jobs left behind; a few seconds at most, the rest goes next time
  await sweep(os.tmpdir(), 5000)
  // everything this job writes, the app's own profile included, goes in here
  const tmp = await mkdtemp(path.join(os.tmpdir(), `mycut-cli-${process.pid}-`))
  const result = path.join(tmp, 'result.json')
  let child: ReturnType<typeof spawn> | undefined
  // `| head`, an error nobody caught, Ctrl+C, a tool that ran out of patience: all end here
  const drop = () => {
    child?.kill('SIGKILL')
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      // still held: the next run sweeps it
    }
  }
  const stop = (s: NodeJS.Signals) => process.exit(128 + (os.constants.signals[s] ?? 0))
  const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP', ...(process.platform === 'win32' ? (['SIGBREAK'] as const) : [])]
  process.on('exit', drop)
  for (const s of signals) process.on(s, stop)
  try {
    const packed = !!process.versions.electron
    const bin = packed ? process.execPath : (await import('electron')).default as unknown as string
    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    // in a file: Windows has no room for a long command line
    const arg = `--cli=${path.join(tmp, 'job.json')}`
    await writeFile(path.join(tmp, 'job.json'), JSON.stringify({ tl: flag('tl'), ...job, result }))
    const c = (child = spawn(bin, packed ? [arg] : [path.join(here, '..'), arg], { env, stdio: ['ignore', 'ignore', 'pipe'] }))
    if (c.pid) await writeFile(path.join(tmp, APP_PID), String(c.pid))
    const what = JOBS[(job as { do: string }).do] ?? 'App '
    const said = await answer(c, result, { what, onLine: (l) => /^\d+%/.test(l) && note(l) })
    const r = JSON.parse(said ?? '{"ok":false,"error":"App 没有回应"}') as { ok: boolean; error?: string }
    if (!r.ok) fail(r.error ?? '失败')
    return r as T
  } finally {
    process.off('exit', drop)
    for (const s of signals) process.off(s, stop)
    // a finished job is not a failed one because a file is still held
    await rm(tmp, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})
  }
}

const commands: Record<string, () => Promise<void>> = {
  async list() {
    const all = await list()
    say(`项目文件夹：${config().root}`)
    for (const p of all) say(`${p.folder}  ${p.dur.toFixed(1)} 秒  ${p.width}x${p.height}${p.lines > 1 ? `  ${p.lines} 条时间线` : ''}  ${new Date(p.updated).toLocaleString('zh-CN')}${p.problems ? `  ⚠ ${p.problems} 个问题` : ''}`)
    if (!all.length) say('（还没有项目）')
  },
  async new() {
    const [w, h] = (flag('size') ?? '1080x1920').split('x').map(Number)
    if (!(w > 0 && h > 0)) fail('--size 写成 1080x1920')
    let name = rest[1] ?? ''
    if (/[\\/]/.test(name)) {
      const at = path.resolve(name)
      if (path.dirname(at) !== path.resolve(config().root)) fail(`项目都放在 ${config().root}，只写名字就好：mycut new ${path.basename(at)}`)
      name = path.basename(at)
    }
    say(await create(name, { width: w, height: h, fps: num(flag('fps'), 30) }))
  },
  async tl() {
    const dir = dirOf(rest[1])
    const [what, name, to] = [rest[2], rest[3], rest[4]]
    const size = (flag('size') ?? '').split('x').map(Number)
    if (flag('size') && !(size.length === 2 && size.every((n) => Number.isInteger(n) && n >= 64 && n <= 4096 && n % 2 === 0))) fail('--size 写成 1080x1920（双数）')
    const which = (f: CutFile, n: string | undefined) => findLine(f, n) ?? fail(`没有「${n ?? ''}」这条时间线，现在有：${linesOf(f).map((l) => `${l.id} ${l.name}`).join('、')}`)
    if (what === 'add') {
      const r = await rearrange(dir, (f) => {
        const x = addLine(f, { from: flag('empty') ? undefined : which(f, flag('from')).id, name, ...(flag('size') ? { width: size[0], height: size[1] } : {}) })
        return { file: x.file, line: x.line.id }
      })
      say(`加了时间线 ${r.line.id}「${r.line.name}」，改它就在命令后面加 --tl ${r.line.id}`)
    } else if (what === 'rename')
      await rearrange(dir, (f) => {
        const l = which(f, name ?? fail('写成：mycut tl <项目> rename <编号或名字> <新名字>'))
        const file = renameLine(f, l.id, to ?? '')
        if (file === f) fail(to?.trim() ? '已经有同名的时间线了' : '要写新名字')
        return { file, line: l.id }
      })
    else if (what) fail('tl 后面可以写 add 或 rename；要删时间线请在窗口里删')
    for (const l of (await readLine(dir)).lines) say(`${l.id}  ${l.name}  ${l.dur.toFixed(2)} 秒  ${l.width}x${l.height}`)
  },
  async show() {
    const dir = dirOf(rest[1])
    const { project: p, etag, line, lines } = await read(dir)
    if (flag('json')) return say(JSON.stringify({ etag, ...(lines.length > 1 ? { line, lines } : {}), project: p }, null, 1))
    if (lines.length > 1) say(`这个项目有 ${lines.length} 条时间线：${lines.map((l) => `${l.id}「${l.name}」${l.dur.toFixed(1)} 秒${l.notes ? `（${l.notes} 条备注没做）` : ''}`).join('、')}\n下面是 ${line.id}「${line.name}」，看或改别条就加 --tl <编号>\n`)
    say(`${p.name}  ${model.duration(p).toFixed(2)} 秒  ${p.width}x${p.height}/${p.fps}  etag ${etag}\n${dir}/cut.json`)
    say('\n素材')
    for (const a of Object.values(p.assets)) {
      const d = await readDerived(dir, a.id)
      say(`  ${a.id}  ${a.name}  ${a.kind}${a.dur ? ` ${a.dur.toFixed(2)} 秒` : ''}${a.width ? ` ${a.width}x${a.height}` : ''}${a.speech ? ' 讲话' : ''}${a.alpha ? ' 透明' : ''}${d?.words ? ` 有逐字稿(${d.words.length})` : ''}${d?.lufs !== undefined && d.lufs > -60 ? ` ${d.lufs} LUFS` : ''}${d?.state === 'ready' ? '' : ' 还没处理'}`)
    }
    for (const t of [...p.tracks].reverse()) {
      say(`\n轨道 ${t.id}「${t.name}」${t.kind}${t.main ? ' 主轨' : ''}${t.music ? ' 音乐' : ''}${t.muted ? ' 静音' : ''}${t.hidden ? ' 隐藏' : ''}${t.locked ? ' 锁定' : ''}`)
      for (const c of t.clips) {
        const what = model.isAdjust(c) ? `调节图层${c.name ? `「${c.name}」` : ''}${c.color ? ' 有调色' : ''}` : model.isText(c) ? `「${c.text.replace(/\n/g, ' / ')}」${c.hl ? ` 高亮「${c.hl}」` : ''}${c.sub ? ` ${c.sub}` : ''}${c.style && c.style !== 'caption' ? ` [${c.style}]` : ''}` : `${p.assets[c.asset]?.name ?? c.asset}  素材 ${c.in.toFixed(2)}–${(c.in + c.dur * model.speedOf(c)).toFixed(2)}${c.speed && c.speed !== 1 ? ` ${c.speed}x` : ''}${c.gain ? ` ${c.gain}dB` : ''}${c.muted ? ' 静音' : ''}${c.scale && c.scale !== 1 ? ` 放大${c.scale}` : ''}${c.zoomTo ? ` 推到${c.zoomTo}` : ''}`
        say(`  ${sec(c.start)}–${sec(model.end(c))}  ${c.id}  ${what}`)
      }
    }
    say(`\n声音：讲话${p.audio.voice === undefined ? '照原音量' : `自动对到 ${p.audio.voice}`}，音乐${p.audio.bgm === undefined ? '照原音量' : `自动对到 ${p.audio.bgm}`}，讲话时音乐降 ${p.audio.duck} dB，成片 ${p.audio.loudness} LUFS`)
    for (const n of p.notes) say(`\n备注 ${sec(n.t)}${n.done ? ' ✓' : ''} ${n.text}`)
    const bad = model.check(p)
    if (bad.length) say(`\n⚠ ${bad.join('\n⚠ ')}`)
  },
  async words() {
    const dir = dirOf(rest[1])
    const { project: p } = await read(dir)
    const line = (ws: { w: string; a: number; b: number }[]) => {
      let cur: typeof ws = []
      const flush = () => cur.length && say(`${sec(cur[0].a)}–${sec(cur.at(-1)!.b)}  ${model.joinWords(cur)}`)
      for (const w of ws) {
        if (cur.length && (w.a - cur.at(-1)!.b > 0.3 || cur.length >= 14)) {
          flush()
          cur = []
        }
        cur.push(w)
      }
      flush()
    }
    if (flag('asset')) {
      const words = (await readDerived(dir, findAsset(p, flag('asset')).id))?.words ?? fail('这个素材还没有逐字稿（mycut transcribe）')
      if (flag('json')) return say(JSON.stringify(words))
      return line(words.map((w) => ({ w: w.w, a: w.s, b: w.e })))
    }
    const all = model.spoken(p, wordsOf(Object.fromEntries(await Promise.all(Object.keys(p.assets).map(async (id) => [id, (await readDerived(dir, id)) ?? { state: 'error' }] as [string, Derived])))))
    if (flag('json')) return say(JSON.stringify(all))
    if (!all.length) say(await noWords(dir, p))
    line(all.map((w) => ({ w: w.w, a: w.ts, b: w.te })))
  },
  async check() {
    const dir = dirOf(rest[1])
    const { project } = await read(dir)
    const bad = model.check(project)
    if (bad.length) return say(bad.map((b) => `- ${b}`).join('\n'))
    await derivedOf(dir, project)
    const { texts } = await app<{ texts: string[] }>({ do: 'covered', folder: path.relative(config().root, dir) })
    say(['格式没有问题', ...(texts.length ? texts.map((t) => `⚠ ${t}`) : [model.safeZones(project).length ? '字幕和标题都在安全区里（卡片里的字这里不检查）' : '不是 9:16，没有检查安全区'])].join('\n'))
    if (bad.length) process.exitCode = 1
  },
  async import() {
    const dir = dirOf(rest[1])
    const files = rest.slice(2)
    if (!files.length) fail('要写文件')
    if (flag('id') && (files.length > 1 || !/^\w{1,30}$/.test(flag('id')!))) fail('--id 只能配一个文件，用英文和数字')
    const { project } = await read(dir)
    if (flag('id') && project.assets[flag('id')!]) fail(`已经有素材 ${flag('id')}`)
    const add: Asset[] = []
    for (const f of files) add.push({ ...(await assetFor(dir, path.resolve(f))), ...(flag('speech') ? { speech: true } : {}), ...(flag('id') ? { id: flag('id')! } : {}) })
    // ready before the project knows it, so an open window does not start the same work
    const made = await derivedOf(dir, { ...project, assets: Object.fromEntries(add.map((a) => [a.id, a])) })
    for (const a of add) if (made[a.id].state !== 'ready') fail(`${a.name}：${made[a.id].error}`)
    await update(dir, (p) => ({ ...p, assets: { ...p.assets, ...Object.fromEntries(add.map((a) => [a.id, a])) } }))
    for (const a of add) say(`${a.id}  ${a.name}  ${a.kind}${a.dur ? `  ${a.dur.toFixed(2)} 秒` : ''}`)
  },
  async transcribe() {
    const dir = dirOf(rest[1])
    const { project: p } = await read(dir)
    const a = findAsset(p, rest[2])
    await derivedOf(dir, { ...p, assets: { [a.id]: a } })
    note('听写中（1 分钟的片大约半分钟）…')
    const words = await transcribe(dir, a, () => {}, flag('lang') ?? 'zh')
    await update(dir, (x) => ({ ...x, assets: { ...x.assets, [a.id]: { ...x.assets[a.id], speech: true } } }))
    say(words.length ? `${words.length} 个词。看内容：mycut words ${rest[1]} --asset ${a.id}` : '听写完了，但是听不到讲话，逐字稿是空的。')
  },
  async 'set-words'() {
    const dir = dirOf(rest[1])
    const a = findAsset((await read(dir)).project, rest[2])
    const words = JSON.parse(await readFile(rest[3] ?? fail('要写 words.json'), 'utf8')) as Word[]
    await setWords(dir, a.id, words)
    await update(dir, (x) => ({ ...x, assets: { ...x.assets, [a.id]: { ...x.assets[a.id], speech: true } } }))
    say(`${words.length} 个词`)
  },
  async cut() {
    const t = rest.slice(2).map((x) => num(x, 0))
    if (!t.length || t.length % 2) fail('要写成对的秒数：开始 结束')
    const ranges: [number, number][] = []
    for (let i = 0; i < t.length; i += 2) ranges.push(t[i + 1] > t[i] ? [t[i], t[i + 1]] : fail(`${t[i]} 到 ${t[i + 1]} 不对`))
    changed(await edit(dirOf(rest[1]), (p) => model.cutRanges(p, ranges)))
  },
  async pauses() {
    const dir = dirOf(rest[1])
    let cuts: [number, number][] = []
    let head = 0
    const r = await edit(dir, async (p) => {
      cuts = model.pauseCuts(p, model.spoken(p, wordsOf(await derivedOf(dir, p))), num(flag('over'), 0.35), num(flag('keep'), 0.12))
      // a long silent opening is often the hook: pictures before the first word
      head = !flag('head') && cuts[0]?.[0] < 0.001 && cuts[0][1] > 1.5 ? cuts.shift()![1] : 0
      return model.cutRanges(p, cuts)
    })
    say(`去掉 ${cuts.length} 处停顿${cuts.length ? `（剪之前的秒数）：${cuts.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)}`).join('、')}` : ''}`)
    if (head) say(`开头 ${head.toFixed(1)} 秒没有讲话，留着没剪，可能是开场画面。先 mycut snapshot 看。真的是空的就加 --head 再跑一次`)
    changed(r)
  },
  async captions() {
    const dir = dirOf(rest[1])
    let n = 0
    const r = await edit(dir, async (p) => {
      const all = model.spoken(p, wordsOf(await derivedOf(dir, p)))
      if (!all.length) fail(await noWords(dir, p))
      const clips = model.captionsFromWords(p, all, num(flag('max'), 8))
      n = clips.length
      const track = p.tracks.find((t) => t.kind === 'text' && t.id === 'captions') ?? p.tracks.find((t) => t.kind === 'text') ?? fail('没有文字轨道')
      if (track.locked) fail('字幕轨锁定了')
      return { ...p, tracks: p.tracks.map((t) => (t === track ? { ...t, clips } : t)) }
    })
    say(`${n} 条字幕`)
    changed(r)
  },
  async look() {
    const id = rest[2]
    if (!id) return say(Object.entries(model.LOOKS).map(([k, l]) => `${k}  ${l.name}`).join('\n'))
    if (!model.LOOKS[id]) fail(`没有这套样式「${id}」。有：${Object.keys(model.LOOKS).join('、')}`)
    changed(await edit(dirOf(rest[1]), (p) => model.setLook(p, id)))
  },
  async cards() {
    const dir = dirOf(rest[1])
    const file = path.resolve(rest[2] ?? fail('要写 cards.json'))
    const list = JSON.parse(await readFile(file, 'utf8')) as Card[]
    if (!Array.isArray(list) || !list.length) fail('cards.json 要是一个列表：[{ "id": …, "type": …, "at": …, "dur": … }]')
    const twice = list.find((c, i) => list.findIndex((o) => o.id === c.id) !== i)
    if (twice) fail(`有两张卡片都叫「${twice.id}」`)
    const { project } = await read(dir)
    if (project.width * 16 !== project.height * 9) fail('卡片是给 9:16 的片做的')
    const jobs = await Promise.all(list.map((c) => cardJob(dir, c, path.dirname(file), project.fps)))
    const mine = new Set(list.map((c) => `card-${c.id}`))
    /** which track each card goes on; stops when two would be on top of each other */
    const places = (p: Project) => {
      const taken = p.tracks.flatMap((t) => t.clips.filter((c) => !mine.has(c.id)).map((c) => ({ id: c.id, track: t.id, a: c.start, b: model.end(c) })))
      return list.map((c, i) => {
        const id = `card-${c.id}`
        const track = p.tracks.find((t) => t.clips.some((o) => o.id === id))?.id ?? (jobs[i].alpha ? 'cards-top' : 'cards')
        const a = model.q(p, c.at)
        const b = model.q(p, a + jobs[i].frames / p.fps)
        const hit = taken.find((o) => o.track === track && o.a < b - 0.001 && o.b > a + 0.001)
        if (hit) fail(`「${c.id}」（${a.toFixed(2)}–${b.toFixed(2)}）和「${hit.id}」（${hit.a.toFixed(2)}–${hit.b.toFixed(2)}）时间重叠`)
        taken.push({ id, track, a, b })
        return { id, track, start: a, dur: model.q(p, b - a) }
      })
    }
    places(project) // before the cards are drawn, which takes a while
    const todo = jobs.filter((j) => !existsSync(j.out))
    if (todo.length) {
      note(`做 ${todo.length} 张卡片…`)
      await app({ do: 'cards', folder: '', cards: todo })
    }
    const made = await Promise.all(jobs.map(async (j) => Object.values(project.assets).find((a) => path.resolve(dir, a.path) === j.out) ?? (await assetFor(dir, j.out))))
    const ready = await derivedOf(dir, { ...project, assets: Object.fromEntries(made.map((a) => [a.id, a])) })
    for (const a of made) if (ready[a.id].state !== 'ready') fail(`${a.name}：${ready[a.id].error}`)
    const r = await edit(dir, (p) => {
      const spots = places(p)
      const old = new Set(p.tracks.flatMap((t) => t.clips.flatMap((c) => (mine.has(c.id) && model.isMedia(c) ? [c.asset] : []))))
      const tracks = p.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !mine.has(c.id)) }))
      // below the first text track: captions stay on top of every card
      for (const [id, name] of [['cards', '动效卡片'], ['cards-top', '动效（透明）']] as const)
        if (!tracks.some((t) => t.id === id)) {
          const i = tracks.findIndex((t) => t.kind === 'text')
          tracks.splice(i < 0 ? tracks.length : i, 0, { id, name, kind: 'video', clips: [] })
        }
      let next: Project = { ...p, tracks, assets: { ...p.assets, ...Object.fromEntries(made.map((a) => [a.id, a])) } }
      spots.forEach(({ id, track: on, start, dur }, i) => {
        const track = next.tracks.find((t) => t.id === on)!
        if (track.locked) fail(`轨道「${track.name}」锁定了`)
        next = model.insert(next, track.id, { id, type: 'media', asset: made[i].id, start, dur, in: 0, muted: true })
      })
      // the cards these replace are not needed any more
      const used = new Set(next.tracks.flatMap((t) => t.clips.flatMap((c) => (model.isMedia(c) ? [c.asset] : []))))
      next.assets = Object.fromEntries(Object.entries(next.assets).filter(([id]) => used.has(id) || !old.has(id)))
      return next
    })
    for (const [i, c] of list.entries()) say(`${sec(model.q(project, c.at))}–${sec(model.q(project, c.at) + jobs[i].frames / project.fps)}  card-${c.id}  ${c.type}`)
    changed(r)
  },
  async sound() {
    const dir = dirOf(rest[1])
    const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sounds', 'auto', 'sound.mjs')
    const more = [['bgm', 'song'], ['style', 'style']].flatMap(([to, from]) => (flag(from) ? [`--${to}`, flag(from)!] : []))
    const r = spawnSync(process.execPath, [script, dir, ...more, ...(flag('no-tail') ? ['--no-tail'] : [])], { encoding: 'utf8', windowsHide: true, env: { ...process.env, MYCUT_CLI: fileURLToPath(import.meta.url), MYCUT_TL: flag('tl') ? (await read(dir)).line.id : '' } })
    if (r.status) fail((r.stderr || r.stdout || String(r.error)).trim().replace(/^✗ /, ''))
    say(r.stdout.trim())
  },
  async run() {
    const dir = dirOf(rest[1])
    const script = (await import(pathToFileURL(path.resolve(rest[2] ?? fail('要写 script.mjs'))).href)) as { default: (p: Project, m: typeof model, ctx: object) => Project | Promise<Project> }
    if (typeof script.default !== 'function') fail('script 要 export default (p, m, ctx) => 新项目')
    changed(
      await edit(dir, async (p) => {
        const words = Object.fromEntries((await Promise.all(Object.keys(p.assets).map(async (id) => [id, (await readDerived(dir, id))?.words] as const))).filter(([, w]) => w))
        const r = await script.default(p, model, { words, spoken: () => model.spoken(p, words as Record<string, Word[]>), asset: (n: string) => findAsset(p, n), dir })
        return r ?? fail('script 没有传回项目')
      }),
    )
  },
  async write() {
    const dir = dirOf(rest[1])
    const next = JSON.parse(await readFile(rest[2] ?? fail('要写 cut.json'), 'utf8')) as CutFile
    const bad = next?.timelines ? linesOf(next).flatMap((l) => model.check(viewOf(next, l.id)).map((b) => `${l.name}：${b}`)) : model.check(next)
    if (bad.length) fail(`没有存：\n- ${bad.join('\n- ')}`)
    say(`已存，etag ${(await write(dir, next, flag('base') ?? fail('要写 --base <etag>（mycut show 第一行）'), flag('tl'))).etag}`)
  },
  async snapshot() {
    const dir = dirOf(rest[1])
    const times = rest.slice(2).map((x) => num(x, 0))
    if (!times.length) fail('要写秒数')
    const { project, line, lines } = await read(dir)
    await derivedOf(dir, project)
    const out = path.resolve(flag('out') ?? path.join(dir, '.cut', 'snapshots', line.id === lines[0].id ? '' : `tl${line.id}`))
    const { mkdir } = await import('node:fs/promises')
    await mkdir(out, { recursive: true })
    const r = await app<{ files: string[] }>({ do: 'stills', folder: path.relative(config().root, dir), times, out: `${out}/`, zones: !!flag('safe') })
    for (const f of r.files) say(f)
  },
  // the style packs call this on Windows; a Mac has its own way, which they use there
  async cutout() {
    const file = rest[1] ?? fail('要写清单：mycut cutout 清单.txt（一行一张：原图<Tab>输出.png）')
    const pairs = cutList(await readFile(file, 'utf8'))
    for (const [src, dst] of pairs) {
      if (!existsSync(src)) fail(`找不到图片：${src}`)
      if (!/\.png$/i.test(dst) || path.resolve(src) === path.resolve(dst)) fail(`输出要是另一个 .png 档：${dst}`)
    }
    if (!pairs.length) return
    const r = await app<{ files: (string | null)[]; rough: boolean }>({ do: 'cutout', folder: '', all: !!flag('all'), pairs: pairs.map(([a, b]) => [path.resolve(a), path.resolve(b)]) })
    for (const [i, [src, dst]] of pairs.entries()) say(r.files[i] ? `${dst}\tperson` : `${src}\tnone`)
    if (r.rough) note('注意：这批画面的背景太乱或太暗，抠不干净，所以不抠（字放在人上面）。室内、背景干净的画面效果最好')
  },
  async export() {
    const dir = dirOf(rest[1])
    const { project } = await read(dir)
    const bad = model.check(project)
    if (bad.length) fail(`先修好再导出：\n- ${bad.join('\n- ')}`)
    await derivedOf(dir, project)
    const r = await app<{ files: { path: string; what: string; bytes: number; lufs?: number; peak?: number }[]; warnings: string[] }>({
      do: 'export',
      folder: path.relative(config().root, dir),
      options: { name: flag('name'), nobgm: !!flag('nobgm'), share: !!flag('share'), srt: !!flag('srt') },
    })
    for (const f of r.files) say(`${f.what}  ${f.path}  ${(f.bytes / 1e6).toFixed(1)} MB${f.lufs === undefined ? '' : `  ${f.lufs} LUFS  最高 ${f.peak} dB`}`)
    for (const w of r.warnings) say(`⚠ ${w}`)
    const line = (await read(dir)).line.id
    await noteStep(dir, line, '剪好了', { done: true, out: r.files[0]?.path })
    // a skill from somebody else has no example to show until it has cut one film
    const style = flag('style') ?? asks(dir).find((a) => a.line === line)?.style
    if (style && r.files[0] && (await makePreview(style, r.files[0].path))) say(`「${style}」原本没有示范片，从这支成片截了一小段当预览`)
  },
  async styles() {
    const all = await listStyles()
    if (!all.length) say('还没有装风格。下载的 zip 或文件夹拖进 MY CUT 首页，或 mycut add-style <路径>')
    for (const s of all) say(`${s.name}  [${s.id}]${s.other ? '  别人的风格' : ''}\n   做法：${s.page}`)
  },
  async 'add-style'() {
    const sources = rest.slice(1).map((x) => path.resolve(x.replace(/^~(?=[\\/]|$)/, os.homedir())))
    if (!sources.length) fail('要写下载的 zip 或文件夹在哪里')
    const r = await install(sources, { replace: !!flag('replace') })
    say(told(r))
    if (r.exists.length) say('要换成新版（旧的会留备份），同一个命令加 --replace')
    for (const s of [...r.installed, ...r.same]) if (s.other) say(`\n「${s.name}」：${otherNote(s.dir)}`)
    if (!r.installed.length && !r.same.length && !r.exists.length) process.exitCode = 1
  },
  async queue() {
    const all = (await list()).flatMap((p) => asks(path.join(config().root, p.folder)).filter((a) => a.state !== 'done').map((a) => ({ p, a })))
    if (!all.length) return say('没有在等的片。要剪新的：在 MY CUT 首页把影片拖进去、选风格。')
    all.sort((x, y) => x.a.asked.localeCompare(y.a.asked))
    say(`有 ${all.length} 条在等你剪（先做第 1 条，做完一条再做下一条）：`)
    for (const [i, { p, a }] of all.entries()) {
      const { project, lines, line } = await readLine(path.join(config().root, p.folder), a.line).catch(() => readLine(path.join(config().root, p.folder)))
      if (line.id !== a.line) continue
      const tl = lines.length > 1 || a.line !== lines[0].id ? a.line : ''
      const arg = /[\s&()'"]/.test(p.folder) ? JSON.stringify(p.folder) : p.folder
      const at = path.join(config().root, p.folder)
      const photos = (await readdir(path.join(at, 'photos')).catch(() => [] as string[])).filter((x) => !x.startsWith('.'))
      const flagTl = tl ? ` --tl ${tl}` : ''
      const style = (await listStyles()).find((x) => x.id === a.style)
      say(`
${i + 1}. 项目「${p.folder}」${tl ? `，时间线 ${tl}（每个命令都加 --tl ${tl}，MCP 工具写 tl: "${tl}"）` : ''}，${a.state === 'doing' ? `做到「${a.step}」就停了，接着做` : '还没开始'}
   ${a.name}，做法在：${style?.page ?? a.page}`)
      if (style?.other) say(`   ${otherNote(path.dirname(style.page)).replaceAll('\n', '\n   ')}`)
      if (photos.length) say(`   他给的照片（还没排上时间线，照风格的做法用）在 ${path.join(at, 'photos')}：${photos.join('、')}`)
      if (a.input === 'clips') {
        say(`   这不是讲话片：不要听写，不要自己排主轨，不要 mycut new（项目已经开好，画面 ${project.width}x${project.height}）。
   他的片段在 ${path.join(at, 'clips')}。照风格的做法看素材、写 plan.json、跑 make.mjs，看过画面，最后 mycut export ${arg}${flagTl}。导出了，App 才会显示「剪好了」。`)
        continue
      }
      const speech = [...new Set(project.tracks.filter((t) => t.main).flatMap((t) => t.clips.flatMap((c) => (model.isMedia(c) ? [c.asset] : []))))]
      const unheard: string[] = []
      for (const id of speech) if (!(await readDerived(at, id))?.words) unheard.push(id)
      if (a.input !== 'voice' && speech.length > 1) say(`   时间轴上有 ${speech.length} 段影片，他可能连配画面的片段也一起拖了：听写后，不是他在讲话的从主轨拿掉，当 B-roll 照风格的做法用。`)
      say(`   ${a.input === 'voice' ? '录音已经做成黑画面影片排在时间轴上（做法里变黑画面那一步不用做）。' : '影片已经在时间轴上了。'}不要开新项目，不要再 import。
   ${unheard.length ? `先听写：${unheard.map((id) => `mycut transcribe ${arg} ${id}`).join('；')}（MCP 用 listen）` : tl ? '这是换风格：讲话已经剪好，直接照风格做字幕、卡片和声音。' : '已经听写好了。'}
   接着照风格的做法剪完（改错字、拿掉讲错和重复的、去停顿、字幕、卡片），看过画面，最后 mycut export ${arg}${flagTl}。导出了，App 才会显示「剪好了」。`)
    }
  },
  async clean() {
    const dir = dirOf(rest[1])
    const { project: p } = await read(dir)
    const gone = Object.values(p.assets).filter((a) => !existsSync(sourceOf(dir, a)))
    if (gone.length) fail(`这些原文件找不到，清掉就救不回来了：${gone.map((a) => a.name).join('、')}`)
    say(`清出 ${((await clean(dir)) / 1e9).toFixed(2)} GB`)
  },
  mcp: () => serveMcp(!!flag('how')),
  async update() {
    const b = built() ?? fail(`这一份不知道自己是从哪个文件夹装的，不能自己更新。照这句做：${SENTENCE}`)
    say((await updateNow(b, note)) ? '更新好了。Claude 或 Codex 要关掉再打开一次，才会用到新版。' : '已经是最新的了（或者连不上 GitHub）。')
  },
  async config() {
    const patch: Parameters<typeof saveConfig>[0] = {}
    if (flag('root')) patch.root = path.resolve(flag('root')!)
    if (flags.has('library'))
      patch.libraries = flags.get('library')!.map((l, i) => {
        const [name, p, kind] = l.split('=')
        if (!name || !p || !['music', 'sfx', 'video'].includes(kind)) fail('--library 写成 名字=文件夹=music|sfx|video')
        return { id: `l${i + 1}`, name, path: path.resolve(p), kind: kind as 'music' }
      })
    if (flags.has('fonts')) patch.fonts = flags.get('fonts')!.map((f) => path.resolve(f))
    if (Object.keys(patch).length) await saveConfig(patch)
    say(JSON.stringify({ ...config(), libraries: libraries() }, null, 2))
  },
}

/** what the window shows while a film that was asked for is being cut */
const STEPS: Record<string, string> = { transcribe: '听写好了', 'set-words': '改错字', cut: '剪掉讲错的', pauses: '去停顿', captions: '上字幕', look: '换字幕样子', cards: '做卡片', run: '调整画面', sound: '放音效和音乐', snapshot: '检查画面', check: '出片前检查' }
async function progress(name: string): Promise<void> {
  if (!STEPS[name] || !rest[1]) return
  const dir = dirOf(rest[1])
  // looking does not make a finished film unfinished
  await noteStep(dir, (await read(dir)).line.id, STEPS[name], { keepDone: name === 'snapshot' || name === 'check' })
}

const cmd = commands[rest[0]]
if (!cmd || flag('help')) {
  say(HELP)
  process.exitCode = rest[0] && !cmd ? 1 : 0
} else
  cmd().then(() => progress(rest[0])).catch((e: Error) => {
    note(e instanceof Refused ? `✗ ${e.message}` : `✗ ${e.stack}`)
    process.exitCode = 1
  })
