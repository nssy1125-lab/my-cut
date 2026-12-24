// What a clip's sound goes through. Some of it is worked out once by ffmpeg on the
// computer (noise, pitch, a new voice); the rest is played live by Web Audio, so a
// change is heard at once. Playing and exporting use the same two parts.

export interface Voice {
  /** loud and soft parts of this clip brought closer */
  even?: boolean
  /** 0..100 */
  denoise?: number
  /** 0..100: cleaner, more solid talking (人声美化) */
  enhance?: number
  /** 0..100: brighter talking with a little width (人声增强) */
  boost?: number
  /** semitones, -12..12 */
  pitch?: number
  /** -100 (left) .. 100 (right) */
  pan?: number
  channels?: Channels
  /** a new voice, from TIMBRES */
  timbre?: string
  /** a sound effect, from EFFECTS */
  effect?: string
  /** 0..100, how much of the effect is heard */
  mix?: number
}

/** what talking gets when a film is handed to an AI to cut: 人声美化 and 人声增强 as usually set */
export const TALKING = { enhance: 75, boost: 100 }

export type Channels = 'stereo' | 'left' | 'right' | 'mono' | 'swap'

export const CHANNELS: [Channels, string][] = [
  ['stereo', '原声'],
  ['left', '只用左声道'],
  ['right', '只用右声道'],
  ['mono', '左右合成单声道'],
  ['swap', '左右对调'],
]

// ---------- worked out by ffmpeg ----------

interface Timbre {
  id: string
  name: string
  /** semitones */
  pitch: number
  /** filters after the pitch change */
  af?: string
  /** two colours for the card */
  hue: [string, string]
}

export const TIMBRES: Timbre[] = [
  { id: 'girl', name: '女生', pitch: 4, af: 'equalizer=f=220:t=q:w=1:g=-4,equalizer=f=3200:t=q:w=1.2:g=3', hue: ['#ff8fb1', '#ffb36b'] },
  { id: 'boy', name: '少年', pitch: 2, af: 'equalizer=f=2500:t=q:w=1:g=2', hue: ['#6fb7ff', '#7ce0c3'] },
  { id: 'child', name: '小孩', pitch: 7, af: 'equalizer=f=180:t=q:w=1:g=-6', hue: ['#ffd36b', '#ff9a6b'] },
  { id: 'uncle', name: '大叔', pitch: -3, af: 'bass=g=4:f=150,equalizer=f=4000:t=q:w=1:g=-2', hue: ['#a77b5a', '#e0b07c'] },
  { id: 'deep', name: '低沉男声', pitch: -5, af: 'bass=g=5:f=120', hue: ['#3a4a7a', '#7a8cc4'] },
  { id: 'chipmunk', name: '花栗鼠', pitch: 12, hue: ['#ffb84d', '#ffe680'] },
  { id: 'monster', name: '怪兽', pitch: -10, af: 'bass=g=6:f=100,acrusher=bits=10:mode=log:aa=1:mix=0.4', hue: ['#3b2a4a', '#8a3b5a'] },
  { id: 'robot', name: '机器人', pitch: 0, af: "afftfilt=real='hypot(re,im)':imag='0':win_size=512:overlap=0.75", hue: ['#5a6b7a', '#a9c1d6'] },
  { id: 'whisper', name: '悄悄话', pitch: 0, af: "afftfilt=real='hypot(re,im)*cos((random(0)*2-1)*2*3.14)':imag='hypot(re,im)*sin((random(1)*2-1)*2*3.14)':win_size=128:overlap=0.8", hue: ['#8aa3b8', '#d6e3ee'] },
  { id: 'alien', name: '外星人', pitch: 3, af: 'vibrato=f=7:d=0.4,flanger=delay=2:depth=3:speed=0.6', hue: ['#36c98a', '#b4f05a'] },
  { id: 'choir', name: '合唱', pitch: 0, af: 'chorus=0.6:0.9:50|60|40:0.4|0.32|0.3:0.25|0.4|0.3:2|1.3|1.6', hue: ['#8a6bff', '#c4a8ff'] },
  { id: 'nervous', name: '发抖', pitch: 1, af: 'vibrato=f=9:d=0.35', hue: ['#6bd3ff', '#b0f0ff'] },
]

