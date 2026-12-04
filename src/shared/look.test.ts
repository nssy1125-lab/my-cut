import { expect, test } from 'vitest'
import { lookOf } from './look'
import type { Track } from './model'

const t = (name: string, o: Partial<Track> = {}): Track => ({ id: 't1', name, kind: 'video', clips: [], ...o })

test('the kind of a track comes from its name', () => {
  expect(lookOf(t('主画面', { main: true }))).toBe('main')
  expect(['B-roll', '白模·成片', '画面 2'].map((n) => lookOf(t(n)))).toEqual(['broll', 'broll', 'broll'])
  expect(['特效', '动效画面', '悬浮画面', '抠像', '3D'].map((n) => lookOf(t(n)))).toEqual(['fx', 'fx', 'fx', 'fx', 'fx'])
  expect(lookOf(t('转场'))).toBe('trans')
  expect(lookOf(t('大字'))).toBe('title')
  expect(lookOf(t('音效', { kind: 'audio' }))).toBe('sfx')
  expect(lookOf(t('配音', { kind: 'audio' }))).toBe('voice')
  expect(lookOf(t('随便', { kind: 'audio', music: true }))).toBe('music')
})

test('a new name wins over the id', () => {
  expect(lookOf(t('叠加', { id: 'fx' }))).toBe('fx')
  expect(lookOf(t('B-roll 2', { id: 'fx' }))).toBe('broll')
})

test('a text track is captions when most of it is', () => {
  const c = (style?: string) => ({ id: style ?? 'x', type: 'text' as const, text: '字', start: 0, dur: 1, style })
  expect(lookOf(t('文字', { kind: 'text', clips: [c(), c('caption-en'), c('title')] }))).toBe('caption')
  expect(lookOf(t('字幕', { kind: 'text', clips: [c('title')] }))).toBe('title')
  expect(lookOf(t('字幕', { kind: 'text' }))).toBe('caption')
})
