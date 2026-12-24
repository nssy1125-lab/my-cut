// A zip read by hand: Chinese names survive (also the ones Windows packs without
// saying how), and no path inside can reach outside the folder it is put into.

import { mkdir, open, writeFile, type FileHandle } from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import { Refused } from './store'

export interface Entry {
  /** with forward slashes; a folder ends in one */
  name: string
  method: number
  flags: number
  crc: number
  packed: number
  size: number
  at: number
  link: boolean
}

export const MAX_FILES = 20000
export const MAX_BYTES = 2e9

/** what the system adds by itself and nobody wants */
export const junk = (name: string) => name.split('/').some((s) => s === '__MACOSX' || s === '.DS_Store' || s === '.git' || s === 'node_modules' || s === 'Thumbs.db' || s.startsWith('._'))

async function take(f: FileHandle, at: number, n: number): Promise<Buffer> {
  const b = Buffer.alloc(n)
  const { bytesRead } = await f.read(b, 0, n, at)
  if (bytesRead !== n) throw new Refused('这个 zip 坏了（没有下载完？），重新下载一次')
  return b
}

function nameOf(raw: Buffer, flags: number, extra: Buffer): string {
  if (flags & 0x800) return raw.toString('utf8')
  for (let o = 0; o + 4 <= extra.length; o += 4 + extra.readUInt16LE(o + 2)) if (extra.readUInt16LE(o) === 0x7075) return extra.subarray(o + 9, o + 4 + extra.readUInt16LE(o + 2)).toString('utf8')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw)
  } catch {
    return new TextDecoder('gbk').decode(raw)
  }
}

export async function entries(file: string): Promise<Entry[]> {
  const f = await open(file, 'r')
  try {
    const { size } = await f.stat()
    const tail = await take(f, Math.max(0, size - 65557), Math.min(size, 65557))
    let end = tail.length - 22
    while (end >= 0 && tail.readUInt32LE(end) !== 0x06054b50) end--
    if (end < 0) throw new Refused('这不是 zip，或者没有下载完，重新下载一次')
    let count = tail.readUInt16LE(end + 10)
    let length = tail.readUInt32LE(end + 12)
    let start = tail.readUInt32LE(end + 16)
    if ((count === 0xffff || length === 0xffffffff || start === 0xffffffff) && end >= 20 && tail.readUInt32LE(end - 20) === 0x07064b50) {
      const far = await take(f, Number(tail.readBigUInt64LE(end - 12)), 56)
      count = Number(far.readBigUInt64LE(32))
      length = Number(far.readBigUInt64LE(40))
      start = Number(far.readBigUInt64LE(48))
    }
    if (count > MAX_FILES || length > 64e6) throw new Refused('这个 zip 里面档案太多，不像风格包')
    const dir = await take(f, start, length)
    const out: Entry[] = []
    for (let o = 0; out.length < count; ) {
      if (o + 46 > dir.length || dir.readUInt32LE(o) !== 0x02014b50) throw new Refused('这个 zip 坏了，重新下载一次')
      const [n, e, c] = [dir.readUInt16LE(o + 28), dir.readUInt16LE(o + 30), dir.readUInt16LE(o + 32)]
      const flags = dir.readUInt16LE(o + 8)
      const extra = dir.subarray(o + 46 + n, o + 46 + n + e)
      let packed = dir.readUInt32LE(o + 20)
      let full = dir.readUInt32LE(o + 24)
      let at = dir.readUInt32LE(o + 42)
      // too large for the old fields: they are in the extra one, in this order
      for (let x = 0; x + 4 <= extra.length; x += 4 + extra.readUInt16LE(x + 2)) {
        if (extra.readUInt16LE(x) !== 1) continue
        let p = x + 4
        const next = () => Number(extra.readBigUInt64LE((p += 8) - 8))
        if (full === 0xffffffff) full = next()
        if (packed === 0xffffffff) packed = next()
        if (at === 0xffffffff) at = next()
      }
      out.push({
        name: nameOf(dir.subarray(o + 46, o + 46 + n), flags, extra).replaceAll('\\', '/').normalize('NFC'),
        method: dir.readUInt16LE(o + 10),
        flags,
        crc: dir.readUInt32LE(o + 16),
        packed,
        size: full,
        at,
        link: ((dir.readUInt32LE(o + 38) >>> 16) & 0o170000) === 0o120000,
      })
      o += 46 + n + e + c
    }
    return out
  } finally {
    await f.close()
  }
}

/** one part of a path, as every system takes it */
export const safePart = (s: string) => {
  const clean = s.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? `_${clean}` : clean
}

/** put everything into `into`; a path that tries to leave it stops the whole thing before anything is written */
export async function unzip(file: string, into: string): Promise<void> {
  const list = (await entries(file)).filter((e) => !e.link && !junk(e.name))
  let total = 0
  const plan = list.map((e) => {
    const parts = e.name.split('/').filter((s) => s !== '' && s !== '.')
    if (e.name.startsWith('/') || /^[a-z]:/i.test(e.name) || parts.includes('..')) throw new Refused('这个 zip 里面有想跑到别的文件夹的路径，很可能有问题，没有装')
    if (e.flags & 1) throw new Refused('这个 zip 有密码，打不开')
    if (e.method !== 0 && e.method !== 8) throw new Refused('这个 zip 的压缩方式打不开，解压后把文件夹拖进来')
    total += e.size
    if (total > MAX_BYTES) throw new Refused('这个 zip 解开超过 2 GB，不像风格包')
    return { e, to: path.join(into, ...parts.map(safePart).filter(Boolean)) }
  })
  const f = await open(file, 'r')
  try {
    for (const { e, to } of plan) {
      if (to === path.join(into)) continue
      if (e.name.endsWith('/')) {
        await mkdir(to, { recursive: true })
        continue
      }
      const head = await take(f, e.at, 30)
      const raw = await take(f, e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), e.packed)
      let data: Buffer
      try {
        data = e.method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: e.size + 1 })
      } catch {
        throw new Refused('这个 zip 坏了，重新下载一次')
      }
      if (data.length !== e.size || zlib.crc32(data) !== e.crc) throw new Refused('这个 zip 坏了，重新下载一次')
      await mkdir(path.dirname(to), { recursive: true })
      await writeFile(to, data)
    }
  } finally {
    await f.close()
  }
}
