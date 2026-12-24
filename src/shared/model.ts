// The project: one JSON file (cut.json) that says which piece of which file plays
// when. Source files are never changed. The UI, the command line and Claude all
// edit this same structure, and every edit here is a pure function.
//
// Times are seconds, always on a whole frame. `start` is on the timeline, `in` is
// in the source file. Positions are in project pixels (1080 x 1920 by default),
// measured from the centre of the picture.

import type { Voice } from './voice'

export interface Word {
  w: string
  s: number
  e: number
}

export interface Asset {
  id: string
  name: string
  kind: 'video' | 'audio' | 'image'
  /** original file: absolute, or relative to the project folder when it is inside it */
  path: string
  dur: number
  width?: number
  height?: number
  hasAudio?: boolean
  alpha?: boolean
  /** somebody talks in it: cut like the picture, and music drops under it */
  speech?: boolean
}

export interface Color {
  /** all -100..100, 0 = untouched; exposure is 亮度 in the panel */
  exposure?: number
  contrast?: number
  saturation?: number
  /** 自然饱和度: the dull colours more than the strong ones */
  vibrance?: number
  temperature?: number
  tint?: number
  highlights?: number
  shadows?: number
  /** the white and black ends */
  whites?: number
  blacks?: number
  /** 光感: brighter or darker overall, the highlights kept */
  lightsense?: number
  /** 0..100 */
  sharpen?: number
  /** 清晰: local contrast in the middle tones */
  clarity?: number
  /** 褪色: lifted blacks and less contrast, as old film */
  fade?: number
  /** -100..100: negative brightens the edges */
  vignette?: number
  /** film grain 0..100, and how coarse it is (0 = fine, 100 = 16mm-coarse; 35 when not set) */
  grain?: number
  grainSize?: number
  /** a red-orange glow around very bright parts, as film has; and how far it reaches (40 when not set) */
  halation?: number
  halationSize?: number
  /** eight colours on their own, -100..100 each: h moves the hue, s the saturation, l the lightness */
  hsl?: Partial<Record<HslColor, { h?: number; s?: number; l?: number }>>
  /** colour wheels, as in DaVinci: shadows, midtones, highlights, everything */
  lift?: Wheel
  gamma?: Wheel
  gain?: Wheel
  offset?: Wheel
  /** how much of the wheels, 0..100 (100 when not set) */
  wheelMix?: number
  /** log wheels: colour pushed into the dark, middle and bright ranges only */
  log?: { shadow?: Wheel; mid?: Wheel; high?: Wheel; offset?: Wheel; mix?: number }
  /** points 0..1 from the dark end to the light end; m = all three channels */
  curves?: { m?: Curve; r?: Curve; g?: Curve; b?: Curve }
  /**
   * hue: around the colour circle, x = hue 0..1 (red at 0); lumSat: x = lightness;
   * satSat, satLum: x = saturation. y 0.5 = untouched.
   */
  hues?: { hue?: Curve; sat?: Curve; lum?: Curve; lumSat?: Curve; satSat?: Curve; satLum?: Curve }
  /** parts switched off in the panel; kept, but not used */
  off?: ColorPart[]
  /** a look: one of the built-in ones, or a .cube file in .cut/luts */
  lut?: { look?: string; file?: string; mix?: number }
  /** one part of the picture only: a colour picked out of it, a shape, or both */
  local?: Local
  /** to look like another clip: each channel × gain + add, before everything else */
  match?: { gain: [number, number, number]; add: [number, number, number] }
}

export type HslColor = 'red' | 'orange' | 'yellow' | 'green' | 'cyan' | 'blue' | 'purple' | 'magenta'
export type ColorPart = 'basic' | 'hsl' | 'curves' | 'hues' | 'wheels' | 'log'

/** x, y: where the dot is in the wheel, -100..100 (right = red, up = yellow-green); l: the ring, darker or lighter */
export interface Wheel {
  x?: number
  y?: number
  l?: number
}

/** [x, y] points, sorted by x */
export type Curve = [number, number][]

export interface Local {
  /** colours near this one: hue 0..360 ± width, saturation and lightness 0..100 */
  key?: { hue: number; width: number; sat?: [number, number]; lum?: [number, number]; soft?: number }
  /** where in the picture, 0..1 of it from the top left: middle and half size */
  shape?: { kind: 'circle' | 'rect'; x: number; y: number; w: number; h: number; soft?: number; rot?: number }
  /** everything except what is picked */
  invert?: boolean
  /** what is done to the part picked out, -100..100 */
  exposure?: number
  contrast?: number
  saturation?: number
  temperature?: number
  tint?: number
  /** turns the colours, -100..100 = -180..180 degrees */
  hue?: number
}

/** what is done to the face in a picture; 0 = untouched. Most go 0..100; the ones that go both ways -100..100 */
export interface Beauty {
  // skin, 0..100
  smooth?: number
  white?: number
  /** one even colour: less red and blotchy */
  even?: number
  /** fuller, lit cheeks and forehead */
  plump?: number
  spots?: number
  /** the lines from the nose to the corners of the mouth */
  lines?: number
  /** dark circles under the eyes */
  circles?: number
  /** sharper detail in the face */
  clear?: number
  /** the skin coloured like this (#rrggbb), this much (0..100, 50 if not set) */
  tone?: string
  toneMix?: number
  // the shape of the face
  fluent?: number
  small?: number
  /** -100 fuller .. 100 slimmer */
  slim?: number
  /** -100 wider .. 100 narrower */
  narrow?: number
  jawline?: number
  jawbone?: number
  cheekbone?: number
  short?: number
  vface?: number
  /** -100 shorter .. 100 longer */
  chin?: number
  /** -100 shorter .. 100 longer: nose to chin, brows to nose, forehead */
  lower?: number
  middle?: number
  upper?: number
  /** -100 higher .. 100 lower */
  hairline?: number
  // eyes, nose, mouth, brows
  /** -100 smaller .. 100 larger */
  eyes?: number
  bright?: number
  /** -100 closer .. 100 further apart */
  eyeDist?: number
  eyeCorner?: number
  /** -100 lower .. 100 higher */
  eyeHeight?: number
  /** -100 .. 100: the outer corners down or up */
  eyeTilt?: number
  /** -100 wider .. 100 slimmer */
  nose?: number
  /** -100 wider .. 100 slimmer: the wings only */
  noseWing?: number
  /** -100 smaller .. 100 larger */
  noseTip?: number
  /** -100 shorter .. 100 longer */
  noseLength?: number
  /** -100 smaller .. 100 larger */
  mouth?: number
  /** -100 lower .. 100 higher */
  mouthHeight?: number
  smile?: number
  /** -100 lower .. 100 higher */
  browHeight?: number
  /** -100 closer .. 100 further apart */
  browDist?: number
  /** -100 .. 100: the outer ends down or up */
  browTilt?: number
  // make-up: a colour (#rrggbb) and how much (0..100, 60 if not set)
  /** the set the colours came from */
  suit?: string
  lip?: string
  lipMix?: number
  blush?: string
  blushMix?: number
  contour?: string
  contourMix?: number
  /** light on the nose, cheekbones, forehead and chin, 0..100 */
  highlight?: number
  /** parts switched off in the panel; kept so they can be switched on again */
  off?: BeautyPart[]
}
export type BeautyPart = 'skin' | 'tone' | 'shape' | 'features' | 'makeup'

