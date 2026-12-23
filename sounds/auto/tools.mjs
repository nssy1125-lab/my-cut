// 叫 MY CUT 和 ffmpeg 做事的小工具。Mac 和 Windows 都用同一套。
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const HERE = path.dirname(fileURLToPath(import.meta.url))
export const WIN = process.platform === 'win32'
export const MAC = process.platform === 'darwin'
const BIG = { encoding: 'utf8', maxBuffer: 1 << 30, windowsHide: true }

export class Stop extends Error {}
export const stop = (s) => { throw new Stop(s) }
export const main = (f) => Promise.resolve().then(f).catch((e) => { console.error(e instanceof Stop ? `✗ ${e.message}` : e.stack); process.exitCode = 1 })

const near = [path.resolve(HERE, '../../bin'), path.join(os.homedir(), 'my-cut/bin'), path.join(os.homedir(), 'MY CUT/bin')]
/** mycut 命令。有错就停，把它讲的话原样印出来 */
export function mycut(args, o = {}) {
  let r
  // 由 MY CUT 自己叫起来的时候，用同一个 MY CUT，不去找命令
  if (process.env.MYCUT_CLI) r = spawnSync(process.execPath, [process.env.MYCUT_CLI, ...args.map(String)], { ...BIG, env: { ...process.env, ...o.env } })
  else if (WIN) {
    const bin = near.map((d) => path.join(d, 'mycut.cmd')).find(existsSync) ?? 'mycut'
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`
    r = spawnSync('cmd.exe', ['/d', '/s', '/c', `"${[bin, ...args].map(q).join(' ')}"`], { ...BIG, windowsVerbatimArguments: true, env: { ...process.env, ...o.env } })
  } else {
    const bin = near.map((d) => path.join(d, 'mycut')).find(existsSync) ?? 'mycut'
    r = spawnSync(bin, args.map(String), { ...BIG, env: { ...process.env, ...o.env } })
  }
  if (r.error || r.status) stop(`mycut ${args[0]} 没有做成：${(r.stderr || r.stdout || r.error?.message || '').trim().split('\n').slice(-6).join('\n')}`)
  return r.stdout
}

/** 打开一个项目：给它的文件夹 */
export function open(dir, tl = process.env.MYCUT_TL) {
  if (!existsSync(path.join(dir, 'cut.json'))) stop(`${dir} 里没有 cut.json。计划档要放在 MY CUT 的项目文件夹里（mycut show <项目> 第二行就是）`)
  return JSON.parse(mycut(['show', dir, '--json', ...(tl ? ['--tl', tl] : [])])).project
}
/** 用 jobs.mjs 里的一个动作改项目 */
export function job(dir, what, data = {}, tl = process.env.MYCUT_TL) {
  const f = path.join(work(dir), `job-${process.pid}.json`)
  writeFileSync(f, JSON.stringify({ what, ...data }))
  try { return mycut(['run', dir, path.join(HERE, 'jobs.mjs'), ...(tl ? ['--tl', tl] : [])], { env: { STYLE_JOB: f } }) } finally { rmSync(f, { force: true }) }
}
/** 放中间档的地方，在项目自己的 .cut 里 */
export function work(dir, sub = '') {
  const d = path.join(dir, '.cut', 'style', sub)
  mkdirSync(d, { recursive: true })
  return d
}

const winget = () => {
  const p = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet')
  const ls = (d) => { try { return readdirSync(d) } catch { return [] } }
  return [path.join(p, 'Links'), ...ls(path.join(p, 'Packages')).filter((x) => /^Gyan\.FFmpeg/i.test(x)).flatMap((x) => ls(path.join(p, 'Packages', x)).map((y) => path.join(p, 'Packages', x, y, 'bin')))]
}
let ff
function ffmpegAt() {
  const name = WIN ? 'ffmpeg.exe' : 'ffmpeg'
  const path_ = (Object.entries(process.env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '').split(path.delimiter)
  return (ff ??= [...(WIN ? winget() : ['/opt/homebrew/bin', '/usr/local/bin']), ...path_].map((d) => path.join(d, name)).find(existsSync) ?? stop('找不到 ffmpeg。装 MY CUT 的时候会一起装，请再跑一次安装'))
}
export function ffmpeg(args, o = {}) {
  const r = spawnSync(ffmpegAt(), ['-hide_banner', '-nostdin', '-y', '-v', o.v ?? 'error', ...args.map(String)], { maxBuffer: 1 << 30, windowsHide: true })
  if (r.status) stop(`ffmpeg：${r.stderr.toString().trim().split('\n').slice(-3).join(' / ')}`)
  return o.log ? r.stderr.toString() : r.stdout
}
/** 声音变成数字，单声道 */
export function pcm(file, rate = 22050, from = 0, dur = 0, ch = 1) {
  const b = ffmpeg([...(from ? ['-ss', from] : []), ...(dur ? ['-t', dur] : []), '-i', file, '-vn', '-ac', ch, '-ar', rate, '-f', 'f32le', '-'])
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 4)))
}
/** 某几秒的画面，存成 PNG；回传档名，顺序一样 */
export function stills(dir, times, sub) {
  const out = work(dir, sub)
  const files = []
  for (let i = 0; i < times.length; i += 24) files.push(...mycut(['snapshot', dir, ...times.slice(i, i + 24).map((t) => t.toFixed(5)), '--out', out]).trim().split(/\r?\n/))
  return files
}
/** 用掉的中间档清走 */
export const clear = (dir, sub) => rmSync(path.join(dir, '.cut', 'style', sub), { recursive: true, force: true })
export const json = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
