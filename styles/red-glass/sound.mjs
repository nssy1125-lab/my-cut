// 自动放音效和音乐。node sound.mjs <项目文件夹>
// 先用他自己的 assets，没有的那一种才用 MY CUT 内建的。看档名里的关键字分辨是哪一种；都没有就跳过，不会报错。
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { layers, PEAK } from './recipes.mjs'
import { ffmpeg, job, main, mycut, open, pcm, work } from './tools.mjs'

const AUDIO = /\.(mp3|wav|m4a|aac|flac|aiff?|ogg)$/i
// 由上往下认，认到就停
const KINDS = [
  ['burst', /连拍|burst/i],
  ['riser', /riser|uplift|build.?up|上升|渐强/i],
  ['type', /typewrit|typing|keyboard|打字|键盘/i],
  ['key', /\bkey\b|按键/i],
  ['swoosh', /swoosh|whoosh|swish|woosh|转场|嗖/i],
  ['loud', /快门.*大声|loud.*shutter/i],
  ['shutter', /shutter|camera|快门|咔嚓/i],
  ['flash', /flash|burn|闪光|闪白|烧/i],
  ['opener', /opener|opening|piano|intro|开场|开头|钢琴/i],
  ['sub', /\bsub\b|低音/i],
  ['hit', /boom|\bhit|impact|重击/i],
  ['tap', /\btap\b|轻点/i],
  ['click', /click|点击|按钮/i],
  ['ui', /\bui\b|弹窗/i],
  ['ding', /\bding\b|提示/i],
  ['plug', /\bplug|插上/i],
  ['focus', /focus|对焦/i],
  ['gear', /\bgear|齿轮/i],
  ['zoom', /zoom|推近/i],
  ['slash', /slash|刀/i],
  ['back', /reverse|倒吸/i],
  ['punch', /punch|急停/i],
  ['power', /充能|power/i],
  ['charge', /charge|蓄力/i],
  ['flicker', /flicker|电流|闪烁/i],
  ['slow', /slow.?mo|慢动作/i],
  ['ghost', /ghost|阴森/i],
  ['boost', /boost|加速/i],
  ['pop', /pop|bubble|plop|啵|泡/i],
]
/** 看档名，认是哪一种 */
export const kindOf = (f) => KINDS.find(([, r]) => r.test(path.basename(f)))?.[0]
const NAME = { burst: '连拍', riser: 'riser', type: '打字', key: '按键', swoosh: '嗖', loud: '大快门', shutter: '快门', flash: '闪光', sub: '低音', hit: '重击', tap: '轻点', click: '点击', ui: '弹窗', ding: '叮', focus: '对焦', gear: '齿轮', zoom: '推近', slash: '刀划', back: '倒吸', punch: '急停拉升', power: '充能', charge: '蓄力', flicker: '电流', pop: 'pop', plug: '充电', slow: '慢动作', ghost: '阴森', boost: '加速' }
// 没有那一种声音，就用最像的顶上
const ELSE = { loud: 'shutter', burst: 'shutter', tap: 'pop', click: 'pop', key: 'pop', ui: 'pop', slash: 'swoosh', zoom: 'swoosh', hit: 'sub', sub: 'hit', flash: 'shutter', shutter: 'swoosh', swoosh: 'shutter' }
const LOW = ['sub', 'hit', 'punch'] // 低音要隔开
const HARD = ['hit', 'sub', 'click', 'key', 'tap', 'burst'] // 一下打下来的：对第一下，不对最大声（后面的回声有时更大声）
const LONG = { hit: 1.4, sub: 0.9, loud: 1.2, flash: 1.2, riser: 3 } // 最多放几秒

