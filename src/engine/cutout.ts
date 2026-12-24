// Takes the person out of a picture: what is left is them on nothing. Everything happens on
// this computer, with Google's multiclass selfie model (Apache-2.0, see the .LICENSE file
// beside it). The Mac has its own way of doing this; the style packs call this one on Windows.

import { ImageSegmenter } from '@mediapipe/tasks-vision'
import loader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasm from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import model from './selfie_multiclass_256x256.tflite?url'

export interface Cut {
  /** the person on a transparent ground, or null where nobody was found */
  png: string | null
  /** of what the model took for a person: how much it could not make up its mind about */
  share: number
  /** and how sure it was of the rest */
  sure: number
}

const url = (u: string) => new URL(u, self.location.origin).href
const SIDE = 256
const small = new OffscreenCanvas(SIDE, SIDE)
const sg = small.getContext('2d', { willReadFrequently: true })!

let finder: Promise<ImageSegmenter> | null = null
const load = () =>
  (finder ??= ImageSegmenter.createFromOptions(
    { wasmLoaderPath: url(loader), wasmBinaryPath: url(wasm) },
    { baseOptions: { modelAssetPath: url(model), delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false },
  ))

/** mean of a (2r+1) square around every point, running sums */
function box(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    let s = 0, n = 0
    const o = y * w
    for (let x = 0; x <= r && x < w; x++) { s += src[o + x]; n++ }
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / n
      if (x + r + 1 < w) { s += src[o + x + r + 1]; n++ }
      if (x - r >= 0) { s -= src[o + x - r]; n-- }
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0, n = 0
    for (let y = 0; y <= r && y < h; y++) { s += tmp[y * w + x]; n++ }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n
      if (y + r + 1 < h) { s += tmp[(y + r + 1) * w + x]; n++ }
      if (y - r >= 0) { s -= tmp[(y - r) * w + x]; n-- }
    }
  }
  return out
}

function sample(a: Float32Array, w: number, h: number, x: number, y: number) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x))), y0 = Math.max(0, Math.min(h - 1, Math.floor(y)))
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1)
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0))
  return (a[y0 * w + x0] * (1 - fx) + a[y0 * w + x1] * fx) * (1 - fy) + (a[y1 * w + x0] * (1 - fx) + a[y1 * w + x1] * fx) * fy
}

/** pull the soft mask's edge onto the picture's own edges (colour guided filter, computed at 1/S) */
function guided(rgb: Uint8ClampedArray, p: Float32Array, W: number, H: number, S: number) {
  const r = 3, eps = 4e-4
  const w = Math.ceil(W / S), h = Math.ceil(H / S), n = w * h
  const I = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
  const P = new Float32Array(n)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r0 = 0, g0 = 0, b0 = 0, q = 0, c = 0
    for (let dy = 0; dy < S && y * S + dy < H; dy++) for (let dx = 0; dx < S && x * S + dx < W; dx++) {
      const i = (y * S + dy) * W + x * S + dx
      r0 += rgb[i * 4]; g0 += rgb[i * 4 + 1]; b0 += rgb[i * 4 + 2]; q += p[i]; c++
    }
    const k = y * w + x
    I[0][k] = r0 / c / 255; I[1][k] = g0 / c / 255; I[2][k] = b0 / c / 255; P[k] = q / c
  }
  const mul = (a: Float32Array, b: Float32Array) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o }
  const mI = I.map((c) => box(c, w, h, r))
  const mP = box(P, w, h, r)
  const cov = I.map((c, i) => { const m = box(mul(c, P), w, h, r); for (let k = 0; k < n; k++) m[k] -= mI[i][k] * mP[k]; return m })
  const V = ([[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]] as const).map(([i, j]) => { const m = box(mul(I[i], I[j]), w, h, r); for (let k = 0; k < n; k++) m[k] -= mI[i][k] * mI[j][k]; return m })
  const A = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
  const B = new Float32Array(n)
  for (let k = 0; k < n; k++) {
    const rr = V[0][k] + eps, rg = V[1][k], rb = V[2][k], gg = V[3][k] + eps, gb = V[4][k], bb = V[5][k] + eps
    const a00 = gg * bb - gb * gb, a01 = gb * rb - rg * bb, a02 = rg * gb - gg * rb
    const a11 = rr * bb - rb * rb, a12 = rb * rg - rr * gb, a22 = rr * gg - rg * rg
    const det = rr * a00 + rg * a01 + rb * a02
    const c0 = cov[0][k], c1 = cov[1][k], c2 = cov[2][k]
    A[0][k] = (a00 * c0 + a01 * c1 + a02 * c2) / det
    A[1][k] = (a01 * c0 + a11 * c1 + a12 * c2) / det
    A[2][k] = (a02 * c0 + a12 * c1 + a22 * c2) / det
    B[k] = mP[k] - A[0][k] * mI[0][k] - A[1][k] * mI[1][k] - A[2][k] * mI[2][k]
  }
  const ma = A.map((a) => box(a, w, h, r))
  const mb = box(B, w, h, r)
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const fy = (y + 0.5) / S - 0.5
    for (let x = 0; x < W; x++) {
      const fx = (x + 0.5) / S - 0.5
      const i = y * W + x
      const v = (sample(ma[0], w, h, fx, fy) * rgb[i * 4] + sample(ma[1], w, h, fx, fy) * rgb[i * 4 + 1] + sample(ma[2], w, h, fx, fy) * rgb[i * 4 + 2]) / 255 + sample(mb, w, h, fx, fy)
      out[i] = v < 0 ? 0 : v > 1 ? 1 : v
    }
  }
  return out
}

