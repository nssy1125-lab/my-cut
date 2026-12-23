import { readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

const SOUNDS = path.join(__dirname, '../../sounds')

it('knows what every built-in sound is, and has one for every layer a style asks for', async () => {
  const { kindOf } = await import(path.join(SOUNDS, 'auto/sound.mjs'))
  const { PEAK, STYLES, layers } = await import(path.join(SOUNDS, 'auto/recipes.mjs'))
  const files = readdirSync(path.join(SOUNDS, 'sfx')).filter((f) => f.endsWith('.mp3'))
  const have = new Set(files.map(kindOf))
  expect(files.filter((f) => !kindOf(f))).toEqual([])
  for (const [style, table] of Object.entries(STYLES) as [string, Record<string, string[]>][])
    for (const key of Object.keys(table)) {
      const [card, kind] = key.includes(':') ? key.split(':') : ['', key]
      for (const l of layers(style, card, kind).list.flat()) {
        expect(PEAK[l.k], `${style} ${key} ${l.k}`).toBeTypeOf('number')
        expect(have.has(l.k), `${style} ${key} ${l.k}`).toBe(true)
      }
    }
})
