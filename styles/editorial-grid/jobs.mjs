// 改时间轴的几个动作。由 make.mjs、sound.mjs 叫 mycut run 来跑，不用自己跑。
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { captions } from './safe.mjs'

const J = JSON.parse(readFileSync(process.env.STYLE_JOB, 'utf8'))
const end = (c) => c.start + c.dur
const row = (p, id) => p.tracks.find((t) => t.id === id)?.clips ?? []
const drop = (p, f) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => !f(c)) })) })
/** 没有人用的、我们自己做的素材拿掉 */
function tidy(p) {
  const used = new Set(p.tracks.flatMap((t) => t.clips.map((c) => c.asset)))
  return { ...p, assets: Object.fromEntries(Object.entries(p.assets).filter(([id, a]) => used.has(id) || !/(^|[\\/])(cards|\.cut[\\/]style)[\\/]/.test(a.path ?? ''))) }
}
/** 找一条有空位的轨道，没有就加一条 */
function put(p, m, base, name, kind, clip, before) {
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}-${i}`
    let t = p.tracks.find((x) => x.id === id)
    if (!t) {
      t = { id, name: i === 1 ? name : `${name} ${i}`, kind, clips: [] }
      const at = before === undefined ? p.tracks.length : Math.max(0, p.tracks.findIndex(before))
      p = { ...p, tracks: p.tracks.toSpliced(at < 0 ? p.tracks.length : at, 0, t) }
    }
    if (t.clips.some((c) => c.start < end(clip) - 1e-4 && end(c) > clip.start + 1e-4)) continue
    return m.insert(p, id, clip)
  }
}

const DO = {
  /** 字的样子、调色、人的画面慢慢推近 */
  before(p, m) {
    const L = J.look
    p = { ...p, styles: { ...p.styles, ...(L.styles ?? {}) } }
    const main = p.tracks.find((t) => t.main)
    const film = (c) => m.isMedia(c) && p.assets[c.asset]?.kind === 'video'
    if (L.color) for (const c of main.clips) if (film(c) && !c.color) p = m.patchClip(p, [c.id], (x) => ({ ...x, color: L.color }))
    if (L.push) {
      // 每 3 秒左右换一次远近，只在原本就有剪接的地方换，不会在一句话中间跳
      const steps = [[1, 1.06], [1.08, 1.13], [1, 1.05], [1.1, 1.14]]
      let n = -1
      let from = -99
      const groups = []
      for (const c of [...main.clips].sort((a, b) => a.start - b.start)) {
        if (c.start - from > 3) { n++; from = c.start; groups.push([]) }
        groups.at(-1).push(c)
      }
      groups.forEach((g, i) => {
        const [a, b] = steps[i % steps.length]
        const t0 = g[0].start
        const len = Math.max(0.1, end(g.at(-1)) - t0)
        const size = (t) => a + ((b - a) * (t - t0)) / len
        for (const c of g) {
          // 已经在推近的不碰，所以可以重复跑。原本放大过、移过的，在原本的样子上面再推
          if (!film(c) || c.rot || c.zoomTo) continue
          const s = size(c.start)
          const k = (v) => +(v * s).toFixed(2)
          p = m.patchClip(p, [c.id], (x) => ({ ...x, scale: +((x.scale ?? 1) * s).toFixed(4), ...(x.x ? { x: k(x.x) } : {}), ...(x.y ? { y: k(x.y) } : {}), zoomTo: +(size(end(c)) / s).toFixed(4) }))
        }
      })
    }
    return p
  },

  /** 字幕一行最多 8 个字，太长的断成两张；大字和全屏卡片下面的字幕拿掉。原本的字幕存着，卡片搬走之后再跑一次就会回来 */
  after(p, m, ctx) {
    const L = J.look
    const caps = row(p, 'captions')
    const keep = path.join(ctx.dir, '.cut', 'style', 'captions.json')
    let all = caps
    if (existsSync(keep)) { const k = JSON.parse(readFileSync(keep, 'utf8')); if (JSON.stringify(k.after) === JSON.stringify(caps)) all = k.before }
    const big = [...row(p, 'cards'), ...row(p, 'cards-top')].filter((c) => (L.full && row(p, 'cards').includes(c)) || (L.clear ?? []).some((k) => c.id.startsWith(`card-${k}-`)))
    const one = 1 / p.fps
    let said = []
    try { said = ctx.spoken() } catch { /* 没有逐字稿就平均分 */ }
    const { clips: short, stay } = captions(all, said, { keep: J.hl, q: (t) => m.q(p, t) })
    let after = short.flatMap((c) => {
      let a = c.start
      let b = end(c)
      for (const x of big) {
        if (x.start <= a + one && end(x) >= b - one) return []
        if (x.start < b && end(x) > a) { if (x.start - a > b - end(x)) b = Math.min(b, x.start); else a = Math.max(a, end(x)) }
      }
      // 被卡片盖到只剩一下下的才拿掉；本来就讲得快的留着
      return b - a < Math.min(0.4, c.dur - one) ? [] : [{ ...c, start: m.q(p, a), dur: m.q(p, b - a) }]
    })
    // 要变色的词，和下面的英文小字
    if (J.hl?.length) after = after.map((c) => { const w = J.hl.filter((x) => c.text.includes(x)).sort((a, b) => b.length - a.length)[0]; return w ? { ...c, hl: w } : c })
    if (J.en?.length) after = after.map((c) => { const e = J.en.findLast((x) => x[0] <= c.start + 0.12); return e && e[1] ? { ...c, sub: e[1] } : c })
    // 白底的录屏上面，字幕换成深色的
    if (J.white?.length) {
      const on = (s, e) => J.white.some(([a, b]) => (s + e) / 2 >= a && (s + e) / 2 < b)
      const cuts = J.white.flat().filter((x) => on(x - one, x) !== on(x, x + one)) // 两张白卡接在一起的地方不用切
      after = after.flatMap((c) => {
        // 字幕跨过白卡的开头或结尾：差三格以内就对齐那一刀，差得多就在那里换颜色，不会有深色的字留在人身上
        let a = c.start, b = end(c)
        for (const x of cuts) { if (x > a && x - a <= 3.5 * one) a = x; if (x < b && b - x <= 3.5 * one) b = x }
        const at = [a, ...cuts.filter((x) => x > a + one / 2 && x < b - one / 2).sort((x, y) => x - y), b]
        return at.slice(1).map((e, i) => ({ ...c, ...(i ? { id: m.uid() } : {}), start: m.q(p, at[i]), dur: m.q(p, e - at[i]), style: on(at[i], e) ? 'caption-on-white' : c.style === 'caption-on-white' ? 'caption' : c.style })).filter((x) => x.dur > one / 2)
      })
    }
    p = { ...p, tracks: p.tracks.map((t) => (t.id === 'captions' ? { ...t, clips: after } : t)) }
    writeFileSync(keep, JSON.stringify({ before: all, after, stay }))
    return p
  },

  /** 计划里的影片（B-roll） */
  clips(p, m, ctx) {
    p = drop(p, (c) => c.id.startsWith('clip-'))
    if (!p.tracks.some((t) => t.id === 'broll')) p = { ...p, tracks: p.tracks.toSpliced(p.tracks.findIndex((t) => t.main) + 1, 0, { id: 'broll', name: 'B-roll', kind: 'video', clips: [] }) }
    for (const c of J.clips) {
      const a = Object.values(p.assets).find((x) => x.path && path.resolve(ctx.dir, x.path) === c.file)
      const wide = a.width / a.height > (p.width / p.height) * 1.25
      const from = c.in ?? 0
      p = m.insert(p, 'broll', { id: `clip-${c.id}`, type: 'media', asset: a.id, start: m.q(p, c.at), in: from, dur: m.q(p, Math.min(c.dur, a.kind === 'image' ? 99 : a.dur - from)), muted: true, scale: c.scale ?? 1, zoomTo: 1.05, ...(c.y ? { y: c.y } : {}), ...((c.fit ? c.fit === 'contain' : wide) ? { fit: 'contain', backdrop: 'blur', y: c.y ?? (p.height > p.width ? -200 : 0) } : { fit: 'cover' }) })
    }
    return p
  },

  /** 截底下的画面之前，先把上面的东西都藏起来；截完再还原 */
  hide(p) { return { ...p, tracks: p.tracks.map((t) => (t.kind === 'audio' || t.hidden || (J.keep ?? []).includes(t.id) || t.main ? t : { ...t, hidden: true, was: 1 })) } },
  show(p) { return { ...p, tracks: p.tracks.map(({ was, ...t }) => (was ? { ...t, hidden: false } : t)) } },
  size(p) { return { ...p, width: J.width, height: J.height } },
  /** 拿掉上一次做的（编号开头是这些的） */
  strip(p) { return tidy(drop(p, (c) => J.ids.some((x) => c.id.startsWith(x)))) },

  /** 音效、音乐、片尾 */
  sound(p, m) {
    p = drop(p, (c) => c.id.startsWith('snd-'))
    const id = (name) => Object.values(p.assets).find((a) => a.name === name || path.basename(a.path ?? '') === name)?.id
    const main = p.tracks.find((t) => t.main)
    let n = 0
    if (J.tail) p = m.insert(p, 'main', { id: 'snd-black', type: 'media', asset: id(J.tail.black), start: m.q(p, end(main.clips.at(-1))), in: 0, dur: m.q(p, J.tail.dur) })
    for (const s of J.sounds) {
      const a = p.assets[id(s.file)]
      if (!a) continue
      const start = m.q(p, s.start)
      const dur = m.q(p, Math.min(s.dur, a.dur - s.in - 0.02))
      if (dur < 2 / p.fps) continue
      const c = { id: `snd-${n++}`, type: 'media', asset: a.id, start, in: +s.in.toFixed(4), dur, gain: +s.gain.toFixed(1), ...(s.fadeIn ? { fadeIn: s.fadeIn } : {}), ...(s.fadeOut ? { fadeOut: s.fadeOut } : {}) }
      p = s.music ? m.insert(p, p.tracks.find((t) => t.music)?.id ?? 'music', c) : put(p, m, 'sfx', '音效', 'audio', c)
    }
    if (J.audio) p = { ...p, audio: { ...p.audio, ...J.audio } }
    return p
  },
  ...(J.what === 'custom' ? { custom: (await import(J.module)).default } : {}),
}
export default (p, m, ctx) => DO[J.what](p, m, ctx, J, { put, drop, tidy, end })
