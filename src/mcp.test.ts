import { describe, expect, it } from 'vitest'
import { reword } from './mcp'

const w = (t: string, s: number) => ({ w: t, s, e: s + 1 })
const text = (l: { w: string }[]) => l.map((x) => x.w).join('|')
describe('fix_words', () => {
  const heard = [w('跟', 0), w('他讲,', 1), w('Clode', 2), w('Code', 3), w('跟他', 4)]
  it('changes every place, also in the middle of a word, and keeps the time', () => {
    const r = reword(heard, '跟他', '跟它')
    expect([text(r.words), r.hits]).toEqual(['跟|它|讲,|Clode|Code|跟|它', 2])
    expect([r.words[0].s, r.words[2].e, r.words.at(-1)!.e]).toEqual([0, 2, 5])
  })
  it('takes words that were heard as several, whatever the case', () => {
    const r = reword(heard, 'clode code', 'Claude Code')
    expect([text(r.words.slice(2, 4)), r.words[2].s, r.words[3].e]).toEqual(['Claude|Code', 2, 4])
  })
  it('does not go round for ever, and leaves the rest alone', () => {
    expect(reword(heard, '他', '他他').hits).toBe(2)
    expect(reword(heard, '没有', 'x')).toEqual({ words: heard, hits: 0 })
  })
})