export interface MediaClip {
  id: string
  type: 'media'
  asset: string
  start: number
  dur: number
  in: number
  /** 1 = normal */
  speed?: number
  /** dB, 0 = as recorded */
  gain?: number
  muted?: boolean
  fadeIn?: number
  fadeOut?: number
  /** px from the centre */
  x?: number
  y?: number
  /** 1 = fills (cover) or fits (contain) the picture */
  scale?: number
  /** slow zoom: the scale at the end of the clip, multiplied on top of `scale` */
  zoomTo?: number
  rot?: number
  /** 0..1 */
  opacity?: number
  fit?: 'cover' | 'contain'
  /** what is behind a contain clip */
  backdrop?: 'none' | 'blur' | 'black'
  color?: Color
  beauty?: Beauty
  /** what the sound goes through: noise, pitch, a new voice, an effect */
  voice?: Voice
  /** switched off: stays on the timeline, but is not seen or heard */
  off?: boolean
}

export interface TextStyle {
  font?: string
  size?: number
  weight?: number
  italic?: boolean
  color?: string
  /** em */
  spacing?: number
  /** multiple of the font size, for several lines */
  line?: number
  align?: 'left' | 'center' | 'right'
  maxWidth?: number
  stroke?: { color: string; width: number } | null
  /** times: drawn this often on top of itself, for a glow that covers */
  shadow?: { color: string; blur: number; x: number; y: number; times?: number } | null
  box?: { color: string; padX: number; padY: number; radius: number } | null
  /** the highlighted words */
  hlColor?: string
  hlScale?: number
  /** small second line (English) */
  subFont?: string
  subSize?: number
  subColor?: string
  /** px from the first line's centre to the small line's centre */
  subGap?: number
  /** colour of the words that have not been said yet; they light up one after another */
  dim?: string
}

export interface TextClip {
  id: string
  type: 'text'
  /** switched off: stays on the timeline, but is not seen */
  off?: boolean
  text: string
  /** the part of `text` to highlight, copied exactly */
  hl?: string
  /** small second line */
  sub?: string
  start: number
  dur: number
  x?: number
  y?: number
  scale?: number
  rot?: number
  opacity?: number
  fadeIn?: number
  fadeOut?: number
  anim?: 'none' | 'fade' | 'pop' | 'up'
  /** name of a style in project.styles */
  style?: string
  /** this clip only */
  over?: TextStyle
}

/** grades everything below it on the picture, while it lasts (调节图层) */
export interface AdjustClip {
  id: string
  type: 'adjust'
  start: number
  dur: number
  color?: Color
  /** 0..1: how much of the grade */
  opacity?: number
  fadeIn?: number
  fadeOut?: number
  off?: boolean
  name?: string
}

export type Clip = MediaClip | TextClip | AdjustClip

export interface Track {
  id: string
  name: string
  /** video: pictures and films; text: captions and titles; audio: sound only */
  kind: 'video' | 'text' | 'audio'
  /** the track everything hangs on: no gaps are left when something is deleted from it */
  main?: boolean
  /** audio: music, kept in place when the film above is cut, and ducked under speech */
  music?: boolean
  muted?: boolean
  hidden?: boolean
  locked?: boolean
  clips: Clip[]
}

export interface Project {
  app: 'my-cut'
  version: 1
  id: string
  name: string
  width: number
  height: number
  fps: number
  assets: Record<string, Asset>
  /** bottom to top for pictures; audio order does not matter */
  tracks: Track[]
  styles: Record<string, TextStyle & { y?: number; anim?: TextClip['anim'] }>
  audio: {
    /** how much music drops under speech, dB (0 = off) */
    duck: number
    /** loudness of the finished film, LUFS */
    loudness: number
    /** talking is brought to this loudness first (LUFS); without it clips play as recorded */
    voice?: number
    /** the same for music, before it drops under speech */
    bgm?: number
  }
  /** the moment used as the cover, seconds */
  cover?: number
  /** notes on the timeline, from whoever reviews the film */
  notes: { id: string; t: number; text: string; done?: boolean }[]
}

export const MIN_FRAMES = 2

export const uid = (p = 'c') => p + Math.random().toString(36).slice(2, 9)
export const frame = (p: Pick<Project, 'fps'>, t: number) => Math.round(t * p.fps)
/** snap to a whole frame */
export const q = (p: Pick<Project, 'fps'>, t: number) => +(Math.round(t * p.fps) / p.fps).toFixed(5)
export const end = (c: Clip) => c.start + c.dur
export const isMedia = (c: Clip): c is MediaClip => c.type === 'media'
export const isText = (c: Clip): c is TextClip => c.type === 'text'
export const isAdjust = (c: Clip): c is AdjustClip => c.type === 'adjust'
export const speedOf = (c: Clip) => (isMedia(c) ? (c.speed ?? 1) : 1)
const EPS = 1e-4

export const CAPTION_STYLE = 'caption'
/** captions over a white screen recording */
export const ON_WHITE = 'caption-on-white'

