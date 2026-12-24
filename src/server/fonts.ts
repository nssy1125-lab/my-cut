// Font files that come with the app and in the folders the user named, with the family name written inside.

import { open, readdir } from 'node:fs/promises'
import path from 'node:path'
import { STYLES } from './cards'
import { config } from './store'

export interface Font {
  family: string
  /** CSS weight: one number, or a range for a variable font */
  weight: string
  italic: boolean
  file: string
}

async function factsOf(file: string): Promise<{ family: string | null; weight: string; italic: boolean }> {
  const facts = { family: null as string | null, weight: '400', italic: false }
  const h = await open(file, 'r')
  try {
    const read = async (pos: number, len: number) => {
      const b = Buffer.alloc(len)
      await h.read(b, 0, len, pos)
      return b
    }
    const head = await read(0, 12)
    const tables = await read(12, head.readUInt16BE(4) * 16)
    for (let o = 0; o + 16 <= tables.length; o += 16) {
      const tag = tables.toString('latin1', o, o + 4)
      if (tag === 'fvar') facts.weight = '100 900'
      if (tag === 'OS/2') {
        const os2 = await read(tables.readUInt32BE(o + 8), 64)
        if (facts.weight === '400') facts.weight = String(os2.readUInt16BE(4) || 400)
        facts.italic = !!(os2.readUInt16BE(62) & 1)
      }
      if (tag !== 'name') continue
      const t = await read(tables.readUInt32BE(o + 8), tables.readUInt32BE(o + 12))
      const strings = t.readUInt16BE(4)
      let best: { score: number; name: string } | null = null
      for (let i = 0; i < t.readUInt16BE(2); i++) {
        const r = 6 + i * 12
        const [platform, , lang, id, len, off] = [0, 2, 4, 6, 8, 10].map((x) => t.readUInt16BE(r + x))
        if (platform !== 3 || (id !== 1 && id !== 16)) continue
        const name = Buffer.from(t.subarray(strings + off, strings + off + len)).swap16().toString('utf16le')
        // the English name of the typographic family
        const score = (id === 16 ? 2 : 0) + (lang === 0x409 ? 1 : 0)
        if (!best || score > best.score) best = { score, name }
      }
      facts.family = best?.name ?? null
    }
    return facts
  } catch {
    return facts
  } finally {
    await h.close()
  }
}

let cache: { key: string; fonts: Font[] } | null = null

/** a style was replaced in the same folder: read the font files again */
export const forgetFonts = () => void (cache = null)

export async function fonts(): Promise<Font[]> {
  const dirs = [...config().fonts, STYLES]
  const key = dirs.join('\0')
  if (cache?.key === key) return cache.fonts
  const out: Font[] = []
  const walk = async (d: string, depth: number) => {
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      const f = path.join(d, e.name)
      if (e.isDirectory() && depth < 3) await walk(f, depth + 1)
      else if (/\.(ttf|otf)$/i.test(e.name)) {
        const { family, weight, italic } = await factsOf(f)
        out.push({ family: family ?? path.parse(e.name).name, weight, italic, file: f })
      }
    }
  }
  for (const d of dirs) await walk(d, 0)
  cache = { key, fonts: out }
  return out
}
