import { expect, test } from 'vitest'
import { cardPage, type Card } from './cards'
import { beats } from '../shared/model'

const card = (c: object) => ({ id: 'x', at: 1, dur: 2, ...c }) as Card
test('a card says what it is missing', () => {
  expect(() => cardPage(card({ type: 'step' }), '/')).toThrow('还要写 n、total、title')
  expect(() => cardPage(card({ type: 'nope' }), '/')).toThrow('没有「nope」')
  expect(() => cardPage(card({ type: 'black', id: '第一' }), '/')).toThrow('id')
  expect(() => cardPage(card({ type: 'photos', images: ['no.png'] }), '/')).toThrow('找不到 no.png')
})
test('words from the film cannot become markup', () => {
  const { html } = cardPage(card({ type: 'bar', text: '<b>1</b>', label: '"><script>' }), '/')
  expect(html).not.toContain('<script>')
})
test('cards over the speaker are see-through, cards on the black set are not', () => {
  expect(cardPage(card({ type: 'cta', keyword: 'MYCUT' }), '/').alpha).toBe(true)
  expect(cardPage(card({ type: 'step', n: 1, total: 3, title: '第一步' }), '/').alpha).toBe(false)
})
test('a latin word lights up as one', () => {
  expect(beats('用 Claude 剪')).toEqual([0, 2, 9])
})