export const DEFAULT_STYLES: Project['styles'] = {
  caption: {
    font: 'PingFang SC',
    size: 80,
    weight: 600,
    color: '#FFFFFF',
    spacing: -0.02,
    maxWidth: 640,
    shadow: { color: 'rgba(0,0,0,0.8)', blur: 8, x: 4, y: 4 },
    hlColor: '#B4E600',
    hlScale: 1.18,
    subFont: 'Inter, Helvetica Neue',
    subSize: 40,
    subColor: '#FFFFFF',
    subGap: 82,
    y: 370,
    anim: 'none',
  },
  title: {
    font: 'PingFang SC',
    size: 150,
    weight: 800,
    color: '#FFFFFF',
    spacing: -0.03,
    maxWidth: 860,
    shadow: { color: 'rgba(0,0,0,0.55)', blur: 22, x: 0, y: 8 },
    hlColor: '#B4E600',
    hlScale: 1,
    subSize: 54,
    subGap: 130,
    y: -420,
    anim: 'pop',
  },
  label: {
    font: 'PingFang SC',
    size: 60,
    weight: 600,
    color: '#111111',
    maxWidth: 860,
    box: { color: '#B4E600', padX: 34, padY: 18, radius: 22 },
    hlColor: '#111111',
    hlScale: 1,
    subSize: 34,
    subGap: 76,
    y: -300,
    anim: 'up',
  },
}

/** whole sets of text styles to choose from */
export const LOOKS: Record<string, { name: string; styles: Project['styles'] }> = {
  default: { name: '默认', styles: DEFAULT_STYLES },
  'style-2': {
    name: '风格 2',
    styles: {
      caption: { font: 'Noto Serif CJK SC', size: 54, weight: 600, color: '#F2F0EA', dim: '#7C7C7C', spacing: 0, line: 1.3, maxWidth: 600, stroke: null, shadow: null, box: { color: 'rgba(12,12,12,0.9)', padX: 18, padY: 4, radius: 4 }, hlColor: '#B4E600', hlScale: 1, subFont: 'DM Mono', subSize: 28, subColor: '#F2F0EA', subGap: 74, y: 370, anim: 'none' },
      [ON_WHITE]: { font: 'Noto Serif CJK SC', size: 54, weight: 600, color: '#F2F0EA', dim: '#8A8A8A', spacing: 0, line: 1.3, maxWidth: 600, stroke: null, shadow: null, box: { color: 'rgba(12,12,12,0.95)', padX: 18, padY: 4, radius: 4 }, hlColor: '#B4E600', hlScale: 1, subFont: 'DM Mono', subSize: 28, subColor: '#111111', subGap: 74, y: 370, anim: 'none' },
      title: { font: 'Noto Serif CJK SC', size: 190, weight: 600, color: '#F2F0EA', spacing: -0.01, line: 1.12, maxWidth: 860, stroke: null, shadow: { color: 'rgba(0,0,0,0.5)', blur: 26, x: 0, y: 6 }, box: null, hlColor: '#B4E600', hlScale: 1, subFont: 'Instrument Serif', subSize: 90, subColor: '#B4E600', subGap: 150, y: -480, anim: 'up' },
      label: { font: 'Noto Serif CJK SC', size: 60, weight: 600, color: '#111111', spacing: 0, maxWidth: 800, stroke: null, shadow: null, box: { color: '#F2F0EA', padX: 30, padY: 10, radius: 6 }, hlColor: '#6E8F00', hlScale: 1, subFont: 'DM Mono', subSize: 28, subColor: '#F2F0EA', subGap: 76, y: -300, anim: 'up' },
      cta: { font: 'Anton', size: 250, weight: 400, color: '#B4E600', spacing: 0, maxWidth: 640, stroke: null, shadow: { color: 'rgba(0,0,0,0.55)', blur: 26, x: 0, y: 6 }, box: null, hlColor: '#B4E600', hlScale: 1, subFont: 'Noto Serif CJK SC', subSize: 56, subColor: '#F2F0EA', subGap: -190, y: 330, anim: 'pop' },
    },
  },
}

