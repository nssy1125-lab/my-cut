// The parts of a grade that are worked out once, off the graphics card: the curves as
// tables, where the colour wheels push each channel, the looks as 3D tables, .cube
// files, and the numbers for auto white balance and shot match. All plain functions,
// so the same grade comes out in the preview and in the exported file.

import type { Color, ColorPart, Curve, HslColor, Wheel } from '../shared/model'

const L = [0.2126, 0.7152, 0.0722] as const
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))

// ---------- curves ----------

export const STRAIGHT: Curve = [
  [0, 0],
  [1, 1],
]
export const isStraight = (c: Curve | undefined) => !c || (c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1) || c.length < 2
export const isFlat = (c: Curve | undefined) => !c || c.length === 0 || c.every(([, y]) => Math.abs(y - 0.5) < 1e-3)

/** a smooth line through the points that never overshoots them (Fritsch–Carlson) */
export function curveAt(pts: Curve, x: number): number {
  const p = [...pts].sort((a, b) => a[0] - b[0])
  if (!p.length) return x
  if (x <= p[0][0]) return p[0][1]
  if (x >= p[p.length - 1][0]) return p[p.length - 1][1]
  const n = p.length
  const d: number[] = []
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / Math.max(1e-6, p[i + 1][0] - p[i][0]))
  const m: number[] = [d[0]]
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2)
  m.push(d[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0
      continue
    }
    const a = m[i] / d[i]
    const b = m[i + 1] / d[i]
    const s = a * a + b * b
    if (s > 9) {
      const t = 3 / Math.sqrt(s)
      m[i] = t * a * d[i]
      m[i + 1] = t * b * d[i]
    }
  }
  let i = 0
  while (x > p[i + 1][0]) i++
  const h = p[i + 1][0] - p[i][0]
  const t = (x - p[i][0]) / h
  const t2 = t * t
  const t3 = t2 * t
  return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1]
}

/** around the colour circle: the curve wraps, so red at 0 and at 1 is the same */
export function loopAt(pts: Curve, x: number): number {
  if (!pts.length) return 0.5
  const p = [...pts].sort((a, b) => a[0] - b[0])
  const wrapped: Curve = [...p.map(([a, b]): [number, number] => [a - 1, b]), ...p, ...p.map(([a, b]): [number, number] => [a + 1, b])]
  // Catmull-Rom: smooth all the way round
  const xs = ((x % 1) + 1) % 1
  let i = wrapped.findIndex((q, k) => k < wrapped.length - 1 && q[0] <= xs && xs <= wrapped[k + 1][0])
  if (i < 1) i = p.length
  const [p0, p1, p2, p3] = [wrapped[i - 1], wrapped[i], wrapped[i + 1], wrapped[Math.min(wrapped.length - 1, i + 2)]]
  const h = p2[0] - p1[0]
  if (h <= 1e-6) return p1[1]
  const t = (xs - p1[0]) / h
  const m1 = ((p2[1] - p0[1]) / Math.max(1e-6, p2[0] - p0[0])) * h
  const m2 = ((p3[1] - p1[1]) / Math.max(1e-6, p3[0] - p1[0])) * h
  const t2 = t * t
  const t3 = t2 * t
  return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2
}

export const SIZE = 256
/** rows in the curve table */
export const ROWS = 3

// ---------- eight colours ----------

/** the eight colours of the HSL panel, where they sit on the colour circle (degrees) */
export const HSL_COLORS: [HslColor, number, string][] = [
  ['red', 0, '红色'],
  ['orange', 30, '橙色'],
  ['yellow', 60, '黄色'],
  ['green', 120, '绿色'],
  ['cyan', 180, '青色'],
  ['blue', 240, '蓝色'],
  ['purple', 270, '紫色'],
  ['magenta', 300, '品红'],
]
export const hasHsl = (c: Color | undefined) => !!c?.hsl && Object.values(c.hsl).some((v) => v && (v.h || v.s || v.l))

