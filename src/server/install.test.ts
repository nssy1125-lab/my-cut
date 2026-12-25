import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'

// the settings of whoever runs the tests are not touched
const HOME = vi.hoisted(() => {
  const at = `${process.env.TMPDIR ?? process.env.TEMP ?? '/tmp'}/mycut-test-home-${process.pid}`
  process.env.MYCUT_HOME = at
  return at
})

import { listStyles, otherNote, skillOf } from './asks'
import { install, told } from './install'
import { config, saveConfig } from './store'

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'mycut-install-'))

type Part = { name: string | Buffer; data?: string; utf8?: boolean; mode?: number; stored?: boolean }
/** a zip the way another program might write it */
function zip(parts: Part[]): Buffer {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let at = 0
  for (const p of parts) {
    const name = typeof p.name === 'string' ? Buffer.from(p.name) : p.name
    const raw = Buffer.from(p.data ?? '')
    const data = p.stored ? raw : zlib.deflateRawSync(raw)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(p.utf8 ? 0x800 : 0, 6)
    head.writeUInt16LE(p.stored ? 0 : 8, 8)
    head.writeUInt32LE(zlib.crc32(raw), 14)
    head.writeUInt32LE(data.length, 18)
    head.writeUInt32LE(raw.length, 22)
    head.writeUInt16LE(name.length, 26)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0)
    head.copy(dir, 8, 6, 30)
    dir.writeUInt16LE(name.length, 28)
    dir.writeUInt32LE(((p.mode ?? 0o100644) << 16) >>> 0, 38)
    dir.writeUInt32LE(at, 42)
    local.push(head, name, data)
    central.push(dir, name)
    at += 30 + name.length + data.length
  }
  const size = central.reduce((n, b) => n + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(parts.length, 8)
  end.writeUInt16LE(parts.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...local, ...central, end])
}
const save = (name: string, parts: Part[]) => {
  const f = path.join(tmp(), name)
  writeFileSync(f, zip(parts))
  return f
}
const pack = (top: string, version = '一'): Part[] => [
  { name: `${top}先看这个.md`, data: '# 上课用', utf8: true },
  { name: `${top}collage/README.md`, data: `# 风格 1：精简字幕\n\n版本${version}`, utf8: true },
  { name: `${top}collage/style.json`, data: '{"input":"talk"}' },
  { name: `${top}collage/demo.mp4`, data: 'video' },
  { name: `${top}collage/fonts/A.ttf`, data: 'font' },
  { name: `${top}collage/图片/中文名.txt`, data: '好', utf8: true },
  { name: `__MACOSX/${top}collage/._README.md`, data: 'junk' },
  { name: `${top}white-card/README.md`, data: '# 风格 9：生活vlog踩点', utf8: true },
  { name: `${top}white-card/make.mjs`, data: 'throw new Error("never run")' },
]