const num = (v: unknown, lo: number, hi: number, step: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v / step) * step)) : 0)

/** the part ffmpeg works out, or nothing when the sound is played as recorded */
export interface Baked {
  even?: true
  denoise?: number
  enhance?: number
  boost?: number
  pitch?: number
  timbre?: string
}

/** also how the server checks what it is asked for */
export function baked(v: unknown): Baked | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const b: Baked = {}
  if (o.even === true) b.even = true
  const dn = num(o.denoise, 0, 100, 10)
  if (dn) b.denoise = dn
  const en = num(o.enhance, 0, 100, 5)
  if (en) b.enhance = en
  const bo = num(o.boost, 0, 100, 5)
  if (bo) b.boost = bo
  const pi = num(o.pitch, -12, 12, 1)
  if (pi) b.pitch = pi
  if (typeof o.timbre === 'string' && TIMBRES.some((t) => t.id === o.timbre)) b.timbre = o.timbre
  return Object.keys(b).length ? b : null
}

/** the same for the same sound, whatever order the parts were set in */
export const bakeKey = (b: Baked | null) => (b ? (['even', 'denoise', 'enhance', 'boost', 'pitch', 'timbre'] as const).filter((k) => b[k] !== undefined).map((k) => `${k}${b[k] === true ? '' : b[k]}`).join('-') : '')

/** atempo only goes from 0.5 to 2 at a time */
function tempo(x: number): string[] {
  const steps: string[] = []
  for (; x < 0.5; x /= 0.5) steps.push('atempo=0.5')
  for (; x > 2; x /= 2) steps.push('atempo=2')
  if (Math.abs(x - 1) > 1e-4) steps.push(`atempo=${+x.toFixed(6)}`)
  return steps
}

/** goes up when filters() changes, so sound made by an older version is made again */
export const FILTERS = 'f3'

// 人声美化 and 人声增强 were matched by measurement to the voice
// buttons of a well-known editor, from one recording and what that editor made of
// it (美化 at 75, then 增强 at 100). Both are an equalizer; 美化 adds a light
// compressor, 增强 a thin late copy on each side. Other strengths are in proportion.
// Loudness is left as it was: MY CUT sets the level of talking itself.

/** third octaves, Hz */
const BANDS = [50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 11500]
/** dB at each band */
const BEAUTY = [-24, -23.9, -2.5, 2.7, 2.7, 2.1, 1.7, 1.5, 0.8, 0.4, -0.2, 0.4, 0.4, 1.6, 1.9, 1.4, 1.2, 1.3, 0.1, 0.7, 0, 0.5, 2.6, 2.3, -2.4]
const BRIGHT = [-9, -8.5, -7.5, -6, -4.5, -3.5, -3, -3, -2.6, -2.1, -2, -0.8, -0.2, -0.1, 0.6, -0.1, 0.8, 0.7, 1.4, 1.5, 2.6, 2.9, 3.3, 3.1, 3.2]

/** an equalizer through these points; it comes out 50 ms late, so that much is cut off the front */
function eq(points: [number, number][]): string[] {
  const entries = points.map(([hz, db]) => `entry(${hz},${+db.toFixed(2)})`).join(';')
  return [`firequalizer=gain_entry='${entries}':delay=0.05:accuracy=5`, 'atrim=start=0.05', 'asetpts=PTS-STARTPTS']
}

function beautify(strength: number): string[] {
  const k = strength / 75
  const curve = BANDS.map((hz, i): [number, number] => [hz, BEAUTY[i] * k])
  // rumble goes, and so does everything above 12.5 kHz
  const cut = Math.min(1, k)
  const points: [number, number][] = [[0, -30 * cut], [30, -24 * cut], ...curve, [12200, BEAUTY[BEAUTY.length - 1] * k], [12800, -30 * cut], [14000, -45 * cut], [24000, -50 * cut]]
  return [...eq(points), `acompressor=threshold=0.1259:ratio=${(1 + 0.5 * k).toFixed(2)}:attack=20:release=80:knee=4`]
}