/** hue shift, saturation and lightness (-1..1) at a hue (0..1), between the two nearest of the eight */
export function hslAt(c: Color, hue: number): [number, number, number] {
  if (!c.hsl) return [0, 0, 0]
  const d = (((hue % 1) + 1) % 1) * 360
  for (let i = 0; i < HSL_COLORS.length; i++) {
    const [a, at] = HSL_COLORS[i]
    const [b, bt0] = HSL_COLORS[(i + 1) % HSL_COLORS.length]
    const bt = bt0 <= at ? bt0 + 360 : bt0
    const x = d < at ? d + 360 : d
    if (x >= at && x <= bt) {
      const t = (x - at) / (bt - at)
      // smooth between the two, so no edge shows in a sky
      const w = t * t * (3 - 2 * t)
      const A = c.hsl[a] ?? {}
      const B = c.hsl[b] ?? {}
      const mix = (u = 0, v = 0) => ((1 - w) * u + w * v) / 100
      return [mix(A.h, B.h), mix(A.s, B.s), mix(A.l, B.l)]
    }
  }
  return [0, 0, 0]
}

/**
 * Rows of 256: the r, g, b curves (each after the master); hue shift, saturation and lightness by hue
 * (the hue curves and the eight colours together); saturation by lightness, saturation by saturation
 * and lightness by saturation.
 */
export function curveTable(c: Color): Float32Array {
  const out = new Float32Array(SIZE * ROWS * 4)
  const m = c.curves?.m
  const ch = [c.curves?.r, c.curves?.g, c.curves?.b]
  const h = c.hues ?? {}
  const flat = (k: keyof NonNullable<Color['hues']>, x: number, loop: boolean) => (isFlat(h[k]) ? 0.5 : clamp(loop ? loopAt(h[k]!, x) : curveAt(h[k]!, x)))
  for (let i = 0; i < SIZE; i++) {
    const x = i / (SIZE - 1)
    const v = isStraight(m) ? x : clamp(curveAt(m!, x))
    for (let k = 0; k < 3; k++) out[i * 4 + k] = isStraight(ch[k]) ? v : clamp(curveAt(ch[k]!, v))
    out[i * 4 + 3] = 1
    const hue = i / SIZE
    const [dh, ds, dl] = hslAt(c, hue)
    const j = (SIZE + i) * 4
    // ±30° for the eight colours; saturation × 0..2; lightness × 0.5..1.5
    out[j] = flat('hue', hue, true) + dh * (30 / 360) * 2
    out[j + 1] = flat('sat', hue, true) * (1 + ds)
    out[j + 2] = flat('lum', hue, true) + (dl * 0.5) / 1.2
    out[j + 3] = 1
    const k2 = (SIZE * 2 + i) * 4
    out[k2] = flat('lumSat', x, false)
    out[k2 + 1] = flat('satSat', x, false)
    out[k2 + 2] = flat('satLum', x, false)
    out[k2 + 3] = 1
  }
  return out
}

const HUE_KEYS = ['hue', 'sat', 'lum', 'lumSat', 'satSat', 'satLum'] as const
export const hasCurves = (c: Color | undefined) => !!c && ((['m', 'r', 'g', 'b'] as const).some((k) => !isStraight(c.curves?.[k])) || HUE_KEYS.some((k) => !isFlat(c.hues?.[k])) || hasHsl(c))
export const curveKey = (c: Color) => JSON.stringify([c.curves, c.hues, c.hsl])

// ---------- colour wheels ----------

export function hsv(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h * 6) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  return [f(5), f(3), f(1)]
}

/** the hue the dot points at, as an angle: 0 = red to the right, counter-clockwise like a vectorscope */
export const wheelHue = (x: number, y: number) => (((Math.atan2(y, x) / (2 * Math.PI)) % 1) + 1) % 1

/** how much each channel moves: the ring moves all three, the dot moves the colour without changing the lightness */
export function wheelVec(w: Wheel | undefined, luma: number, color: number): [number, number, number] {
  if (!w) return [0, 0, 0]
  const r = Math.min(1, Math.hypot(w.x ?? 0, w.y ?? 0) / 100)
  const base = ((w.l ?? 0) / 100) * luma
  if (r < 1e-4) return [base, base, base]
  const c = hsv(wheelHue(w.x ?? 0, w.y ?? 0), 1, 1)
  const y = c[0] * L[0] + c[1] * L[1] + c[2] * L[2]
  return [0, 1, 2].map((k) => base + (c[k] - y) * r * color) as [number, number, number]
}

export const WHEELS = ['lift', 'gamma', 'gain', 'offset'] as const
export const LOG_WHEELS = ['shadow', 'mid', 'high', 'offset'] as const
const moved = (w: Wheel | undefined) => !!w && !!(w.x || w.y || w.l)
export const hasWheels = (c: Color | undefined) => !!c && (c.wheelMix ?? 100) > 0 && WHEELS.some((k) => moved(c[k]))
export const hasLog = (c: Color | undefined) => !!c?.log && (c.log.mix ?? 100) > 0 && LOG_WHEELS.some((k) => moved(c.log![k]))