/** what lights up together: a Chinese character, or a whole latin word */
export const beats = (text: string) => [...text.matchAll(/[A-Za-z0-9'’.%@#&+-]+|[^\s]/gu)].map((m) => m.index)

/** give a project another set of text styles; styles it added itself stay */
export function setLook(p: Project, id: string): Project {
  const look = LOOKS[id]
  if (!look) return p
  const { caption: _c, [ON_WHITE]: _w, title: _t, label: _l, cta: _e, ...own } = p.styles
  return { ...p, styles: { ...own, ...allStyles({ styles: structuredClone(look.styles) }) } }
}

/** the project's styles plus the ones it has not got yet, made from its caption */
export function allStyles(p: Pick<Project, 'styles'>): Project['styles'] {
  const cap = p.styles.caption ?? DEFAULT_STYLES.caption
  return {
    ...DEFAULT_STYLES,
    [ON_WHITE]: { ...cap, color: '#111111', hlColor: '#6E8F00', subColor: '#111111', shadow: { color: 'rgba(255,255,255,0.95)', blur: 10, x: 0, y: 0, times: 3 } },
    cta: { font: cap.font, size: 214, weight: cap.weight, color: '#B4E600', spacing: -0.04, maxWidth: 640, stroke: { color: '#B4E600', width: 1.5 }, shadow: { color: 'rgba(0,0,0,0.8)', blur: 7, x: 4, y: 4 }, hlColor: '#B4E600', hlScale: 1, subFont: cap.font, subSize: 56, subColor: '#FFFFFF', subGap: -147, y: 405, anim: 'none' },
    ...p.styles,
  }
}

/** what Instagram and Facebook put over a 9:16 film, in project pixels */
export function safeZones(p: Pick<Project, 'width' | 'height'>): { name: string; l: number; t: number; r: number; b: number }[] {
  if (Math.abs(p.width / p.height - 9 / 16) > 0.01) return []
  const k = p.width / 1080
  return (
    [
      ['顶部标题栏', 0, 0, 1080, 290],
      ['底部帐号和文案', 0, 1450, 1080, 1920],
      ['左边（长屏手机会裁掉）', 0, 0, 110, 1920],
      ['右边（长屏手机会裁掉）', 970, 0, 1080, 1920],
      ['右边的按钮', 860, 880, 970, 1450],
    ] as const
  ).map(([name, l, t, r, b]) => ({ name, l: l * k, t: t * k, r: r * k, b: b * k }))
}

export function newProject(name: string, o: { width?: number; height?: number; fps?: number } = {}): Project {
  return {
    app: 'my-cut',
    version: 1,
    id: uid('p'),
    name,
    width: o.width ?? 1080,
    height: o.height ?? 1920,
    fps: o.fps ?? 30,
    assets: {},
    tracks: [
      { id: 'main', name: '主画面', kind: 'video', main: true, clips: [] },
      { id: 'broll', name: 'B-roll', kind: 'video', clips: [] },
      { id: 'captions', name: '字幕', kind: 'text', clips: [] },
      { id: 'titles', name: '大字', kind: 'text', clips: [] },
      { id: 'sfx', name: '音效', kind: 'audio', clips: [] },
      { id: 'music', name: '音乐', kind: 'audio', music: true, clips: [] },
    ],
    styles: allStyles({ styles: structuredClone(DEFAULT_STYLES) }),
    audio: { duck: 6.3, loudness: -14, voice: -14, bgm: -19.4 },
    notes: [],
  }
}

/** where the film ends: the last picture or caption; sound alone does not make it longer unless there is nothing else */
export function duration(p: Project): number {
  let pic = 0
  let snd = 0
  for (const t of p.tracks) for (const c of t.clips) t.kind === 'audio' ? (snd = Math.max(snd, end(c))) : (pic = Math.max(pic, end(c)))
  const main = p.tracks.find((t) => t.main)
  const mainEnd = main?.clips.reduce((m, c) => Math.max(m, end(c)), 0) ?? 0
  return mainEnd || pic || snd
}

export function findClip(p: Project, id: string): { track: Track; clip: Clip } | null {
  for (const track of p.tracks) {
    const clip = track.clips.find((c) => c.id === id)
    if (clip) return { track, clip }
  }
  return null
}

const sorted = (clips: Clip[]) => [...clips].sort((a, b) => a.start - b.start)
const withTrack = (p: Project, id: string, f: (t: Track) => Track): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? f(t) : t)) })

/** the part of a clip from a to b (timeline seconds); keeps the source in step */
export function slice(p: Project, c: Clip, a: number, b: number, id = c.id): Clip | null {
  const s = q(p, Math.max(a, c.start))
  const e = q(p, Math.min(b, end(c)))
  if (frame(p, e) - frame(p, s) < 1) return null
  const out = { ...c, id, start: s, dur: q(p, e - s) } as Clip
  if (isMedia(out) && isMedia(c)) {
    out.in = +(c.in + (s - c.start) * speedOf(c)).toFixed(5)
    // a fade belongs to the end it was put on
    if (s > c.start + EPS) delete out.fadeIn
    if (e < end(c) - EPS) delete out.fadeOut
    if (c.zoomTo && c.zoomTo !== 1) {
      // the slow zoom carries on across the cut
      const at = (t: number) => 1 + (c.zoomTo! - 1) * ((t - c.start) / c.dur)
      out.scale = +((c.scale ?? 1) * at(s)).toFixed(4)
      out.zoomTo = +(at(e) / at(s)).toFixed(4)
    }
  } else {
    if (s > c.start + EPS) delete out.fadeIn
    if (e < end(c) - EPS) delete out.fadeOut
  }
  return out
}

export function split(p: Project, t: number, ids?: string[]): Project {
  t = q(p, t)
  return {
    ...p,
    tracks: p.tracks.map((tr) => {
      if (tr.locked) return tr
      return {
        ...tr,
        clips: tr.clips.flatMap((c) => {
          if (ids?.length ? !ids.includes(c.id) : !tr.main) return [c]
          if (t <= c.start + EPS || t >= end(c) - EPS) return [c]
          const a = slice(p, c, c.start, t)
          const b = slice(p, c, t, end(c), uid())
          return [a, b].filter(Boolean) as Clip[]
        }),
      }
    }),
  }
}

/**
 * Take the time from a to b out of the film. What is inside goes, what is later
 * moves forward. Music stays where it is; locked tracks are not touched.
 */
export function cutRange(p: Project, a: number, b: number): Project {
  a = q(p, Math.max(0, a))
  b = q(p, b)
  const gap = q(p, b - a)
  if (gap <= 0) return p
  return {
    ...p,
    notes: p.notes.map((n) => (n.t >= b ? { ...n, t: q(p, n.t - gap) } : n.t > a ? { ...n, t: a } : n)),
    tracks: p.tracks.map((tr) => {
      if (tr.locked || tr.music) return tr
      const clips = tr.clips.flatMap((c): Clip[] => {
        if (end(c) <= a + EPS) return [c]
        if (c.start >= b - EPS) return [{ ...c, start: q(p, c.start - gap) }]
        // a caption or an effect that crosses the cut stays one piece, only shorter
        // speech is cut like the picture; an effect that started before plays on
        const speech = isMedia(c) && (p.assets[c.asset]?.kind === 'video' || !!p.assets[c.asset]?.speech)
        if (isText(c) || isAdjust(c) || (tr.kind === 'audio' && !speech)) {
          const kept = c.dur - (Math.min(end(c), b) - Math.max(c.start, a))
          if (frame(p, kept) < MIN_FRAMES) return []
          if (isText(c) || isAdjust(c)) return [{ ...c, start: q(p, Math.min(c.start, a)), dur: q(p, kept) }]
          if (c.start < a) return [c]
        }
        const left = slice(p, c, c.start, a)
        const right = slice(p, c, b, end(c), left ? uid() : c.id)
        return [left, right && { ...right, start: a }].filter(Boolean) as Clip[]
      })
      return { ...tr, clips: noOverlap(p, clips) }
    }),
  }
}