describe('installing style packs', () => {
  it('leaves the styles that come with the app alone', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mycut-own-'))
    mkdirSync(path.join(dir, 'lifestyle'))
    writeFileSync(path.join(dir, 'lifestyle', 'README.md'), '# 风格 9：生活vlog踩点\n')
    writeFileSync(path.join(dir, 'lifestyle', 'make.mjs'), '')
    const r = await install([dir], { target: path.join(dir, 'styles'), folders: [], replace: true })
    expect(r.installed).toEqual([])
    expect(r.problems.join()).toContain('本来就有')
  })
  it('takes a wrapped zip, registers fonts beside the ones there, and asks before replacing', async () => {
    const target = path.join(tmp(), '我的 剪辑', 'styles')
    const mine = tmp()
    await saveConfig({ fonts: [mine] })
    const first = await install([save('ai-edit-styles-class.zip', pack('ai-edit-styles-class/'))], { target, folders: [target] })
    expect(first.problems).toEqual([])
    expect(first.installed.map((x) => x.id)).toEqual(['collage', 'white-card'])
    expect(readFileSync(path.join(target, 'collage', '图片', '中文名.txt'), 'utf8')).toBe('好')
    expect(existsSync(path.join(target, 'collage', '._README.md'))).toBe(false)
    expect(config().fonts).toEqual([mine, path.join(target, 'collage', 'fonts')])
    const shown = await listStyles([target])
    expect(shown.map((s) => s.name)).toEqual(['风格 1：精简字幕', '风格 9：生活vlog踩点'])
    expect(shown[0].demo).toBe(path.join(target, 'collage', 'demo.mp4'))

    const again = await install([save('same.zip', pack(''))], { target, folders: [target] })
    expect([again.installed.length, again.same.length, again.exists.length]).toEqual([0, 2, 0])

    const newer = save('newer.zip', pack('', '二'))
    const asked = await install([newer], { target, folders: [target] })
    expect(asked.exists.map((x) => x.id)).toEqual(['collage'])
    expect(readFileSync(path.join(target, 'collage', 'README.md'), 'utf8')).toContain('版本一')

    const swapped = await install([newer], { target, folders: [target], replace: ['collage'] })
    expect(swapped.installed.map((x) => x.id)).toEqual(['collage'])
    expect(readFileSync(path.join(target, 'collage', 'README.md'), 'utf8')).toContain('版本二')
    expect(readFileSync(path.join(swapped.backups[0], 'README.md'), 'utf8')).toContain('版本一')
    expect(path.dirname(swapped.backups[0])).toBe(path.join(path.dirname(target), 'styles-backup'))
    expect(readdirSync(target)).toEqual(['collage', 'white-card'])
    expect(config().fonts).toEqual([mine, path.join(target, 'collage', 'fonts')])
  })

  it('reads the Chinese names a Windows zip writes without saying so', async () => {
    const target = tmp()
    // 风格/说明.txt in GBK
    const gbk = Buffer.concat([Buffer.from('a/'), Buffer.from([0xcb, 0xb5, 0xc3, 0xf7]), Buffer.from('.txt')])
    const r = await install([save('gbk.zip', [{ name: 'a/README.md', data: '# 风格 X' }, { name: 'a/style.json', data: '{}' }, { name: gbk, data: 'ok' }])], { target, folders: [target] })
    expect(r.problems).toEqual([])
    expect(existsSync(path.join(target, 'a', '说明.txt'))).toBe(true)
  })

  it('writes nothing when a path tries to get out, and leaves links behind', async () => {
    const target = path.join(tmp(), 'styles')
    for (const bad of ['../out.txt', '/out.txt', 'a/../../out.txt', 'C:/out.txt', '..\\out.txt']) {
      const r = await install([save('bad.zip', [{ name: 'a/README.md', data: '# 风格 X' }, { name: 'a/style.json', data: '{}' }, { name: bad, data: 'x' }])], { target, folders: [target] })
      expect(r.installed).toEqual([])
      expect(r.problems[0]).toContain('跑到别的文件夹')
      expect(existsSync(target)).toBe(false)
    }
    const linked = await install([save('link.zip', [{ name: 'a/README.md', data: '# 风格 X' }, { name: 'a/style.json', data: '{}' }, { name: 'a/key', data: '/etc/passwd', mode: 0o120777 }])], { target, folders: [target] })
    expect(linked.installed).toHaveLength(1)
    expect(existsSync(path.join(target, 'a', 'key'))).toBe(false)
  })

  it('says plainly what is not a pack, and takes what else was given', async () => {
    const target = tmp()
    const folder = tmp()
    writeFileSync(path.join(folder, 'notes.txt'), 'x')
    const good = path.join(tmp(), '下载 的包', 'x')
    mkdirSync(path.join(good, 'collage'), { recursive: true })
    writeFileSync(path.join(good, 'collage', 'README.md'), '# 风格 6：红纸拼贴')
    if (process.platform !== 'win32') symlinkSync('/etc/hosts', path.join(good, 'collage', 'hosts'))
    const r = await install([save('photos.zip', [{ name: 'a.jpg', data: 'x' }]), folder, path.join(folder, 'notes.txt'), good], { target, folders: [target] })
    expect(r.installed.map((x) => x.id)).toEqual(['collage'])
    expect(r.problems).toHaveLength(3)
    expect(told(r)).toContain('装好了：「风格 6：红纸拼贴」')
    expect(existsSync(path.join(target, 'collage', 'hosts'))).toBe(false)
  })

  it('takes a skill from somebody else and says it is one', async () => {
    const target = tmp()
    const skill = '---\nname: hook-editor\ndescription: >\n  专门剪开头三秒。\n  其他照常。\n---\n# 开头剪辑法\n\n内文'
    const r = await install([save('repo-main.zip', [{ name: 'repo-main/SKILL.md', data: skill, utf8: true }, { name: 'repo-main/run.sh', data: 'echo never' }])], { target, folders: [target] })
    expect(r.installed).toMatchObject([{ id: 'hook-editor', name: '开头剪辑法', other: true }])
    const [s] = await listStyles([target])
    expect(s).toMatchObject({ id: 'hook-editor', name: '开头剪辑法', fit: '专门剪开头三秒', other: true, page: path.join(target, 'hook-editor', 'SKILL.md') })
    expect(otherNote(s.page.replace(/SKILL\.md$/, ''))).toContain('不要运行')
    writeFileSync(path.join(target, 'hook-editor', 'MYCUT.md'), '# 做法')
    expect((await listStyles([target]))[0].page).toBe(path.join(target, 'hook-editor', 'MYCUT.md'))
    expect(skillOf('f', '没有开头\n\n第二段')).toMatchObject({ name: 'f', fit: '没有开头' })
  })

  it('finds styles that were copied in still inside their wrapper', async () => {
    const styles = tmp()
    for (const id of ['collage', 'red-glass']) {
      mkdirSync(path.join(styles, 'ai-edit-styles-class', id), { recursive: true })
      writeFileSync(path.join(styles, 'ai-edit-styles-class', id, 'README.md'), `# ${id}`)
    }
    expect((await listStyles([styles])).map((s) => s.id)).toEqual(['collage', 'red-glass'])
  })
})

describe('the home of the tests', () => {
  it('is not the real one', () => expect(HOME).toContain('mycut-test-home'))
})
