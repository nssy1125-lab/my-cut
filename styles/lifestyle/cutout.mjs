// 抠人：给一批画面，回传一批只剩下人的 PNG。
// Mac 用系统自带的功能；Windows 叫 MY CUT 做（要有 mycut cutout 的新版）。两种都全在本机，不上传。
// Windows 做不到的时候（MY CUT 是旧版、抠失败、画面太乱）回传空的，风格照原来的做法出片。
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HERE, MAC, WIN, ffmpeg, mycut, work } from './tools.mjs'

let can
/** 这台电脑抠得到吗 */
export const canCut = () => (can ??= !process.env.STYLE_NO_CUT && (MAC ? +(spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout ?? '0').split('.')[0] >= 12 : WIN && newEnough()))

/** 这台电脑的 MY CUT 会不会抠人 */
function newEnough() {
  try { if (mycut(['--help']).includes('mycut cutout')) return true } catch {}
  console.log('注意：更新 MY CUT 就能在这台电脑抠人（现在装的这一版还不会）')
  return false
}

export async function cutout(dir, files, sub) {
  if (!canCut()) return null
  const out = work(dir, sub)
  const pairs = files.map((f) => [f, path.join(out, path.basename(f))])
  if (!MAC) return byMyCut(out, pairs)
  const n = Math.min(4, Math.ceil(pairs.length / 6))
  await Promise.all(Array.from({ length: n }, (_, k) => new Promise((ok, no) => {
    const list = path.join(out, `list-${k}.txt`)
    writeFileSync(list, pairs.filter((_, i) => i % n === k).map((p) => p.join('\t')).join('\n'))
    const p = spawn('osascript', ['-l', 'JavaScript', path.join(HERE, 'cutout.js'), list], { stdio: ['ignore', 'ignore', 'pipe'] })
    let e = ''
    p.stderr.on('data', (b) => (e += b))
    p.on('close', (c) => (c ? no(new Error(`抠像没有做成：${e.trim()}`)) : ok()))
  })))
  return pairs.map(([, f]) => (existsSync(f) ? f : null))
}

/** Windows：抠不成就当抠不到，片照样做得完 */
async function byMyCut(out, pairs) {
  const list = path.join(out, 'list.txt')
  writeFileSync(list, pairs.map((p) => p.join('\t')).join('\n'))
  if (pairs.length > 12) console.log(`叫 MY CUT 抠人（${pairs.length} 格）。电脑慢的话要好几分钟，进度会一直报，不要停掉`)
  try {
    await watch(['cutout', list])
  } catch (e) {
    console.log(`注意：抠人没有做成，这几格不抠（${e.message}）`)
    for (const [, f] of pairs) rmSync(f, { force: true })
    retryNextTime(out, pairs)
  }
  return pairs.map(([, f]) => (existsSync(f) ? f : null))
}

/** 风格那边抠完就记下「抠过了」；没做成的要把记号拿掉，下次重跑才会再试 */
function retryNextTime(out, pairs) {
  process.once('exit', () => {
    for (const f of [path.join(out, 'ok'), ...pairs.map(([, f]) => f.replace(/\.png$/i, '.done'))]) rmSync(f, { force: true })
  })
}

/** 跟 tools.mjs 的 mycut() 一样的叫法，只是边做边印进度 */
function watch(args) {
  const o = { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }
  let c
  if (process.env.MYCUT_CLI) c = spawn(process.execPath, [process.env.MYCUT_CLI, ...args], o)
  else {
    const near = [path.resolve(HERE, '../../bin'), path.join(os.homedir(), 'my-cut/bin'), path.join(os.homedir(), 'MY CUT/bin')]
    const bin = near.map((d) => path.join(d, 'mycut.cmd')).find(existsSync) ?? 'mycut'
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`
    c = spawn('cmd.exe', ['/d', '/s', '/c', `"${[bin, ...args].map(q).join(' ')}"`], { ...o, windowsVerbatimArguments: true })
  }
  return new Promise((ok, no) => {
    let rest = ''
    let last = ''
    c.stderr.setEncoding('utf8')
    c.stderr.on('data', (b) => {
      const lines = (rest + b).split(/\r?\n/)
      rest = lines.pop()
      for (const l of lines) {
        if (l.trim()) last = l.trim()
        if (/^(\d+%|注意)/.test(l)) console.log(l)
      }
    })
    c.on('error', no)
    c.on('close', (code) => (code ? no(new Error(rest.trim() || last)) : ok()))
  })
}

/** 只在 Windows 用：人在画面哪里，风格 13 找人用。格式跟 find.js 印的一样，每张 { p: [[左, 上, 宽, 高]], f: [] } */
export function findByCut(dir, files) {
  if (!canCut() || !files.length) return null
  const out = work(dir, 'find-cut')
  const pairs = files.map((f, i) => [f, path.join(out, `${i}.png`)])
  const list = path.join(out, 'list.txt')
  writeFileSync(list, pairs.map((p) => p.join('\t')).join('\n'))
  for (const [, f] of pairs) rmSync(f, { force: true })
  try { mycut(['cutout', list, '--all']) } catch { return null }
  return pairs.map(([, f]) => {
    const w = existsSync(f) ? where(f) : null
    rmSync(f, { force: true })
    return { p: w && w.size > 0.02 ? [[w.left, w.top, w.right - w.left, w.bottom - w.top]] : [], f: [] }
  })
}

/** 抠出来的人在画面哪里：上下左右 0–1，和占多大 */
export function where(png) {
  const [w, h] = [96, 96]
  const a = ffmpeg(['-i', png, '-vf', `alphaextract,scale=${w}:${h}:flags=area,format=gray`, '-frames:v', 1, '-f', 'rawvideo', '-'])
  let [t, b, l, r, n] = [h, 0, w, 0, 0]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] > 128) { n++; t = Math.min(t, y); b = Math.max(b, y + 1); l = Math.min(l, x); r = Math.max(r, x + 1) }
  // 头有多宽：头顶下面大约一成的高度
  let [hl, hr] = [w, 0]
  for (let y = t; y < Math.min(h, t + 10); y++) for (let x = 0; x < w; x++) if (a[y * w + x] > 128) { hl = Math.min(hl, x); hr = Math.max(hr, x + 1) }
  return n ? { top: t / h, bottom: b / h, left: l / w, right: r / w, headLeft: hl / w, headRight: hr / w, size: n / (w * h) } : null
}