/** where each wheel's dot and ring push the channels: [luma, colour] per wheel, for the numbers shown under it */
export const WHEEL_SCALE: Record<string, [number, number]> = { lift: [0.35, 0.3], gamma: [0.5, 0.35], gain: [0.8, 0.45], offset: [0.25, 0.15], shadow: [0.3, 0.3], mid: [0.25, 0.25], high: [0.35, 0.3], logOffset: [0.25, 0.15] }

/** a wheel from the three numbers under it: the inverse of wheelVec */
export function wheelFrom(v: [number, number, number], luma: number, color: number): Wheel {
  const base = v[0] * L[0] + v[1] * L[1] + v[2] * L[2]
  const d = v.map((x) => x - base)
  const size = Math.hypot(d[0], d[1], d[2])
  const l = Math.round(Math.max(-100, Math.min(100, (base / luma) * 100)))
  if (size < 1e-5) return { x: 0, y: 0, l }
  let best = { h: 0, r: 0, err: Infinity }
  for (let i = 0; i < 720; i++) {
    const h = i / 720
    const c = hsv(h, 1, 1)
    const y = c[0] * L[0] + c[1] * L[1] + c[2] * L[2]
    const e = c.map((k) => (k - y) * color)
    const n = e[0] * e[0] + e[1] * e[1] + e[2] * e[2]
    const r = (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / n
    if (r <= 0) continue
    const err = e.reduce((a, k, j) => a + (k * r - d[j]) ** 2, 0)
    if (err < best.err) best = { h, r, err }
  }
  const r = Math.min(1, best.r) * 100
  const a = best.h * 2 * Math.PI
  return { x: Math.round(Math.cos(a) * r), y: Math.round(Math.sin(a) * r), l }
}

/** what the shader gets: lift adds to the dark end, gain multiplies, gamma bends the middle, offset moves all */
export function wheels(c: Color) {
  const k = (c.wheelMix ?? 100) / 100
  const v = (w: Wheel | undefined, s: [number, number]) => wheelVec(w, s[0], s[1]).map((x) => x * k) as [number, number, number]
  const lift = v(c.lift, WHEEL_SCALE.lift)
  const gamma = v(c.gamma, WHEEL_SCALE.gamma).map((x) => 1 / (1 + Math.max(-0.9, x))) as [number, number, number]
  const gain = v(c.gain, WHEEL_SCALE.gain).map((x) => Math.max(0, 1 + x)) as [number, number, number]
  const offset = v(c.offset, WHEEL_SCALE.offset)
  return { lift, gamma, gain, offset }
}

/** log wheels: added to each range of brightness, times their strength */
export function logWheels(c: Color) {
  const k = (c.log?.mix ?? 100) / 100
  const v = (w: Wheel | undefined, s: [number, number]) => wheelVec(w, s[0], s[1]).map((x) => x * k) as [number, number, number]
  return { shadow: v(c.log?.shadow, WHEEL_SCALE.shadow), mid: v(c.log?.mid, WHEEL_SCALE.mid), high: v(c.log?.high, WHEEL_SCALE.high), offset: v(c.log?.offset, WHEEL_SCALE.logOffset) }
}

// ---------- looks (3D tables) ----------

export const LUT_N = 33

export interface Lut {
  n: number
  /** n³ × rgba, red fastest */
  data: Float32Array
}

type Fn = (r: number, g: number, b: number) => [number, number, number]

const luma = (r: number, g: number, b: number) => r * L[0] + g * L[1] + b * L[2]
const sat = (r: number, g: number, b: number, k: number): [number, number, number] => {
  const y = luma(r, g, b)
  return [y + (r - y) * k, y + (g - y) * k, y + (b - y) * k]
}
const scurve = (x: number, k: number) => {
  const s = x * x * (3 - 2 * x)
  return x + (s - x) * k
}
const toward = (a: [number, number, number], b: [number, number, number], k: number): [number, number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]

export function lutFrom(f: Fn, n = LUT_N): Lut {
  const data = new Float32Array(n * n * n * 4)
  let i = 0
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const o = f(r / (n - 1), g / (n - 1), b / (n - 1))
        data[i++] = clamp(o[0])
        data[i++] = clamp(o[1])
        data[i++] = clamp(o[2])
        data[i++] = 1
      }
  return { n, data }
}

export interface Look {
  id: string
  name: string
  /** two colours for the card */
  hue: [string, string]
  f: Fn
}

