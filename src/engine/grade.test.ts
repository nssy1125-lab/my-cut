import { expect, test } from 'vitest'
import { curveAt, curveTable, graded, keyAt, lookLut, LOOKS, loopAt, lutAt, lutFrom, matchOf, parseCube, SIZE, stats, wheels, wheelVec, whiteBalance } from './grade'

test('a curve goes through its points and never overshoots', () => {
  const c: [number, number][] = [
    [0, 0],
    [0.25, 0.15],
    [0.75, 0.9],
    [1, 1],
  ]
  for (const [x, y] of c) expect(curveAt(c, x)).toBeCloseTo(y, 5)
  let last = -1
  for (let i = 0; i <= 100; i++) {
    const y = curveAt(c, i / 100)
    expect(y).toBeGreaterThanOrEqual(last - 1e-9)
    expect(y).toBeLessThanOrEqual(1 + 1e-9)
    last = y
  }
})

test('the straight curves change nothing', () => {
  const t = curveTable({})
  for (const i of [0, 64, 200, SIZE - 1]) {
    expect(t[i * 4]).toBeCloseTo(i / (SIZE - 1), 5)
    expect(t[(SIZE + i) * 4]).toBe(0.5)
  }
})

test('the master curve goes first, then each channel', () => {
  const t = curveTable({ curves: { m: [[0, 0.2], [1, 1]], r: [[0, 0], [1, 0.5]] } })
  // red: master lifts black to 0.2, then red halves it
  expect(t[0]).toBeCloseTo(0.1, 3)
  expect(t[1]).toBeCloseTo(0.2, 3)
})

test('a hue curve wraps around red', () => {
  const pts: [number, number][] = [[0.1, 0.8], [0.5, 0.5], [0.9, 0.8]]
  expect(loopAt(pts, 0)).toBeCloseTo(loopAt(pts, 0.99999), 3)
  expect(loopAt(pts, 0.1)).toBeCloseTo(0.8, 5)
  expect(loopAt([], 0.3)).toBe(0.5)
})

test('the colour dot keeps the lightness; the ring moves all three', () => {
  const v = wheelVec({ x: 100, y: 0 }, 0.5, 0.3)
  expect(v[0]).toBeGreaterThan(0)
  expect(v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722).toBeCloseTo(0, 5)
  expect(wheelVec({ l: 100 }, 0.5, 0.3)).toEqual([0.5, 0.5, 0.5])
  const w = wheels({})
  expect(w.gain).toEqual([1, 1, 1])
  expect(w.gamma).toEqual([1, 1, 1])
})

test('.cube files are read, with their domain', () => {
  const lines = ['TITLE "x"', 'LUT_3D_SIZE 2', 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1']
  for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) lines.push(`${1 - r} ${g} ${b}`)
  const l = parseCube(lines.join('\n'))
  expect(l.n).toBe(2)
  expect(lutAt(l, 0.25, 0.5, 0.75)[0]).toBeCloseTo(0.75, 5)
  expect(lutAt(l, 0.25, 0.5, 0.75)[2]).toBeCloseTo(0.75, 5)
  expect(() => parseCube('LUT_1D_SIZE 4')).toThrow(/1D/)
  expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0')).toThrow(/不完整/)
})

test('every built-in look stays in range; an identity table changes nothing', () => {
  for (const l of LOOKS) {
    const t = lookLut(l.id)!
    expect(t.data.every((v) => v >= 0 && v <= 1)).toBe(true)
  }
  const id = lutFrom((r, g, b) => [r, g, b], 17)
  const o = lutAt(id, 0.31, 0.62, 0.07)
  expect(o[0]).toBeCloseTo(0.31, 5)
  expect(o[1]).toBeCloseTo(0.62, 5)
})

const fill = (r: number, g: number, b: number, n = 64) => {
  const px = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) px.set([r, g, b, 255], i * 4)
  return px
}

