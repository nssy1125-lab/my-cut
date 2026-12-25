// 风格 9 生活vlog踩点：看拍子剪，不用讲话。
// node make.mjs 我的片/plan.json           全部做好
// node make.mjs 我的片/plan.json --check   只检查计划，什么都不改
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { beatOf } from './beat.mjs'
import { canCut, cutout, where } from './cutout.mjs'
import { count } from './safe.mjs'
import { findSong, sound } from './sound.mjs'
import { HERE, ffmpeg, job, json, main, mycut, open, stills, stop, work } from './tools.mjs'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const FPS = 30
const [W, H] = [1920, 1080]
const UTIL = '动画用（不要删）'
const TIN = ['cut', 'grid', 'sil', 'flick', 'whip', 'grow']

const S = (k) => [[0, 0], ...[0.1, 0.25, 0.5, 0.75, 0.9].map((x) => [x, +(x + k * (x - 0.5) * (1 - Math.abs(2 * x - 1)) * 1.6).toFixed(4)]), [1, 1]]
const dull = Object.fromEntries(['yellow', 'green', 'cyan', 'blue', 'purple', 'magenta'].map((k) => [k, { s: -65 }]))
/** 三套颜色。mid 是画面中间的亮度，每个镜头会自动调到这么亮 */
const LOOKS = {
  street: { mid: 0.33, color: { saturation: 26, sharpen: 22, grain: 9, curves: { m: S(0.3) }, log: { shadow: { x: -12, y: -15, l: -1 }, mid: { x: 7, y: -7, l: -2 } } } },
  sea: { mid: 0.4, color: { saturation: 8, sharpen: 16, grain: 10, curves: { m: S(0.3) }, log: { shadow: { x: -12, y: -15, l: -1 }, mid: { x: 7, y: -7, l: -2 }, high: { x: 16, y: 12, l: 3 } } } },
  gym: { mid: 0.21, color: { saturation: -18, sharpen: 24, grain: 9, curves: { m: S(0.34) }, hsl: { ...dull, red: { s: -10 } }, log: { offset: { x: -28, y: 16, l: 0 } } } },
}

const zh = (s) => /[⺀-￯]/.test(s)
const n3 = (v) => +v.toFixed(3)
/** 只在 a 到 b 秒看得到 */
const win = (a, b, html, style = '') => `<div class="w" style="animation-duration:${n3(b - a)}s;animation-delay:${n3(a)}s;${style}">${html}</div>`
const pic = (f, cls = '', style = '') => `<img decoding="sync" class="f ${cls}" style="${style}" src="${esc(f)}">`