export const LOOKS: Look[] = [
  {
    id: 'teal-orange',
    name: '青橙',
    hue: ['#1f6f7a', '#f29a4a'],
    f: (r, g, b) => {
      const y = luma(r, g, b)
      const shadow: [number, number, number] = [y * 0.78, y * 1.02, y * 1.12]
      const skin: [number, number, number] = [y * 1.16, y * 0.98, y * 0.78]
      const o = toward([r, g, b], toward(shadow, skin, clamp((y - 0.25) / 0.5)), 0.45)
      return sat(...o.map((v) => scurve(v, 0.35)) as [number, number, number], 1.12)
    },
  },
  {
    id: 'film',
    name: '胶片',
    hue: ['#6b5a3a', '#e8d2a6'],
    f: (r, g, b) => {
      const o = [r, g, b].map((v) => 0.05 + scurve(v, 0.45) * 0.9) as [number, number, number]
      return sat(o[0] * 1.03, o[1] * 1.0, o[2] * 0.92 + 0.03, 0.85)
    },
  },
  {
    id: 'fade',
    name: '褪色',
    hue: ['#8a8f99', '#d9d4cc'],
    f: (r, g, b) => sat(...([r, g, b].map((v) => 0.1 + v * 0.82) as [number, number, number]), 0.7),
  },
  {
    id: 'mono',
    name: '黑白',
    hue: ['#111111', '#dddddd'],
    f: (r, g, b) => {
      const y = scurve(clamp(r * 0.3 + g * 0.59 + b * 0.11), 0.4)
      return [y, y, y]
    },
  },
  {
    id: 'cool',
    name: '冷调',
    hue: ['#2c4a7a', '#a9c8ee'],
    f: (r, g, b) => sat(r * 0.92, g * 1.0, Math.min(1, b * 1.1 + 0.02), 0.95),
  },
  {
    id: 'warm',
    name: '暖调',
    hue: ['#a0521f', '#ffd08a'],
    f: (r, g, b) => sat(Math.min(1, r * 1.08 + 0.02), g * 1.02, b * 0.88, 1.05),
  },
  {
    id: 'kodak',
    name: '暖胶片',
    hue: ['#5a3a1f', '#ffc56b'],
    f: (r, g, b) => {
      const o: [number, number, number] = [scurve(r, 0.5) * 1.04 + 0.02, scurve(g, 0.45) * 1.0 + 0.01, scurve(b, 0.3) * 0.86 + 0.04]
      return sat(...o, 1.08)
    },
  },
  {
    id: 'cyber',
    name: '赛博',
    hue: ['#3a1f8a', '#ff3ad5'],
    f: (r, g, b) => {
      const y = luma(r, g, b)
      return sat(...toward([r, g, b], [y * 1.1 + 0.05, y * 0.7, y * 1.35], 0.35), 1.25)
    },
  },
  {
    id: 'vivid',
    name: '鲜艳',
    hue: ['#1fa05a', '#ffd31f'],
    f: (r, g, b) => sat(...([r, g, b].map((v) => scurve(v, 0.25)) as [number, number, number]), 1.35),
  },
  {
    id: 'moody',
    name: '暗调',
    hue: ['#1a2230', '#5a6a70'],
    f: (r, g, b) => {
      const o = [r, g, b].map((v) => Math.pow(v, 1.25) * 0.95) as [number, number, number]
      return sat(o[0] * 0.95, o[1] * 1.0, o[2] * 1.05, 0.8)
    },
  },
]

const looks = new Map<string, Lut>()
export function lookLut(id: string): Lut | null {
  const l = LOOKS.find((x) => x.id === id)
  if (!l) return null
  if (!looks.has(id)) looks.set(id, lutFrom(l.f))
  return looks.get(id)!
}