function files(dir) {
  if (!dir || !existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : AUDIO.test(e.name) ? [path.join(dir, e.name)] : []))
}
/** 由前到后：讲明的，项目旁边和上面几层的 assets，MY CUT 设定里他自己的文件夹，最后是 MY CUT 内建的。前面有那一种就不看后面的 */
function find(dir, given) {
  const roots = [given, process.env.STYLE_ASSETS]
  for (const from of [dir, process.cwd(), path.dirname(fileURLToPath(import.meta.url))]) for (let d = path.resolve(from), i = 0; i < 5; i++, d = path.dirname(d)) roots.push(path.join(d, 'assets'), path.join(d, 'Assets'))
  const kinds = {}
  let bgm = []
  const sfx = (l) => {
    const got = {}
    for (const f of l) { const k = kindOf(f); if (k) (got[k] ??= []).push(f) }
    for (const k in got) kinds[k] ??= got[k]
  }
  const songs = (l) => { if (!bgm.length) bgm = l }
  const sub = (r, names) => names.flatMap((n) => files(path.join(r, n)))
  for (const r of new Set(roots.filter(Boolean))) { sfx(sub(r, ['sfx', '音效'])); songs(sub(r, ['bgm', 'music', '音乐'])) }
  for (const l of JSON.parse(mycut(['config'])).libraries ?? []) if (l.kind === 'sfx') sfx(files(l.path)); else if (l.kind === 'music') songs(files(l.path))
  return { kinds, bgm }
}

const seen = new Map()
/** 最大声在第几秒、有多大声、几时开始有声音 */
function facts(f) {
  if (seen.has(f)) return seen.get(f)
  const R = 44100 // 快门、嗖这种声音很尖，用低的取样率量会漏掉最大声那一下
  const x = pcm(f, R, 0, 40, 2)
  const step = R / 50 // 0.01 秒，左右两声道排在一起
  let top = 1e-6
  for (const v of x) top = Math.max(top, Math.abs(v))
  const n = Math.max(1, Math.floor(x.length / step))
  const e = Array.from({ length: n }, (_, i) => { let s = 0; for (let j = i * step; j < Math.min(x.length, (i + 2) * step); j++) s += x[j] ** 2; return s })
  const loud = Math.max(...e)
  let a = 0 // 150 Hz 以下占多少
  let lo = 0
  let sum = 1e-9
  for (let i = 0; i < x.length; i += 2) { a += 0.0212 * (x[i] - a); lo += a * a; sum += x[i] * x[i] }
  const r = { bass: lo / sum, peak: e.indexOf(loud) / 100, first: e.findIndex((v) => v > loud * 0.4) / 100, db: 20 * Math.log10(top), on: Math.max(0, e.findIndex((v) => v > loud * 0.02) / 100), dur: x.length / 2 / R }
  seen.set(f, r)
  return r
}

/** 没有计划档的时候（例如风格 2）：看时间轴上的卡片来放 */
function fromCards(p) {
  const row = (id) => p.tracks.find((t) => t.id === id)?.clips ?? []
  return [
    ...row('cards').map((c) => ({ k: 'change', t: c.start })),
    ...row('cards').map((c) => ({ k: 'pop', t: c.start + 0.12 })),
    ...row('cards-top').map((c) => ({ k: 'pop', t: c.start })),
    ...row('titles').map((c) => ({ k: 'pop', t: c.start })),
  ]
}

/** 会用哪一首歌：讲明的，不然用项目名字来分，所以每条片不一样 */
const choose = (bgm, want, name) => (want ? bgm.find((f) => path.basename(f).toLowerCase().includes(String(want).toLowerCase())) : bgm[[...name].reduce((n, x) => (n * 31 + x.codePointAt(0)) >>> 0, 7) % Math.max(1, bgm.length)])
export const findSong = (dir, want, name, assets) => choose(find(dir, assets).bgm, want, name) ?? null

/**
 * events: [{ k, t, n?, dur? }]
 *   change 换画面   clip 放影片   pop 大字出来   soft 一项一项的小东西   row 清单一行   img 换一张图   ring 圈起来   flash 闪白   type 打字（dur 多长）
 *   也可以直接写要哪一种声音：swoosh、shutter、sub、click……（看 recipes.mjs 的 PEAK）。card 是哪一种卡片，每个风格怎么叠写在 recipes.mjs
 * o: style 哪个风格（不写就看这个文件夹的名字），assets 文件夹，bgm 歌名（写一部分就可以），tail: false 不要片尾黑屏，opener: false，audio 音乐大小，drop 音乐从第几秒开始放
 */