function read(plan) {
  let P
  try { P = json(plan) } catch (e) { stop(`计划档的 JSON 写错了：${e.message}`) }
  if (!P || Array.isArray(P) || !Array.isArray(P.shots)) stop('计划档要是 { "look": …, "shots": [ … ] }')
  if (P.shots.length < 4) stop('最少要 4 个镜头')
  const dir = path.dirname(plan)
  P.look ??= 'street'
  if (!LOOKS[P.look]) stop(`没有「${P.look}」这套颜色。有：${Object.keys(LOOKS).join('、')}`)
  P.shots.forEach((s, i) => {
    const me = `第 ${i + 1} 个镜头「${s.file ?? '?'}」`
    if (!s.file || !existsSync(path.resolve(dir, s.file))) stop(`${me}：找不到这个档（从计划档的位置算）`)
    s.path = path.resolve(dir, s.file)
    s.in ??= 0
    s.beats ??= 1
    s.tin ??= i ? 'cut' : 'cut'
    if (!TIN.includes(s.tin)) stop(`${me}：没有「${s.tin}」这种转场。有：${TIN.join('、')}`)
    if (!(s.beats >= 0.5)) stop(`${me}：beats 最少 0.5`)
    if (i === 0) s.tin = 'cut'
  })
  for (const w of P.words ?? []) if (!w.text || !(w.at >= 0) || !(w.beats >= 1)) stop('words 里每个字要有 text、at（第几拍）、beats（几拍，最少 1）')
  for (const t of P.titles ?? []) {
    if (!t.big || !(t.at >= 0) || !(t.beats >= 1)) stop('titles 里每个标题要有 big、at（第几拍）、beats（几拍）')
    if (!['left', 'right'].includes((t.x ??= 'left'))) stop(`小标题「${t.big}」：x 只能写 "left" 或 "right"`)
    if (!['top', 'bottom'].includes((t.y ??= 'top'))) stop(`小标题「${t.big}」：y 只能写 "top" 或 "bottom"`)
    if (count(t.big) > 12 || count(t.small ?? '') > 18) console.log(`注意：小标题「${count(t.big) > 12 ? t.big : t.small}」太长，会跑出画面。big 最多 12 个字，small 最多 18 个字`)
  }
  const run = P.shots.filter((s) => s.tin !== 'cut').reduce((r, s) => { const l = r.at(-1); if (l?.[0] === s.tin) l[1]++; else r.push([s.tin, 1]); return r }, [])
  for (const [k, n] of run) if (n > 3) console.log(`注意：「${k}」连续用了 ${n} 次，换一换比较好看`)
  return { P, dir }
}

/** 素材那一秒有多亮：中间值和最亮的地方 */
function bright(file, t) {
  const b = [...ffmpeg(['-ss', t, '-i', file, '-frames:v', 1, '-vf', 'scale=96:54,format=gray', '-f', 'rawvideo', '-'])].sort((a, z) => a - z)
  if (!b.length) stop(`${path.basename(file)} 第 ${t} 秒没有画面，这个素材没有那么长`)
  return [b[Math.floor(b.length * 0.5)] / 255, b[Math.floor(b.length * 0.96)] / 255]
}
function graded(look, s) {
  const [mid, top] = bright(s.path, s.in)
  const g = s.gain ?? Math.max(0.7, Math.min(2.2, Math.min(look.mid / Math.max(mid, 0.02), 0.8 / Math.max(top, 0.05))))
  const l = Math.log2(g)
  return { ...look.color, lightsense: Math.round((55 * l) / 0.7), exposure: Math.round((45 * l * 2.2) / 1.5) }
}