/** a .cube file (Resolve, Premiere, most cameras): 3D only */
export function parseCube(text: string): Lut {
  let n = 0
  let lo = [0, 0, 0]
  let hi = [1, 1, 1]
  const v: number[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const w = line.split(/\s+/)
    const key = w[0].toUpperCase()
    if (key === 'LUT_3D_SIZE') n = +w[1]
    else if (key === 'LUT_1D_SIZE') throw new Error('这是 1D 的 LUT，只支持 3D 的 .cube')
    else if (key === 'DOMAIN_MIN') lo = w.slice(1, 4).map(Number)
    else if (key === 'DOMAIN_MAX') hi = w.slice(1, 4).map(Number)
    else if (/^[-+.\deE]/.test(w[0]) && w.length >= 3) v.push(+w[0], +w[1], +w[2])
  }
  if (!(n >= 2 && n <= 129)) throw new Error('.cube 里没有 LUT_3D_SIZE')
  if (v.length < n * n * n * 3) throw new Error(`.cube 不完整：要 ${n ** 3} 行，只有 ${Math.floor(v.length / 3)} 行`)
  if (v.some((x) => !Number.isFinite(x))) throw new Error('.cube 里有读不懂的数字')
  const data = new Float32Array(n * n * n * 4)
  for (let i = 0; i < n * n * n; i++) {
    for (let k = 0; k < 3; k++) data[i * 4 + k] = (v[i * 3 + k] - lo[k]) / Math.max(1e-6, hi[k] - lo[k])
    data[i * 4 + 3] = 1
  }
  return { n, data }
}

/** what the LUT does to one colour, without the graphics card (for tests and the scopes) */
export function lutAt(l: Lut, r: number, g: number, b: number): [number, number, number] {
  const n = l.n
  const at = (x: number) => clamp(x) * (n - 1)
  const [x, y, z] = [at(r), at(g), at(b)]
  const [x0, y0, z0] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const [x1, y1, z1] = [Math.min(n - 1, x0 + 1), Math.min(n - 1, y0 + 1), Math.min(n - 1, z0 + 1)]
  const [fx, fy, fz] = [x - x0, y - y0, z - z0]
  const get = (i: number, j: number, k: number, c: number) => l.data[((k * n + j) * n + i) * 4 + c]
  const out: [number, number, number] = [0, 0, 0]
  for (let c = 0; c < 3; c++) {
    const a = get(x0, y0, z0, c) * (1 - fx) + get(x1, y0, z0, c) * fx
    const b2 = get(x0, y1, z0, c) * (1 - fx) + get(x1, y1, z0, c) * fx
    const d = get(x0, y0, z1, c) * (1 - fx) + get(x1, y0, z1, c) * fx
    const e = get(x0, y1, z1, c) * (1 - fx) + get(x1, y1, z1, c) * fx
    out[c] = (a * (1 - fy) + b2 * fy) * (1 - fz) + (d * (1 - fy) + e * fy) * fz
  }
  return out
}

/** .cube files of a project, once read; the picture is drawn again when one arrives */
const files = new Map<string, Lut | 'loading' | Error>()
export const lutUrl = (folder: string, file: string) => `/api/file?p=${encodeURIComponent(folder)}&f=${encodeURIComponent(`.cut/luts/${file}`)}`
export function fileLut(folder: string, file: string): Lut | null {
  const e = files.get(`${folder}\n${file}`)
  return e && e !== 'loading' && !(e instanceof Error) ? e : null
}
export async function loadLut(folder: string, file: string): Promise<void> {
  const k = `${folder}\n${file}`
  if (files.has(k) && files.get(k) !== 'loading') return
  files.set(k, 'loading')
  try {
    const r = await fetch(lutUrl(folder, file))
    if (!r.ok) throw new Error(`读不到 LUT：${file}`)
    files.set(k, parseCube(await r.text()))
  } catch (e) {
    files.set(k, e as Error)
  }
}
export const lutError = (folder: string, file: string) => {
  const e = files.get(`${folder}\n${file}`)
  return e instanceof Error ? e.message : null
}

/** the table of a clip's look, or nothing */
export function lutOf(c: Color | undefined, folder: string): { lut: Lut; key: string } | null {
  if (!c?.lut || (c.lut.mix ?? 100) <= 0) return null
  if (c.lut.file) {
    const l = fileLut(folder, c.lut.file)
    return l ? { lut: l, key: `file:${c.lut.file}` } : null
  }
  if (c.lut.look) {
    const l = lookLut(c.lut.look)
    return l ? { lut: l, key: `look:${c.lut.look}` } : null
  }
  return null
}

// ---------- the whole grade ----------

export const BASIC = ['exposure', 'contrast', 'saturation', 'vibrance', 'temperature', 'tint', 'highlights', 'shadows', 'whites', 'blacks', 'lightsense', 'sharpen', 'clarity', 'fade', 'vignette'] as const
/** what makes it look shot on film, 0..100 */
export const FILM = ['grain', 'grainSize', 'halation', 'halationSize'] as const