interface Look {
  a: Float32Array
  face: Float32Array
  w: number
  h: number
  /** where the piece sits inside the model's square */
  box: { x: number; y: number; w: number; h: number }
}

/** one look at the piece [x, y, w, h] of the picture */
function look(seg: ImageSegmenter, pic: ImageBitmap, x: number, y: number, w: number, h: number): Look {
  sg.fillStyle = '#000'
  sg.fillRect(0, 0, SIDE, SIDE)
  sg.imageSmoothingQuality = 'high'
  // kept in its own shape, black at the sides: a tall picture squeezed square loses collars and hands
  const k = Math.min(SIDE / w, SIDE / h)
  const at = { x: (SIDE - w * k) / 2, y: (SIDE - h * k) / 2, w: w * k, h: h * k }
  sg.drawImage(pic, x, y, w, h, at.x, at.y, at.w, at.h)
  const r = seg.segment(small)
  const masks = r.confidenceMasks!
  const bg = masks[0].getAsFloat32Array()
  const a = new Float32Array(bg.length)
  for (let i = 0; i < a.length; i++) a[i] = 1 - bg[i]
  const out = { a, face: masks[3].getAsFloat32Array().slice(), w: masks[0].width, h: masks[0].height, box: at }
  r.close()
  return out
}

/** how much of what was seen is neither clearly the person nor clearly not */
function doubt(m: Look) {
  let person = 0, unsure = 0, conf = 0
  for (const v of m.a) {
    if (v > 0.2 && v < 0.8) unsure++
    if (v > 0.5) { person++; conf += v }
  }
  return { share: unsure / (person || 1), sure: conf / (person || 1) }
}

/** the frame before, so that an edge holds still where the picture does */
let prev: { alpha: Float32Array; grey: Uint8Array } | null = null

