// 安全框和小字幕。每个风格共用，make.mjs 会自己用，不用自己跑。
// 1. 字幕：一行最多 8 个中文字，太长就照意思断成两张，时间照讲话。
// 2. 出框检查：卡片上要人读的字，有没有跑到 IG、TikTok 会挡住的地方。
import { existsSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { ffmpeg, job, mycut } from './tools.mjs'

// ---------- 小字幕
export const MAX = 8
const ZH = /[⺀-鿿豈-﫿぀-ヿ]/
/** 一行有几个字：中文字算 1，英文字母和数字两个算 1，空格和标点不算 */
export const count = (s) => [...String(s)].reduce((n, c) => n + (ZH.test(c) ? 1 : /[\p{L}\p{N}]/u.test(c) ? 0.5 : 0), 0)
const zh = new Intl.Segmenter('zh', { granularity: 'word' })
// 这些字不放在一行的开头 / 结尾；这些词适合当一行的开头
const LEANS = /^([的地得了着过吧吗呢啊呀嘛么们个次点种号月年日秒块岁]|出来|起来|下来|出去|里面|之后|以后|的话|而已|时(?![间候代尚])|片(?![段子尾头场])|开[的了]|完(?![成全美]))/
const HANGS = /(把|在|跟|和|用|给|让|被|要|(?<![进出上下回过])去|到|从|对|的|是|第[一二三四五六七八九十\d]+|我们?|你们?|[他她它]们?|如果你?|有|可以|直接|现在|想要|更|然后|就|只|不|很|最|也|都|会|因为|所以|但是)$/
const HALF = /([这那每哪几两]|[这那哪每一几两][个些种条次张]|很多|不少)$/ // 后面还有东西的，更加不要断
const STARTS = /^(如果|然后|但是|所以|因为|而且|或者|还有|接着|最后|现在|只要|其实|比如|就是|可以|我们|你就|我把|第[一二三四五六七八九十\d])/
const TINY = /^[的地得了着过吧吗呢啊呀嘛么]+$/
const trim = (s) => s.replace(/^[，。、；：,;:\s]+|[，。、；：,;:\s]+$/gu, '')

/** 一条字幕 → 几行。keep：不能拆开的词；rest：讲话的时候在第几个字前面停过一下 */
export function cutLine(text, keep = [], rest = new Set()) {
  const s = String(text).trim()
  if (count(s) <= MAX && !s.includes('\n')) return [{ a: 0, b: s.length, text: s }]
  // 能断的地方：词和词中间。英文、数字、品牌名（几个英文词连着）和重点词不拆
  const words = [...zh.segment(s)].map((w) => ({ a: w.index, b: w.index + w.segment.length }))
  const stick = [...s.matchAll(/[A-Za-z0-9][A-Za-z0-9.'’&+%-]*(?: [A-Za-z0-9.'’&+%-]+)*/g)].map((m) => [m.index, m.index + m[0].length])
  for (const k of keep) if (k) for (let i = s.indexOf(k); i >= 0; i = s.indexOf(k, i + 1)) stick.push([i, i + k.length])
  const solid = ([a, b]) => count(s.slice(a, b)) <= MAX
  const whole = stick.filter(solid)
  const cut = [0, ...words.map((w) => w.a).filter((x) => x && !whole.some(([a, b]) => x > a && x < b)), s.length]
  const best = [{ cost: 0, from: 0 }]
  for (let j = 1; j < cut.length; j++) {
    best[j] = { cost: Infinity, from: j - 1 }
    for (let i = j - 1; i >= 0; i--) {
      const t = trim(s.slice(cut[i], cut[j]))
      const n = count(t)
      if (n > MAX && i < j - 1) break // 一个词自己就超过，只好让它一行
      let cost = best[i].cost + 4 + ((MAX - n) / MAX) ** 2 * 8 + (n < 1.6 ? 30 : n < 2.6 ? ((!i || rest.has(cut[i])) && rest.has(cut[j]) ? 3 : 12) : 0)
      if (t.includes('\n')) cost += 60
      if (j < cut.length - 1) {
        const raw = s.slice(cut[i], cut[j])
        const next = trim(s.slice(cut[j]))
        if (LEANS.test(next)) cost += 12
        if (rest.has(cut[j])) cost -= 3 // 讲话停过的地方最好断，不管什么字
        else if (HALF.test(t)) cost += 16
        else if (HANGS.test(t)) cost += 9
        if (/[，。！？、；：,!?;:\n]\s*$/u.test(raw)) cost -= 9
        else if (rest.has(cut[j])) cost -= 12
        else if (STARTS.test(next)) cost -= 6
        if (/[A-Za-z0-9]$/.test(t) && /^[A-Za-z0-9]/.test(next)) cost += 6
      }
      if (cost < best[j].cost) best[j] = { cost, from: i }
    }
  }
  const out = []
  for (let j = cut.length - 1; j > 0; j = best[j].from) out.unshift({ a: cut[best[j].from], b: cut[j], text: trim(s.slice(cut[best[j].from], cut[j]).replace(/\n/g, ' ')) })
  return out.filter((x) => x.text)
}

