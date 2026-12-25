// 蓝色格纹：把计划档变成卡片。node make.mjs 我的片/plan.json
import { run, at, esc, fit, wide } from './kit.mjs'

const typed = (text, t, cps = 26) => [...String(text ?? '')].map((c, i) => `<u style="${at(t + i / cps)}">${esc(c)}</u>`).join('')
/** Anton 很窄，中文和它混在一起要分开算 */
const tall = (s) => [...s].reduce((n, c) => n + (/[⺀-￯]/.test(c) ? 1 : /[ilI.,'1! ]/.test(c) ? 0.26 : /[MW%@]/.test(c) ? 0.62 : 0.49), 0)
const fitTall = (s, want, room) => Math.round(Math.min(want, room / Math.max(0.4, tall(s))))
const tex = '<svg class="e-tex"><filter id="t"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="3" seed="3"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#t)"/></svg>'
const grid = (ys = [610, 1190], xs = [110, 970]) => ys.map((y) => `<i class="e-h" style="top:${y}px"></i>`).join('') + xs.map((x) => `<i class="e-v" style="left:${x}px"></i>`).join('') + ys.flatMap((y) => xs.map((x) => `<i class="e-dot" style="left:${x}px;top:${y}px"></i>`)).join('')
const page = (c, body, lines) => `<div class="e e-${c.ground ?? 'cream'}">${tex}${lines ?? grid()}${body}</div>`
const files = (c) => (c.images ?? (c.image ? [c.image] : [])).map((v) => (typeof v === 'string' ? { file: v } : v))
/** 直片 y 880 以下，右边是手机的按钮：靠左的字最宽到 860 */
const LOW = 740
/** 中间那句斜体：短的一行放完，长的自己换行 */
const quote = (c, want) => c.size ?? (wide(c.text) > 20 ? 72 : wide(c.text) <= 9 ? Math.min(want, Math.floor(620 / wide(c.text))) : Math.min(want, 80))
/** 上面的小字和大字。big 可以是一行，或 [一行, 一行] */
function head(c, y, want, room = 856, two = 0.5) {
  const rows = [c.big ?? []].flat().map((r, i) => (typeof r === 'string' ? { text: r, at: (c.big_at ?? 0.3) + i * 0.3 } : r))
  let s = c.label ? `<div class="e-label" style="top:${y}px;font-size:${Math.round(Math.min(44, 820 / (wide(c.label) * 1.13)))}px">${typed(c.label, c.label_at ?? 0)}</div>` : ''
  let top = y + (c.label ? 54 : 0)
  for (const r of rows) { const big = (rows.length > 1 ? want * two : want) * (/[⺀-￯]/.test(r.text) ? 0.84 : 1); let f = fitTall(r.text, big, room); if (top + f * 1.1 > 880) f = fitTall(r.text, f, LOW); s += `<div class="e-big ${r.hot ? 'e-hot' : ''}" style="top:${top}px;font-size:${f}px;${at(r.at ?? 0.3)}">${esc(r.text)}</div>`; top += Math.round(f * 1.14) }
  return s
}
function card(c) {
  if (c.video) return '<div class="e-card" style="height:484px"></div>'
  const all = files(c)
  if (!all.length) return ''
  const pic = (p, cls = '') => `<img class="${cls}" style="animation-duration:${c.dur}s;object-position:${esc(p.pos ?? c.pos ?? '50% 50%')}" src="${esc(p.file)}">`
  if (c.effect === 'slices') { const n = 6; const w = 860 / n; return `<div class="e-card">${Array.from({ length: n }, (_, i) => `<div class="e-slice" style="left:${(i * w).toFixed(1)}px;width:${(w + 1).toFixed(1)}px"><div style="left:${(-i * w).toFixed(1)}px;--s:${[40, -60, 30, -36, 64, -44][i]}px;animation-delay:${(-i * 0.13).toFixed(2)}s">${pic(all[0])}</div></div>`).join('')}</div>` }
  if (c.effect === 'halftone') return `<div class="e-card e-half">${pic(all[0], 'e-move')}</div>${c.ground === 'black' ? '' : '<i class="e-ink"></i>'}`
  if (c.effect === 'duo') return `<div class="e-card e-duo">${pic(all[0], 'e-move')}</div>`
  // 几张图：自己写 at，或平均换
  return `<div class="e-card">${all.map((p, i) => `<div class="${i ? 'e-swap' : ''}" style="position:absolute;inset:0;${at(p.at ?? (i * c.dur) / all.length)}">${pic(p, 'e-move')}</div>`).join('')}</div>`
}
const note = (c, y = 1212) => (c.note ? `<div class="e-note" style="top:${y}px;font-size:${Math.round(Math.min(38, LOW / (wide(c.note) * 1.11)))}px">${typed(c.note, c.note_at ?? 0.5)}</div>` : '')
const dice = (seed) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646 }

run({
  // 最常用：小字 + 大字 + 一张图。ground: cream / blue / black；effect: slices / halftone / duo
  page: { full: true, make: (c) => { const pic = files(c).length || c.video; return page(c, head(c, pic ? 300 : 480, c.size ?? (pic ? 226 : 340), 856, pic ? 0.5 : 0.7) + card(c) + note(c), pic ? grid() : grid([460, 1110])) } },
  // 满版照片 + 一句斜体
  photo: { full: true, need: ['image', 'text'], min: 0.8, make: (c) => `<div class="e e-black"><div class="e-full"><img class="e-move" style="animation-duration:${c.dur}s;object-position:${esc(c.pos ?? '50% 50%')}" src="${esc(c.image)}"></div><div class="e-shade"></div><div class="e-quote" style="top:${c.top ?? 940}px;font-size:${quote(c, 92)}px">${typed(c.text, c.text_at ?? 0.1, 14)}</div>${c.neg === false ? '' : '<i class="e-neg"></i>'}</div>` },
  // 巨大的数字，前后夹着图
  giant: { full: true, need: ['text'], min: 0.8, make: (c) => { const f = fitTall(c.text, 530, 840); const y = 872 - Math.round(f * 1.03); return page({ ground: 'black', ...c }, `${c.label ? `<div class="e-label" style="top:300px;font-size:${Math.round(Math.min(44, 820 / (wide(c.label) * 1.13)))}px">${typed(c.label, 0)}</div>` : ''}<div class="e-giant fade" style="top:${y}px;font-size:${f}px;${at(c.text_at ?? 0.1)}">${esc(c.text)}</div>${files(c).length ? `<div class="e-card e-duo" style="left:270px;width:540px;top:430px;height:700px;${at(0.05)}"><img class="e-move" style="animation-duration:${c.dur}s" src="${esc(files(c)[0].file)}"></div><div class="e-giant ${tall(c.text) < 1.2 ? '' : 'o'} fade" style="top:${y}px;font-size:${f}px;${at(c.text_at ?? 0.1)}">${esc(c.text)}</div>` : ''}${note(c, 1165)}`, grid([420, 1150], [110, 970])) } },
  // 两到四个数字比长短。value 只能写他讲过的数字
  compare: {
    full: true, need: ['rows'], min: 1,
    make: (c) => { const rows = c.rows.slice(0, 4); const max = Math.max(...rows.map((r) => +r.value || 0)); if (!(max > 0)) throw new Error('compare 每一行都要有 value（数字）'); const h = rows.length > 3 ? 160 : 210; return page(c, head(c, 300, 200) + rows.map((r, i) => { const t = r.at ?? 0.3 + i * 0.45; const y = 600 + i * h; return `<div class="e-note" style="top:${y}px;font-size:40px">${typed(r.name, t)}</div><div class="e-bar ${r.hot ? 'e-hot' : ''}" style="top:${y + 58}px;height:${h - 110}px;width:${Math.max(12, Math.round((540 * r.value) / max))}px;${at(t)}"></div><div class="e-big ${r.hot ? 'e-hot' : ''}" style="left:${134 + Math.max(12, Math.round((540 * r.value) / max))}px;top:${y + 48}px;font-size:${fitTall(r.show ?? String(r.value), h - 118, 165)}px;${at(t + 0.35)}">${esc(r.show ?? r.value)}</div>` }).join('') + note(c, 1235), grid([580, 1220])) },
  },
  list: { full: true, need: ['rows'], min: 1, make: (c) => page(c, head(c, 300, 200) + c.rows.map((r) => (typeof r === 'string' ? { text: r } : r)).slice(0, 5).map((r, i) => `<div class="e-row" style="top:${610 + i * 116}px;font-size:${fit(r.text, 54, 660)}px;${at(r.at ?? 0.3 + i * 0.35)}"><b>${i + 1}</b>${esc(r.text)}</div>`).join(''), grid([], [110, 970])) },
  // 结尾：橙色，最后被方块吃掉
  end: {
    full: true, need: ['text'], min: 1.4,
    make: (c) => { const r = dice(11); const cells = []; for (let y = 0; y < 16; y++) for (let x = 0; x < 9; x++) cells.push([x, y, c.dur - 0.6 + r() * 0.5]); return `<div class="e e-black">${c.image ? `<div class="e-full e-orange"><img class="e-move" style="animation-duration:${c.dur}s" src="${esc(c.image)}"></div><i class="e-tone"></i><i class="e-tone2"></i>` : '<div class="e-full" style="background:var(--hot)"></div>'}<div style="color:#fff">${head(c, 300, 260)}</div><div class="e-quote" style="top:${c.top ?? 1000}px;font-size:${quote(c, 88)}px">${typed(c.text, c.text_at ?? 0.1, 14)}</div>${c.pixels === false || c.dur < (c.text_at ?? 0.1) + [...c.text].length / 14 + 1.2 ? '' : `<div class="e-px">${cells.map(([x, y, t]) => `<i style="left:${x * 120}px;top:${y * 120}px;${at(t)}"></i>`).join('')}</div>`}<i class="e-neg"></i></div>` },
  },
  cta: { full: true, need: ['keyword'], min: 2, make: (c) => page({ ground: 'blue', ...c }, head({ label: c.lead ?? '留言', big: c.keyword }, 540, 420) + note({ note: c.sub, note_at: c.sub_at ?? 0.9 }, 1100), grid([520, 1080])) },
  html: { need: ['html'], full: true, make: (c) => `<div class="e e-${c.ground ?? 'cream'}">${c.html}</div>` },
})