/** `fresh`: this picture does not follow the last one */
export async function cutFrame(png: string, fresh: boolean): Promise<Cut> {
  const seg = await load()
  if (fresh) prev = null
  const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
  const W = bmp.width, H = bmp.height
  // the radii below were set on a picture 1080 wide
  const size = Math.min(W, H) / 1080
  const full = new OffscreenCanvas(W, H)
  const g = full.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bmp, 0, 0)
  const pic = g.getImageData(0, 0, W, H)
  const rgb = pic.data

  let m = look(seg, bmp, 0, 0, W, H)
  let at = { x: 0, y: 0, w: W, h: H }
  // a person who is small in the frame is looked at again, closer
  let x0 = W, x1 = 0, y0 = H, y1 = 0
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.a[y * m.w + x] > 0.5) {
    const px = ((x - m.box.x) / m.box.w) * W, py = ((y - m.box.y) / m.box.h) * H
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py)
  }
  if (x1 > x0 && (x1 - x0) * (y1 - y0) < 0.35 * W * H) {
    const pad = 0.12 * Math.max(x1 - x0, y1 - y0)
    const bx = Math.max(0, x0 - pad), by = Math.max(0, y0 - pad)
    at = { x: bx, y: by, w: Math.min(W, x1 + pad) - bx, h: Math.min(H, y1 + pad) - by }
    m = look(seg, bmp, at.x, at.y, at.w, at.h)
  }
  // hands live in the lower part of a tall picture, and get a second, closer look there
  const low = H > W * 1.2 ? look(seg, bmp, 0, H - W, W, W) : null
  bmp.close()
  const felt = doubt(m)

  const coarse = new Float32Array(W * H)
  for (let y = Math.floor(at.y); y < Math.min(H, at.y + at.h); y++) {
    const my = m.box.y + ((y - at.y + 0.5) / at.h) * m.box.h - 0.5
    const cy = Math.max(Math.ceil(m.box.y), Math.min(m.box.y + m.box.h - 1, my))
    for (let x = Math.floor(at.x); x < Math.min(W, at.x + at.w); x++) {
      const mx = m.box.x + ((x - at.x + 0.5) / at.w) * m.box.w - 0.5
      coarse[y * W + x] = sample(m.a, m.w, m.h, Math.max(Math.ceil(m.box.x), Math.min(m.box.x + m.box.w - 1, mx)), cy)
    }
  }
  if (low) {
    for (let y = H - W; y < H; y++) {
      const fade = Math.min(1, (y - (H - W)) / (W * 0.15))
      const my = low.box.y + ((y - (H - W) + 0.5) / W) * low.box.h - 0.5
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        const v = sample(low.a, low.w, low.h, low.box.x + ((x + 0.5) / W) * low.box.w - 0.5, my)
        if (v > coarse[i] && coarse[i] > 0.15) coarse[i] += (v - coarse[i]) * fade
      }
    }
  }

  // nobody there
  let seen = 0
  for (let i = 0; i < coarse.length; i++) if (coarse[i] > 0.5) seen++
  if (seen < coarse.length * 0.002) {
    prev = null
    return { png: null, ...felt }
  }

  // a hand on the move is only half believed: what is the colour of their face is theirs
  const skin = [0, 0, 0, 0]
  const step = Math.max(1, Math.round(4 * size))
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const mx = Math.round(m.box.x + ((x - at.x) / at.w) * m.box.w), my = Math.round(m.box.y + ((y - at.y) / at.h) * m.box.h)
    if (mx < 0 || my < 0 || mx >= m.w || my >= m.h || m.face[my * m.w + mx] < 0.8) continue
    const i = (y * W + x) * 4
    const l = rgb[i] + rgb[i + 1] + rgb[i + 2] + 1
    skin[0] += rgb[i] / l; skin[1] += rgb[i + 1] / l; skin[2] += rgb[i + 2] / l; skin[3]++
  }
  if (skin[3] > 200) {
    const cr = skin[0] / skin[3], cg = skin[1] / skin[3], cb = skin[2] / skin[3]
    for (let i = 0; i < coarse.length; i++) {
      if (coarse[i] < 0.18 || coarse[i] > 0.95) continue
      const r = rgb[i * 4], gr = rgb[i * 4 + 1], b = rgb[i * 4 + 2], l = r + gr + b + 1
      const like = Math.max(0, Math.min(1, (0.09 - Math.hypot(r / l - cr, gr / l - cg, b / l - cb)) / 0.04)) * (r + gr + b > 90 ? 1 : 0)
      coarse[i] += (Math.min(1, coarse[i] * 3) - coarse[i]) * like
    }
  }

  const alpha = guided(rgb, coarse, W, H, Math.max(2, Math.round(4 * size)))
  // well inside the person the model is believed, so a white collar does not turn to glass
  const sure = new Float32Array(W * H)
  for (let i = 0; i < sure.length; i++) sure[i] = coarse[i] > 0.85 ? 1 : 0
  const core = box(sure, W, H, Math.max(3, Math.round(14 * size)))
  for (let i = 0; i < alpha.length; i++) {
    // the edge is pulled in a little: what lies just outside is the old background
    const v = core[i] > 0.999 ? 1 : alpha[i] * 1.7 - 0.5
    alpha[i] = v < 0 ? 0 : v > 1 ? 1 : v
  }

  // frames that follow one another: where the picture hardly changed, keep the edge still
  const grey = new Uint8Array(W * H)
  for (let i = 0; i < grey.length; i++) grey[i] = (rgb[i * 4] * 77 + rgb[i * 4 + 1] * 150 + rgb[i * 4 + 2] * 29) >> 8
  if (prev && prev.alpha.length === alpha.length) {
    let moved = 0, n = 0
    for (let i = 0; i < grey.length; i += 7) { moved += Math.abs(grey[i] - prev.grey[i]); n++ }
    // another shot altogether: nothing of the old edge belongs to it
    if (moved / n < 12) {
      const d = new Float32Array(W * H)
      for (let i = 0; i < d.length; i++) d[i] = Math.abs(grey[i] - prev.grey[i])
      const md = box(d, W, H, Math.max(2, Math.round(6 * size)))
      for (let i = 0; i < alpha.length; i++) {
        const keep = 0.6 * Math.max(0, 1 - md[i] / 8)
        alpha[i] = alpha[i] * (1 - keep) + prev.alpha[i] * keep
      }
    }
  }
  prev = { alpha: alpha.slice(), grey }

  clean(rgb, alpha, W, H, Math.max(2, Math.round(4 * size)))
  for (let i = 0; i < alpha.length; i++) {
    const a = Math.round(alpha[i] * 255)
    rgb[i * 4 + 3] = a
    if (!a) rgb[i * 4] = rgb[i * 4 + 1] = rgb[i * 4 + 2] = 0
  }
  g.putImageData(pic, 0, 0)
  const bytes = new Uint8Array(await (await full.convertToBlob({ type: 'image/png' })).arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { png: btoa(s), ...felt }
}

