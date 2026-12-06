// What is on the picture at one frame, as a list of layers.

import { beats, end, frame, isAdjust, isMedia, isText, styleOf, type Clip, type MediaClip, type Project, type TextClip } from '../shared/model'
import type { Face } from './face'
import type { Planes } from './frames'
import type { Layer } from './gl'
import { graded } from './grade'
import { drawText, type TextImage } from './text'

export interface Picture {
  src: TexImageSource | Planes
  key: string
  w: number
  h: number
  face?: Face | null
}

const texts = new Map<string, TextImage>()
export function textImage(p: Project, c: TextClip, t?: number): { img: TextImage; key: string } {
  const s = styleOf(p, c)
  let lit: number | undefined
  if (s.dim && t !== undefined) {
    const b = beats(c.text)
    // the last word is lit a little before the line goes away
    const n = 1 + Math.floor(((t - c.start) / (c.dur * 0.85)) * b.length)
    lit = b[Math.max(0, n)] // undefined = all of it
  }
  const key = JSON.stringify([c.text, c.hl, c.sub, s, lit])
  let img = texts.get(key)
  if (!img) {
    img = drawText(c.text || ' ', c.hl, c.sub, s, lit)
    if (texts.size > 400) texts.delete(texts.keys().next().value!)
    texts.set(key, img)
  }
  return { img, key }
}
/** after a font arrived, everything is drawn again */
let fontEpoch = 0
export function forgetTexts() {
  texts.clear()
  fontEpoch++
}

const ease = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3
const back = (x: number) => {
  x = Math.min(1, Math.max(0, x)) - 1
  return 1 + 2.4 * x * x * x + 1.4 * x * x
}

export function fade(c: Clip, t: number): number {
  let v = 1
  if (c.fadeIn) v = Math.min(v, (t - c.start) / c.fadeIn)
  if (c.fadeOut) v = Math.min(v, (end(c) - t) / c.fadeOut)
  return Math.min(1, Math.max(0, v))
}

/** where a film or image clip is drawn, before rotation */
export function placeMedia(p: Project, c: MediaClip, w: number, h: number, t: number) {
  const base = c.fit === 'contain' ? Math.min(p.width / w, p.height / h) : Math.max(p.width / w, p.height / h)
  const k = base * (c.scale ?? 1) * (1 + ((c.zoomTo ?? 1) - 1) * Math.min(1, Math.max(0, (t - c.start) / c.dur)))
  return { x: c.x ?? 0, y: c.y ?? 0, dw: w * k, dh: h * k }
}

export function placeText(p: Project, c: TextClip, t: number) {
  const { img, key } = textImage(p, c, t)
  const s = styleOf(p, c)
  const anim = c.anim ?? s.anim ?? 'none'
  const dt = t - c.start + 0.5 / p.fps
  let k = c.scale ?? 1
  let dy = 0
  let o = (c.opacity ?? 1) * fade(c, t + 0.5 / p.fps)
  if (anim === 'pop') {
    k *= 0.72 + 0.28 * back(dt / 0.3)
    o *= ease(dt / 0.12)
  } else if (anim === 'up') {
    dy = (1 - ease(dt / 0.4)) * 60
    o *= ease(dt / 0.25)
  } else if (anim === 'fade') o *= ease(dt / 0.3)
  const rot = c.rot ?? 0
  const r = (rot * Math.PI) / 180
  // the canvas is not centred on the text (shadow, small line): move its middle
  const ox = (img.canvas.width / 2 - img.ax) * k
  const oy = (img.canvas.height / 2 - img.ay) * k
  const x = c.x ?? 0
  const y = c.y ?? s.y ?? 0
  return { img, key, opacity: o, rot, k, x: x + ox * Math.cos(r) - oy * Math.sin(r), y: y + dy + ox * Math.sin(r) + oy * Math.cos(r), cx: x, cy: y + dy }
}

/** clips that show at frame k, bottom to top */
export function visible(p: Project, k: number): Clip[] {
  return p.tracks.filter((t) => t.kind !== 'audio' && !t.hidden).flatMap((t) => t.clips.filter((c) => !c.off && frame(p, c.start) <= k && k < frame(p, end(c))))
}

export function layers(p: Project, k: number, picture: (c: MediaClip) => Picture | null): { slot: string; layer: Layer }[] {
  const t = k / p.fps
  const out: { slot: string; layer: Layer }[] = []
  for (const c of visible(p, k)) {
    if (isAdjust(c)) {
      const o = (c.opacity ?? 1) * fade(c, t + 0.5 / p.fps)
      if (o > 0 && graded(c.color)) out.push({ slot: c.id, layer: { ...black(p), key: 'adjust', opacity: o, color: c.color, adjust: true } })
    } else if (isText(c)) {
      if (!c.text.trim() && !c.sub) continue
      const q = placeText(p, c, t)
      if (q.opacity <= 0) continue
      const { width: w, height: h } = q.img.canvas
      out.push({ slot: c.id, layer: { src: q.img.canvas, key: `${fontEpoch}${q.key}`, w, h, x: q.x, y: q.y, dw: w * q.k, dh: h * q.k, rot: q.rot, opacity: q.opacity } })
    } else if (isMedia(c)) {
      const pic = picture(c)
      if (!pic) continue
      const o = (c.opacity ?? 1) * fade(c, t + 0.5 / p.fps)
      const q = placeMedia(p, c, pic.w, pic.h, t)
      if (c.fit === 'contain' && c.backdrop === 'black') out.push({ slot: 'black', layer: { ...black(p), opacity: o } })
      if (c.fit === 'contain' && c.backdrop === 'blur') {
        const ratio = pic.w / pic.h / (p.width / p.height)
        out.push({ slot: c.id, layer: { ...pic, x: 0, y: 0, dw: p.width, dh: p.height, crop: ratio > 1 ? [1 / ratio, 1] : [1, ratio], blur: true, opacity: o } })
      }
      out.push({ slot: c.id, layer: { ...pic, ...q, rot: c.rot, opacity: o, color: c.color, beauty: c.beauty } })
    }
  }
  return out
}

let dark: OffscreenCanvas | null = null
function black(p: Project): Layer {
  if (!dark) {
    dark = new OffscreenCanvas(2, 2)
    const g = dark.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, 2, 2)
  }
  return { src: dark, key: 'black', w: 2, h: 2, x: 0, y: 0, dw: p.width, dh: p.height }
}