/** 大标题分两行：照意思断，两行差不多长。想自己决定在哪里断，就在那里打一个空格 */
export function halves(text) {
  const s = String(text).trim()
  const hot = [...s.matchAll(/[A-Za-z0-9][A-Za-z0-9.'’&+%-]*(?: [A-Za-z0-9.'’&+%-]+)*/g)].map((m) => [m.index, m.index + m[0].length])
  const cuts = [...zh.segment(s)].map((w) => w.index).filter((x) => x && !hot.some(([a, b]) => x > a && x < b))
  let best = null
  for (const x of cuts) {
    const [a, b] = [trim(s.slice(0, x)), trim(s.slice(x))]
    if (!a || !b) continue
    const gap = Math.abs(count(a) - count(b))
    const cost = gap * 2 + (LEANS.test(b) ? 12 : 0) + (HALF.test(a) ? 12 : HANGS.test(a) ? 6 : 0) + (count(a) < 1.6 || count(b) < 1.6 ? 9 : 0) - (/[\s，。！？、,!?]$/u.test(s.slice(0, x)) ? 20 : 0)
    if (!best || cost < best.cost) best = { cost, lines: [a, b] }
  }
  return best?.lines ?? [s]
}

/** 每个字是第几秒讲的，和哪里停过一下。said：成片的逐字稿（改过错字也对得上） */
function clock(c, said) {
  const end = c.start + c.dur
  const near = said.map((w, i) => ({ ...w, rest: i > 0 && (/[，。！？、,.!?;:]\s*$/u.test(said[i - 1].w) || w.ts - said[i - 1].te > 0.22) })).filter((w) => w.te > c.start - 0.08 && w.ts < end - 0.02)
  const letters = near.flatMap((w) => { const l = [...w.w].filter((x) => /[\p{L}\p{N}]/u.test(x)); return l.map((x, i) => ({ x: x.toLowerCase(), t: w.ts + ((w.te - w.ts) * i) / l.length, rest: !i && w.rest })) })
  const mine = [...c.text].map((x) => x.toLowerCase())
  // 对一样的字
  const [n, m] = [mine.length, letters.length]
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = mine[i] === letters[j].x ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const T = new Array(n).fill(null)
  const rest = new Set()
  for (let i = 0, j = 0; i < n && j < m; ) if (mine[i] === letters[j].x && L[i][j] === L[i + 1][j + 1] + 1) { if (letters[j].rest) rest.add(i); T[i++] = letters[j++].t } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++
  // 对不上的，照前后的字平均分
  const w = mine.map((x) => (ZH.test(x) ? 1 : /[\p{L}\p{N}]/u.test(x) ? 0.4 : 0.01))
  let [i0, t0] = [0, c.start]
  for (let i = 0; i <= n; i++) {
    if (i < n && T[i] === null) continue
    const t1 = i < n ? Math.max(t0, T[i]) : end
    const sum = w.slice(i0, i).reduce((a, b) => a + b, 0) || 1
    for (let k = i0, u = 0; k < i; k++) { T[k] ??= t0 + ((t1 - t0) * u) / sum; u += w[k] }
    if (i < n) { T[i] = t1; i0 = i; t0 = t1 }
  }
  return { T, rest }
}