function brighten(strength: number): string[] {
  const k = strength / 100
  const curve = BANDS.map((hz, i): [number, number] => [hz, BRIGHT[i] * k])
  const width = 38 * k
  // each side gets its own slightly wavering copy, a few ms late: that is the width
  const side = (delay: number, speed: number) => `flanger=delay=${delay}:depth=2:speed=${speed}:width=${width.toFixed(1)}:interp=quadratic,volume=${(1 + width / 100).toFixed(4)}`
  return [
    ...eq([[0, -12 * k], ...curve, [24000, BRIGHT[BRIGHT.length - 1] * k]]),
    'aformat=channel_layouts=stereo',
    `asplit=2[x][y];[x]pan=mono|c0=c0,${side(11, 1.1)}[l];[y]pan=mono|c0=c1,${side(17, 0.8)}[r];[l][r]amerge=inputs=2`,
  ]
}

/** the ffmpeg filters for a speed and what is baked; the length comes out as speed says */
export function filters(speed: number, b: Baked | null): string {
  const f: string[] = []
  const t = b?.timbre ? TIMBRES.find((x) => x.id === b.timbre) : undefined
  if (b?.denoise) f.push('highpass=f=70', `afftdn=nr=${(4 + b.denoise * 0.26).toFixed(1)}:nf=-40:tn=1`)
  const semis = Math.max(-24, Math.min(24, (b?.pitch ?? 0) + (t?.pitch ?? 0)))
  let rest = speed
  if (semis) {
    // faster and higher together, then the tempo is put back
    const r = 2 ** (semis / 12)
    f.push('aresample=48000', `asetrate=${Math.round(48000 * r)}`, 'aresample=48000')
    rest = speed / r
  }
  if (t?.af) f.push(t.af)
  if (b?.enhance) f.push(...beautify(b.enhance))
  if (b?.boost) f.push(...brighten(b.boost))
  if (b?.even) f.push('dynaudnorm=f=200:g=11:m=6:p=0.7')
  // nothing above may push the peaks past full scale, or the file clips
  if (b) f.push('alimiter=limit=0.95:attack=3:release=60:level=false:latency=1')
  f.push(...tempo(rest))
  return f.join(',') || 'anull'
}

// ---------- played live ----------

export interface Effect {
  id: string
  name: string
  hue: [string, string]
}

export const EFFECTS: Effect[] = [
  { id: 'echo', name: '回音', hue: ['#4a8cff', '#86c5ff'] },
  { id: 'delay', name: '延迟回声', hue: ['#5a6bff', '#a08cff'] },
  { id: 'valley', name: '山谷回声', hue: ['#2f9e7a', '#8ad6a0'] },
  { id: 'room', name: '房间', hue: ['#c48a5a', '#f0c49a'] },
  { id: 'hall', name: '楼道', hue: ['#7a8a9a', '#c0ccd8'] },
  { id: 'church', name: '教堂', hue: ['#8a6a3a', '#e8c87a'] },
  { id: 'stage', name: '演讲舞台', hue: ['#b0405a', '#ff8a8a'] },
  { id: 'ktv', name: 'KTV', hue: ['#c03aff', '#ff6ad5'] },
  { id: 'megaphone', name: '扩音器', hue: ['#ff7a2f', '#ffc04a'] },
  { id: 'phone', name: '老式电话', hue: ['#4a4a4a', '#9a9a9a'] },
  { id: 'radio', name: '复古收音机', hue: ['#8a5a2f', '#d8a060'] },
  { id: 'vinyl', name: '黑胶唱片', hue: ['#222222', '#6a4a8a'] },
  { id: 'walkie', name: '对讲机', hue: ['#3a5a3a', '#8ab08a'] },
  { id: 'underwater', name: '水下', hue: ['#1a5aa0', '#3ac8e8'] },
  { id: 'lofi', name: '低保真', hue: ['#a08a7a', '#e0cfc0'] },
  { id: 'bit8', name: '8bit', hue: ['#2fc84a', '#e8f02f'] },
  { id: 'tremolo', name: '颤音', hue: ['#ff5a8a', '#ffb0c8'] },
  { id: 'synth', name: '合成器', hue: ['#2f2fff', '#2fe8ff'] },
  { id: 'surround', name: '环绕音', hue: ['#5a2fa0', '#3a8aff'] },
  { id: 'horror', name: '恐怖', hue: ['#1a0a0a', '#8a1a1a'] },
]

export const hasVoice = (v: Voice | undefined) => !!v && Object.values(v).some((x) => x !== undefined && x !== 0 && x !== false && x !== 'stereo')
