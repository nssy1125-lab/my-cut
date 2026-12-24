// Moving cards of a style: a short description in, an HTML page out. Everything
// that moves is a CSS animation, so a page can be shown at any exact moment.

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rename } from './os'
import { Refused } from './store'

export const STYLES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'styles')
const STYLE = path.join(STYLES, 'style-2')

export interface Card {
  id: string
  type: string
  /** where on the timeline, seconds */
  at: number
  dur: number
  /** the black set behind it */
  bg?: boolean
  [k: string]: unknown
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const at = (s: unknown) => `--at:${(+(s as number) || 0).toFixed(3)}`
/** how wide a text is, in letters as wide as a Chinese one */
const wide = (s: string) => [...s].reduce((n, c) => n + (/[⺀-￯]/.test(c) ? 1 : /[A-Z@%MW]/.test(c) ? 0.68 : /[ilI.,'1 ]/.test(c) ? 0.32 : 0.54), 0)
const fit = (text: string, want: number, room: number) => Math.round(Math.min(want, room / Math.max(0.5, wide(text))))
const typed = (text: string, from: number, cps = 13) => [...text].map((c, i) => `<span class="ch" style="${at(from + i / cps)}">${esc(c)}</span>`).join('')

type Make = (c: any, pic: (f: string) => string) => string
/** what each card draws, and whether it normally stands on the black set */
const CARDS: Record<string, { need: string[]; bg: boolean; make: Make }> = {
  black: { need: [], bg: true, make: () => '' },
  title: {
    need: ['lines'],
    bg: true,
    make: (c) => {
      const lines = c.lines as { text: string; size?: number; font?: string; color?: string; at?: number }[]
      return `<div class="words" style="top:${c.top ?? 370}px">${lines
        .map((l, i) => {
          const t = l.at ?? i * 0.18
          return `<div class="ln ${esc(l.font ?? 'serif')} ${esc(l.color ?? 'cream')}" style="font-size:${fit(l.text, l.size ?? 210, 850)}px">${[...l.text].map((x, k) => (x === ' ' ? '&nbsp;' : `<span class="lt" style="${at(t + k * 0.045)}">${esc(x)}</span>`)).join('')}</div>`
        })
        .join('')}</div>`
    },
  },
  step: {
    need: ['n', 'total', 'title'],
    bg: true,
    make: (c) => `<div class="frame rise"><i></i><i></i><i></i><i></i><div class="k">STEP ${String(c.n).padStart(2, '0')} / ${String(c.total).padStart(2, '0')}</div><div class="n rise" style="${at(0.05)};font-size:${fit(c.title, 150, 760)}px">${esc(c.title)}</div><div class="l"></div>${c.word ? `<div class="w rise" style="${at(0.22)};font-size:${fit(c.word, 140, 760)}px">${esc(c.word)}</div>` : ''}</div>`,
  },
  tracker: {
    need: ['steps', 'now'],
    bg: false,
    make: (c) => {
      const now = c.now as number[]
      return `<div class="tracker fade">${(c.steps as string[])
        .map((s, i) => {
          const body = `<small>${String(i + 1).padStart(2, '0')}</small>${esc(s)}`
          return `<div>${body}${now[i] === undefined ? '' : `<span class="on cut" style="${at(now[i])}">${body}</span>`}${now[i + 1] === undefined ? '' : `<span class="done cut" style="${at(now[i + 1])}">${body}</span>`}</div>`
        })
        .join('')}</div>`
    },
  },
  install: {
    need: ['apps'],
    bg: true,
    make: (c, pic) =>
      (c.apps as { name: string; by?: string; image?: string; at?: number; tag?: string }[])
        .map((a, i) => {
          const t = a.at ?? i * 0.5
          const swap = (x: string[], cls = ['', '', '']) => `<span class="swap">${x.map((s, k) => `<span class="${k ? 'cut' : ''}" style="${at(t + [0, 0.55, 1.25][k])}"><em class="${k < 2 ? 'out' : ''} ${cls[k]}" style="${at(t + [0.55, 1.25, 0][k])}">${s}</em></span>`).join('')}</span>`
          return `<div class="box app rise" style="top:${(c.top ?? 460) + i * 236}px;${at(t)}"><div class="h"><b>${esc(a.name)}</b><span class="pill">${esc(a.tag ?? 'APP')}</span><span class="s">${swap(['DOWNLOAD', 'INSTALLING', 'INSTALLED'], ['', '', 'lime'])}</span></div><div class="b">${a.image ? `<img src="${pic(a.image)}">` : `<span class="i">${esc([...a.name][0])}</span>`}<span>${esc(a.by ? `by ${a.by}` : '')}</span><span class="go">${swap(['Download', 'Downloading', 'Installed ✓'], ['', '', 'ok'])}</span></div></div>`
        })
        .join(''),
  },
  connect: {
    need: ['from', 'to'],
    bg: true,
    make: (c) => {
      const from = [c.from].flat() as (string | { text: string; at?: number })[]
      const line = from.map((x, i) => (typeof x === 'string' ? { text: x, at: 0.05 + i * 0.4 } : { text: x.text, at: x.at ?? 0.05 + i * 0.4 }))
      const t = c.to_at ?? Math.max(...line.map((x) => x.at)) + 0.5
      const y = c.top ?? 430
      const size = fit(line.map((x) => x.text).join('') + '中'.repeat(line.length - 1), 130, 720)
      return `<div class="box link rise" style="top:${y}px">${line.map((x, i) => `${i ? `<small class="fade" style="${at(x.at)}">${esc(c.or ?? '或者')}</small>` : ''}<span class="rise" style="font-size:${size}px;${at(x.at)}">${esc(x.text)}</span>`).join('')}</div>
<i class="wire" style="top:${y + 252}px;${at(t - 0.25)}"></i>${c.via ? `<div class="via"><b class="pop" style="top:${y + 306}px;${at(c.via_at ?? t + 0.3)}">${esc(c.via)}</b></div>` : ''}
<div class="box link rise" style="top:${y + 450}px;${at(t)}"><span class="lime" style="font-size:${fit(c.to, 150, 760)}px">${esc(c.to)}</span></div>`
    },
  },
  bar: {
    need: ['text'],
    bg: true,
    make: (c) => {
      const t = c.type_at ?? 0.35
      const cps = Math.max(13, [...c.text].length / Math.max(0.4, c.dur - t - 0.7))
      return `<div class="bar rise" style="top:${c.top ?? 480}px"><small>${esc(c.label ?? 'TO AI')}</small><p>${typed(c.text, t, cps)}</p><span class="send" style="${at(t + [...c.text].length / cps + 0.15)}">↑</span></div>`
    },
  },
  list: {
    need: ['rows'],
    bg: true,
    make: (c) => `<div class="box list rise" style="top:${c.top ?? 430}px"><div class="h"><span>${esc(c.title)}</span><span>${esc(c.note)}</span></div>${(c.rows as { text: string; note?: string; at?: number; tick?: boolean }[]).map((r, i) => `<div class="o" style="${at(r.at ?? 0.25 + i * 0.25)}"><div class="r slide" style="${at(r.at ?? 0.25 + i * 0.25)}"><span>${esc(r.text)}</span><em>${esc(r.note)}</em>${r.tick === false ? '' : `<i class="pop" style="${at((r.at ?? 0.25 + i * 0.25) + 0.25)}">✓</i>`}</div></div>`).join('')}</div>`,
  },
  number: {
    need: ['text'],
    bg: true,
    make: (c) => `<div class="box num rise" style="top:${c.top ?? 460}px"><small>${esc(c.label)}</small><div style="font-size:${fit(c.text, 270, 700)}px">${[...c.text].map((x, i) => `<span class="pop" style="display:inline-block;${at(0.15 + i * 0.1)}">${esc(x)}</span>`).join('')}</div>${c.note ? `<p class="fade" style="${at(0.5)}">${esc(c.note)}</p>` : ''}</div>`,
  },
  photos: {
    need: ['images'],
    bg: true,
    make: (c, pic) => {
      const list = (c.images as (string | { file: string; at?: number })[]).map((x) => (typeof x === 'string' ? { file: x, at: undefined } : x))
      const n = list.length
      const w = n === 1 ? 560 : n === 2 ? 400 : n === 3 ? 340 : 270
      const h = Math.round((w * 16) / 9)
      return list.map((x, i) => {
        const k = n === 1 ? 0 : i / (n - 1) - 0.5
        return `<div class="pic" style="left:${Math.round(540 + k * (800 - w) - w / 2)}px;top:${(c.top ?? 400) + Math.round(Math.abs(k) * 60)}px;width:${w}px;height:${h}px;--tilt:${(k * 16).toFixed(1)}deg;${at(x.at ?? i * 0.15)}"><img src="${pic(x.file)}"></div>`
      }).join('')
    },
  },
  sign: { need: ['text'], bg: false, make: (c) => `<div class="sign" style="top:${c.top ?? 1060}px"><div class="drop">${esc(c.text)}${c.strong ? `<b>${esc(c.strong)}</b>` : ''}</div></div>` },
  chat: {
    need: ['rows'],
    bg: true,
    make: (c) => `<div class="chat rise" style="top:${c.top ?? 440}px">${(c.rows as { name: string; text: string; at?: number; alt?: boolean }[]).map((r, i) => `<div class="r slide" style="${at(r.at ?? 0.1 + i * 0.7)}"><span class="av ${r.alt || i % 2 ? 'alt' : ''}">${esc([...r.name][0])}</span><div><b>${esc(r.name)}</b><em>now</em><p>${esc(r.text)}</p></div></div>`).join('')}</div>`,
  },
  cta: {
    need: ['keyword'],
    bg: false,
    make: (c) => {
      const t = c.type_at ?? 0.45
      const sent = t + [...c.keyword].length / 9 + 0.25
      const back = Math.max(c.reply_at ?? 0, sent + 0.9)
      const y = c.note_top ?? 1050
      return `<div class="key pop" style="top:${c.top ?? 300}px;font-size:${fit(c.keyword, c.size ?? 220, 820)}px">${esc(c.keyword)}</div>
<div class="out" style="${at(sent)}"><div class="note rise" style="left:110px;top:${y}px;width:770px;border-radius:60px;${at(0.1)}"><span class="av none"></span><span>${typed(c.keyword, t, 9)}</span><span class="up">↑</span></div></div>
<div class="note pop" style="left:110px;top:${y}px;width:770px;border-radius:26px;${at(sent)}"><span class="av none"></span><div><small>you · now</small><b>${esc(c.keyword)}</b></div><span class="heart pop" style="${at(sent + 0.5)}">♥</span></div>
${c.reply ? `<div class="note rise" style="left:170px;top:${y + 116}px;width:710px;border-radius:26px;${at(back)}"><span class="av">${esc([...(c.name ?? '我')][0])}</span><div><small>${esc(c.name ?? '我')} · now</small><span style="white-space:nowrap;font-size:${fit(c.reply, 38, 570)}px">${esc(c.reply)}</span></div></div>` : ''}`
    },
  },
}
export const CARD_TYPES = [...Object.keys(CARDS), 'html']

/** the page for one card */
export function cardPage(c: Card, from: string): { html: string; alpha: boolean } {
  const me = `卡片「${c.id ?? '（没有 id）'}」`
  if (!/^[\w-]{1,40}$/.test(c.id ?? '')) throw new Refused(`${me}：id 要用英文、数字或 -，每张不同`)
  if (!(c.at >= 0) || !(c.dur >= 0.3 && c.dur <= 120)) throw new Refused(`${me}：要有 at（第几秒出现）和 dur（多长，0.3 到 120 秒）`)
  const pic = (f: string) => {
    const full = path.resolve(from, f)
    if (!existsSync(full)) throw new Refused(`${me}：找不到 ${f}`)
    // a picture that was replaced makes a new card
    return `${pathToFileURL(full).href}?${Math.round(statSync(full).mtimeMs)}`
  }
  let body: string
  let bg = c.bg
  if (c.type === 'html') {
    if (typeof c.html !== 'string') throw new Refused(`${me}：type 是 html 时，要写 html`)
    body = c.html.replace(/(src|href)="(?!https?:|data:|file:)([^"]+)"/g, (_, k: string, f: string) => `${k}="${pic(f)}"`)
    bg ??= true
  } else {
    const kind = CARDS[c.type]
    if (!kind) throw new Refused(`${me}：没有「${c.type}」这种。有：${CARD_TYPES.join('、')}`)
    const lost = kind.need.filter((k) => c[k] === undefined)
    if (lost.length) throw new Refused(`${me}：${c.type} 还要写 ${lost.join('、')}`)
    body = kind.make(c, pic)
    bg ??= kind.bg
  }
  const base = pathToFileURL(STYLE + path.sep).href
  // cards on the black set come into focus and leave out of focus, like a lens
  const focus = bg && c.focus !== false ? `#world{animation:focusin .24s ease-out both,focusout .16s ${(c.dur - 0.16).toFixed(3)}s ease-in forwards}` : ''
  return {
    alpha: !bg,
    html: `<!doctype html><html lang="zh"><head><meta charset="utf-8"><link rel="stylesheet" href="${base}cards.css"><style>${focus}${typeof c.css === 'string' ? c.css : ''}</style></head><body><div id="stage"><div id="world">${bg ? '<div class="bg"><i class="grain"></i><i class="dust"></i><i class="edge"></i></div>' : ''}${body}</div></div></body></html>`,
  }
}

export interface CardJob {
  page: string
  out: string
  frames: number
  fps: number
  alpha: boolean
}

/** both ends on whole frames, so a card that starts where the last one stops really does */
export const cardFrames = (c: Card, fps: number) => Math.round((c.at + c.dur) * fps) - Math.round(c.at * fps)

/** the film file for a card; the same card is not made twice */
export async function cardJob(dir: string, c: Card, from: string, fps: number): Promise<CardJob> {
  const { html, alpha } = cardPage(c, from)
  const frames = cardFrames(c, fps)
  const key = createHash('sha1').update(`film2|${frames}|${fps}|${html}|${readFileSync(path.join(STYLE, 'cards.css'))}`).digest('hex').slice(0, 8)
  const folder = path.join(dir, 'cards')
  await mkdir(folder, { recursive: true })
  const page = path.join(folder, `${c.id}.html`)
  await writeFile(`${page}.tmp`, html)
  await rename(`${page}.tmp`, page)
  return { page, out: path.join(folder, `${c.id}_${key}.${alpha ? 'mov' : 'mp4'}`), frames, fps, alpha }
}
