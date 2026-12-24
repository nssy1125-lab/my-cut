import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { newProject } from '../shared/model'
import { count, lacking } from '../shared/needs'
import { needsOf } from './asks'
import { intake } from './intake'
import { probe } from './media'
import { tool } from './os'

describe('what a style needs', () => {
  it('reads style.json, and takes a bad or missing one as talking film', () => {
    expect(needsOf('')).toEqual({ input: 'talk', size: '1080x1920' })
    expect(needsOf('\uFEFF{"input":"clips","size":"1920x1080","need":"15 段横片","min":{"video":15}}')).toEqual({ input: 'clips', size: '1920x1080', need: '15 段横片', min: { video: 15 } })
    expect(needsOf('{"input":"film","size":"big"}')).toEqual({ input: 'talk', size: '1080x1920' })
  })
  it('says in one line what is missing', () => {
    const talk = { input: 'talk' as const, size: '' }
    expect(lacking(talk, count(['a.mp4']))).toBeUndefined()
    expect(lacking(talk, count(['a.m4a', 'b.jpg']))).toContain('影片')
    expect(lacking({ ...talk, min: { image: 3 } }, count(['a.mp4', 'b.jpg']))).toContain('现在只有 1 张')
    expect(lacking({ input: 'voice', size: '' }, count(['a.m4a']))).toBeUndefined()
    expect(lacking({ input: 'voice', size: '' }, count(['b.jpg']))).toContain('录音')
    expect(lacking({ input: 'clips', size: '', min: { video: 15 } }, count(['a.mov']))).toContain('15 段')
  })
})

const ffmpeg = tool('ffmpeg')
describe.skipIf(!ffmpeg || !tool('ffprobe'))('intake', () => {
  const src = mkdtempSync(path.join(os.tmpdir(), 'mycut-in-'))
  const make = (name: string, args: string[]) => {
    const f = path.join(src, name)
    execFileSync(ffmpeg!, ['-v', 'error', '-y', ...args, f])
    return f
  }
  const sound = ['-f', 'lavfi', '-i', 'sine=d=2']
  const film = ['-f', 'lavfi', '-i', 'testsrc=s=320x180:d=1', '-pix_fmt', 'yuv420p']
  const dir = () => {
    const d = mkdtempSync(path.join(os.tmpdir(), 'mycut-p-'))
    mkdirSync(path.join(d, '.cut'))
    return d
  }
  it('makes a recording into a black film of the same length, and keeps photos off the timeline', async () => {
    const d = dir()
    const p = await intake(d, newProject('a'), { input: 'voice', size: '1080x1920' }, [make('talk.m4a', sound), make('pic.jpg', ['-f', 'lavfi', '-i', 'color=red:s=64x64', '-frames:v', '1'])])
    const main = p.tracks.find((t) => t.main)!.clips
    expect(main).toHaveLength(1)
    expect((main[0] as { voice?: object }).voice).toBeUndefined() // the voice effects are his to switch on
    const made = await probe(path.join(d, 'media', 'talk.mp4'))
    expect([made.kind, made.width, made.height, made.hasAudio]).toEqual(['video', 1080, 1920, true])
    expect(Math.abs(made.dur - 2)).toBeLessThan(0.15)
    expect(existsSync(path.join(d, 'photos', 'pic.jpg'))).toBe(true)
  })
  it('copies clips into clips/ and leaves the timeline to the style', async () => {
    const d = dir()
    const p = await intake(d, newProject('b', { width: 1920, height: 1080 }), { input: 'clips', size: '1920x1080' }, [make('我的 一.mp4', film), make('two.mov', film)])
    expect(p.tracks.find((t) => t.main)!.clips).toHaveLength(0)
    expect(['c01.mp4', 'c02.mov'].every((f) => existsSync(path.join(d, 'clips', f)))).toBe(true)
    expect(Object.values(p.assets).map((a) => a.path).sort()).toEqual([path.join('clips', 'c01.mp4'), path.join('clips', 'c02.mov')])
  })
})