/** a clip that now runs into the next one ends there */
function noOverlap(p: Project, clips: Clip[]): Clip[] {
  const s = sorted(clips)
  return s.flatMap((c, i) => {
    const next = s[i + 1]
    return next && end(c) > next.start + EPS ? ([slice(p, c, c.start, next.start)].filter(Boolean) as Clip[]) : [c]
  })
}

/** several ranges at once (timeline seconds as they are now) */
export function cutRanges(p: Project, ranges: [number, number][]): Project {
  const merged: [number, number][] = []
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = merged.at(-1)
    if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b)
    else merged.push([a, b])
  }
  return merged.reverse().reduce((acc, [a, b]) => cutRange(acc, a, b), p)
}

/**
 * Delete clips. On the main track the hole closes and everything above moves with
 * it (`ripple`); elsewhere the others stay where they are.
 */
export function remove(p: Project, ids: string[], ripple = true): Project {
  const main = p.tracks.find((t) => t.main && !t.locked)
  const holes: [number, number][] = []
  let out: Project = {
    ...p,
    tracks: p.tracks.map((t) =>
      t.locked
        ? t
        : {
            ...t,
            clips: t.clips.filter((c) => {
              if (!ids.includes(c.id)) return true
              if (t === main && ripple) holes.push([c.start, end(c)])
              return false
            }),
          },
    ),
  }
  if (holes.length) out = cutRanges(out, holes)
  return out
}

/** free room for a clip on a track: the nearest start that overlaps nothing */
export function fitStart(p: Project, track: Track, dur: number, want: number, ignore: string[] = []): number {
  want = Math.max(0, q(p, want))
  const others = sorted(track.clips.filter((c) => !ignore.includes(c.id)))
  const free = (s: number) => others.every((c) => s + dur <= c.start + EPS || s >= end(c) - EPS)
  if (free(want)) return want
  const spots = [0, ...others.flatMap((c) => [end(c), c.start - dur])].filter((s) => s >= -EPS && free(Math.max(0, s))).map((s) => q(p, Math.max(0, s)))
  return spots.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0] ?? q(p, others.at(-1) ? end(others.at(-1)!) : want)
}

export const accepts = (t: Track, c: Clip, p: Project) =>
  isAdjust(c) ? t.kind === 'video' && !t.main : isText(c) ? t.kind === 'text' : p.assets[c.asset]?.kind === 'audio' ? t.kind === 'audio' : t.kind === 'video' || (t.kind === 'audio' && !!p.assets[c.asset]?.hasAudio)

/** put a clip on a track; a main-track clip goes between its neighbours and pushes the rest back */
export function insert(p: Project, trackId: string, clip: Clip): Project {
  const tr = p.tracks.find((t) => t.id === trackId)
  if (!tr || tr.locked) return p
  clip = { ...clip, start: q(p, Math.max(0, clip.start)), dur: Math.max(MIN_FRAMES / p.fps, q(p, clip.dur)) }
  if (!tr.main) return withTrack(p, trackId, (t) => ({ ...t, clips: sorted([...t.clips, { ...clip, start: fitStart(p, t, clip.dur, clip.start) }]) }))
  const clips = sorted(tr.clips)
  // the cut nearest to where it was dropped
  const points = [0, ...clips.map(end)]
  const at = points.sort((a, b) => Math.abs(a - clip.start) - Math.abs(b - clip.start))[0]
  return withTrack(openGap(p, at, clip.dur), trackId, (t) => ({ ...t, clips: sorted([...t.clips, { ...clip, start: at }]) }))
}

/** push everything from t on back by dur (music stays) */
export function openGap(p: Project, t: number, dur: number): Project {
  return {
    ...p,
    notes: p.notes.map((n) => (n.t >= t - EPS ? { ...n, t: q(p, n.t + dur) } : n)),
    tracks: p.tracks.map((tr) => (tr.locked || tr.music ? tr : { ...tr, clips: tr.clips.map((c) => (c.start >= t - EPS ? { ...c, start: q(p, c.start + dur) } : c)) })),
  }
}

/** move one clip to a time and maybe another track */
export function move(p: Project, id: string, start: number, trackId?: string): Project {
  const f = findClip(p, id)
  if (!f || f.track.locked) return p
  const target = p.tracks.find((t) => t.id === (trackId ?? f.track.id)) ?? f.track
  if (target.locked || !accepts(target, f.clip, p)) return p
  if (f.track.main && target.main) {
    // reorder on the main track: pass a neighbour once the leading edge is over its middle
    const rest = sorted(f.track.clips.filter((c) => c.id !== id))
    const i = rest.filter((o) => (o.start < f.clip.start ? start >= o.start + o.dur / 2 : start + f.clip.dur > o.start + o.dur / 2)).length
    const was = sorted(f.track.clips).findIndex((c) => c.id === id)
    if (i === was) return p
    const order = [...rest.slice(0, i), f.clip, ...rest.slice(i)]
    let t = 0
    const at = new Map<string, number>()
    for (const c of order) {
      at.set(c.id, q(p, t))
      t += c.dur
    }
    // what sits above a main clip travels with it
    const old = sorted(f.track.clips)
    const shift = (x: number) => {
      const under = old.find((c) => x >= c.start - EPS && x < end(c) - EPS)
      return under ? at.get(under.id)! - under.start : 0
    }
    return {
      ...p,
      notes: p.notes.map((n) => ({ ...n, t: q(p, n.t + shift(n.t)) })),
      tracks: p.tracks.map((tr) =>
        tr.locked || tr.music ? tr : tr.main ? { ...tr, clips: order.map((c) => ({ ...c, start: at.get(c.id)! })) } : { ...tr, clips: noOverlap(p, tr.clips.map((c) => ({ ...c, start: q(p, Math.max(0, c.start + shift(c.start))) }))) },
      ),
    }
  }
  if (f.track.main) return insert(remove(p, [id], true), target.id, { ...f.clip, start })
  const without = withTrack(p, f.track.id, (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== id) }))
  return insert(without, target.id, { ...f.clip, start })
}

