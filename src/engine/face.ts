// Finds the face in a frame and says how to make it up: where to push, where the
// skin is. It is worked out from that one frame, so a moment looks the same while
// playing, after a jump and in the finished film.

import type { Beauty, BeautyPart } from '../shared/model'
import type { Found, Say } from './face.worker'
import Finder from './face.worker?worker'

/** positions in the source, 0..1 of its width and height, y down */
export interface Face {
  /** middle between the cheeks */
  mid: [number, number]
  /** from the left edge of the face to the right one, and from chin to forehead; length 1, in heights of the source */
  right: [number, number]
  up: [number, number]
  /** half widths left and right of the middle, and from the middle down to the chin; in heights */
  size: [number, number, number]
  eyes: [number, number, number, number]
  /** half the width of an eye */
  eye: number
  nose: [number, number]
  mouth: [number, number]
  mouthW: number
  /** middle of each eyebrow */
  brows: [number, number, number, number]
  /** top of the forehead, where the hair starts */
  top: [number, number]
  /** colour of the cheeks, 0..1 */
  skin: [number, number, number]
  /** red = the skin of the face, green = ears and neck too, blue = the lips; and the part of the source it covers (x, y, w, h) */
  mask: OffscreenCanvas
  box: [number, number, number, number]
  key: string
  /** 1, or less on its way out when the face can no longer be found */
  fade: number
}

/** what the parts switched off in the panel leave */
export function beautyOn(b: Beauty | undefined): Beauty | undefined {
  if (!b?.off?.length) return b
  const o: Beauty = { ...b }
  for (const part of b.off) for (const k of BEAUTY_PARTS[part]) delete o[k]
  return o
}
export const BEAUTY_PARTS: Record<BeautyPart, (keyof Beauty)[]> = {
  skin: ['smooth', 'white', 'even', 'plump', 'spots', 'lines', 'circles', 'clear'],
  tone: ['tone', 'toneMix'],
  shape: ['fluent', 'small', 'slim', 'narrow', 'jawline', 'jawbone', 'cheekbone', 'short', 'vface', 'chin', 'lower', 'middle', 'upper', 'hairline'],
  features: ['eyes', 'bright', 'eyeDist', 'eyeCorner', 'eyeHeight', 'eyeTilt', 'nose', 'noseWing', 'noseTip', 'noseLength', 'mouth', 'mouthHeight', 'smile', 'browHeight', 'browDist', 'browTilt'],
  makeup: ['suit', 'lip', 'lipMix', 'blush', 'blushMix', 'contour', 'contourMix', 'highlight'],
}
export const BEAUTY = Object.values(BEAUTY_PARTS).flat()
/** something in it changes the face */
export const pretty = (b?: Beauty) => {
  const o = beautyOn(b)
  return !!o && BEAUTY.some((k) => !k.endsWith('Mix') && k !== 'suit' && !!o[k])
}

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
const HOLES: [number[], number][] = [
  [[33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], 1.45],
  [[263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249], 1.45],
  [[70, 63, 105, 66, 107, 55, 65, 52, 53, 46], 1.25],
  [[300, 293, 334, 296, 336, 285, 295, 282, 283, 276], 1.25],
  [[61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146], 1.12],
]
const LIPS = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
const INSIDE = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
const MASK = 256

export interface Point {
  x: number
  y: number
}

