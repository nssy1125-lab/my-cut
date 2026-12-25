// 风格 3 红底玻璃：把计划档变成画面。node make.mjs 我的片/plan.json
import path from 'node:path'
import { run, at, esc, fit, img, chest, place, room, PERSON } from './kit.mjs'
import { HERE } from './tools.mjs'

const ARROW = '<svg viewBox="-60 -60 120 120"><path fill="none" stroke="#fff" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round" d="M-44 0H44M6-42L44 0L6 42"/></svg>'
const GO = '<svg viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8" fill="none" stroke="#ffe0e8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const SEAL = `<svg viewBox="0 0 24 24"><g fill="#fff"><circle cx="12" cy="12" r="8.6"/>${Array.from({ length: 12 }, (_, k) => `<circle cx="${(12 + 8.3 * Math.cos(k * 0.5236)).toFixed(2)}" cy="${(12 + 8.3 * Math.sin(k * 0.5236)).toFixed(2)}" r="2.5"/>`).join('')}</g><path d="M8 12.4l2.7 2.6L16 9.6" fill="none" stroke="#3a0612" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const TICK = '<svg viewBox="0 0 24 24"><path d="M6 12.6l4 3.8L18 8.4" fill="none" stroke="#03211f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** 进来、慢慢推近、加速离开。out: false 就不冲出去（后面直接接人的时候） */
const move = (c, body) => `<div class="r-out" style="${c.out === false ? 'animation:none' : `animation-delay:${Math.max(0.3, c.dur - 0.2).toFixed(3)}s`}"><div class="r-in"><div class="r-cam">${body}</div></div></div>`
/** 几个字一组一组出来：在 lead、big 里用 | 分开 */
const words = (s, t, step = 0.14) => String(s).split('|').map((w, i) => `<span class="r-w" style="${at(t + i * step)}">${esc(w).replace(/ /g, '&nbsp;')}</span>`).join('')
const bare = (s) => String(s ?? '').replace(/\|/g, '')
/** 全屏的画面会慢慢推近，字先留一点边，推到最后也不出框 */
const WIDE = 800
function type(c, y, room = WIDE, size = 210, lead = 74) {
  const t = c.lead_at ?? 0.08
  const b = c.big_at ?? (c.lead ? t + 0.25 : 0.1)
  return `<div class="r-type up" style="top:${Math.round(y)}px">${c.lead ? `<div class="r-lead" style="font-size:${fit(bare(c.lead), lead, room * 0.95)}px">${words(c.lead, t)}</div>` : ''}${c.big ? `<div class="r-big ${c.hot ? 'hot' : ''}" style="font-size:${fit(bare(c.big), c.size ?? size, room)}px">${words(c.big, b)}</div>` : ''}</div>`
}
const tall = (c, room = WIDE, size = 210, lead = 74) => (c.lead ? fit(bare(c.lead), lead, room * 0.95) * 1.12 : 0) + (c.big ? fit(bare(c.big), c.size ?? size, room) * 1.06 : 0)
const glass = (x, y, w, h, r, inside = '') => `<div class="r-edge" style="left:${x - 16}px;top:${y - 16}px;width:${w + 32}px;height:${h + 32}px;border-radius:${r + 15}px"></div><div class="r-glass" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;border-radius:${r}px">${inside}</div>`
const DOWN = 'M-120 260C80 420 300 640 520 900C330 1060 130 1260 -120 1560'
const UP = 'M-140 1640C160 1480 380 1220 560 960C760 690 960 500 1220 360'
const band = (d) => `<svg class="r-band" viewBox="0 0 1080 1920"><path pathLength="1" d="${d}" stroke-width="150" opacity=".5"/><path pathLength="1" d="${d}" stroke-width="74" opacity=".92"/></svg>`
const black = (c, d, body, cls = '') => `<div class="r ${cls}"><div class="r-black"></div>${move(c, band(d) + body)}</div>`
const list = (x) => (x ?? []).map((v) => (typeof v === 'string' ? { text: v } : v))
const typing = (s, t, y, size = 54, w = 880) => `<div class="r-glass r-bar" style="left:${540 - w / 2}px;width:${w}px;top:${y}px;font-size:${size}px">${[...s].map((x, i) => `<u style="${at(t.at + i / t.cps)}">${esc(x)}</u>`).join('')}<span class="r-send" style="${at(t.sent)}">↑</span></div>`