/** move several clips by the same amount, on their own tracks */
export function nudge(p: Project, ids: string[], dt: number): Project {
  const set = new Set(ids)
  const first = Math.min(...p.tracks.flatMap((t) => t.clips.filter((c) => set.has(c.id)).map((c) => c.start)))
  dt = q(p, Math.max(dt, -first))
  if (!dt) return p
  for (const t of p.tracks) {
    if (t.main && t.clips.some((c) => set.has(c.id))) return p
    for (const c of t.clips) {
      if (!set.has(c.id)) continue
      if (t.locked) return p
      const s = c.start + dt
      if (t.clips.some((o) => !set.has(o.id) && s < end(o) - EPS && s + c.dur > o.start + EPS)) return p
    }
  }
  return { ...p, tracks: p.tracks.map((t) => ({ ...t, clips: sorted(t.clips.map((c) => (set.has(c.id) ? { ...c, start: q(p, c.start + dt) } : c))) })) }
}

/** drag an edge. On the main track the rest of the film follows. */
export function trim(p: Project, id: string, edge: 'l' | 'r', t: number): Project {
  const f = findClip(p, id)
  if (!f || f.track.locked) return p
  const { clip: c, track } = f
  const min = MIN_FRAMES / p.fps
  const sp = speedOf(c)
  const a = isMedia(c) ? p.assets[c.asset] : null
  // an image or a text has no end
  const max = a && a.kind !== 'image' ? a.dur : Infinity
  t = q(p, t)
  const others = track.clips.filter((o) => o.id !== id)
  if (edge === 'r') {
    let dur = Math.max(min, t - c.start)
    if (isMedia(c)) dur = Math.min(dur, (max - c.in) / sp)
    if (!track.main) {
      const next = Math.min(Infinity, ...others.filter((o) => o.start >= end(c) - EPS).map((o) => o.start))
      dur = Math.min(dur, next - c.start)
    }
    dur = Math.max(min, Math.floor(dur * p.fps + EPS * 10) / p.fps)
    const d = q(p, dur - c.dur)
    if (!d) return p
    if (!track.main) return withTrack(p, track.id, (tr) => ({ ...tr, clips: tr.clips.map((o) => (o.id === id ? { ...o, dur: q(p, dur) } : o)) }))
    if (d < 0) return cutRange(p, end(c) + d, end(c))
    return withTrack(openGap(p, end(c), d), track.id, (tr) => ({ ...tr, clips: tr.clips.map((o) => (o.id === id ? { ...o, dur: q(p, dur) } : o)) }))
  }
  let d = t - c.start
  d = Math.min(d, c.dur - min)
  if (isMedia(c) && a?.kind !== 'image') d = Math.max(d, -c.in / sp)
  if (!track.main) {
    const prev = Math.max(0, ...others.filter((o) => end(o) <= c.start + EPS).map(end))
    d = Math.max(d, prev - c.start)
  }
  d = Math.ceil(d * p.fps - EPS * 10) / p.fps
  d = q(p, d)
  if (!d) return p
  const shifted = (o: Clip): Clip => (isMedia(o) && a?.kind !== 'image' ? { ...o, in: +(o.in + d * sp).toFixed(5) } : o)
  if (!track.main) return withTrack(p, track.id, (tr) => ({ ...tr, clips: tr.clips.map((o) => (o.id === id ? { ...shifted(o), start: q(p, o.start + d), dur: q(p, o.dur - d) } : o)) }))
  if (d > 0) return cutRange(p, c.start, c.start + d)
  // longer to the left: the clip keeps its place and the rest moves back
  const more = -d
  const opened = openGap(p, end(c), more)
  return withTrack(opened, track.id, (tr) => ({ ...tr, clips: tr.clips.map((o) => (o.id === id ? { ...shifted(o), dur: q(p, o.dur + more) } : o)) }))
}

export function patchClip(p: Project, ids: string[], f: (c: Clip) => Clip): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.locked || !t.clips.some((c) => ids.includes(c.id)) ? t : { ...t, clips: t.clips.map((c) => (ids.includes(c.id) ? f(c) : c)) })) }
}

/** new speed, same piece of source: the clip gets shorter or longer */
export function setSpeed(p: Project, id: string, speed: number): Project {
  const f = findClip(p, id)
  if (!f || !isMedia(f.clip) || f.track.locked) return p
  speed = Math.min(8, Math.max(0.25, speed))
  const c = f.clip
  const dur = Math.max(MIN_FRAMES / p.fps, q(p, (c.dur * speedOf(c)) / speed))
  const set = (o: Clip): Clip => (o.id === id ? ({ ...o, speed, dur } as Clip) : o)
  if (f.track.main) {
    const d = q(p, dur - c.dur)
    const moved: Project = {
      ...p,
      tracks: p.tracks.map((t) => (t.locked || t.music ? t : { ...t, clips: t.clips.map((o) => (o.start >= end(c) - EPS ? { ...o, start: q(p, o.start + d) } : o)) })),
    }
    return withTrack(moved, f.track.id, (t) => ({ ...t, clips: t.clips.map(set) }))
  }
  const next = Math.min(Infinity, ...f.track.clips.filter((o) => o.start >= end(c) - EPS).map((o) => o.start))
  return withTrack(p, f.track.id, (t) => ({ ...t, clips: t.clips.map((o) => (o.id === id ? ({ ...set(o), dur: q(p, Math.min(dur, next - c.start)) } as Clip) : o)) }))
}

/**
 * 人声美化 and 人声增强 for the talking clips (of `assets`, or all): a number sets it, 0 takes it off,
 * nothing leaves it. With `untouched`, a clip that already has one of the two is left as it is.
 */
export function voiceTalking(p: Project, set: { enhance?: number; boost?: number }, assets?: string[], untouched?: boolean): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) =>
      t.locked || t.music
        ? t
        : {
            ...t,
            clips: t.clips.map((c) => {
              if (!isMedia(c) || !p.assets[c.asset]?.speech || (assets && !assets.includes(c.asset))) return c
              if (untouched && (c.voice?.enhance || c.voice?.boost)) return c
              const voice: Voice = { ...c.voice }
              for (const k of ['enhance', 'boost'] as const) {
                if (set[k] === undefined) continue
                if (set[k]) voice[k] = set[k]
                else delete voice[k]
              }
              return { ...c, voice: Object.keys(voice).length ? voice : undefined }
            }),
          },
    ),
  }
}

