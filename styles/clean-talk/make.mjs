// 风格 1 精简字幕：把计划档变成画面。node make.mjs 我的片/plan.json
import { run, at, esc, fit, img, pen, place, room } from './kit.mjs'

const list = (x) => (Array.isArray(x) ? x : [x]).filter(Boolean).map((v) => (typeof v === 'string' ? { file: v } : v))

const KINDS = {
  // 开头的主题，大字在人后面（抠不到人的电脑就放在头顶上面）
  title: {
    need: ['big'], behind: (c) => c.behind !== false,
    make: (c, env) => {
      let rows = String(c.big).split('\n')
      const sized = (w) => Math.min(...rows.map((r) => fit(r, c.size ?? 230, w)))
      let size = sized(860)
      // 头顶位子不够高，字先缩小；还是放不下才放胸口
      const free = (env.head * env.H + 10 - 290 - (c.lead ? 78 : 0)) / (rows.length * 1.04)
      if (env.cut && free < size && free > 125) size = Math.floor(free)
      const tall = (c.lead ? 78 : 0) + rows.length * size * 1.04
      // 最下面一行被头顶盖住一点点，看得出前后
      const over = env.cut ? place(env, tall, size * 0.1) : 290
      let y = env.cut ? Math.min(c.top ?? 9999, over) : env.low ? over : c.top ?? over // 放在人后面，top 只能更高
      size = Math.min(size, sized(room(y + tall))) // 放在胸口的时候，右边有按钮
      if (env.low) {
        // 放在脸和字幕中间：分两行或排成一行，看哪一种字比较大
        const fits = (r) => Math.floor(Math.min(size, ...r.map((s) => fit(s, 230, 640)), (258 - (c.lead ? 78 : 0)) / (r.length * 1.04)))
        const one = [rows.map((s) => s.trim()).join('\n').replace(/([!-~])\n(?=[!-~])/g, '$1 ').replace(/\n/g, '')]
        if (fits(one) >= fits(rows)) rows = one
        size = fits(rows)
        y = Math.round(1262 - (c.lead ? 78 : 0) - rows.length * size * 1.04)
      }
      return `<div class="c">${c.shade === false || env.low ? '' : '<div class="c-shade"></div>'}<div class="c-title" style="top:${y}px;font-size:${size}px;${at(c.big_at ?? -0.2)}">${c.lead ? `<small style="font-size:${fit(c.lead, 64, room(y + tall))}px">${esc(c.lead)}</small>` : ''}${rows.map((r) => `<b>${esc(r)}</b>`).join('')}</div></div>`
    },
  },
  // 全屏：横图放中间，后面垫模糊的同一张；几张就轮流换
  card: {
    full: true, need: ['images'],
    make: (c) => {
      const all = list(c.images)
      const h = c.h ?? 610
      return `<div class="c"><div class="c-black"></div>${all.map((p, i) => `<div class="c-one" style="${at(p.at ?? (i * c.dur) / all.length)}"><div class="c-back">${img(p.file)}</div><div class="c-pic" style="left:0;top:${(c.y ?? 760) - h / 2}px;width:1080px;height:${h}px;animation-duration:${c.dur}s">${img(p.file, '', p.pos ? `object-position:${p.pos}` : '')}</div></div>`).join('')}${c.tag ? `<div class="c-tag">${esc(c.tag)}</div>` : ''}</div>`
    },
    sound: (c) => list(c.images).slice(1).map((p, i) => ({ k: 'change', t: p.at ?? ((i + 1) * c.dur) / list(c.images).length })),
  },
  // 全屏：手机截图，慢慢往上滚，可以圈一个地方
  shot: {
    full: true, need: ['image'],
    make: (c, env) => {
      const r = c.ring // x、y、w、h 都是图的 0–1，y、h 用图的高
      const ring = r ? `<div class="c-ring" style="${at(r.at ?? 0.6)};left:${r.x * 100}%;top:${r.y * 100}%">${pen('M12 22C38 -8 92 -4 99 40C105 88 60 108 32 101C-6 92 -8 40 22 10C34 0 48 -5 62 -4', r.w * 1080, r.h * env.tall(c.image))}</div>` : ''
      return `<div class="c"><div class="c-shot ${c.white ? '' : 'd'}"><div style="--roll:${c.roll ?? 0};--grow:${c.roll ? 1 : 1.05};animation-duration:${c.dur}s;top:${c.top ?? 0}px">${img(c.image)}${ring}</div></div></div>`
    },
    sound: (c) => (c.ring ? [{ k: 'pop', t: c.ring.at ?? 0.6 }] : []),
  },
  // 透明：人旁边贴 1–3 张图
  pics: {
    need: ['images'],
    make: (c) => {
      const all = list(c.images).slice(0, 3)
      const w = c.w ?? [430, 380, 330][all.length - 1]
      const h = Math.round(w * (c.shape ?? 0.8))
      const spot = [[[325, 300, -4]], [[100, 310, -7], [585, 330, 6]], [[70, 320, -8], [375, 290, 3], [690, 330, 9]]][all.length - 1]
      return `<div class="c">${all.map((p, i) => `<div class="c-stick" style="left:${p.x ?? spot[i][0]}px;top:${p.y ?? spot[i][1]}px;width:${w}px;height:${h}px;--tilt:${spot[i][2]}deg;${at(p.at ?? 0.05 + i * 0.25)}">${img(p.file)}</div>`).join('')}</div>`
    },
  },
  // 结尾：小字一行，关键字一行，放在字幕的位置
  cta: {
    need: ['keyword'], min: 1.6,
    make: (c) => `<div class="c"><div class="c-cta" style="top:${c.top ?? 1130}px"><small style="font-size:${fit(c.lead ?? '留言', 60, 640)}px">${esc(c.lead ?? '留言')}</small><b style="font-size:${fit(c.keyword, 214, room(c.top ?? 1130))}px;${at(c.big_at ?? 0.25)}">${esc(c.keyword)}</b></div></div>`,
    sound: (c) => [{ k: 'pop', t: c.big_at ?? 0.25 }],
  },
  html: { need: ['html'], make: (c) => `<div class="c">${c.full ? '<div class="c-black"></div>' : ''}${c.html}</div>` },
}
run(KINDS)
