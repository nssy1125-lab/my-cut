// Text to a picture. The preview, the export and the thumbnails all use this, so
// a caption cannot look different in the finished film.

import type { TextStyle } from '../shared/model'

export interface TextImage {
  canvas: OffscreenCanvas
  /** where the anchor (the middle of the main text) is in the canvas */
  ax: number
  ay: number
  /** the main text's own size, for the selection box */
  w: number
  h: number
  /** what is written, measured from the anchor: left, top, right, bottom */
  ink: [number, number, number, number][]
}

const family = (f: string) =>
  f
    .split(',')
    .map((x) => `"${x.trim().replace(/"/g, '')}"`)
    .join(', ') + ', "PingFang SC", "Microsoft YaHei", sans-serif'

export const fontOf = (s: TextStyle, size: number, sub = false) => `${s.italic && !sub ? 'italic ' : ''}${sub ? 500 : (s.weight ?? 600)} ${size}px ${family((sub ? s.subFont : s.font) ?? s.font ?? 'PingFang SC')}`

interface Run {
  text: string
  /** how many of its letters are lit */
  lit: number
  hl: boolean
  w: number
  size: number
}

const scratch = new OffscreenCanvas(8, 8).getContext('2d')!

/** lit: letters from here on are not said yet */
export function drawText(text: string, hl: string | undefined, sub: string | undefined, s: TextStyle, lit = Infinity): TextImage {
  const want = s.size ?? 88
  const maxW = s.maxWidth ?? 860
  const layout = (size: number) => {
    const at = hl ? text.indexOf(hl) : -1
    const end = at + (hl?.length ?? 0)
    let pos = 0
    return text.split('\n').map((line) => {
      const a = pos
      pos += line.length + 1
      const cut = (x: number) => Math.min(line.length, Math.max(0, x - a))
      const parts: [string, boolean, number][] = at < 0 ? [[line, false, 0]] : [[line.slice(0, cut(at)), false, 0], [line.slice(cut(at), cut(end)), true, cut(at)], [line.slice(cut(end)), false, cut(end)]]
      const runs: Run[] = parts
        .filter(([t]) => t)
        .map(([t, h, from]) => {
          const sz = h ? size * (s.hlScale ?? 1) : size
          scratch.font = fontOf(s, sz)
          scratch.letterSpacing = `${(s.spacing ?? 0) * sz}px`
          return { text: t, lit: Math.min(t.length, Math.max(0, lit - a - from)), hl: h, size: sz, w: scratch.measureText(t).width }
        })
      return { runs, w: runs.reduce((n, r) => n + r.w, 0) - (s.spacing ?? 0) * size }
    })
  }
  let size = want
  let lines = layout(size)
  const widest = Math.max(1, ...lines.map((l) => l.w))
  if (widest > maxW) {
    size = (want * maxW) / widest
    lines = layout(size)
  }
  const w = Math.max(1, ...lines.map((l) => l.w))
  const lineH = size * (s.line ?? 1.22)
  const h = lineH * lines.length

  let subSize = s.subSize ?? 40
  let subW = 0
  if (sub) {
    scratch.letterSpacing = '0px'
    scratch.font = fontOf(s, subSize, true)
    subW = scratch.measureText(sub).width
    const room = Math.max(maxW, 700)
    if (subW > room) {
      subSize *= room / subW
      scratch.font = fontOf(s, subSize, true)
      subW = scratch.measureText(sub).width
    }
  }
  const box = s.box
  const sh = s.shadow
  const pad = Math.ceil(Math.max(size * (s.hlScale ?? 1) * 0.5, (s.stroke?.width ?? 0) * 2, box ? Math.max(box.padX, box.padY) : 0) + (sh ? sh.blur * 2 + Math.max(Math.abs(sh.x), Math.abs(sh.y)) : 0) + 8)
  const gap = s.subGap ?? 82
  const below = sub ? Math.max(0, h / 2 - lineH / 2 + gap + subSize - h / 2) : 0
  const W = Math.ceil(Math.max(w, subW) + pad * 2)
  // a negative gap puts the small line above
  const above = sub ? Math.max(0, subSize - (h - lineH / 2 + gap)) : 0
  const H = Math.ceil(h + above + below + pad * 2)
  const canvas = new OffscreenCanvas(W, H)
  const g = canvas.getContext('2d')!
  const ax = W / 2
  const ay = pad + above + h / 2
  g.lineJoin = 'round'
  g.textBaseline = 'alphabetic'
  const shadow = (on: boolean) => {
    g.shadowColor = on && sh ? sh.color : 'transparent'
    g.shadowBlur = on && sh ? sh.blur : 0
    g.shadowOffsetX = on && sh ? sh.x : 0
    g.shadowOffsetY = on && sh ? sh.y : 0
  }
  if (box) {
    shadow(true)
    g.fillStyle = box.color
    g.beginPath()
    g.roundRect(ax - w / 2 - box.padX, ay - h / 2 - box.padY, w + box.padX * 2, h + box.padY * 2, box.radius)
    g.fill()
  }
  // centre on how tall a full character really is, not on the font's line box
  g.font = fontOf(s, size)
  const ref = g.measureText('国')
  const drop = (ref.actualBoundingBoxAscent - ref.actualBoundingBoxDescent) / 2
  // where the strokes really are: latin letters do not reach as low as Chinese ones
  let top = Infinity
  let low = -Infinity
  for (const pass of s.stroke?.width ? ['stroke', 'fill'] : ['fill'])
    lines.forEach((l, i) => {
      const cy = ay - h / 2 + lineH * (i + 0.5)
      let x = s.align === 'left' ? ax - w / 2 : s.align === 'right' ? ax + w / 2 - l.w : ax - l.w / 2
      for (const r of l.runs) {
        g.font = fontOf(s, r.size)
        g.letterSpacing = `${(s.spacing ?? 0) * r.size}px`
        const m = g.measureText(r.text)
        top = Math.min(top, cy + drop - m.actualBoundingBoxAscent - ay)
        low = Math.max(low, cy + drop + m.actualBoundingBoxDescent - ay)
        shadow(!box && (pass === 'stroke' || !s.stroke?.width))
        if (pass === 'stroke') {
          g.strokeStyle = s.stroke!.color
          g.lineWidth = s.stroke!.width * 2
          g.strokeText(r.text, x, cy + drop)
        } else {
          g.fillStyle = r.hl ? (s.hlColor ?? '#B4E600') : (s.color ?? '#FFFFFF')
          const colour = g.fillStyle
          if (r.lit < r.text.length) g.fillStyle = s.dim ?? colour
          for (let n = 0; n < (box ? 1 : (sh?.times ?? 1)); n++) g.fillText(r.text, x, cy + drop)
          if (r.lit < r.text.length && r.lit > 0) {
            // the same letters again on top, only as far as they are said: nothing moves
            g.save()
            g.beginPath()
            g.rect(x - r.size, cy - lineH, r.size + g.measureText(r.text.slice(0, r.lit)).width, lineH * 2)
            g.clip()
            shadow(false)
            g.fillStyle = colour
            g.fillText(r.text, x, cy + drop)
            g.restore()
          }
        }
        x += r.w
      }
    })
  if (sub) {
    g.letterSpacing = '0px'
    g.font = fontOf(s, subSize, true)
    g.textAlign = 'center'
    shadow(true)
    g.fillStyle = s.subColor ?? '#FFFFFF'
    for (let n = 0; n < (sh?.times ?? 1); n++) g.fillText(sub, ax, ay + h / 2 - lineH / 2 + gap + subSize * 0.35)
  }
  const ink: TextImage['ink'] = [box ? [-w / 2 - box.padX, -h / 2 - box.padY, w / 2 + box.padX, h / 2 + box.padY] : [-w / 2, top, w / 2, low]]
  if (sub) {
    const base = h / 2 - lineH / 2 + gap + subSize * 0.35
    ink.push([-subW / 2, base - subSize * 0.8, subW / 2, base + subSize * 0.22])
  }
  return { canvas, ax, ay, w, h, ink }
}

// ---------- font files ----------

export interface FontInfo {
  family: string
  weight: string
  italic: boolean
  i: number
}
let known: FontInfo[] = []
const loading = new Map<string, Promise<unknown>>()

export function setFonts(list: FontInfo[]) {
  known = list
}
/** load the font files a text needs (fonts that are installed need nothing) */
export async function loadFont(list: string | undefined): Promise<void> {
  const wanted = (list ?? '').split(',').map((x) => x.trim())
  await Promise.all(
    known
      .filter((f) => wanted.includes(f.family))
      .map((f) => {
        const key = String(f.i)
        if (!loading.has(key)) {
          const face = new FontFace(f.family, `url(/api/font?i=${f.i})`, { weight: f.weight.includes(' ') ? f.weight : String(Math.min(950, Math.max(1, +f.weight || 400))), style: f.italic ? 'italic' : 'normal' })
          loading.set(
            key,
            face.load().then(
              (x) => document.fonts.add(x),
              () => undefined,
            ),
          )
        }
        return loading.get(key)
      }),
  )
}