/** 整条字幕轨：太长的断开。第一张的开头、最后一张的结尾不动，中间照讲话 */
export function captions(list, said = [], { keep = [], q = (t) => +t.toFixed(5) } = {}) {
  const stay = [] // 断不动的
  const used = new Set(list.map((c) => c.id))
  const fresh = (id) => { let i = 1; while (used.has(`${id}s${i}`)) i++; used.add(`${id}s${i}`); return `${id}s${i}` }
  const out = []
  for (let c of [...list].sort((a, b) => a.start - b.start)) {
    let text = String(c.text ?? '').trim()
    const end = c.start + c.dur
    // 前面那张快满了，把「的、了、吗」挤到这张的开头：放回前面。别的短字幕照原本的节奏，不接长
    const last = out.at(-1)
    const lean = [...zh.segment(text)][0]?.segment ?? ''
    if (last && TINY.test(lean) && count(last.text) >= MAX - 3 && c.start - (last.start + last.dur) < 0.35 && count(last.text + lean) <= MAX) {
      const t = lean === text ? end : q(clock({ ...c, text }, said).T[[...lean].length])
      out[out.length - 1] = { ...last, text: last.text + lean, dur: q(t - last.start) }
      if (end - t < 0.05) continue
      text = text.slice(lean.length)
      c = { ...c, text, start: t, dur: q(end - t) }
    }
    const { T, rest } = clock({ ...c, text }, said)
    const lines = cutLine(text, keep, rest)
    if (lines.some((l) => count(l.text) > MAX)) stay.push(text)
    if (lines.length < 2) { out.push(lines[0] && lines[0].text !== c.text ? { ...c, text: lines[0].text } : c); continue }
    const row = lines.map((l, i) => ({ ...l, t: i ? T[l.a + (text.slice(l.a).match(/^[，。、；：,;:\s]*/u)?.[0].length ?? 0)] ?? T[l.a] : c.start }))
    row.forEach((l, i) => { const a = i ? q(l.t) : c.start; const b = row[i + 1] ? q(row[i + 1].t) : end; if (b - a > 0.05) out.push({ ...c, id: i ? fresh(c.id) : c.id, text: l.text, start: a, dur: q(b - a) }) })
  }
  return { clips: out, stay }
}

// ---------- 出框检查
/** 能放字的地方。直片：手机上面、下面、两边、右下的按钮都会挡；其他比例只留边 */
export const zones = (W, H) => {
  if (W * 16 === H * 9) { const k = W / 1080; return [['上面', 0, 0, W, 290 * k], ['下面', 0, 1450 * k, W, H], ['左边', 0, 0, 110 * k, H], ['右边', 970 * k, 0, W, H], ['右下的按钮', 860 * k, 880 * k, W, 1450 * k]] }
  return [['上面', 0, 0, W, H * 0.06], ['下面', 0, H * 0.94, W, H], ['左边', 0, 0, W * 0.05, H], ['右边', W * 0.95, 0, W, H]]
}

