import { expect, test } from 'vitest'
import { madeUp } from './listen'

test('the lines Whisper invents for silence are not a transcript', () => {
  expect(madeUp(['请不吝', '点赞', '订阅', '转发', '打赏', '支持', '明镜', '与', '点点', '栏目'])).toBe(true)
  expect(madeUp(['字幕由 Amara.org 社区提供'])).toBe(true)
  expect(madeUp(['请不吝点赞订阅转发打赏支持明镜与点点栏目', '谢谢观看'])).toBe(true)
})
test('real speech stays, even when it says such words', () => {
  expect(madeUp(['喜欢的话请不吝点赞', '我们下次见'])).toBe(false)
  expect(madeUp(['谢谢观看'])).toBe(false)
  expect(madeUp([])).toBe(false)
})
