import { describe, expect, it } from 'vitest'
import { cutList, unsure } from './cutout'

describe('cutout list', () => {
  it('reads Windows line ends, a BOM and folders with spaces', () => {
    expect(cutList('\uFEFFC:\\我的 片\\a.png\tC:\\out\\a.png\r\n\r\n/b c.png\t/d.png\n')).toEqual([
      ['C:\\我的 片\\a.png', 'C:\\out\\a.png'],
      ['/b c.png', '/d.png'],
    ])
  })
  it('refuses a line without an output', () => {
    expect(() => cutList('a.png\n')).toThrow(/清单/)
  })
})

describe('cutout that would look worse than none', () => {
  const clean = { share: 0.05, sure: 0.97 }
  const torn = { share: 0.6, sure: 0.85 }
  it('keeps a run with the odd rough frame', () => {
    expect(unsure([clean, clean, clean, torn, null])).toBe(false)
  })
  it('drops a run that is often torn', () => {
    expect(unsure([clean, torn, torn, null, null])).toBe(true)
  })
  it('has nothing to say about frames without anybody', () => {
    expect(unsure([null, null])).toBe(false)
    expect(unsure([])).toBe(false)
  })
})