test('white balance makes a warm grey grey again', () => {
  const s = stats(fill(170, 160, 150))
  const { temperature, tint } = whiteBalance(s)
  expect(temperature).toBeLessThan(0)
  // the same sums the shader does
  const T = temperature / 100
  const N = tint / 100
  const [r, g, b] = s.mid
  const out = [r * (1 + T * 0.28), g * (1 + T * 0.02 - N * 0.16), b * (1 - T * 0.28)]
  expect(out[0]).toBeCloseTo(out[2], 2)
  expect(out[1]).toBeCloseTo((out[0] + out[2]) / 2, 2)
})

test('shot match moves the average and the spread', () => {
  const a = new Uint8ClampedArray([...fill(40, 40, 40, 2), ...fill(120, 120, 120, 2)])
  const b = new Uint8ClampedArray([...fill(100, 90, 80, 2), ...fill(220, 200, 180, 2)])
  const m = matchOf(stats(a), stats(b))
  const sa = stats(a)
  const sb = stats(b)
  for (let k = 0; k < 3; k++) expect(sa.mean[k] * m.gain[k] + m.add[k]).toBeCloseTo(sb.mean[k], 2)
})

test('a picked colour becomes a key around it', () => {
  const k = keyAt(0.9, 0.2, 0.2)
  expect(k.hue).toBe(0)
  const g = keyAt(0.2, 0.8, 0.3)
  expect(g.hue).toBeGreaterThan(100)
  expect(g.hue).toBeLessThan(140)
})

test('what counts as graded', () => {
  expect(graded(undefined)).toBe(false)
  expect(graded({ lift: { x: 0, y: 0, l: 0 } })).toBe(false)
  expect(graded({ gain: { l: 10 } })).toBe(true)
  expect(graded({ lut: { look: 'film', mix: 0 } })).toBe(false)
  expect(graded({ lut: { look: 'film' } })).toBe(true)
  expect(graded({ local: { shape: { kind: 'circle', x: 0.5, y: 0.5, w: 0.2, h: 0.2 } } })).toBe(false)
  expect(graded({ local: { shape: { kind: 'circle', x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, exposure: 20 } })).toBe(true)
  expect(graded({ curves: { m: [[0, 0], [1, 1]] } })).toBe(false)
  expect(graded({ hues: { sat: [[0.3, 0.8]] } })).toBe(true)
})

test('the eight colours blend between neighbours', async () => {
  const { hslAt } = await import('./grade')
  const c = { hsl: { red: { s: 100 }, orange: { s: 0 } } }
  expect(hslAt(c, 0)[1]).toBeCloseTo(1, 5)
  expect(hslAt(c, 15 / 360)[1]).toBeCloseTo(0.5, 5)
  expect(hslAt(c, 30 / 360)[1]).toBeCloseTo(0, 5)
  expect(hslAt(c, 330 / 360)[1]).toBeCloseTo(0.5, 5)
})

test('a wheel comes back from its three numbers', async () => {
  const { wheelFrom } = await import('./grade')
  for (const w of [{ x: 40, y: -30, l: 20 }, { x: -70, y: 10, l: 0 }, { x: 0, y: 0, l: -50 }]) {
    const back = wheelFrom(wheelVec(w, 0.35, 0.3), 0.35, 0.3)
    expect(Math.abs((back.x ?? 0) - w.x)).toBeLessThanOrEqual(2)
    expect(Math.abs((back.y ?? 0) - w.y)).toBeLessThanOrEqual(2)
    expect(back.l).toBe(w.l)
  }
})

test('the curve table has three rows, flat where nothing is set', () => {
  const t = curveTable({})
  expect(t.length).toBe(SIZE * 3 * 4)
  expect(t[(SIZE * 2 + 10) * 4]).toBeCloseTo(0.5, 5)
  expect(t[(SIZE + 10) * 4 + 1]).toBeCloseTo(0.5, 5)
})
