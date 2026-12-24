import { describe, expect, it } from 'vitest'
import { voiceTalking, type MediaClip, type Project } from './model'
import { baked, bakeKey, filters, hasVoice, TALKING, TIMBRES } from './voice'

describe('voice', () => {
  it('keeps only what ffmpeg does, checked and rounded', () => {
    expect(baked(undefined)).toBeNull()
    expect(baked({ pan: 40, effect: 'echo' })).toBeNull()
    expect(baked({ denoise: 47, pitch: 30, timbre: 'nope', enhance: 0 })).toEqual({ denoise: 50, pitch: 12 })
    expect(baked({ timbre: 'robot', even: true })).toEqual({ even: true, timbre: 'robot' })
    expect(baked({ timbre: "x';rm" })).toBeNull()
  })
  it('names the same sound the same way', () => {
    expect(bakeKey(baked({ pitch: 3, denoise: 20 }))).toBe(bakeKey(baked({ denoise: 20, pitch: 3 })))
    expect(bakeKey(null)).toBe('')
  })
  it('keeps the length the speed says when the pitch moves', () => {
    expect(filters(1, null)).toBe('anull')
    expect(filters(2, null)).toBe('atempo=2')
    const f = filters(1, { pitch: 12 })
    expect(f).toContain('asetrate=96000')
    expect(f).toContain('atempo=0.5')
    expect(filters(1, { timbre: 'chipmunk', pitch: 12 })).toContain('asetrate=192000')
  })
  it('bakes 人声美化 and 人声增强 apart, in that order', () => {
    expect(baked({ boost: 102, enhance: 73 })).toEqual({ enhance: 75, boost: 100 })
    expect(bakeKey(baked({ boost: 100, enhance: 75 }))).toBe('enhance75-boost100')
    const f = filters(1, { enhance: 75, boost: 100 })
    expect(f.indexOf('acompressor')).toBeLessThan(f.indexOf('flanger'))
    expect(filters(1, { enhance: 75 })).not.toContain('flanger')
  })
  it('knows when nothing is set', () => {
    expect(hasVoice({ channels: 'stereo', pan: 0 })).toBe(false)
    expect(hasVoice({ effect: 'echo' })).toBe(true)
  })
  it('has unique timbres', () => expect(new Set(TIMBRES.map((t) => t.id)).size).toBe(TIMBRES.length))
})

it('switches 人声美化 and 人声增强 on for talking clips only, and leaves a chosen strength', () => {
  const clip = (id: string, asset: string, more = {}) => ({ id, type: 'media', asset, start: 0, in: 0, dur: 1, ...more })
  const p = {
    assets: { talk: { speech: true }, broll: {} },
    tracks: [
      { id: 'main', clips: [clip('a', 'talk'), clip('b', 'talk', { voice: { enhance: 40, pan: 20 } }), clip('c', 'broll')] },
      { id: 'music', music: true, clips: [clip('m', 'talk')] },
    ],
  } as never
  const voices = (x: Project) => x.tracks.flatMap((t) => t.clips.map((c) => (c as MediaClip).voice))
  const on = voiceTalking(p, TALKING, ['talk', 'broll'], true)
  expect(voices(on)).toEqual([{ enhance: 75, boost: 100 }, { enhance: 40, pan: 20 }, undefined, undefined])
  expect(voices(voiceTalking(on, { enhance: 0 }))).toEqual([{ boost: 100 }, { pan: 20 }, undefined, undefined])
})
