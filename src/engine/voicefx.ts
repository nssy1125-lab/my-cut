// The live part of a clip's sound: which channels, where it sits left to right, and
// a sound effect. Built from Web Audio nodes for playing and for the export alike,
// and everything random comes from a fixed seed, so both sound the same.

import { EFFECTS, type Voice } from '../shared/voice'

interface Ends {
  input: AudioNode
  output: AudioNode
}

/** something that has to be started and stopped with the clip */
type Started = AudioScheduledSourceNode

function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const kept = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>()
function once(ctx: BaseAudioContext, key: string, make: () => AudioBuffer): AudioBuffer {
  let m = kept.get(ctx)
  if (!m) kept.set(ctx, (m = new Map()))
  let b = m.get(key)
  if (!b) m.set(key, (b = make()))
  return b
}

/** a made-up room: noise that dies away; `dark` 0..1 takes the top off as it goes */
function space(ctx: BaseAudioContext, secs: number, dark: number, pre = 0): AudioBuffer {
  return once(ctx, `space${secs}-${dark}-${pre}`, () => {
    const rate = ctx.sampleRate
    const n = Math.round((secs + pre) * rate)
    const b = ctx.createBuffer(2, n, rate)
    for (let ch = 0; ch < 2; ch++) {
      const rnd = seeded(7 + ch)
      const d = b.getChannelData(ch)
      let lp = 0
      for (let i = Math.round(pre * rate); i < n; i++) {
        const t = i / rate - pre
        const k = Math.min(0.97, dark * (t / secs) + 0.05)
        lp = lp * k + (rnd() * 2 - 1) * (1 - k)
        d[i] = lp * Math.exp((-6.9 * t) / secs) * (1 + dark)
      }
    }
    return b
  })
}

/** hiss, or the clicks of an old record */
function noise(ctx: BaseAudioContext, kind: 'hiss' | 'crackle'): AudioBuffer {
  return once(ctx, kind, () => {
    const rate = ctx.sampleRate
    const b = ctx.createBuffer(1, rate * 2, rate)
    const d = b.getChannelData(0)
    const rnd = seeded(kind === 'hiss' ? 3 : 5)
    for (let i = 0; i < d.length; i++) d[i] = kind === 'hiss' ? rnd() * 2 - 1 : rnd() < 0.0006 ? (rnd() * 2 - 1) * 0.9 : (rnd() * 2 - 1) * 0.02
    return b
  })
}

function curve(f: (x: number) => number): Float32Array<ArrayBuffer> {
  const c = new Float32Array(2049)
  for (let i = 0; i < c.length; i++) c[i] = f((i / 2048) * 2 - 1)
  return c
}
const drive = (k: number) => curve((x) => Math.tanh(k * x) / Math.tanh(k))
/** fewer steps of loudness, like an old game machine */
const steps = (n: number) => curve((x) => Math.round(x * n) / n)

export function channels(ctx: BaseAudioContext, buf: AudioBuffer, how: Voice['channels']): Ends | null {
  if (!how || how === 'stereo' || buf.numberOfChannels < 2) return null
  const split = ctx.createChannelSplitter(2)
  const merge = ctx.createChannelMerger(2)
  const wire = (from: number, to: number, g = 1) => {
    const x = ctx.createGain()
    x.gain.value = g
    split.connect(x, from)
    x.connect(merge, 0, to)
  }
  if (how === 'left') (wire(0, 0), wire(0, 1))
  else if (how === 'right') (wire(1, 0), wire(1, 1))
  else if (how === 'swap') (wire(0, 1), wire(1, 0))
  else for (const [f, t] of [[0, 0], [0, 1], [1, 0], [1, 1]]) wire(f, t, 0.5)
  return { input: split, output: merge }
}

/**
 * The sound effect. `send` ones add to the voice (an echo, a room); the others change
 * the voice itself and `mix` fades from the plain voice to the changed one.
 */