export function sound(dir, events, o = {}) {
  const p = open(dir)
  const { kinds, bgm } = find(dir, o.assets)
  const mine = p.tracks.find((t) => t.main)
  const film = mine.clips.filter((c) => c.id !== 'snd-black')
  if (!film.length) return
  const E = Math.max(...film.map((c) => c.start + c.dur))
  const broll = (p.tracks.find((t) => t.id === 'broll')?.clips ?? []).filter((c) => !c.off)
  const plain = !events
  events = [...(events ?? fromCards(p)), ...broll.map((c) => ({ k: 'clip', t: c.start }))].filter((e) => e.t >= 0 && e.t < E - 0.05).sort((a, b) => a.t - b.t)

  const sounds = []
  const turn = {}
  /** 轮流拿，不会连续两次同一个。light：跟低音叠的时候，拿低音最少的那一个，不然会糊 */
  const next = (k, light) => {
    const l = kinds[k]
    if (!l) return null
    if (light && l.length > 1) return l.toSorted((a, b) => facts(a).bass - facts(b).bass)[0]
    turn[k] = (turn[k] ?? -1) + 1
    return l[turn[k] % l.length]
  }
  /** at：最大声对准这一秒 */
  const add = (k, at, { db = PEAK[k] ?? -12, peak = false, max = LONG[k] ?? 1.6, tail, light } = {}) => {
    if (!kinds[k]) { if (!ELSE[k] || !kinds[ELSE[k]]) return null; k = ELSE[k] }
    const f = next(k, light)
    const x = facts(f)
    const beat = HARD.includes(k) ? x.first : x.peak
    if (tail) max = beat + tail
    let start = at - (peak ? beat : x.on)
    let from = 0
    if (!peak) { from = x.on; start = at }
    if (start < 0) { from -= start; start = 0 }
    const dur = Math.min(max, x.dur - from, E - start)
    if (dur < 0.02) return null
    sounds.push({ file: f, start, in: from, dur, gain: db - x.db, ...(x.dur - from > dur + 0.01 ? { fadeOut: Math.min(0.2, dur / 2) } : {}) })
    return k
  }

  const style = o.style ?? (plain ? 'style-2' : path.basename(path.dirname(fileURLToPath(import.meta.url))))
  const opened = o.opener !== false && add('opener', 0, { max: 4 })
  const cuts = film.map((c) => c.start)
  const count = {}
  const did = (k) => { if (k) count[k] = (count[k] ?? 0) + 1; return k }
  const spin = {}
  let low = opened ? 0 : -9 // 上一个低音在第几秒
  let deep = -9 // 上一次叠层在第几秒
  /** 照这个风格的叠法放。回来有没有放到 */
  const play = (e, kind, main = true) => {
    const r = layers(style, e.card, kind)
    if (!r) return false
    spin[r.id] = (spin[r.id] ?? -1) + 1
    const pick = r.list[spin[r.id] % r.list.length]
    const used = []
    const weight = pick.some((l) => LOW.includes(l.k)) && e.t - low >= 3
    pick.forEach((l, i) => {
      const heavy = LOW.includes(l.k)
      // 低音至少隔 3 秒；叠层至少隔 0.9 秒，太密就只放主要的那一个
      if (heavy && e.t - low < 3) return
      if (i && used.length && e.t - deep < 0.9) return
      const db = i === 0 && e.db !== undefined ? e.db : l.db
      const k = add(l.k, e.t + (l.k === 'swoosh' ? 0.03 : 0), { peak: !['pop', 'ui', 'ding', 'focus', 'plug'].includes(l.k), db: db - (pick.length > 1 ? 1 : 0), light: weight && l.k === 'swoosh' })
      if (!k || used.includes(k)) { if (k) sounds.pop(); return }
      used.push(did(k))
      if (heavy) low = e.t
    })
    if (used.length > 1) deep = e.t
    if (!used.length && main) used.push(...[did(add('swoosh', e.t, { peak: true, db: PEAK.swoosh - 2 }))].filter(Boolean))
    return used.length > 0
  }
  // riser 一支片只用一次，最大声对准第一次换画面，同一刀再落一个低音
  const cutting = (e) => ['change', 'clip', 'flash'].includes(e.k)
  const first = events.find((e) => e.k === 'riser') ?? events.find((e) => cutting(e) && e.t >= 1.2) ?? { t: cuts.find((t) => t >= 1.2) ?? -1 }
  const risen = first.t > 0 && did(add('riser', first.t, { peak: true, tail: 1.2 }))
  let last = -9
  let lastPop = -9
  if (risen) {
    if (first.t >= 1.5) low = Math.min(low, first.t - 3) // 这一刀一定要有
    play({ t: first.t }, 'first', false)
    if (first.k !== 'flash') last = first.t
  }
  for (const e of events) {
    if (e.k === 'riser') continue
    if (e.k === 'type') {
      const f = next('type')
      if (f) { const x = facts(f); sounds.push({ file: f, start: e.t, in: x.on, dur: Math.min(e.dur ?? 0.6, x.dur - x.on, E - e.t), gain: PEAK.type - x.db, fadeOut: 0.05 }); did('type') }
    } else if (['pop', 'soft', 'row', 'img', 'ring'].includes(e.k)) {
      if (e.t - lastPop < 0.07 || (e.k === 'img' && e.t - last < 0.25)) continue
      if (play(e, e.k, false)) lastPop = e.t
    } else {
      if (e.t - last < 0.25) continue
      if (play(e, e.k === 'clip' && !layers(style, e.card, 'clip') ? 'change' : e.k)) last = e.t
    }
  }

  // 音乐。时间轴上已经有别的音乐，就不动它
  const has = p.tracks.some((t) => t.music && t.clips.some((x) => !x.id.startsWith('snd-')))
  const song = has ? null : choose(bgm, o.bgm, p.name)
  if (o.bgm && !song && !has) console.log(`注意：找不到叫「${o.bgm}」的歌`)
  let tail = null
  const extra = []
  if (song) {
    const from = o.from ?? facts(song).on
    const over = 4 / 30
    const len = Math.round(ffmpegDur(song) * 100) / 100
    for (let t = 0, i = from; t < E - 0.05; ) {
      const d = Math.min(E + (o.tail === false ? 0 : over) - t, len - i - 0.05)
      if (d < 0.3) break
      sounds.push({ file: song, music: true, start: t, in: i, dur: d, gain: 0, ...(t ? {} : { fadeIn: 0.05 }), ...(o.tail === false && t + d >= E - 0.05 ? { fadeOut: 1.5 } : {}) })
      t += d
      i = facts(song).on
    }
    const lastBit = sounds.at(-1)
    if (o.tail !== false && lastBit.dur > 2.5) {
      // 片尾：画面变黑 3 秒，音乐停，只剩回声慢慢收掉
      const d = work(dir)
      const black = path.join(d, '片尾黑.png')
      ffmpeg(['-f', 'lavfi', '-i', `color=black:s=${p.width}x${p.height}`, '-frames:v', 1, black])
      const echo = path.join(d, `片尾回声_${path.parse(song).name}_${Math.round((lastBit.in + lastBit.dur) * 1000)}.wav`)
      const lufs = loud(song, lastBit.in, lastBit.dur)
      ring(song, lastBit.in + lastBit.dur, echo, d)
      extra.push(black, echo)
      const bgmAt = o.audio?.bgm ?? p.audio.bgm
      sounds.push({ file: echo, start: E + over - 1.4, in: 0, dur: 1.4 + 3 - over, gain: bgmAt === undefined ? 0 : bgmAt - lufs })
      tail = { black: path.basename(black), dur: 3 }
    }
  }

  const need = [...new Set([...sounds.map((s) => s.file), ...extra])]
  const old = Object.values(p.assets).map((a) => a.name)
  const fresh = need.filter((f) => !old.includes(path.basename(f)))
  if (fresh.length) mycut(['import', dir, ...fresh])
  job(dir, 'sound', { sounds: sounds.map((s) => ({ ...s, file: path.basename(s.file) })), tail, audio: o.audio })
  const said = Object.entries(count).map(([k, n]) => `${NAME[k] ?? k} ${n}`)
  console.log(`声音：${opened ? '开头 1、' : ''}${said.join('、') || '没有找到音效'}；${song ? `音乐「${path.parse(song).name}」${tail ? '，片尾黑 3 秒加回声' : ''}` : has ? '音乐用时间轴上原本的' : '没有找到音乐'}`)
  const lost = ['opener', 'riser', 'swoosh', 'shutter', 'pop'].filter((k) => !kinds[k])
  if (lost.length) console.log(`没有找到（跳过了）：${lost.join('、')}`)
}
const ffmpegDur = (f) => { const t = /time=(\d+):(\d+):([\d.]+)/g; const l = [...ffmpeg(['-i', f, '-vn', '-f', 'null', '-'], { v: 'info', log: true }).matchAll(t)].at(-1); return l ? +l[1] * 3600 + +l[2] * 60 + +l[3] : 0 }
const loud = (f, a, d) => +(/I:\s+(-?[\d.]+) LUFS/.exec(ffmpeg(['-ss', a, '-t', d, '-i', f, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { v: 'info', log: true }).split('Summary').at(-1))?.[1] ?? -14)
const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] ** 2; return 10 * Math.log10(s / Math.max(1, b - a) + 1e-12) }