/** light from the old background shows as a pale rim: the half transparent edge takes the person's own colour */
function clean(rgb: Uint8ClampedArray, alpha: Float32Array, W: number, H: number, S: number) {
  const w = Math.ceil(W / S), h = Math.ceil(H / S), n = w * h
  // blocks that are person through and through
  const whole = new Float32Array(n).fill(1)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (alpha[y * W + x] <= 0.97) whole[((y / S) | 0) * w + ((x / S) | 0)] = 0
  const colour = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x
    if (!whole[k]) continue
    let count = 0
    for (let dy = 0; dy < S && y * S + dy < H; dy++) for (let dx = 0; dx < S && x * S + dx < W; dx++) {
      const i = ((y * S + dy) * W + x * S + dx) * 4
      colour[0][k] += rgb[i]; colour[1][k] += rgb[i + 1]; colour[2][k] += rgb[i + 2]; count++
    }
    for (const c of colour) c[k] /= count
  }
  const weight = box(whole, w, h, 3)
  const near = colour.map((c) => box(c, w, h, 3))
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = alpha[i]
    if (a <= 0 || a > 0.985) continue
    const fx = (x + 0.5) / S - 0.5, fy = (y + 0.5) / S - 0.5
    const near0 = sample(weight, w, h, fx, fy)
    if (near0 < 0.002) continue
    const k = Math.min(1, 1.2 * (1 - a) + 0.4) * Math.min(1, (0.985 - a) / 0.15) * Math.min(1, near0 / 0.08)
    for (let c = 0; c < 3; c++) {
      const own = rgb[i * 4 + c], f = sample(near[c], w, h, fx, fy) / near0
      // only ever darker: it is light from behind that shows
      if (f < own) rgb[i * 4 + c] = own + (f - own) * k
    }
  }
}