/** where everything is, from the 478 points of a face */
export function shape({ pts, skin }: { pts: Point[]; skin: Face['skin'] }, aspect: number, key: string): Face {
  // in heights, so a length means the same in every direction
  const P = (i: number): [number, number] => [pts[i].x * aspect, pts[i].y]
  const sub = (a: number[], b: number[]): [number, number] => [a[0] - b[0], a[1] - b[1]]
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1]
  const len = (a: number[]) => Math.hypot(a[0], a[1])
  const avg = (...i: number[]): [number, number] => [i.reduce((s, k) => s + P(k)[0], 0) / i.length, i.reduce((s, k) => s + P(k)[1], 0) / i.length]
  const back = (a: number[]): [number, number] => [a[0] / aspect, a[1]]

  const top = P(10)
  const chin = P(152)
  const u = sub(top, chin)
  const up: [number, number] = [u[0] / len(u), u[1] / len(u)]
  const right: [number, number] = [-up[1], up[0]]
  // the line from the nose bridge to the chin, at the height of the cheeks
  const cheeks = avg(234, 454)
  const bridge = P(168)
  const k = dot(sub(cheeks, chin), up) / Math.max(1e-6, dot(sub(bridge, chin), up))
  const mid: [number, number] = [chin[0] + (bridge[0] - chin[0]) * k, chin[1] + (bridge[1] - chin[1]) * k]
  const reach = (i: number) => Math.abs(dot(sub(P(i), mid), right))
  const whole = Math.abs(dot(sub(P(454), P(234)), right))
  const side = (i: number) => Math.max(whole * 0.22, reach(i))
  const [l, r] = dot(sub(P(454), mid), right) > 0 ? [234, 454] : [454, 234]
  const eyeL = avg(33, 133, 159, 145)
  const eyeR = avg(263, 362, 386, 374)

  const down = dot(sub(mid, chin), up)
  const spot = (x: number, y: number): [number, number] => back([mid[0] + right[0] * x + up[0] * y, mid[1] + right[1] * x + up[1] * y])
  // ears, and the neck down to the collar
  const around = [[-0.72, 0.5], [0.72, 0.5], [0.74, -0.3], [0.5, -0.75], [0.48, -1.5], [-0.48, -1.5], [-0.5, -0.75], [-0.74, -0.3]].map(([x, y]) => spot(x * whole, y * (y < -0.6 ? down : whole * 0.6)))
  const xs = [...OVAL.map((i) => pts[i].x), ...around.map((q) => q[0])]
  const ys = [...OVAL.map((i) => pts[i].y), ...around.map((q) => q[1])]
  const pad = whole * 0.14
  const x0 = Math.min(...xs) - pad / aspect
  const y0 = Math.min(...ys) - pad
  const box: Face['box'] = [x0, y0, Math.max(...xs) + pad / aspect - x0, Math.max(...ys) + pad - y0]
  const mask = new OffscreenCanvas(MASK, MASK)
  const g = mask.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, MASK, MASK)
  const draw = (ids: number[], grow: number, color: string, blur: number) => {
    const cx = ids.reduce((s, i) => s + pts[i].x, 0) / ids.length
    const cy = ids.reduce((s, i) => s + pts[i].y, 0) / ids.length
    g.filter = `blur(${blur}px)`
    g.fillStyle = color
    g.beginPath()
    for (const i of ids) g.lineTo(((cx + (pts[i].x - cx) * grow - box[0]) / box[2]) * MASK, ((cy + (pts[i].y - cy) * grow - box[1]) / box[3]) * MASK)
    g.fill()
  }
  g.filter = 'blur(7px)'
  g.fillStyle = '#0f0'
  g.beginPath()
  for (const q of around) g.lineTo(((q[0] - box[0]) / box[2]) * MASK, ((q[1] - box[1]) / box[3]) * MASK)
  g.fill()
  draw(OVAL, 0.97, '#ff0', 5)
  for (const [ids, grow] of HOLES) draw(ids, grow, '#000', 2.2)
  // the lips, on their own: blue, added to what is there
  const lips = new OffscreenCanvas(MASK, MASK)
  const lg = lips.getContext('2d')!
  const shapeOn = (ids: number[], color: string, blur: number) => {
    lg.filter = `blur(${blur}px)`
    lg.fillStyle = color
    lg.beginPath()
    for (const i of ids) lg.lineTo(((pts[i].x - box[0]) / box[2]) * MASK, ((pts[i].y - box[1]) / box[3]) * MASK)
    lg.fill()
  }
  shapeOn(LIPS, '#00f', 1.6)
  shapeOn(INSIDE, '#000', 1.2)
  g.filter = 'none'
  g.globalCompositeOperation = 'lighter'
  g.drawImage(lips, 0, 0)
  g.globalCompositeOperation = 'source-over'

  return {
    mid: back(mid),
    right,
    up,
    size: [side(l), side(r), Math.max(1e-4, dot(sub(mid, chin), up))],
    eyes: [...back(eyeL), ...back(eyeR)],
    eye: Math.max(len(sub(P(33), P(133))), len(sub(P(263), P(362)))) / 2,
    nose: back(avg(1, 98, 327)),
    mouth: back(avg(61, 291, 0, 17)),
    mouthW: len(sub(P(61), P(291))) / 2,
    brows: [...back(avg(70, 63, 105, 66, 107)), ...back(avg(300, 293, 334, 296, 336))],
    top: back(top),
    skin,
    mask,
    box,
    key,
    fade: 1,
  }
}