/** 人后面的大字：拉到同一个宽度。[左, 右] 就分两边，中间留给人 */
function word(w, look) {
  const red = look === 'gym'
  const color = w.color ?? (red ? '#C4041A' : '#F7C816')
  const one = (t, width, height) => {
    const cn = zh(t)
    const [font, top, low] = red ? (cn ? ['L Black', 0.86, 0.095] : ['L Anton', 0.867, 0.008]) : cn ? ['L Serif', 0.845, 0.086] : ['L Bodoni', 0.762, 0.014]
    const size = 400
    const sy = height / ((top + low) * size)
    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="overflow:visible"><text transform="translate(0 ${n3(top * size * sy)}) scale(1 ${n3(sy)})" x="0" y="0" textLength="${width}" lengthAdjust="spacingAndGlyphs" font-family="${font}" font-weight="700" font-size="${size}" fill="${color}">${esc(t)}</text></svg>`
  }
  const two = Array.isArray(w.text)
  const span = Math.min(w.width ?? 1700, W * 0.9) // 左右各留 5%
  const height = Math.min(w.height ?? (red ? 780 : two ? 540 : 570), H * 0.88)
  const each = two ? w.each ?? (red ? 640 : 480) : span
  return { span, height, y: Math.max(H * 0.06, Math.min((w.y ?? 0.47) * H - height / 2, H * 0.94 - height)), html: two ? `<div style="display:flex;justify-content:space-between;width:${span}px">${w.text.map((t) => one(t, each, height)).join('')}</div>` : one(w.text, span, height) }
}
const typed = (text, t, step) => [...text].map((c, i) => `<i style="animation-delay:${n3(t + i * step)}s">${c === ' ' ? '&nbsp;' : esc(c)}</i>`).join('')

const HUD = (label, hit) => {
  const c = (x, y, dx, dy) => `<b style="left:${dx > 0 ? x : x - 27}px;top:${dy > 0 ? y : y - 3}px;width:27px;height:3px"></b><b style="left:${dx > 0 ? x : x - 3}px;top:${dy > 0 ? y : y - 27}px;width:3px;height:27px"></b>`
  const cross = (x) => `<b style="left:${x}px;top:539px;width:60px;height:3px"></b><b style="left:${x + 17}px;top:528px;width:3px;height:24px"></b><b style="left:${x + 41}px;top:528px;width:3px;height:24px"></b>`
  return `<div class="hud">${c(60, 58, 1, 1)}${c(1860, 58, -1, 1)}${c(60, 1022, 1, -1)}${c(1860, 1022, -1, -1)}${[1, 2].map((i) => `<u style="left:0;right:0;top:${360 * i}px;height:1px"></u><u style="top:0;bottom:0;left:${640 * i}px;width:1px"></u>`).join('')}${cross(105)}${cross(1755)}<span class="rec">REC</span><em style="@@BLINK"></em>${label ? `<span class="hit" style="animation-delay:${n3(hit)}s">${esc(label)}</span>` : ''}</div>`
}

main(async () => {
  const args = process.argv.slice(2)
  const file = args.find((a) => !a.startsWith('--'))
  if (!file || !existsSync(file)) stop('要写计划档，例如 node make.mjs 我的片/plan.json')
  const { P, dir } = read(path.resolve(file))
  if (args.includes('--check')) return console.log(`${P.shots.length} 个镜头，${P.shots.reduce((n, s) => n + s.beats, 0)} 拍，计划没有写错`)
  const now = open(dir)
  if (now.tracks.some((t) => t.main && t.clips.some((c) => !/^(life|snd)-/.test(c.id)))) stop('这个项目的主轨上已经有别的画面。风格 9 要用一个空的新项目：mycut new 名字 --size 1920x1080')
  if (now.width !== W || now.height !== H) stop('项目要是横的：mycut new 名字 --size 1920x1080')

  // 1. 拍子
  const song = findSong(dir, P.song, now.name) ?? findSong(dir, null, now.name)
  if (song && P.song && !path.basename(song).toLowerCase().includes(String(P.song).toLowerCase())) console.log(`注意：找不到叫「${P.song}」的歌，改用「${path.parse(song).name}」`)
  let [beat, drop] = [P.beat, P.drop]
  if (song) {
    if (!beat || drop === undefined) {
      const f = path.join(work(dir), `beat-${createHash('sha1').update(song).digest('hex').slice(0, 8)}.json`)
      if (!existsSync(f)) writeFileSync(f, JSON.stringify(beatOf(song)))
      const b = json(f)
      if (b.others.length) console.log(`其他重拍（想换就在计划里写 drop）：${b.others.join('、')} 秒`)
      beat ??= b.beat
      drop ??= b.drop
    }
  } else console.log('注意：没有找到音乐，用 0.6 秒一拍来剪。更新 MY CUT 就有内建的音乐，或放一首歌进 my-cut/assets/bgm，再跑一次会好很多')
  beat ??= 0.6
  drop ??= 4 * beat
  const pre = P.drop_beat ?? 4
  const from = Math.max(0, drop - pre * beat)
  const T = (b) => Math.round(b * beat * FPS) / FPS
  console.log(`${song ? `音乐「${path.parse(song).name}」，` : ''}一拍 ${beat} 秒，重拍在成片第 ${T(pre).toFixed(2)} 秒`)

  // 2. 镜头放上时间轴
  const look = LOOKS[P.look]
  let n = 0
  const shots = P.shots.map((s, i) => { const a = T(n); n += s.beats; return { ...s, i, id: `life-${i + 1}`, a, b: T(n) } })
  const E = T(n)
  const have = Object.values(now.assets).map((a) => a.path && path.resolve(dir, a.path))
  const fresh = [...new Set(shots.map((s) => s.path))].filter((f) => !have.includes(f))
  if (fresh.length) mycut(['import', dir, ...fresh])
  const assets = Object.values(open(dir).assets)
  for (const s of shots) {
    const a = assets.find((x) => x.path && path.resolve(dir, x.path) === s.path)
    const need = (s.b - s.a) * (s.speed ?? 1)
    if (a.kind !== 'video') stop(`${s.file} 不是影片`)
    if (s.in + need > a.dur - 0.03) { const t = Math.max(0, a.dur - need - 0.05); console.log(`注意：${s.file} 只有 ${a.dur.toFixed(1)} 秒，这个镜头改从第 ${t.toFixed(1)} 秒开始`); s.in = t; if (t + need > a.dur) stop(`${s.file} 太短，不够 ${s.beats} 拍`) }
    s.wide = a.width / a.height
    s.z ??= 1
    s.cx ??= 0.5
    s.cy ??= s.wide < 1 ? 0.38 : 0.5
    s.push ??= 1.05
    s.color = graded(look, s)
  }
  const end = shots.at(-1)
  const close = P.ending === 'cut' ? 0 : Math.min(26 / 24, (end.b - end.a) * 0.6)
  const rows = shots.map((s) => ({ ...s, file: s.path }))
  job(dir, 'custom', { module: pathToFileURL(path.join(HERE, 'film.mjs')).href, step: 'shots', shots: rows })

  // 3. 要用到的画面：下一个镜头的第一格、上一个镜头的最后一格、大字后面的每一格
  const f = 1 / FPS
  const F = (t) => Math.round(t * FPS)
  const [want, person] = [new Set(), new Set()]
  const able = canCut()
  if (!able) console.log('注意：这台电脑抠不到人，所以没有白色剪影，大字会放在人的前面')
  const words = (P.words ?? []).map((w) => ({ ...w, a: T(w.at), b: Math.min(E, T(w.at + w.beats)) }))
  for (const s of shots) {
    if (s.tin === 'cut') continue
    want.add(F(s.a))
    if (!s.nosil && s.tin !== 'whip') person.add(F(s.a))
    if (s.tin === 'grid') want.add(F(s.a) - 1)
    if (s.tin === 'whip') for (let i = 1; i < 5; i++) want.add(F(s.a) + i)
    if (s.tin === 'grow') for (let i = 1; i <= 11; i++) person.add(F(s.a) - i)
    for (const w of words) if (['grid', 'whip', 'grow'].includes(s.tin) && s.a > w.a && s.a < w.b) console.log(`注意：大字「${w.text}」还在的时候，第 ${s.i + 1} 个镜头用了 ${s.tin}，字会闪掉。那里改用 cut 或 sil`)
  }
  for (const w of words) for (let i = F(w.a); i < F(w.b); i++) person.add(i)
  for (const s of shots) if (s.clones) for (let i = F(s.a); i < F(s.b); i++) person.add(i)
  const slit = [] // 片尾：画面变黑白，收成一条缝，人留到最后
  if (close) for (let i = F(E - close); i < F(E); i++) { slit.push(i); want.add(i); person.add(i) }
  if (able) for (const i of person) want.add(i)
  const key = (i) => { const c = rows.find((r) => F(r.a) <= i && F(r.b) > i) ?? rows.at(-1); return createHash('sha1').update(JSON.stringify([c.path, c.in, c.z, c.cx, c.cy, c.push, c.speed, c.color, F(c.b) - F(c.a), i - F(c.a)])).digest('hex').slice(0, 14) }
  const raws = work(dir, 'frames')
  const cuts = work(dir, 'people')
  const raw = (i) => path.join(raws, `${key(i)}.png`)
  const cut = (i) => path.join(cuts, `${key(i)}.png`)
  const miss = [...want].filter((i) => !existsSync(raw(i))).sort((a, b) => a - b)
  if (miss.length) {
    console.log(`拿 ${miss.length} 格画面…`)
    const got = stills(dir, miss.map((i) => i / FPS), 'frames-new')
    miss.forEach((i, k) => renameSync(got[k], raw(i)))
    rmSync(path.join(dir, '.cut', 'style', 'frames-new'), { recursive: true, force: true })
  }
  if (able) {
    const todo = [...new Set([...person].map(raw))].filter((x) => !existsSync(path.join(cuts, `${path.basename(x, '.png')}.done`)))
    if (todo.length) { console.log(`抠人：${todo.length} 格…`); await cutout(dir, todo, 'people'); for (const x of todo) writeFileSync(path.join(cuts, `${path.basename(x, '.png')}.done`), '') }
    const live = new Set([...want].map(key))
    for (const d of [raws, cuts]) for (const x of readdirSync(d)) if (!live.has(x.split('.')[0]) && !/^list/.test(x)) rmSync(path.join(d, x))
  }
  const who = (i) => (able && existsSync(cut(i)) ? cut(i) : null)

  // 4. 画动画
  const L = [] // { a, b, z, html(t0) }：时间都是成片的，画的时候减掉这一段的开头
  const add = (a, b, z, html) => L.push({ a, b, z, html })
  const events = []
  const rand = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)((P.seed ?? 7) * 9973 + 11)
  const lost = []
  for (const s of shots) {
    if (s.tin === 'cut') { if (s.i) events.push({ k: 'shutter', t: s.a, db: -19 }); continue }
    const c = s.a
    const next = raw(F(c))
    let sil = null
    if (!s.nosil && ['sil', 'grid', 'flick'].includes(s.tin)) {
      const w = who(F(c)) && where(who(F(c)))
      if (w && w.size > 0.008 && w.size < 0.45) sil = who(F(c))
      else if (able) lost.push(s)
    }
    if (s.tin === 'grid') {
      const last = raw(F(c) - 1)
      const cells = Array.from({ length: 9 }, (_, i) => [i % 3, Math.floor(i / 3)]).sort(() => rand() - 0.5)
      cells.forEach(([x, y], i) => {
        const t = c + (-6 + i * 1.25) / 24
        const left = rand() < 0.5
        const box = `left:${x * 640}px;top:${y * 360}px;width:640px;height:360px`
        const im = (src) => `<div class="cell" style="@@;"><img decoding="sync" style="left:${-x * 640}px;top:${-y * 360}px" src="${esc(src)}"></div>`
        const go = (src, name) => im(src).replace('@@', `${box};animation-name:${name}${left ? 'L' : 'R'};animation-delay:@${t}@`)
        if (t < c) add(t, c, 30, () => go(next, 'open'))
        if (t + 0.105 > c) add(c, t + 0.105, 30, () => go(last, 'shut'))
      })
      ;[-0.12, 0.06, 0.16].forEach((o) => events.push({ k: 'soft', t: Math.max(0, c + o) }))
      events.push({ k: 'shutter', t: c, db: -13 })
    }
    if (s.tin === 'flick') {
      for (let i = 6; i > 0; i--) { const [x, y] = [[0, 520, 690, 1229][Math.floor(rand() * 4)], [0, 324, 691][Math.floor(rand() * 3)]]; add(c - i * f, c - (i - 1) * f, 30, () => pic(next, '', `clip-path:inset(${y}px ${W - x - 691}px ${H - y - 389}px ${x}px)`)) }
      for (const o of [-0.2, -0.12]) events.push({ k: 'soft', t: Math.max(0, c + o) })
      events.push({ k: 'shutter', t: c, db: -10 })
    }
    if (s.tin === 'whip') {
      for (let i = 0; i < 5; i++) { const k = (1 - ((i + 1) * f * 24) / 5) ** 3; if (k > 0.004) add(c + i * f, c + (i + 1) * f, 30, () => pic(raw(F(c) + i), '', `filter:url(#b${i});transform:translateX(${Math.round((s.i % 2 ? 1 : -1) * k * 320)}px) scale(1.06)`)) }
      events.push({ k: 'swoosh', t: c + 0.02 })
    }
    if (s.tin === 'grow') {
      add(c - 11 * f, c, 12, () => pic(next, 'bw', `animation:grow ${n3(11 * f)}s linear both;animation-delay:@${c - 11 * f}@`))
      for (let i = 11; i > 0; i--) if (who(F(c) - i)) add(c - i * f, c - (i - 1) * f, 20, () => pic(who(F(c) - i)))
      events.push({ k: 'swoosh', t: c - 0.05 })
    }
    if (sil) add(c - (s.tin === 'sil' ? 3 : 4) * (1 / 24), c, 40, () => `<div class="lit"></div>${pic(sil, 'sil')}`)
    if (s.tin === 'sil') events.push({ k: 'flash', t: c })
  }
  for (const w of words) {
    const d = word(w, P.look)
    const out = 0.75 * beat
    const o = w.b - out
    const box = `left:${(W - d.span) / 2}px;top:${n3(d.y)}px;width:${d.span}px;height:${d.height}px`
    add(w.a, w.a + f, 10, () => `<div class="word" style="${box}">${d.html}</div>`)
    add(w.a + 2 * f, w.b, 10, () => `<div class="word out" style="${box};--w:${Math.round(d.span * 1.2)}px;animation-duration:${n3(out)}s;animation-delay:@${o}@">${d.html}</div>`)
    let seen = 0
    for (let i = F(w.a); i < F(w.b); i++) if (who(i)) { seen++; add(i * f, (i + 1) * f, 20, () => pic(who(i))) }
    if (able && seen < (F(w.b) - F(w.a)) * 0.6) console.log(`注意：大字「${w.text}」那几拍有一半以上抠不到人，字会盖在人上面。换一个人比较清楚的镜头`)
    events.push({ k: 'pop', t: w.a, db: -9 }, { k: 'swoosh', t: o + 0.3, db: -13 })
  }
  for (const s of shots) if (s.clones && able) {
    const off = s.off ?? 560
    for (let i = F(s.a); i < F(s.b); i++) {
      const k = [0, 1, 2, 2, 1, 1][Math.min(5, Math.floor(((i - F(s.a)) / (F(s.b) - F(s.a))) * 6))]
      if (k && who(i)) add(i * f, (i + 1) * f, 15, () => `${pic(who(i), 'dim', `transform:translateX(${-off}px)`)}${k > 1 ? pic(who(i), 'dim', `transform:translateX(${off}px)`) : ''}${pic(who(i))}`)
    }
  }
  for (const t of P.titles ?? []) {
    const [a, b] = [T(t.at), Math.min(E, T(t.at + t.beats))]
    const small = t.small ?? ''
    const cn = zh(small + t.big)
    const first = a === 0 ? 2 * 0.045 : 0
    add(a, b, 50, () => `<div class="title ${cn ? 'cn' : 'en'} ${t.x} ${t.y}"><p>@T${a - first},${small}@</p><h2>@T${a - first + [...small].length * 0.045},${t.big}@</h2></div>`)
    events.push({ k: 'type', t: a, dur: Math.max(0.2, [...(small + t.big)].length * 0.045) })
  }
  const hud = P.hud ?? P.look !== 'gym'
  if (hud) add(0, E, 60, (t0) => HUD(typeof hud === 'string' ? hud : 'HD 30P', T(Math.min(8, n / 2)) - t0).replace('@@BLINK', `animation-delay:${n3(-t0)}s`))
  slit.forEach((i, k) => {
    const half = 0.62 * H * (1 - (k + 1) / slit.length) ** 3
    const mid = (P.slit_y ?? 0.44) * H
    add(i * f, (i + 1) * f, 65, () => `<div class="dark"></div>${half > 1 ? pic(raw(i), 'bw', `clip-path:inset(${n3(Math.max(0, mid - half))}px 0 ${n3(Math.max(0, H - mid - half))}px)`) : ''}${who(i) ? pic(who(i)) : ''}`)
  })
  if (close) events.push({ k: 'swoosh', t: E - close + 0.15, db: -12 }, { k: 'shutter', t: E - 0.12, db: -10 })
  if (lost.length) console.log(`注意：第 ${lost.map((s) => s.i + 1).join('、')} 个镜头的剪影看不出是人（太大、太小或抠不到），这几个没有放`)

  // 一段 2.5 秒左右，改了哪里就只重做那一段
  const css = path.join(HERE, 'style.css').split(path.sep).join('/')
  const blur = `<svg width="0" height="0" style="position:absolute"><defs>${[0, 1, 2, 3, 4].map((i) => `<filter id="b${i}" x="-30%" width="160%" y="0" height="100%"><feGaussianBlur stdDeviation="${n3((840 * Math.max(0, 1 - ((i + 1) * f * 24) / 5) ** 3) / 3.46)} 0"/></filter>`).join('')}</defs></svg>`
  const parts = []
  const step = E / Math.max(1, Math.round(E / 2.5))
  for (let t = 0; t < E - 0.05; t += step) parts.push([Math.round(t * FPS) / FPS, Math.round(Math.min(E, t + step) * FPS) / FPS])
  let at = 0
  const cards = parts.map(([a, b], i) => {
    const html = L.filter((x) => x.a < b - 1e-3 && x.b > a + 1e-3).sort((x, y) => x.z - y.z).map((x) => win(x.a - a, x.b - a, x.html(a)
      .replace(/@T(-?[\d.e-]+),([^@]*)@/g, (_, t, s) => typed(s, +t - a, 0.045))
      .replace(/@(-?[\d.e-]+)@/g, (_, t) => `${n3(+t - a)}s`))).join('')
    const c = { id: `life-${i}`, type: 'html', at, dur: +(b - a).toFixed(5), bg: false, focus: false, html: `<link rel="stylesheet" href="${esc(css)}">${blur}<div class="land">${html}</div>` }
    at = Math.round((at + b - a) * FPS) / FPS
    return c
  })
  const lines = mycut(['tl', dir])
  if (!lines.includes(UTIL)) mycut(['tl', dir, 'add', UTIL, '--empty', '--size', '1080x1920'])
  const file2 = path.join(work(dir), 'cards.json')
  writeFileSync(file2, JSON.stringify(cards))
  job(dir, 'strip', { ids: ['card-'] }, UTIL)
  console.log(`做 ${cards.length} 段动画…`)
  mycut(['cards', dir, file2, '--tl', UTIL])
  const u = open(dir, UTIL)
  const clip = new Map(u.tracks.flatMap((t) => t.clips).map((c) => [c.id, c]))
  job(dir, 'custom', { module: pathToFileURL(path.join(HERE, 'film.mjs')).href, step: 'over', parts: parts.map(([a, b], i) => ({ a, b, asset: u.assets[clip.get(`card-life-${i}`).asset] })) })

  // 5. 音乐和音效
  if (P.sound === false) console.log('声音：计划里关掉了')
  else sound(dir, [...events, { k: 'riser', t: T(pre) }], { style: 'lifestyle', bgm: song ? path.parse(song).name : undefined, from, opener: false, tail: P.tail, audio: { bgm: -15.5 } })
  console.log(`做好了：${shots.length} 个镜头，${E.toFixed(1)} 秒。接下来 mycut check、mycut snapshot 看过，再 mycut export`)
})
