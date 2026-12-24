import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { filters, type Baked } from '../shared/voice'
import { tool } from './os'

const ffmpeg = tool('ffmpeg')
const RATE = 48000

/** stereo float samples through a filter chain, as the app's own sound files are: 48 kHz, two channels */
function run(b: Baked, x: Float32Array): Float32Array {
  const raw = ['-f', 'f32le', '-ar', String(RATE), '-ac', '2']
  const r = spawnSync(ffmpeg!, ['-v', 'error', '-nostdin', ...raw, '-i', 'pipe:0', '-af', filters(1, b), ...raw, 'pipe:1'], { input: Buffer.from(x.buffer), maxBuffer: 1 << 26 })
  if (r.status !== 0) throw new Error(String(r.stderr))
  return new Float32Array(Uint8Array.from(r.stdout).buffer)
}

describe.skipIf(!ffmpeg)('voice treatments in ffmpeg', () => {
  const click = new Float32Array(RATE * 2)
  click[2 * 24000] = click[2 * 24000 + 1] = 0.5
  const loudest = (y: Float32Array, side: 0 | 1) => {
    let at = 0
    for (let i = 0; i < y.length / 2; i++) if (Math.abs(y[2 * i + side]) > Math.abs(y[2 * at + side])) at = i
    return at
  }

  it.each<Baked>([{ enhance: 75 }, { enhance: 5 }, { enhance: 100 }, { boost: 100 }, { boost: 5 }, { enhance: 75, boost: 100 }, { enhance: 75, boost: 100, even: true }])('%j runs, is not late and gives only real numbers', (b) => {
    const y = run(b, click)
    expect(y.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true)
    // nothing is lost at the end, and the equalizers add only a tail
    expect(y.length / 2).toBeGreaterThanOrEqual(RATE - 1)
    expect(y.length / 2).toBeLessThanOrEqual(RATE + 0.15 * RATE)
    // the sound stays where it was, within a millisecond
    for (const side of [0, 1] as const) expect(Math.abs(loudest(y, side) - 24000)).toBeLessThan(48)
  })
})