/** #rrggbb as 0..1 */
export function rgbOf(hex: string | undefined): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '')
  if (!m) return [1, 1, 1]
  const n = parseInt(m[1], 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** what the shader is given, each -1..1 times how sure the face is */
export function faceNumbers(b: Beauty, fade: number) {
  const at = (v: number | undefined) => ((v ?? 0) / 100) * fade
  const mix = (c: string | undefined, m: number | undefined, def = 60) => (c ? at(m ?? def) : 0)
  // 流畅脸 is a bit of slimmer, V and the jaw line together
  const fl = at(b.fluent)
  const q = (a: number, b_: number, c: number, d: number): [number, number, number, number] => [a, b_, c, d]
  const sA = q(at(b.even), at(b.spots), at(b.lines), at(b.circles))
  const sB = q(at(b.plump), at(b.clear), mix(b.tone, b.toneMix, 50), at(b.bright))
  const smoothing = at(b.smooth)
  const white = at(b.white)
  const mk = q(mix(b.lip, b.lipMix), mix(b.blush, b.blushMix), mix(b.contour, b.contourMix), at(b.highlight))
  return {
    slim: at(b.slim) + fl * 0.45,
    chin: at(b.chin),
    eyes: at(b.eyes),
    nose: at(b.nose),
    mouth: at(b.mouth),
    smoothing,
    white,
    fA: q(at(b.small), at(b.narrow), at(b.cheekbone), at(b.jawbone)),
    fB: q(at(b.jawline) + fl * 0.3, at(b.vface) + fl * 0.4, at(b.short), at(b.lower)),
    fC: q(at(b.middle), at(b.upper), at(b.hairline), 0),
    fE: q(at(b.eyeDist), at(b.eyeHeight), at(b.eyeCorner), at(b.eyeTilt)),
    fN: q(at(b.noseWing), at(b.noseTip), at(b.noseLength), at(b.mouthHeight)),
    fM: q(at(b.smile), at(b.browHeight), at(b.browDist), at(b.browTilt)),
    sA,
    sB,
    mk,
    toneC: rgbOf(b.tone),
    lipC: rgbOf(b.lip),
    blushC: rgbOf(b.blush),
    contourC: rgbOf(b.contour),
    skinOn: smoothing > 0 || white > 0 || [...sA, ...sB, ...mk].some((x) => x !== 0),
  }
}

// ---------- finding it ----------

interface Job {
  key: string
  src: VideoFrame | ImageBitmap
  w: number
  h: number
  /** no longer worth it: the moment has been shown. Without it, it must be answered. */
  late?: () => boolean
  done: () => void
  over: Promise<void>
}

const known = new Map<string, Face | null>()
const jobs = new Map<string, Job>()
let finder: Worker | null = null
let loading: Promise<void> | null = null
let busy = false
let answer: (m: Say) => void = () => {}

/** only loaded when a project asks for it */
export function loadFinder(): Promise<void> {
  return (loading ??= new Promise<void>((ok, no) => {
    const w = new Finder()
    w.onmessage = (m: MessageEvent<Say>) => {
      if ('ready' in m.data) {
        finder = w
        ok()
      } else if (finder) answer(m.data)
      else no(new Error(m.data && 'failed' in m.data ? m.data.failed : ''))
    }
    w.onerror = (e) => no(new Error(e.message))
  }).catch((e) => {
    loading = null
    throw new Error(`美颜载入失败：${(e as Error).message}`)
  }))
}

async function work() {
  if (busy || !finder) return
  busy = true
  for (;;) {
    const list = [...jobs.values()]
    // a slow computer cannot look at every frame while playing: then every other one
    const drop = list.filter((j, i) => j.late && (j.late() || (i % 2 === 0 && list.length > 5 && i < list.length - 1)))
    for (const j of drop) {
      jobs.delete(j.key)
      j.src.close()
      j.done()
    }
    const j = list.find((x) => jobs.has(x.key) && !x.late) ?? list.find((x) => jobs.has(x.key))
    if (!j) break
    const got = await new Promise<Say>((r) => {
      answer = r
      finder!.postMessage({ src: j.src, w: j.w, h: j.h }, [j.src])
    })
    const f: Found = 'found' in got ? got.found : null
    known.set(j.key, f && shape(f, j.w / j.h, j.key))
    if (known.size > 90) known.delete(known.keys().next().value!)
    jobs.delete(j.key)
    j.done()
  }
  busy = false
}

/** look for the face in a picture; with `late`, only if there is time for it */
export async function findFace(src: CanvasImageSource, w: number, h: number, key: string, late?: () => boolean): Promise<void> {
  if (!finder || known.has(key)) return
  let j = jobs.get(key)
  if (!j) {
    const own = src instanceof VideoFrame ? src.clone() : await createImageBitmap(src as ImageBitmap, { resizeWidth: Math.max(1, Math.round(w * Math.min(1, 640 / Math.max(w, h)))), resizeQuality: 'medium' })
    let done = () => {}
    const over = new Promise<void>((r) => (done = r))
    if (jobs.has(key)) own.close()
    else jobs.set(key, { key, src: own, w, h, late, done, over })
    j = jobs.get(key)!
  }
  if (!late) j.late = undefined
  void work()
  await j.over
}

const mix = <T extends number[]>(a: T, b: T, k: number) => a.map((x, i) => x + (b[i] - x) * k) as T

/** the face in a picture, or null. Where none was found or looked for: from the pictures around it. */
export function faceOf(key: string): Face | null {
  const had = known.get(key)
  if (had) return had
  const [, film, time] = /^(.*[@~])([\d.]+)$/.exec(key) ?? []
  if (!film) return null
  let a: Face | null = null
  let b: Face | null = null
  let before = 1
  let after = 0.25
  for (const f of known.values()) {
    if (!f?.key.startsWith(film)) continue
    const d = Number(time) - Number(f.key.slice(film.length))
    if (d >= 0 && d < before) [a, before] = [f, d]
    if (d < 0 && -d < after) [b, after] = [f, -d]
  }
  if (!a) return null
  if (b && before < 0.4) {
    const k = before / (before + after)
    return { ...a, mid: mix(a.mid, b.mid, k), right: mix(a.right, b.right, k), up: mix(a.up, b.up, k), size: mix(a.size, b.size, k), eyes: mix(a.eyes, b.eyes, k), eye: a.eye + (b.eye - a.eye) * k, nose: mix(a.nose, b.nose, k), mouth: mix(a.mouth, b.mouth, k), mouthW: a.mouthW + (b.mouthW - a.mouthW) * k, brows: mix(a.brows, b.brows, k), top: mix(a.top, b.top, k), skin: mix(a.skin, b.skin, k), box: mix(a.box, b.box, k) }
  }
  // looked and not there (turned away, a hand): the same for a moment, then less and less
  const fade = had === null ? Math.min(1, (0.4 - before) / 0.3) : 1
  return fade > 0 ? { ...a, fade } : null
}