/** the grade without the parts switched off in the panel */
export function active(c: Color | undefined): Color | undefined {
  if (!c?.off?.length) return c
  const o: Color = { ...c }
  const off = new Set<ColorPart>(c.off)
  if (off.has('basic')) for (const k of [...BASIC, 'grain', 'halation'] as const) delete o[k]
  if (off.has('hsl')) delete o.hsl
  if (off.has('curves')) delete o.curves
  if (off.has('hues')) delete o.hues
  if (off.has('wheels')) for (const k of WHEELS) delete o[k]
  if (off.has('log')) delete o.log
  return o
}

/** something in the grade changes the picture */
export function graded(color: Color | undefined): boolean {
  const c = active(color)
  if (!c) return false
  if (BASIC.some((k) => c[k]) || c.grain || c.halation) return true
  if (hasWheels(c) || hasLog(c) || hasCurves(c) || (c.lut && (c.lut.look || c.lut.file) && (c.lut.mix ?? 100) > 0) || c.match) return true
  return !!c.local && (c.local.key || c.local.shape) !== undefined && LOCAL.some((k) => c.local![k])
}
export const LOCAL = ['exposure', 'contrast', 'saturation', 'temperature', 'tint', 'hue'] as const

// ---------- numbers from a picture ----------

export interface Stats {
  /** display values 0..1: average and spread of each channel */
  mean: [number, number, number]
  std: [number, number, number]
  /** linear averages of the middle tones, for white balance */
  mid: [number, number, number]
}

const lin = (v: number) => Math.pow(v, 2.2)

export function stats(px: Uint8ClampedArray): Stats {
  const sum = [0, 0, 0]
  const sq = [0, 0, 0]
  const mid = [0, 0, 0]
  let n = 0
  let m = 0
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue
    const c = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255]
    for (let k = 0; k < 3; k++) {
      sum[k] += c[k]
      sq[k] += c[k] * c[k]
    }
    n++
    const y = luma(c[0], c[1], c[2])
    // gray world on what is neither black nor blown out
    if (y > 0.08 && y < 0.92) {
      for (let k = 0; k < 3; k++) mid[k] += lin(c[k])
      m++
    }
  }
  if (!n) return { mean: [0.5, 0.5, 0.5], std: [0.2, 0.2, 0.2], mid: [0.2, 0.2, 0.2] }
  const mean = sum.map((s) => s / n) as [number, number, number]
  const std = sq.map((s, k) => Math.sqrt(Math.max(0, s / n - mean[k] ** 2))) as [number, number, number]
  return { mean, std, mid: (m ? mid.map((s) => s / m) : mean.map(lin)) as [number, number, number] }
}

/** temperature and tint (-100..100) that make the middle tones grey, as the shader applies them */
export function whiteBalance(s: Stats): { temperature: number; tint: number } {
  const [r, g, b] = s.mid
  if (r + b < 1e-4 || g < 1e-4) return { temperature: 0, tint: 0 }
  const T = clamp((b - r) / (0.28 * (r + b)), -1, 1)
  const r2 = r * (1 + 0.28 * T)
  const b2 = b * (1 - 0.28 * T)
  const tint = clamp((1 + 0.02 * T - (r2 + b2) / 2 / g) / 0.16, -1, 1)
  return { temperature: Math.round(T * 100), tint: Math.round(tint * 100) }
}

/** each channel of one picture moved to have the average and spread of another */
export function matchOf(from: Stats, to: Stats): NonNullable<Color['match']> {
  const gain = [0, 1, 2].map((k) => clamp(to.std[k] / Math.max(0.02, from.std[k]), 0.5, 2)) as [number, number, number]
  const add = [0, 1, 2].map((k) => clamp(to.mean[k] - from.mean[k] * gain[k], -0.5, 0.5)) as [number, number, number]
  const r = (x: number) => +x.toFixed(4)
  return { gain: gain.map(r) as [number, number, number], add: add.map(r) as [number, number, number] }
}

/** a colour from the picture → a key around it */
export function keyAt(r: number, g: number, b: number): NonNullable<NonNullable<Color['local']>['key']> {
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  const d = mx - mn
  let h = 0
  if (d > 1e-5) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  const hue = Math.round((((h * 60) % 360) + 360) % 360)
  const s = mx > 0 ? d / mx : 0
  const l = (mx + mn) / 2
  const pct = (x: number) => Math.round(clamp(x) * 100)
  return { hue, width: 22, sat: [pct(s - 0.3), pct(s + 0.35)], lum: [pct(l - 0.3), pct(l + 0.3)], soft: 40 }
}