/** 在浏览器里跑：把每张卡片摆出来，一段一段时间看，量每个字的墨水到哪里 */
async function look({ W, H, Z, cards }) {
  const hold = document.createElement('div')
  hold.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;z-index:9999;overflow:hidden;background:#000`
  document.body.append(hold)
  const pen = document.createElement('canvas').getContext('2d')
  const size = document.createElement('style')
  size.textContent = `.sz-in #stage,.sz-in{width:${W}px!important;height:${H}px!important}`
  document.head.append(size)
  const sets = cards.map((c) => { const d = document.createElement('div'); d.className = 'sz-in'; d.style.cssText = 'position:absolute;left:0;top:0;display:none'; d.innerHTML = `<div id="stage"><div id="world">${c.html}</div></div>`; hold.append(d); return d })
  // 先全部画一次，字体才会载入
  for (const d of sets) { d.style.display = 'block'; d.offsetWidth }
  await document.fonts.ready
  const found = []
  sets.forEach((d) => (d.style.display = 'none'))
  cards.forEach((c, n) => {
    const d = sets[n]
    d.style.display = 'block'
    d.offsetWidth
    const all = d.getAnimations({ subtree: true })
    all.forEach((a) => a.pause())
    const read = []
    const walk = document.createTreeWalker(d, NodeFilter.SHOW_TEXT)
    for (let t = walk.nextNode(); t; t = walk.nextNode()) if (t.textContent.trim() && !t.parentElement.closest('style,script,title,[data-deco]')) read.push(t)
    for (const s of d.querySelectorAll('[data-read]')) if (!s.closest('[data-deco]')) read.push(s)
    const seen = new Map()
    const step = 0.2
    for (let t = 0.1; t < c.dur; t += step) {
      for (const a of all) a.currentTime = t * 1000
      for (const node of read) {
        const el = node.nodeType === 3 ? node.parentElement : node
        let clip = [-1e9, -1e9, 1e9, 1e9]
        let show = 1
        for (let e = el; e && e !== d; e = e.parentElement) {
          const s = getComputedStyle(e)
          if (s.display === 'none') show = 0
          show *= +s.opacity
          if (show < 0.3) break
          if (s.overflowX === 'hidden' && e.id !== 'stage') { const r = e.getBoundingClientRect(); clip = [Math.max(clip[0], r.left), Math.max(clip[1], r.top), Math.min(clip[2], r.right), Math.min(clip[3], r.bottom)] }
        }
        const css = getComputedStyle(el)
        if (show < 0.3 || css.visibility === 'hidden') continue
        let boxes
        if (node.nodeType === 3) {
          const g = document.createRange()
          g.selectNodeContents(node)
          pen.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
          const m = pen.measureText(node.textContent.trim())
          const [up, down] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent]
          // 字的格子比墨水高，切掉多的
          boxes = [...g.getClientRects()].map((r) => { const k = r.height / (up + down); return [r.left, r.top + Math.max(0, up - m.actualBoundingBoxAscent) * k, r.right, r.bottom - Math.max(0, down - m.actualBoundingBoxDescent) * k] })
        } else { const r = node.getBoundingClientRect(); boxes = [[r.left, r.top, r.right, r.bottom]] }
        for (const b0 of boxes) {
          const b = [Math.max(b0[0], clip[0]), Math.max(b0[1], clip[1]), Math.min(b0[2], clip[2]), Math.min(b0[3], clip[3])]
          if (b[2] - b[0] < 3 || b[3] - b[1] < 3 || b[2] < 0 || b[0] > W || b[3] < 0 || b[1] > H) continue
          Z.forEach(([, x0, y0, x1, y1], z) => {
            if (!(b[0] < x1 && b[2] > x0 && b[1] < y1 && b[3] > y0)) return
            // 出了多少：要往里面挪几个像素才干净
            const out = z === 0 ? y1 - b[1] : z === 1 ? b[3] - y0 : z === 2 ? x1 - b[0] : z === 3 ? b[2] - x0 : Math.min(b[2] - x0, b[3] - y0)
            if (out < 3) return
            const group = node.nodeType === 3 ? el.closest('[data-row],.hand,div,p,small,b,li,em') ?? el : node
            if (!seen.has(group)) seen.set(group, new Map())
            const g = seen.get(group)
            const k = g.get(z) ?? { times: new Set(), out: 0 }
            k.times.add(t); k.out = Math.max(k.out, out); g.set(z, k)
          })
        }
      }
    }
    // 只碰到一下的是进场、出场的动作，不算
    for (const [g, by] of seen) { const hit = [...by].filter(([, k]) => k.times.size * step > 0.39); if (hit.length) found.push([n, (g.dataset?.read ?? read.filter((x) => x.nodeType === 3 && g.contains(x)).map((x) => x.textContent).join('')).replace(/\s+/g, '').slice(0, 12), ...hit.map(([z, k]) => [z, Math.ceil(k.out)])]) }
    d.style.display = 'none'
  })
  hold.remove()
  size.remove()
  return found
}