/** the sound of a film clip as its own clip on a sound track */
export function detachAudio(p: Project, id: string): Project {
  const f = findClip(p, id)
  if (!f || !isMedia(f.clip) || f.track.kind !== 'video' || !p.assets[f.clip.asset]?.hasAudio) return p
  const c = f.clip
  const { id: _i, muted: _m, x: _x, y: _y, scale: _s, zoomTo: _z, rot: _r, opacity: _o, fit: _f, backdrop: _b, color: _c, beauty: _be, ...sound } = c
  let out = patchClip(p, [id], (o) => ({ ...o, muted: true }) as Clip)
  const copy: MediaClip = { ...sound, id: uid() }
  let track = out.tracks.find((t) => t.kind === 'audio' && !t.music && !t.locked && t.clips.every((o) => end(copy) <= o.start + EPS || copy.start >= end(o) - EPS))
  if (!track) {
    track = { id: uid('t'), name: '声音', kind: 'audio', clips: [] }
    out = { ...out, tracks: [...out.tracks, track] }
  }
  return withTrack(out, track.id, (t) => ({ ...t, clips: sorted([...t.clips, copy]) }))
}

/** the style a text is drawn with */
export function styleOf(p: Project, c: TextClip): TextStyle & { y?: number; anim?: TextClip['anim'] } {
  return { ...DEFAULT_STYLES.caption, ...(p.styles[c.style ?? CAPTION_STYLE] ?? {}), ...(c.over ?? {}) }
}

// ---------- transcript ----------

export interface SpokenWord extends Word {
  clip: string
  asset: string
  /** index in the asset's transcript */
  i: number
  /** on the timeline */
  ts: number
  te: number
}

/** the words heard in the film now, in order, from the main track */
export function spoken(p: Project, words: Record<string, Word[]>): SpokenWord[] {
  const main = p.tracks.find((t) => t.main)
  if (!main) return []
  return sorted(main.clips).flatMap((c) => {
    if (!isMedia(c) || c.muted || !words[c.asset]) return []
    const sp = speedOf(c)
    const b = c.in + c.dur * sp
    return words[c.asset].flatMap((w, i) => {
      const mid = (w.s + w.e) / 2
      if (mid < c.in || mid >= b) return []
      const ts = c.start + (Math.max(w.s, c.in) - c.in) / sp
      const te = c.start + (Math.min(w.e, b) - c.in) / sp
      return [{ ...w, i, clip: c.id, asset: c.asset, ts, te }]
    })
  })
}

/**
 * Timeline ranges to cut when words are deleted. A cut reaches into the pause on
 * both sides only halfway, so the neighbours are not clipped.
 */
export function wordCuts(all: SpokenWord[], picked: Set<number>): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < all.length; i++) {
    if (!picked.has(i)) continue
    let j = i
    while (picked.has(j + 1)) j++
    const before = all[i - 1]
    const after = all[j + 1]
    const a = before ? Math.max(before.te, all[i].ts - Math.min(0.06, (all[i].ts - before.te) / 2)) : all[i].ts
    // up to just before the next word: the pause that belonged to the deleted words goes too
    const b = after ? Math.max(all[j].te, after.ts - Math.min(0.06, Math.max(0, after.ts - all[j].te) / 2)) : all[j].te
    if (b > a) out.push([a, b])
    i = j
  }
  return out
}

/**
 * Pauses longer than `over` seconds, shortened to `keep`: between words, and the silence
 * before the first and after the last. Only inside main clips somebody speaks in; a clip
 * without speech (a screen recording, a muted cutaway) is never a pause.
 */
export function pauseCuts(p: Project, all: SpokenWord[], over = 0.35, keep = 0.12): [number, number][] {
  const main = p.tracks.find((t) => t.main)
  if (!main) return []
  const film = main.clips.reduce((n, c) => Math.max(n, end(c)), 0)
  const quiet: [number, number][] = []
  const add = (a: number, b: number) => {
    const last = quiet.at(-1)
    if (b <= a) return
    if (last && a - last[1] < EPS) last[1] = b
    else quiet.push([a, b])
  }
  for (const c of sorted(main.clips)) {
    const said = all.filter((w) => w.clip === c.id)
    if (!said.length) continue
    let t = c.start
    for (const w of said) {
      add(t, w.ts)
      t = Math.max(t, w.te)
    }
    add(t, end(c))
  }
  return quiet.flatMap(([a, b]): [number, number][] => {
    if (b - a <= over) return []
    // the first word keeps a breath, the last one its tail
    const from = a < EPS ? a : a + (b > film - EPS ? Math.max(keep, 0.25) : keep / 2)
    const to = b > film - EPS ? b : b - keep / 2
    return to - from > 1 / p.fps ? [[from, to]] : []
  })
}

const cjk = /[㐀-鿿豈-﫿぀-ヿ]/
const breakAfter = /[，。！？、；：,.!?;:…]$/
/** rough width: a Chinese character is 1, a latin letter 0.45 */
const units = (s: string) => [...s].reduce((n, ch) => n + (cjk.test(ch) ? 1 : 0.45), 0)

export function joinWords(words: { w: string }[]): string {
  let s = ''
  for (const { w } of words) {
    const t = w.trim()
    if (s && /[A-Za-z0-9.!?,]$/.test(s) && /^[A-Za-z0-9]/.test(t)) s += ' '
    s += t
  }
  return s
}

const zh = new Intl.Segmenter('zh', { granularity: 'word' })
/** a line must not begin with these, nor end with those */
const leans = /^[的地得了着过吧吗呢啊呀嘛么们步个次点种号月年日秒]|^(出来|起来|下来|出去|里面|之后|以后|的话)/
const hangs = /(把|在|跟|和|用|给|让|被|要|去|到|从|对|的|是|这个|那个|一个|第[一二三四五六七八九十\d]+|我们?|你们?|[他她它]们?|你看|如果你?|有|上|可以|直接|现在|想要|更|然后|就|不|很|最)$/
const starts = /^(如果|然后|但是|所以|因为|而且|或者|还有|接着|最后|现在|只要|其实|比如|就是|你可以|我们|你就|我把|第[一二三四五六七八九十\d])/

