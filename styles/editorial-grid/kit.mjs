// 每个风格共用：读计划、检查、做卡片、放上时间轴、对音效。
// 用法（在每个风格的 make.mjs 里）：run(卡片种类)
// node make.mjs 我的片/plan.json           全部做好
// node make.mjs 我的片/plan.json --check   只检查计划有没有写错，什么都不改
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { canCut, cutout, where } from './cutout.mjs'
import { probe, result, say as outOf } from './safe.mjs'
import { sound } from './sound.mjs'
import { HERE, clear, ffmpeg, job, json, main, mycut, open, stills, stop, work } from './tools.mjs'

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export const at = (s) => `--at:${(+s || 0).toFixed(3)}`
/** 一行字有多宽：一个中文字算 1 */
export const wide = (s) => [...String(s)].reduce((n, c) => n + (/[⺀-￯]/.test(c) ? 1 : /[A-Z@%MW$]/.test(c) ? 0.7 : /[ilI.,'1! ]/.test(c) ? 0.34 : 0.58), 0)
/** 想要的字号，太长就自动缩小 */
export const fit = (text, want, room) => Math.round(Math.min(want, room / Math.max(0.5, wide(text))))
/** 一个字一个字出现；英文单词和空格不会断开 */
export const letters = (text, t, step = 0.04, cls = 'lt') => [...String(text)].map((c, i) => (c === ' ' ? '&nbsp;' : `<span class="${cls}" style="${at(t + i * step)}">${esc(c)}</span>`)).join('')
/** 手画的线：d 是照 100×100 画的，放大到真正的宽和高。不用 SVG 自己拉，不然线会断成几段 */
export const pen = (d, w, h) => `<svg width="${w.toFixed(1)}" height="${h.toFixed(1)}"><path pathLength="1" d="${d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${((x * w) / 100).toFixed(1)} ${((y * h) / 100).toFixed(1)}`)}"/></svg>`
export const img = (file, cls = '', style = '') => `<img class="${cls}" style="${style}" src="${esc(file)}">`


/** 直片置中的字最多多宽：y 是这行字的下面。手机右下有按钮，y 880 以下只能到 860，所以窄一点 */
export const room = (y, want = 860) => Math.min(want, y > 880 ? 640 : 860)

/** 人放在字的前面：抠好的人一格一格换。style 可以把人往下移 */
export const PERSON = (style = '', cls = '') => `<div class="k-person ${cls}" style="${style}">@@PERSON</div>`
const PERSON_CSS = '<style>.k-person,.k-person img{position:absolute;inset:0;width:100%;height:100%}.k-person img{visibility:hidden;animation:k-now step-end}@keyframes k-now{0%,100%{visibility:visible}}</style>'

/** 人后面的字放多高：h 是整块字的高度，over 是被头顶盖住几个像素。头顶没有空位就不放后面，改放胸口 */
export function place(env, h, over = 20, top = 290) {
  const y = env.head * env.H + over - h
  if (y >= top - 12) return Math.round(Math.max(top, y)) // 差一点点就往下移一点点
  env.cut = false
  env.low = true
  return Math.round(env.H * 0.578)
}

/** 字改放胸口的时候放多高：贴着手机界面的上缘，越低越不会压到脸。只给那时候没有字幕的卡片用 */
export const chest = (h, end = 1444) => Math.round(end - h)

/** 背景是什么颜色：看画面上方左右两边 */
function backdrop(file) {
  const c = (x) => [...ffmpeg(['-i', file, '-frames:v', 1, '-vf', `crop=iw*0.13:ih*0.26:iw*${x}:ih*0.12,scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-'])]
  const [a, b] = [c(0), c(0.87)]
  return a.map((v, i) => Math.round((v + b[i]) / 2))
}

const LOOK = json(path.join(HERE, 'look.json'))
/** 横片（16:9、4:3、21:9）的字幕大小和位置写在 look.json 的 wide 里，只写跟直片不一样的 */
const lookFor = (W, H) => { const { wide, ...L } = LOOK; if (W < H) return narrow(L); if (!wide) return L; const styles = { ...L.styles }; for (const [k, v] of Object.entries(wide.styles ?? {})) styles[k] = { ...styles[k], ...v }; return { ...L, ...wide, styles } }
/** 直片的字幕最宽 640：右边是按钮，字不能超过 x 860。标题最宽 860 */
const narrow = (L) => ({ ...L, styles: Object.fromEntries(Object.entries(L.styles ?? {}).map(([k, s]) => [k, { ...s, maxWidth: Math.min(s.maxWidth ?? 9999, k.startsWith('caption') ? 640 : 860) }])) })
const isNote = (c) => ['hl', 'en', 'sound', 'clip'].includes(c.type)

/** 影片放在 B-roll 轨道：横的就整条放中间、后面垫模糊的，直的就填满 */
function films(all, dir) {
  const row = all.filter((c) => c.type === 'clip')
  const ids = new Set()
  for (const c of row) {
    const me = `影片「${c.id ?? c.file ?? '?'}」`
    if (!/^[A-Za-z0-9-]{1,24}$/.test(c.id ?? '') || ids.has(c.id)) stop(`${me}：id 要用英文、数字或 -，不能重复`)
    ids.add(c.id)
    if (!c.file || !existsSync(path.resolve(dir, c.file))) stop(`${me}：找不到 ${c.file}（从计划档的位置算）`)
    if (!(c.at >= 0) || !(c.dur >= 0.3)) stop(`${me}：要有 at（成片第几秒）和 dur（几秒）`)
  }
  row.sort((a, b) => a.at - b.at).forEach((c, i) => { if (row[i + 1] && c.at + c.dur > row[i + 1].at + 0.02) stop(`影片「${c.id}」和「${row[i + 1].id}」叠在一起了`) })
  return row
}

function check(list, plan, KINDS) {
  const ids = new Set()
  const warn = []
  for (const [, s] of list.filter((c) => c.type === 'en').flatMap((c) => c.lines ?? [])) if ([...String(s ?? '')].length > 28) warn.push(`英文小字「${s}」有 ${[...s].length} 个字母，一行最多大约 28 个，写短一点`)
  for (const c of list) {
    if (isNote(c)) continue
    const me = `「${c.id ?? '没有 id'}」`
    if (!/^[A-Za-z0-9-]{1,24}$/.test(c.id ?? '')) stop(`${me}：id 要用英文、数字或 -，最多 24 个`)
    if (ids.has(c.id)) stop(`有两张都叫 ${me}`)
    ids.add(c.id)
    const k = KINDS[c.type]
    if (!k) stop(`${me}：没有「${c.type}」这种。有：${Object.keys(KINDS).join('、')}`)
    if (!(c.at >= 0) || !(c.dur >= (k.min ?? 0.3))) stop(`${me}：要有 at（成片第几秒）和 dur（几秒，这种最少 ${k.min ?? 0.3}）`)
    for (const n of k.need ?? []) if (c[n] === undefined) stop(`${me}：${c.type} 还要写 ${n}`)
    // 每一样东西出现之后，都要有时间看清楚
    const late = []
    const look = (v) => { if (Array.isArray(v)) v.forEach(look); else if (v && typeof v === 'object') { if (typeof v.at === 'number') late.push(v.at); Object.values(v).forEach(look) } }
    for (const [n, v] of Object.entries(c)) { if (/_at$/.test(n) && typeof v === 'number') late.push(v); else if (v && typeof v === 'object') look(v) }
    const last = Math.max(0, ...late)
    if (last > c.dur) stop(`${me}：里面有东西在第 ${last} 秒才出现，可是这张只有 ${c.dur} 秒。里面的 at 是从这张卡片开始算的`)
    if (last > c.dur - 0.5 && !k.cover) warn.push(`${me}：最后一样东西出现后只剩 ${(c.dur - last).toFixed(2)} 秒，可能看不清楚`)
  }
  return warn
}

/** 一张卡片什么时候要有什么声音 */
function heard(c, k) {
  const e = []
  const T = (t) => c.at + Math.max(0, t)
  const mine = (l) => l.map((x) => ({ card: c.type, ...x })) // 是哪一种卡片，声音怎么叠看 recipes.mjs
  if (k.cover) return mine([{ k: c.type === 'flash' ? 'flash' : 'change', t: c.at }])
  if (k.full === true || c.full === true || k.studio) e.push({ k: c.flash ? 'flash' : 'change', t: c.at })
  else if (c.flash) e.push({ k: 'flash', t: c.at })
  const lead = c.lead !== undefined ? c.lead_at ?? 0 : null
  if (c.big !== undefined || c.word !== undefined) e.push({ k: 'pop', t: T(c.big_at ?? (lead === null ? 0.05 : lead + 0.25)) })
  for (const n of ['rows', 'images', 'items', 'cards']) if (Array.isArray(c[n])) c[n].forEach((r, i) => { e.push({ k: n === 'rows' ? 'row' : n === 'images' ? 'img' : 'soft', t: T(typeof r?.at === 'number' ? r.at : k.step?.(c, i) ?? 0.2 + i * 0.3) }); if (r?.ring) e.push({ k: 'ring', t: T(r.ring.at ?? 0.6) }) })
  const say = c.type === 'cta' && !k.sound ? c.keyword : c.type === 'type' ? c.text : null
  if (say) { const t = c.type_at ?? 0.5; const d = Math.min(Math.max(0.4, [...say].length / 11), Math.max(0.4, c.dur - t - 0.7)); e.push({ k: 'type', t: T(t), dur: d }, { k: 'pop', t: T(t + d + 0.15) }) }
  return mine([...e, ...(k.sound?.(c) ?? []).map((x) => ({ ...x, t: T(x.t) }))])
}

/** any: 每种比例都做得到的风格写 { any: true }；不写就只给 9:16。画面多大看 env.W、env.H，横片 env.wide 是 true */
export const run = (KINDS, { any = false } = {}) => main(async () => {
  const args = process.argv.slice(2)
  const file = args.find((a) => !a.startsWith('--'))
  if (!file) stop('要写计划档，例如 node make.mjs 我的片/plan.json')
  const plan = path.resolve(file)
  const dir = path.dirname(plan)
  if (!existsSync(plan)) stop(`找不到 ${plan}`)
  let all
  try { all = json(plan) } catch (e) { stop(`计划档的 JSON 写错了：${e.message}`) }
  if (!Array.isArray(all) || !all.length) stop('计划档要是一个列表 [ … ]')
  const list = all.filter((c) => !isNote(c))
  const warn = check(all, plan, KINDS)
  const clips = films(all, dir)
  const css = path.join(HERE, 'style.css').split(path.sep).join('/')

  // 画面多大：看项目；还没有项目（只检查计划）就当 9:16
  const p = !args.includes('--check') || existsSync(path.join(dir, 'cut.json')) ? open(dir) : null
  const [W, H] = p ? [p.width, p.height] : [1080, 1920]
  if (!any && W * 16 !== H * 9) stop('这个风格是给 9:16 的直片做的')
  const L = lookFor(W, H)

  // 图片放到画面一样宽的时候有多高
  const talls = new Map()
  const tall = (f) => {
    const p = path.resolve(dir, f)
    if (!existsSync(p)) return H
    if (!talls.has(p)) { const m = [...ffmpeg(['-i', p, '-frames:v', 1, '-f', 'null', '-'], { log: true, v: 'info' }).matchAll(/Video:.*?, (\d+)x(\d+)/g)].at(-1); talls.set(p, m ? (W * m[2]) / m[1] : H) }
    return talls.get(p)
  }
  const page = (c, env) => {
    const k = KINDS[c.type]
    Object.assign(env, { tall, W, H, wide: W >= H })
    let body = k.make(c, env)
    if (env.low === true && !env.dry) console.log(`注意：「${c.id}」他的头太靠近上面，字放不进头顶，改放在胸口。想放后面，把那几秒的人往下移，或改用全屏的`)
    if (env.cut && !body.includes('@@PERSON')) body += PERSON() // 人叠回最上面，字就在人后面
    for (const m of body.matchAll(/src="([^"]+)"/g)) if (!existsSync(path.resolve(dir, m[1]))) stop(`「${c.id}」：找不到图片 ${m[1]}（从计划档的位置算）`)
    const full = k.full === true || (k.full === undefined && c.full === true) || (k.studio === true && env.cut && c.studio !== false)
    return { id: `${c.type}-${c.id}`, type: 'html', at: c.at, dur: c.dur, bg: full, focus: false, html: `<link rel="stylesheet" href="${esc(css)}">${body}` }
  }
  const behind = (c) => KINDS[c.type].behind?.(c) ?? c.behind === true
  const words = all.filter((c) => c.type === 'hl' || c.type === 'en').map((c) => c.type)
  const quiet = (p) => { if (words.length && !p.tracks.some((t) => t.id === 'captions' && t.clips.some((c) => String(c.text ?? '').trim()))) console.log(`注意：这个项目还没有字幕，所以计划里的 ${[...new Set(words)].join(' 和 ')} 没有效果。先做字幕（mycut captions），再跑一次`) }
  const able = canCut()
  const draw = (env) => {
    const out = list.map((c) => page(c, env(c)))
    // 对齐到一格一格（1/30 秒），接着放的两张中间不会漏一格
    const frame = (t) => Math.round(t * 30) / 30
    for (const c of out) { const e = frame(c.at + c.dur); c.at = frame(c.at); c.dur = e - c.at }
    for (const c of out) { const n = out.find((x) => x !== c && x.bg === c.bg && Math.abs(x.at - (c.at + c.dur)) < 0.05); if (n) c.dur = n.at - c.at }
    for (const c of out) { c.at = +c.at.toFixed(5); c.dur = +c.dur.toFixed(5) }
    // 转场（闪白、点阵、烧焦）盖在前一张透明的字上面：前一张提早收掉
    const cover = new Set(list.filter((c) => KINDS[c.type].cover).map((c) => `${c.type}-${c.id}`))
    const say = []
    for (const x of out.filter((c) => cover.has(c.id))) for (const c of out) if (!c.bg && !cover.has(c.id) && c.at < x.at && c.at + c.dur > x.at) { c.dur = +(x.at - c.at).toFixed(3); say.push(`「${c.id}」提早到 ${x.at.toFixed(2)} 秒收，让位给转场「${x.id}」`); if (c.dur < 0.3) stop(`「${c.id}」只剩 ${c.dur} 秒，太短了，转场换个时间`) }
    // 同一层的两张不能叠在一起；全屏的中间不要漏一小格
    for (const full of [true, false]) {
      const row = out.filter((c) => c.bg === full).sort((a, b) => a.at - b.at)
      row.forEach((c, i) => {
        const n = row[i + 1]
        if (!n) return
        const gap = n.at - (c.at + c.dur)
        if (gap < -0.017) stop(`「${c.id}」还没完（到 ${(c.at + c.dur).toFixed(2)} 秒），「${n.id}」就开始了（${n.at.toFixed(2)} 秒）。${cover.has(c.id) ? '转场不能压在后一张透明卡片的开头，把转场提早，或后一张晚一点' : '改其中一张的 at 或 dur'}`)
        if (full && gap > 0.017 && gap < 0.4) say.push(`注意：「${c.id}」和「${n.id}」中间空了 ${gap.toFixed(2)} 秒，会闪一下底下的画面`)
      })
    }
    return { out, say }
  }

  // 先全部试画一次，有错就在这里停，什么都还没改
  const first = draw((c) => ({ cut: able && behind(c), head: 0.33, dry: true }))
  for (const w of [...warn.map((x) => `注意：${x}`), ...first.say]) console.log(w)
  if (args.includes('--check')) return console.log(`${list.length} 张，计划没有写错`)

  quiet(p)
  const E = Math.max(0, ...p.tracks.find((t) => t.main).clips.filter((c) => c.id !== 'snd-black').map((c) => c.start + c.dur))
  for (const c of list) if (c.at + c.dur > E + 0.1) console.log(`注意：「${c.id}」到 ${(c.at + c.dur).toFixed(2)} 秒，可是片只有 ${E.toFixed(2)} 秒`)
  job(dir, 'before', { look: L })

  // 字在人后面：把那几秒的人抠出来
  const need = list.filter(behind)
  const people = new Map()
  if (need.length && !able) console.log(`注意：这台电脑抠不到人，${need.map((c) => `「${c.id}」`).join('')}改成字放在人上面`)
  if (need.length && able) {
    const now = open(dir)
    const film = now.tracks.find((t) => t.main).clips
    const jobs = need.map((c) => {
      const o = first.out.find((x) => x.id === `${c.type}-${c.id}`)
      const n = Math.round(o.dur * now.fps)
      const f0 = Math.round(o.at * now.fps)
      const under = film.filter((x) => x.start < o.at + o.dur && x.start + x.dur > o.at)
      const key = createHash('sha1').update(JSON.stringify([f0, n, now.fps, under, under.map((x) => now.assets[x.asset]?.path)])).digest('hex').slice(0, 10)
      return { c, n, f0, dir: `cut-${key}` }
    })
    const left = jobs.filter((j) => { const d = path.join(dir, '.cut', 'style', j.dir); return !existsSync(path.join(d, 'ok')) })
    if (left.length) {
      console.log(`抠人：${left.reduce((n, j) => n + j.n, 0)} 格画面…`)
      job(dir, 'hide')
      try { for (const j of left) j.raw = stills(dir, Array.from({ length: j.n }, (_, i) => (j.f0 + i) / now.fps), `raw-${j.dir}`) } finally { job(dir, 'show') }
      for (const j of left) {
        await cutout(dir, j.raw, j.dir)
        writeFileSync(path.join(work(dir, j.dir), 'tone.json'), JSON.stringify(backdrop(j.raw[j.raw.length >> 1])))
        clear(dir, `raw-${j.dir}`)
        writeFileSync(path.join(work(dir, j.dir), 'ok'), '')
      }
    }
    for (const j of jobs) {
      const d = path.join(dir, '.cut', 'style', j.dir)
      const by = new Map(readdirSync(d).filter((f) => f.endsWith('.png')).map((f) => [f, path.join(d, f)]))
      const files = Array.from({ length: j.n }, (_, i) => by.get(`${((j.f0 + i) / now.fps).toFixed(2)}.png`) ?? null)
      const some = files.filter(Boolean)
      // 头顶在哪里：平均看五格，用最高的
      const see = some.length ? [0.02, 0.25, 0.5, 0.75, 0.98].map((k) => where(some[Math.floor((some.length - 1) * k)])).filter(Boolean) : []
      const at = see.length ? { ...see[Math.floor(see.length / 2)], top: Math.min(...see.map((x) => x.top)) } : null
      if (!at || at.size < 0.02) { console.log(`注意：「${j.c.id}」那几秒抠不到人，字放在人上面`); continue }
      if (some.length < files.length) console.log(`注意：「${j.c.id}」有 ${files.length - some.length} 格抠不到人，看一下那几秒`)
      const tone = path.join(d, 'tone.json')
      people.set(j.c.id, { head: at.top, at, tone: existsSync(tone) ? json(tone) : null, html: files.map((f, i) => (f ? `<img decoding="sync" style="animation-duration:${(1000 / now.fps).toFixed(3)}ms;animation-delay:${((i * 1000) / now.fps).toFixed(3)}ms" src="${esc(f)}">` : '')).join('') })
    }
    for (const f of readdirSync(path.join(dir, '.cut', 'style'))) if (/^cut-/.test(f) && !jobs.some((j) => j.dir === f)) clear(dir, f)
  }
  const tone = [...people.values()].find((h) => h.tone)?.tone ?? null
  const { out } = draw((c) => { const h = people.get(c.id); return { cut: !!h, head: h?.head ?? 0.33, at: h?.at, tone: h?.tone ?? tone } })
  const seen = out.map((o, i) => ({ name: list[i].id, dur: o.dur, html: o.html }))
  for (const o of out) { const h = [...people].find(([id]) => o.id.endsWith(`-${id}`) && o.html.includes('@@PERSON')); if (h) o.html = PERSON_CSS + o.html.replaceAll('@@PERSON', h[1].html) }

  // 计划里已经没有的卡片拿掉
  const keep = new Set(out.map((o) => `card-${o.id}`))
  const gone = p.tracks.flatMap((t) => t.clips.filter((c) => Object.keys(KINDS).some((k) => c.id.startsWith(`card-${k}-`)) && !keep.has(c.id)).map((c) => c.id))
  if (gone.length) job(dir, 'strip', { ids: gone })
  if (clips.length || p.tracks.some((t) => t.clips.some((c) => c.id.startsWith('clip-')))) {
    const have = Object.values(p.assets).map((a) => a.path && path.resolve(dir, a.path))
    const fresh = [...new Set(clips.map((c) => path.resolve(dir, c.file)))].filter((f) => !have.includes(f))
    if (fresh.length) mycut(['import', dir, ...fresh])
    job(dir, 'clips', { clips: clips.map((c) => ({ ...c, file: path.resolve(dir, c.file) })) })
  }
  const target = plan.replace(/\.json$/i, '') + '.cards.json'
  writeFileSync(target, JSON.stringify(out, null, 1))
  console.log(`做 ${out.length} 张卡片…`)
  // 最后多做一小张，用来量字有没有出框，量完就拿走
  const batch = target.replace(/\.json$/, '.run.json')
  writeFileSync(batch, JSON.stringify([...out, probe(seen, { W, H, css: esc(css), at: E })]))
  let found = null
  try { mycut(['cards', dir, batch]) } finally { rmSync(batch, { force: true }); try { found = result(dir) } catch { /* 量不到，不影响片 */ } }
  job(dir, 'after', { look: L, hl: all.filter((c) => c.type === 'hl').flatMap((c) => c.words ?? []), en: all.filter((c) => c.type === 'en').flatMap((c) => c.lines ?? []), white: list.filter((c) => (c.white ?? KINDS[c.type].white?.(c)) && KINDS[c.type].full && !L.full).map((c) => [c.at, c.at + c.dur]) })
  const stay = path.join(dir, '.cut', 'style', 'captions.json')
  for (const t of existsSync(stay) ? json(stay).stay ?? [] : []) console.log(`注意：字幕「${t}」超过 8 个字，可是断不开，自己改短一点`)
  const s = all.find((c) => c.type === 'sound') ?? {}
  if (s.off) console.log('声音：计划里关掉了')
  else sound(dir, [...list.flatMap((c) => heard(c, KINDS[c.type])), ...(s.at ?? [])], { style: path.basename(HERE), ...s })
  // 出框的放最后讲，才不会漏看
  if (found) for (const t of outOf(seen, found, W, H)) console.log(`注意：${t}。字写短一点，或改那张的 size、top`)
  else console.log('注意：这次量不到字有没有出框，截图的时候自己看')
  console.log(`做好了：${out.length} 张卡片。接下来 mycut check、mycut snapshot 看过，再 mycut export`)
})