const CELL = 12
/** 量的那一页。结果画成黑白格子，录进影片里再读回来（卡片的页面不能存档） */
export function page(cards, W, H, css) {
  const data = JSON.stringify({ W, H, Z: zones(W, H), cards: cards.map((c) => ({ dur: c.dur, html: c.html.replace(/<link[^>]*>/g, '').replace(/@@PERSON/g, '').replace(/(<img[^>]*?) src="[^"]*"/g, '$1 src="data:image/gif;base64,R0lGODlhAQABAAAAACw="') })) }).replace(/</g, '\\u003c')
  return `<link rel="stylesheet" href="${css}"><script>window.szDone=(async()=>{const data=${data};const found=await(${look})(data);window.szFound=found;
const all=new TextEncoder().encode(JSON.stringify(found));let raw=all;for(let n=found.length;raw.length>1500;)raw=new TextEncoder().encode(JSON.stringify(found.slice(0,--n)));
const sum=raw.reduce((a,b)=>(a*31+b)%65521,7);const bytes=[83,90,raw.length>>8,raw.length&255,sum>>8,sum&255,...raw];
const c=document.createElement('canvas');c.width=1080;c.height=1920;c.style.cssText='position:absolute;left:0;top:0;z-index:9999';const g=c.getContext('2d');g.fillStyle='#000';g.fillRect(0,0,1080,1920);g.fillStyle='#fff';
bytes.forEach((b,i)=>{for(let k=0;k<8;k++)if(b&(128>>k)){const n=i*8+k;g.fillRect((n%90)*${CELL},Math.floor(n/90)*${CELL},${CELL},${CELL})}});document.body.append(c)})();
{const im=new Image();im.style.display='none';im.decode=()=>window.szDone;document.body.append(im)}</script>`
}
/** 从录好的影片读回来 */
function read(file) {
  const px = ffmpeg(['-sseof', '-0.1', '-i', file, '-vf', `crop=1080:1920,scale=90:160:flags=area,format=gray`, '-frames:v', 1, '-f', 'rawvideo', '-'])
  const byte = (i) => { let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | (px[i * 8 + k] > 127 ? 1 : 0); return v }
  if (byte(0) !== 83 || byte(1) !== 90) return null
  const n = (byte(2) << 8) | byte(3)
  const raw = Uint8Array.from({ length: n }, (_, i) => byte(6 + i))
  return raw.reduce((a, b) => (a * 31 + b) % 65521, 7) === ((byte(4) << 8) | byte(5)) ? JSON.parse(new TextDecoder().decode(raw)) : null
}
/** 讲成人看得懂的话 */
export function say(cards, found, W, H) {
  const Z = zones(W, H)
  // 只碰到右下的按钮不算出框：字要居中，太长才写短，不要往左移（超过 x 970 会算在「右边」）
  found = found.map(([n, text, ...hit]) => [n, text, ...hit.filter(([z]) => Z[z][0] !== '右下的按钮')]).filter((f) => f.length > 2)
  return found.map(([n, text, ...hit]) => `「${cards[n].name}」的字「${text}」出框了：${hit.map(([z, px]) => `${Z[z][0]}多了 ${px} 像素`).join('，')}`)
}

const ID = 'zz-safe'
/** 要量的那一张，跟其他卡片一起交给 MY CUT 做。放在片尾后面，量完就拿走 */
export const probe = (cards, { W, H, css, at }) => ({ id: ID, type: 'html', at: Math.ceil(at) + 5, dur: 0.4, bg: true, focus: false, html: page(cards, W, H, css) })
/** 读结果，把那一张拿走。量不到就回 null，不影响片 */
export function result(dir) {
  const d = path.join(dir, 'cards')
  const mine = existsSync(d) ? readdirSync(d).filter((f) => f.startsWith(`${ID}_`) && f.endsWith('.mp4')) : []
  let found = null
  try { if (mine.length) found = read(path.join(d, mine.at(-1))) } catch { /* 量不到就算了 */ }
  // 横片的卡片另外放在一条时间线，那里也拿掉
  const lines = mycut(['tl', dir]).split(/\r?\n/).map((l) => l.split('  ')[0]).filter((x) => /^\d+$/.test(x))
  for (const tl of lines.length > 1 ? lines : [undefined]) job(dir, 'strip', { ids: [`card-${ID}`] }, tl)
  if (existsSync(d)) for (const f of readdirSync(d)) if (f.startsWith(ID)) rmSync(path.join(d, f), { force: true })
  return found
}
