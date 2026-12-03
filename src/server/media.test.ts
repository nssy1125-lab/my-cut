import { expect, test } from 'vitest'
import { refine, wholeWords } from './media'

const w = (t: string, s: number, e: number) => ({ w: t, s, e })
test('pieces of a latin word become one word', () => {
  const out = wholeWords([w('用', 0, 0.2), w(' G', 0.2, 0.3), w('P', 0.3, 0.4), w('T', 0.4, 0.5), w(' Image', 0.6, 0.8), w(' 2', 0.8, 0.9), w('.', 0.9, 0.95), w('6', 0.95, 1), w('现在', 1, 1.2)])
  expect(out.map((x) => x.w)).toEqual(['用', 'GPT', 'Image', '2.6', '现在'])
  expect(out[1]).toEqual({ w: 'GPT', s: 0.2, e: 0.5 })
})
test('a word that starts in silence is moved to where the voice is', () => {
  const rms = Array.from({ length: 200 }, (_, i) => (i >= 30 && i < 100 ? 90 : 0))
  const [x] = refine([w('好', 0.1, 1.2)], rms)
  expect(x.s).toBeCloseTo(0.3, 1)
  expect(x.e).toBeCloseTo(1, 1)
})