export function effect(ctx: BaseAudioContext, id: string | undefined, mix: number, from: number, until: number, started: Started[]): Ends | null {
  if (!id || !EFFECTS.some((e) => e.id === id)) return null
  const m = Math.min(1, Math.max(0, mix / 100))
  const input = ctx.createGain()
  const output = ctx.createGain()
  const dry = ctx.createGain()
  const wet = ctx.createGain()
  input.connect(dry).connect(output)
  wet.connect(output)
  const gain = (v: number) => {
    const g = ctx.createGain()
    g.gain.value = v
    return g
  }
  const filter = (type: BiquadFilterType, f: number, q = 0.7, g = 0) => {
    const b = ctx.createBiquadFilter()
    b.type = type
    b.frequency.value = f
    b.Q.value = q
    b.gain.value = g
    return b
  }
  const shaper = (c: Float32Array<ArrayBuffer>) => {
    const w = ctx.createWaveShaper()
    w.curve = c
    w.oversample = '2x'
    return w
  }
  const delay = (secs: number, fb: number) => {
    const d = ctx.createDelay(2)
    d.delayTime.value = secs
    const back = gain(fb)
    d.connect(back).connect(d)
    return d
  }
  const room = (secs: number, dark: number, pre = 0) => {
    const c = ctx.createConvolver()
    c.normalize = true
    c.buffer = space(ctx, secs, dark, pre)
    return c
  }
  const wave = (type: OscillatorType, hz: number) => {
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.value = hz
    o.start(from)
    o.stop(until)
    started.push(o)
    return o
  }
  const loop = (b: AudioBuffer, level: number) => {
    const s = ctx.createBufferSource()
    s.buffer = b
    s.loop = true
    s.start(from)
    s.stop(until)
    started.push(s)
    const g = gain(level)
    s.connect(g)
    return g
  }
  /** a chain of nodes; returns the last */
  const chain = (...n: (AudioNode | AudioParam)[]) => {
    for (let i = 1; i < n.length; i++) {
      const a = n[i - 1] as AudioNode
      const b = n[i]
      if ('value' in b) a.connect(b)
      else a.connect(b)
    }
  }

  let send = false
  switch (id) {
    case 'echo':
      send = true
      chain(input, delay(0.28, 0.35), filter('lowpass', 4000), wet)
      break
    case 'delay':
      send = true
      chain(input, delay(0.45, 0.45), filter('lowpass', 5000), wet)
      break
    case 'valley': {
      send = true
      const l = ctx.createDelay(2)
      const r = ctx.createDelay(2)
      l.delayTime.value = r.delayTime.value = 0.5
      const pl = new StereoPannerNode(ctx, { pan: -0.8 })
      const pr = new StereoPannerNode(ctx, { pan: 0.8 })
      chain(input, filter('lowpass', 3500), l)
      chain(l, pl, wet)
      chain(l, r, pr, wet)
      chain(r, gain(0.5), l)
      chain(input, room(2, 0.6), gain(0.3), wet)
      break
    }
    case 'room':
      send = true
      chain(input, room(0.5, 0.5), gain(0.9), wet)
      break
    case 'hall':
      send = true
      chain(input, room(1.4, 0.2, 0.02), gain(0.9), wet)
      chain(input, delay(0.09, 0.3), gain(0.25), wet)
      break
    case 'church':
      send = true
      chain(input, room(3.6, 0.7, 0.03), gain(1.1), wet)
      break
    case 'stage':
      send = true
      chain(input, filter('highpass', 200), room(1.8, 0.45, 0.04), gain(0.9), wet)
      break
    case 'ktv':
      send = true
      chain(input, room(1.2, 0.4), gain(0.8), wet)
      chain(input, delay(0.16, 0.25), gain(0.35), wet)
      dry.gain.value = 1.15
      break
    case 'megaphone':
      chain(input, filter('highpass', 500), filter('peaking', 2000, 1, 8), shaper(drive(4)), filter('lowpass', 4500), gain(0.5), wet)
      break
    case 'phone':
      chain(input, filter('highpass', 400), filter('highpass', 400), filter('lowpass', 3200), filter('lowpass', 3200), shaper(drive(1.5)), wet)
      break
    case 'radio':
      chain(input, filter('highpass', 300), filter('lowpass', 4000), filter('peaking', 1200, 1, 4), shaper(drive(2)), gain(0.7), wet)
      chain(loop(noise(ctx, 'hiss'), 0.012), filter('bandpass', 3000, 0.5), wet)
      break
    case 'vinyl':
      chain(input, filter('highpass', 150), filter('lowpass', 6000), wet)
      chain(loop(noise(ctx, 'crackle'), 0.6), filter('highpass', 1000), wet)
      break
    case 'walkie':
      chain(input, filter('highpass', 900), filter('lowpass', 2600), filter('peaking', 1500, 1.5, 6), shaper(drive(8)), gain(0.35), wet)
      chain(loop(noise(ctx, 'hiss'), 0.02), filter('bandpass', 2000, 1), wet)
      break
    case 'underwater': {
      const lp = filter('lowpass', 550, 4)
      chain(wave('sine', 0.4), gain(180), lp.frequency)
      chain(input, lp, gain(1.2), wet)
      chain(lp, room(0.8, 0.9), gain(0.4), wet)
      break
    }
    case 'lofi':
      chain(input, filter('highpass', 120), filter('lowpass', 3800), shaper(steps(48)), wet)
      chain(loop(noise(ctx, 'hiss'), 0.006), filter('lowpass', 6000), wet)
      break
    case 'bit8':
      chain(input, filter('highpass', 250), shaper(steps(10)), filter('lowpass', 7000), gain(0.8), wet)
      break
    case 'tremolo': {
      const g = gain(0.6)
      chain(wave('sine', 6), gain(0.4), g.gain)
      chain(input, g, wet)
      break
    }
    case 'synth': {
      const g = gain(0)
      chain(wave('sine', 110), g.gain)
      chain(input, g, gain(1.4), wet)
      chain(input, gain(0.3), wet)
      break
    }
    case 'surround': {
      const p1 = new StereoPannerNode(ctx, { pan: 0 })
      chain(wave('sine', 0.25), gain(0.7), p1.pan)
      const d = ctx.createDelay(1)
      d.delayTime.value = 0.018
      const p2 = new StereoPannerNode(ctx, { pan: 0 })
      chain(wave('sine', 0.25), gain(-0.7), p2.pan)
      chain(input, p1, wet)
      chain(input, d, gain(0.7), p2, wet)
      break
    }
    case 'horror': {
      const g = gain(0)
      chain(wave('sine', 32), g.gain)
      const mid = gain(1)
      chain(input, g, gain(1.2), mid)
      chain(input, gain(0.4), mid)
      chain(mid, filter('lowpass', 2500), wet)
      chain(mid, room(3, 0.8, 0.05), gain(0.7), wet)
      break
    }
  }
  if (send) wet.gain.value = m
  else {
    dry.gain.value = 1 - m
    wet.gain.value = m
  }
  return { input, output }
}

/** everything live, in order: channels, effect, left-right; or null when there is nothing */
export function live(ctx: BaseAudioContext, buf: AudioBuffer, v: Voice | undefined, from: number, until: number, started: Started[]): Ends | null {
  if (!v) return null
  const pan = v.pan ? new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, v.pan / 100)) }) : null
  const ends = [channels(ctx, buf, v.channels), effect(ctx, v.effect, v.mix ?? 70, from, until, started), pan && { input: pan, output: pan }].filter((x) => !!x)
  if (!ends.length) return null
  for (let i = 1; i < ends.length; i++) ends[i - 1].output.connect(ends[i].input)
  return { input: ends[0].input, output: ends.at(-1)!.output }
}