/** 歌在 at 秒停下来之后的回声：只留中间的声音，每秒小 8.5 dB，左右不一样 */
function ring(song, at, out, dir) {
  const R = 48000
  const n = Math.round(3.2 * R)
  const ir = Buffer.alloc(44 + n * 4)
  ir.write('RIFF', 0); ir.writeUInt32LE(36 + n * 4, 4); ir.write('WAVEfmt ', 8); ir.writeUInt32LE(16, 16); ir.writeUInt16LE(1, 20); ir.writeUInt16LE(2, 22); ir.writeUInt32LE(R, 24); ir.writeUInt32LE(R * 4, 28); ir.writeUInt16LE(4, 32); ir.writeUInt16LE(16, 34); ir.write('data', 36); ir.writeUInt32LE(n * 4, 40)
  let s = 20261204
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 31 - 1 }
  for (let i = 0; i < n; i++) for (const c of [0, 1]) ir.writeInt16LE(Math.round(rnd() * 26000 * 10 ** ((-8.5 * i) / R / 20) * Math.min(1, i / (0.03 * R))), 44 + i * 4 + c * 2)
  const room = path.join(dir, 'room.wav')
  writeFileSync(room, ir)
  const pre = 1.4
  const wet = path.join(dir, 'wet.wav')
  ffmpeg(['-ss', Math.max(0, at - pre), '-t', pre, '-i', song, '-i', room, '-filter_complex', `[0:a]aresample=${R},aformat=channel_layouts=stereo,highpass=f=300:p=2,lowpass=f=2400:p=2,afade=t=out:st=${pre - 0.03}:d=0.03,apad=pad_dur=3[d];[d][1:a]afir=dry=10:wet=10,atrim=0:${pre + 3}`, '-c:a', 'pcm_f32le', wet])
  const dry = pcm(song, 8000, Math.max(0, at - 1.2), 1.2)
  const y = pcm(wet, 8000)
  // 刚停的时候比音乐小 7 dB
  const g = rms(dry, 0, dry.length) - 7 - rms(y, Math.round((pre + 0.05) * 8000), Math.round((pre + 0.35) * 8000))
  ffmpeg(['-i', wet, '-af', `volume=${g.toFixed(2)}dB,afade=t=in:d=0.3,afade=t=out:st=${pre + 2.3}:d=0.7,alimiter=limit=0.9:level=0`, '-ar', R, '-c:a', 'pcm_s16le', out])
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(() => {
  const a = process.argv.slice(2)
  const flag = (n) => { const i = a.indexOf(`--${n}`); return i < 0 ? undefined : a.splice(i, 2)[1] }
  const o = { assets: flag('assets'), bgm: flag('bgm'), style: flag('style') }
  if (a.includes('--no-tail')) o.tail = false
  const dir = a.find((x) => !x.startsWith('--'))
  if (!dir || !statSync(dir, { throwIfNoEntry: false })?.isDirectory()) { console.error('要写项目文件夹：node sound.mjs <项目文件夹> [--bgm 歌名] [--assets 文件夹] [--no-tail]'); process.exitCode = 1; return }
  sound(path.resolve(dir), null, o)
})