/** one breath of speech into lines of at most `max`, never inside a word, as even as the speech allows */
function breakLine(l: SpokenWord[], max: number): SpokenWord[][] {
  const n = l.length
  const bare = (a: number, b: number) => joinWords(l.slice(a, b)).replace(/[，。、；：,;:.]+$/u, '')
  if (units(bare(0, n)) <= max) return [l]
  const whole = new Set([...zh.segment(l.map((w) => w.w.trim()).join(''))].map((s) => s.index))
  const edge: boolean[] = []
  let at = 0
  for (const w of l) {
    edge.push(whole.has(at))
    at += w.w.trim().length
  }
  const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }]
  for (let b = 1; b <= n; b++) {
    best[b] = { cost: Infinity, from: b - 1 }
    for (let a = b - 1; a >= 0; a--) {
      const text = bare(a, b)
      const u = units(text)
      if (u > max && a < b - 1) break
      let cost = best[a].cost + 4 + ((max - u) / max) ** 2 * 8 + (u < 2.5 ? 12 : 0)
      if (b < n) {
        const next = joinWords(l.slice(b, b + 3))
        if (!edge[b]) cost += 40
        if (leans.test(next)) cost += 10
        if (hangs.test(text)) cost += 9
        if (starts.test(next)) cost -= 7
        cost -= Math.min(4, Math.max(0, l[b].ts - l[b - 1].te) * 20)
      }
      if (cost < best[b].cost) best[b] = { cost, from: a }
    }
  }
  const out: SpokenWord[][] = []
  for (let b = n; b > 0; b = best[b].from) out.unshift(l.slice(best[b].from, b))
  return out
}

/** captions from what is said: short lines, broken at punctuation, pauses and between words */
export function captionsFromWords(p: Project, all: SpokenWord[], maxUnits = 8): TextClip[] {
  const breaths: SpokenWord[][] = []
  let cur: SpokenWord[] = []
  for (const w of all) {
    const last = cur.at(-1)
    if (last) {
      const gap = w.ts - last.te
      const short = units(joinWords(cur)) < 2.5
      if (breakAfter.test(last.w.trim()) || gap > (short ? 0.45 : 0.3)) {
        breaths.push(cur)
        cur = []
      }
    }
    cur.push(w)
  }
  if (cur.length) breaths.push(cur)
  const lines = breaths.flatMap((l) => breakLine(l, maxUnits))
  const film = duration(p)
  return lines.flatMap((l, i): TextClip[] => {
    const text = joinWords(l).replace(/[，。、；：,;:]+$/u, '').trim()
    if (!text) return []
    const start = q(p, l[0].ts)
    const next = lines[i + 1]?.[0].ts ?? film
    const stop = q(p, Math.min(next, l.at(-1)!.te + 0.25, film))
    if (stop - start < MIN_FRAMES / p.fps) return []
    return [{ id: uid(), type: 'text', text, start, dur: q(p, stop - start), style: CAPTION_STYLE }]
  })
}

// ---------- checking a file somebody else wrote ----------

/** everything wrong with a project, in plain words; empty = fine */
export function check(p: Project): string[] {
  const bad: string[] = []
  if (p?.app !== 'my-cut' || p.version !== 1) return ['不是 MY CUT 的项目（app / version 不对）']
  if (!(p.width > 0 && p.height > 0 && p.fps > 0)) bad.push('width / height / fps 要大于 0')
  if (!Array.isArray(p.tracks)) return [...bad, 'tracks 要是列表']
  if (p.tracks.filter((t) => t.main).length !== 1) bad.push('要刚好有一条主轨道（main: true）')
  const ids = new Set<string>()
  for (const t of p.tracks) {
    const where = `轨道「${t.name ?? t.id}」`
    if (!['video', 'text', 'audio'].includes(t.kind)) bad.push(`${where}的 kind 要是 video / text / audio`)
    let prev: Clip | null = null
    for (const c of sorted(t.clips ?? [])) {
      const me = `${where} ${c.start?.toFixed?.(2)} 秒「${isText(c) ? c.text : isAdjust(c) ? '调节图层' : (p.assets[(c as MediaClip).asset]?.name ?? (c as MediaClip).asset)}」`
      if (!c.id || ids.has(c.id)) bad.push(`${me}：id 缺少或重复`)
      ids.add(c.id)
      if (!(c.start >= 0) || !(c.dur > 0)) bad.push(`${me}：start / dur 不对`)
      if (Math.abs(c.start * p.fps - Math.round(c.start * p.fps)) > 0.02 || Math.abs(c.dur * p.fps - Math.round(c.dur * p.fps)) > 0.02) bad.push(`${me}：start / dur 没有对齐整帧（${p.fps} fps）`)
      if (prev && c.start < end(prev) - 0.5 / p.fps) bad.push(`${me}：和前一段重叠`)
      if (t.main && c.start > (prev ? end(prev) : 0) + 0.5 / p.fps) bad.push(`${me}：主轨道前面有空隙（会是黑画面）`)
      if (isMedia(c)) {
        const a = p.assets[c.asset]
        if (!a) bad.push(`${me}：找不到素材 ${c.asset}`)
        else {
          if (!accepts(t, c, p)) bad.push(`${me}：这种素材不能放在这条轨道`)
          if (a.kind !== 'image' && (c.in < -EPS || c.in + c.dur * speedOf(c) > a.dur + 1.5 / p.fps)) bad.push(`${me}：超出素材长度（素材 ${a.dur.toFixed(2)} 秒）`)
        }
      } else if (isAdjust(c)) {
        if (t.kind !== 'video' || t.main) bad.push(`${me}：调节图层要放在主轨道以外的画面轨道`)
      } else if (isText(c)) {
        if (t.kind !== 'text') bad.push(`${me}：文字要放在文字轨道`)
        if (c.hl && !c.text.includes(c.hl)) bad.push(`${me}：高亮「${c.hl}」不在文字里`)
        if (c.style && !p.styles[c.style]) bad.push(`${me}：没有「${c.style}」这个样式`)
      } else bad.push(`${me}：type 要是 media、text 或 adjust`)
      prev = c
    }
  }
  return bad
}