const KINDS = {
  // 人站在酒红摄影棚里，玻璃卡和大字在他后面（要抠得到人；抠不到就自动变成 say）
  studio: {
    studio: true, behind: () => true, min: 1,
    make: (c, env) => {
      if (!env.cut) return KINDS.say.make(c, env)
      // 头太靠近上面，就把人往下移一点，大字才有位置
      const h = tall(c, WIDE, 200)
      const down = Math.max(c.y ?? 0, Math.round(300 + h - 30 - env.head * 1920))
      const head = env.head * 1920 + down
      const y = Math.min(c.top ?? 9999, Math.max(296, head + 30 - h)) // top 只能更高，不能压到头后面
      const back = c.halo ? `<div class="r-halo" style="top:${y - 110}px"></div>` : `<div class="r-card" style="top:${y - 92}px"><i></i></div><div class="r-notch" style="top:${y - 66}px"></div>`
      const w = fit(bare(c.big), c.size ?? 200, WIDE)
      const toys = c.toys === false ? '' : `<div class="r-pill" style="left:104px;top:${y + h + 60}px">${GO}</div><div class="r-badge" style="left:808px;top:${y - 130}px">${SEAL}</div>`
      const streak = c.streak === undefined || c.streak === false ? '' : `<svg class="r-streak" style="${at(c.streak === true ? Math.max(0.4, c.dur - 0.95) : c.streak)}" viewBox="0 0 1080 1920"><path d="M1100 420C900 300 560 250 300 330C90 400 10 600 20 820C30 1010 130 1150 330 1200C560 1250 860 1180 1160 1040"/></svg>`
      return `<div class="r">${move(c, `<div class="r-room"></div>${back}${toys}${w ? type(c, y, WIDE, 200) : ''}${PERSON(down ? `transform:translateY(${down}px)` : '', 'r-him')}<div class="r-floor"></div>${streak}`)}</div>`
    },
  },
  // 透明，叠在原本的画面上：上面压一层酒红，字放在头顶；behind: true 就在人后面
  say: {
    make: (c, env) => {
      const h = tall(c, 860, 190)
      if (!env.cut && (c.behind || c.type === 'studio')) env.low = 'flat' // 抠不到人：字放胸口，不压脸
      // 放在人后面的时候，top 只能更高：再低，字就躲到头后面，读不到
      const over = env.cut ? place(env, h, 26) : 296 // 头顶放不下，env.cut 会变成 false，env.low 变成 true
      const y = env.cut ? Math.min(c.top ?? 9999, over) : env.low ? chest(tall(c, 640, 190)) : c.top ?? 296
      const w = room(y + h)
      return `<div class="r">${c.shade === false ? '' : `<div class="${env.low ? 'r-low' : 'r-top'}"></div>`}${type(c, y, w, 190)}</div>`
    },
  },
  // 黑底，两层玻璃方块，一个箭头，一句短的
  tile: {
    full: true, need: ['text'],
    make: (c) => {
      const deg = { up: [-140, -45], right: [-60, 0], down: [-40, 45] }[c.arrow ?? 'down'] ?? [-40, 45]
      const up = c.arrow === 'up'
      return black(c, up ? UP : DOWN, glass(227, 640, 626, 626, 98, `${c.arrow === false ? '' : `<div class="r-arrow" style="top:96px;--from:${deg[0]}deg;--to:${deg[1]}deg">${ARROW}</div>`}<div class="r-type" style="top:${c.arrow === false ? 240 : 424}px"><div class="${c.arrow === false ? 'r-big' : 'r-lead'}" style="font-size:${fit(bare(c.text), c.arrow === false ? 150 : 70, 540)}px">${words(c.text, c.text_at ?? 0.2)}</div></div>`), up ? 'r-teal' : '')
    },
    sound: (c) => [{ k: 'pop', t: c.text_at ?? 0.2 }],
  },
  // 黑底玻璃面板，一项一项打勾；做完可以变模糊，前面出结论
  list: {
    full: true, need: ['rows'], min: 1.2,
    make: (c) => {
      const rows = list(c.rows).slice(0, 5)
      const h = 150 + rows.length * 130 + 24
      const y = c.big ? 610 : Math.round(900 - h / 2)
      const top = c.big ? type(c, 610 - 60 - tall(c, WIDE, 150, 64), WIDE, 150, 64) : ''
      const body = `<div class="r-head"><span>${esc(c.title ?? '')}</span>${c.status ? `<em>${esc(c.status)}</em>` : ''}</div>${rows.map((r, i) => { const t = r.at ?? 0.2 + i * 0.25; return `<div class="r-row" style="top:${126 + i * 130}px;${at(Math.min(t, 0.15 + i * 0.07))};font-size:${fit(r.text, 44, 500)}px"><span>${esc(r.text)}</span><b class="r-tick"><i style="--done:${t.toFixed(3)}">${TICK}</i></b></div>` }).join('')}`
      return black(c, UP, top + glass(190, y, 700, h, 72, body), c.red ? 'r-red' : 'r-teal')
    },
  },
  // 金色暖场：毛球、玻璃盘、几张小卡。讲结果、讲感受
  gold: {
    full: true, min: 1,
    make: (c) => {
      const cards = list(c.cards).slice(0, 5)
      const spots = [[212, 850], [868, 920], [226, 1120], [850, 1180], [480, 1340]]
      const y = c.top ?? 310
      if (cards.length === 1) spots[0] = [540, 1340]
      return `<div class="r"><div class="r-gold"></div>${move(c, `<div class="r-dish" style="top:${c.ball_y ?? 760}px"><i></i><i></i><i></i>${img(path.join(HERE, 'ball.png').split(path.sep).join('/'))}</div>${type(c, y, WIDE, 200)}${cards.map((k, i) => { const w = Math.max(230, Math.min(330, 90 + [...k.text].length * 50)); return `<div class="r-chip" style="left:${Math.max(130, Math.min(845 - w, spots[i][0] - w / 2))}px;top:${spots[i][1] - 75}px;width:${w}px;font-size:${fit(k.text, 48, w - 44)}px;${at(k.at ?? 0.35 + i * 0.12)}">${esc(k.text)}</div>` }).join('')}`)}<div class="r-milk"></div></div>`
    },
  },
  // 你的截图、照片放在玻璃框里
  glass: {
    full: true, need: ['image'], min: 1,
    make: (c) => {
      const w = c.tall ? 520 : 860
      const h = c.tall ? 740 : 560
      const x = (1080 - w) / 2
      const y = c.big || c.lead ? 650 : 900 - h / 2 - 60
      return `<div class="r">${move(c, `<div class="r-room"></div>${c.big || c.lead ? type(c, 650 - 70 - tall(c, WIDE, 150, 64), WIDE, 150, 64) : ''}${glass(x, y, w, h, 56, `<div class="r-pic" style="inset:16px;border-radius:42px">${img(c.image, '', c.pos ? `object-position:${c.pos}` : '')}</div>`)}`)}</div>`
    },
  },
  // 玻璃输入框，一个字一个字打出来
  type: {
    full: true, need: ['text'], min: 1.2,
    make: (c) => {
      const t = c.type_at ?? 0.4
      const n = [...c.text].length
      const cps = Math.max(12, n / Math.max(0.4, c.dur - t - 0.9))
      return `<div class="r">${move(c, `<div class="r-room"></div>${type(c, 640 - 70 - tall(c, WIDE, 140, 64), WIDE, 140, 64)}${typing(c.text, { at: t, cps, sent: t + n / cps + 0.12 }, 640)}`)}</div>`
    },
  },
  // 结尾关键字
  cta: {
    full: true, need: ['keyword'], min: 2,
    make: (c) => {
      const t = c.type_at ?? 0.6
      const sent = t + [...c.keyword].length / 9 + 0.2
      const k = { ...c, lead: c.lead ?? '留言', big: c.keyword, out: false }
      return `<div class="r">${move(k, `<div class="r-room"></div><div class="r-halo" style="top:330px"></div>${type(k, 420, WIDE, 250, 84)}${typing(c.keyword, { at: t, cps: 9, sent }, 420 + tall(k, WIDE, 250, 84) + 70, fit(c.keyword, 60, 400), 620)}${c.sub ? `<div class="r-type" style="top:${420 + tall(k, WIDE, 250, 84) + 260}px"><div class="r-lead" style="font-size:${fit(c.sub, 58, 600)}px">${words(c.sub, c.sub_at ?? sent + 0.3)}</div></div>` : ''}`)}</div>`
    },
  },
  flash: { cover: true, make: () => '<div class="r-flash"></div>' },
  html: { need: ['html'], make: (c) => (c.full ? `<div class="r"><div class="r-room"></div>${c.html}</div>` : `<div class="r">${c.html}</div>`) },
}
for (const k of Object.values(KINDS)) { const make = k.make; k.make = (c, env) => make(c, env) + (c.flash ? '<div class="r-flash"></div>' : '') }
run(KINDS)
