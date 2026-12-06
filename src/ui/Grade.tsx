// Colour, laid out the way CapCut's 调整 panel is: 基础, HSL, 曲线, 色轮, then a part of the
// picture (蒙版) and looks (LUT). Every section can be switched off, folded and reset.
// Used for film and image clips and for adjustment layers.

import { useEffect, useRef, useState, type PointerEvent as RP } from 'react'
import { curveAt, graded, HSL_COLORS, keyAt, LOCAL, LOOKS, loopAt, lutError, matchOf, stats, STRAIGHT, WHEEL_SCALE, wheelFrom, wheelHue, wheelVec, whiteBalance } from '../engine/grade'
import { end, findClip, isAdjust, isMedia, patchClip, uid, type AdjustClip, type Clip, type Color, type ColorPart, type Curve, type HslColor, type Local, type MediaClip, type Project, type Wheel } from '../shared/model'
import { land } from '../shared/rows'
import { api, q } from './api'
import { Icon } from './icons'
import { Num, Pick, Sec } from './Inspector'
import { Box, Part, Pills, Slide, TRACK } from './Parts'
import { useEd, useTime, type Editor } from './store'

const graded_ = (c: Clip): c is MediaClip | AdjustClip => isMedia(c) || isAdjust(c)

/** the grade copied with 复制调色; kept for the whole session, across clips and timelines */
let copied: Color | null = null

const moved = (w: Wheel | undefined) => !!w && !!(w.x || w.y || w.l)

/** nothing left over that does nothing, so the project file stays readable */
function tidy(c: Color): Color | undefined {
  const o: Color = { ...c }
  for (const k of Object.keys(o) as (keyof Color)[]) {
    const v = o[k]
    if (v === undefined || v === 0) delete o[k]
    else if (k === 'lift' || k === 'gamma' || k === 'gain' || k === 'offset') {
      if (!moved(v as Wheel)) delete o[k]
    }
  }
  if (o.curves && Object.values(o.curves).every((x) => !x || (x.length === 2 && x[0][0] === 0 && x[0][1] === 0 && x[1][0] === 1 && x[1][1] === 1))) delete o.curves
  if (o.hues && Object.values(o.hues).every((x) => !x || !x.length)) delete o.hues
  if (o.hsl) {
    const h = Object.fromEntries(Object.entries(o.hsl).filter(([, v]) => v && (v.h || v.s || v.l)))
    if (Object.keys(h).length) o.hsl = h
    else delete o.hsl
  }
  if (o.log) {
    const l = { ...o.log }
    for (const k of ['shadow', 'mid', 'high', 'offset'] as const) if (!moved(l[k])) delete l[k]
    if (l.mix === 100) delete l.mix
    if (Object.keys(l).length) o.log = l
    else delete o.log
  }
  if (o.wheelMix === 100) delete o.wheelMix
  if (o.off && !o.off.length) delete o.off
  if (o.lut && !o.lut.look && !o.lut.file) delete o.lut
  return Object.keys(o).length ? o : undefined
}

/** add an adjustment layer at the playhead, above everything; it is selected */
export function addAdjust(ed: Editor) {
  const p = ed.state.p
  const t = ed.time
  // as long as the clip under the playhead, or three seconds
  const under = p.tracks.find((x) => x.main)?.clips.find((c) => c.start <= t + 1e-4 && t < end(c))
  const start = under ? under.start : Math.max(0, +(Math.round(t * p.fps) / p.fps).toFixed(5))
  const dur = under ? under.dur : 3
  const c: AdjustClip = { id: uid(), type: 'adjust', start, dur, color: {} }
  const top = [...p.tracks].reverse().find((x) => x.kind === 'video')
  ed.edit((x) => land(x, c, { before: top?.id ?? null }, 'fx'))
  if (findClip(ed.state.p, c.id)) {
    ed.select([c.id])
    ed.toast('加了调节图层：它会调下面所有画面的颜色')
  }
}

// ---------- my presets ----------

const PRESETS = 'mycut-gradePresets'
interface Preset {
  name: string
  color: Color
}
const loadPresets = (): Preset[] => {
  try {
    const v = JSON.parse(localStorage.getItem(PRESETS) ?? '[]') as Preset[]
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
const savePresets = (l: Preset[]) => {
  localStorage.setItem(PRESETS, JSON.stringify(l))
  window.dispatchEvent(new Event('mycut-presets'))
}
function usePresets() {
  const [l, setL] = useState(loadPresets)
  useEffect(() => {
    const f = () => setL(loadPresets())
    window.addEventListener('mycut-presets', f)
    return () => window.removeEventListener('mycut-presets', f)
  }, [])
  return l
}

type GTab = 'basic' | 'hsl' | 'curves' | 'wheels' | 'mask' | 'lut'
const GTABS: [GTab, string][] = [['basic', '基础'], ['hsl', 'HSL'], ['curves', '曲线'], ['wheels', '色轮'], ['mask', '蒙版'], ['lut', 'LUT']]
let lastGTab: GTab = 'basic'

type Set_ = (f: Partial<Color>, key?: string) => void
type Paint = (f: (c: Color) => Color, key: string) => void

export function GradeForm({ ed, p, ids, color, adjust }: { ed: Editor; p: Project; ids: string[]; color: Color | undefined; adjust?: boolean }) {
  const c = color ?? {}
  const [tab, setTab] = useState<GTab>(lastGTab)
  const paint: Paint = (f, key) => ed.edit((x) => patchClip(x, ids, (o) => (graded_(o) ? { ...o, color: tidy(f(o.color ?? {})) } : o)), `${key}-${ids[0]}`)
  const set: Set_ = (f, key = `color${Object.keys(f)}`) => paint((o) => ({ ...o, ...f }), key)
  const first = findClip(p, ids[0])?.clip
  const media = first && isMedia(first) ? first : null
  const seen = useTime(ed, (t) => ids.some((id) => {
    const f = findClip(ed.state.p, id)
    return !!f && t >= f.clip.start && t < end(f.clip)
  }))
  const same = media ? p.tracks.flatMap((t) => (t.locked || t.kind !== 'video' ? [] : t.clips.filter((o) => isMedia(o) && o.asset === media.asset))) : []
  const every = p.tracks.flatMap((t) => (t.locked || t.kind !== 'video' ? [] : t.clips.filter((o) => isMedia(o) && p.assets[o.asset]?.kind !== 'audio')))
  const putAll = (list: Clip[], what: string) => {
    ed.edit((x) => patchClip(x, list.map((o) => o.id), (o) => (graded_(o) ? { ...o, color: tidy({ ...color }) } : o)))
    ed.toast(`${list.length} 段${what}都用这个调色了`)
  }
  const off = new Set(c.off ?? [])
  const toggle = (part: ColorPart) => (on: boolean) =>
    paint((o) => {
      const s = new Set(o.off ?? [])
      if (on) s.delete(part)
      else s.add(part)
      return { ...o, off: [...s] }
    }, `off${part}`)
  const presets = usePresets()

  return (
    <div className="grade">
      {!seen && (
        <p className="warn">播放头不在这一段上，看不到调色的变化。<button className="mini" onClick={() => { const f = findClip(p, ids[0]); if (f) ed.seek(f.clip.start + Math.min(f.clip.dur / 2, 1)) }}>跳到这一段</button></p>
      )}
      <div className="gradebar">
        <button className="mini" title="复制这一段的全部调色" onClick={() => { copied = structuredClone(c); ed.toast('调色复制好了，选别的片段再按「粘贴」') }}><Icon n="copy" size={13} /> 复制</button>
        <button className="mini" disabled={!copied} title="把复制的调色放到选中的片段" onClick={() => copied && paint(() => structuredClone(copied!), 'paste')}>粘贴</button>
        <button className="mini" onClick={() => paint(() => ({}), 'reset')}>全部还原</button>
      </div>
      <Pills v={tab} all={GTABS} on={(t) => { lastGTab = t; setTab(t) }} />

      {tab === 'basic' && <Basic ed={ed} c={c} set={set} paint={paint} on={!off.has('basic')} toggle={toggle('basic')} media={adjust ? null : media} />}
      {tab === 'hsl' && <Hsl ed={ed} c={c} set={set} on={!off.has('hsl')} toggle={toggle('hsl')} />}
      {tab === 'curves' && <Curves ed={ed} c={c} set={set} off={off} toggle={toggle} />}
      {tab === 'wheels' && <Wheels c={c} set={set} paint={paint} off={off} toggle={toggle} />}
      {tab === 'mask' && <LocalForm ed={ed} id={ids[0]} c={c} set={set} paint={paint} />}
      {tab === 'lut' && (
        <>
          <Looks ed={ed} c={c} set={set} />
          <Part title="我的预设" shut={!presets.length}>
            {presets.length ? (
              <div className="presets">
                {presets.map((x, i) => (
                  <span key={i} className="preset">
                    <button onClick={() => paint(() => structuredClone(x.color), 'preset')} title="用这个预设">{x.name}</button>
                    <button className="mini" aria-label={`删掉${x.name}`} title="删掉这个预设" onClick={() => savePresets(presets.filter((_, k) => k !== i))}><Icon n="x" size={12} /></button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="tip">调好后按下面的「保存预设」，以后一键套用。</p>
            )}
          </Part>
          {!adjust && media && <Match ed={ed} p={p} media={media} ids={ids} c={c} paint={paint} />}
        </>
      )}

      <div className="gradefoot">
        {same.length > ids.length && <button className="mini" title="同一支影片剪开的每一段" onClick={() => putAll(same, '（同一支影片）')}>同片 {same.length} 段</button>}
        <button onClick={() => {
          if (!graded(c)) return ed.toast('还没调任何东西')
          const name = `预设 ${presets.length + 1}`
          savePresets([...presets, { name, color: structuredClone(c) }])
          ed.toast(`存成「${name}」了，在「LUT」里找得到`)
        }}>保存预设</button>
        <button disabled={every.length <= ids.length} title={`整部片的全部 ${every.length} 段画面`} onClick={() => putAll(every, '画面')}>应用全部</button>
      </div>
    </div>
  )
}

// ---------- 基础 ----------

function Basic({ ed, c, set, paint, on, toggle, media }: { ed: Editor; c: Color; set: Set_; paint: Paint; on: boolean; toggle: (on: boolean) => void; media: MediaClip | null }) {
  const S = (k: keyof Color, label: string, min = -100, track?: string, base?: number, def = 0) => (
    <Slide label={label} v={(c[k] as number | undefined) ?? def} min={min} max={100} base={base} track={track} on={(v) => set({ [k]: v })} />
  )
  return (
    <Part title="调节" on={on} toggle={toggle} reset={() => paint((o) => ({ ...o, exposure: 0, contrast: 0, saturation: 0, vibrance: 0, temperature: 0, tint: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, lightsense: 0, sharpen: 0, clarity: 0, fade: 0, vignette: 0, grain: 0, grainSize: undefined, halation: 0, halationSize: undefined }), 'basic')}>
      <h5>色彩
        {media && (
          <span className="h5btns">
            <button className="mini" title="让画面中间调子的平均颜色变成灰，去掉偏黄偏蓝" onClick={() => void ed.tryIt(async () => {
              const px = await ed.player?.grab(media, ed.time)
              if (!px) throw new Error('这一段的画面还没准备好')
              set(whiteBalance(stats(px)), 'wb')
              ed.toast('自动白平衡好了')
            })}>自动白平衡</button>
            <button className="mini" title="在画面上点一个应该是白色或灰色的地方" onClick={() => ed.pick(([r, g, b]) => {
              const lin = (v: number) => Math.pow(v, 2.2)
              const s = stats(new Uint8ClampedArray([r * 255, g * 255, b * 255, 255]))
              // the picked colour is already graded only by what is before it; start from no white balance
              set(whiteBalance({ ...s, mid: [lin(r), lin(g), lin(b)] }), 'wb')
            })}><Icon n="drop" size={13} /></button>
          </span>
        )}
      </h5>
      {S('temperature', '色温', -100, TRACK.temperature)}
      {S('tint', '色调', -100, TRACK.tint)}
      {S('saturation', '饱和度', -100, TRACK.saturation, 0)}
      {S('vibrance', '自然饱和度', -100, TRACK.vibrance, 0)}
      <h5>明度</h5>
      {S('exposure', '亮度')}
      {S('contrast', '对比度')}
      {S('highlights', '高光')}
      {S('shadows', '阴影')}
      {S('whites', '白色')}
      {S('blacks', '黑色')}
      {S('lightsense', '光感')}
      <h5>效果</h5>
      {S('sharpen', '锐化', 0)}
      {S('clarity', '清晰', 0)}
      {S('grain', '颗粒', 0)}
      {(c.grain ?? 0) > 0 && S('grainSize', '颗粒粗细', 0, undefined, 35, 35)}
      {S('fade', '褪色', 0)}
      {S('vignette', '暗角')}
      {S('halation', '光晕', 0)}
      {(c.halation ?? 0) > 0 && S('halationSize', '光晕范围', 0, undefined, 40, 40)}
    </Part>
  )
}

// ---------- HSL ----------

/** the nearest of the eight to a picked colour */
function nearestColor(r: number, g: number, b: number): HslColor {
  const h = keyAt(r, g, b).hue
  let best = HSL_COLORS[0]
  for (const x of HSL_COLORS) {
    const d = (a: number) => Math.min(Math.abs(a - h), 360 - Math.abs(a - h))
    if (d(x[1]) < d(best[1])) best = x
  }
  return best[0]
}

let lastHsl: HslColor = 'red'

function Hsl({ ed, c, set, on, toggle }: { ed: Editor; c: Color; set: Set_; on: boolean; toggle: (on: boolean) => void }) {
  const [k, setK] = useState<HslColor>(lastHsl)
  const pick = (x: HslColor) => { lastHsl = x; setK(x) }
  const deg = HSL_COLORS.find((x) => x[0] === k)![1]
  const v = c.hsl?.[k] ?? {}
  const put = (f: { h?: number; s?: number; l?: number }) => set({ hsl: { ...c.hsl, [k]: { ...v, ...f } } }, `hsl${k}${Object.keys(f)}`)
  return (
    <Part title="HSL" on={on} toggle={toggle} reset={() => set({ hsl: undefined }, 'hsl')}>
      <div className="hslrow">
        {HSL_COLORS.map(([id, d, n]) => {
          const x = c.hsl?.[id]
          return <button key={id} className={k === id ? 'swatch on' : 'swatch'} style={{ background: `hsl(${d} 85% 55%)` }} title={n} aria-label={n} onClick={() => pick(id)}>{x && (x.h || x.s || x.l) ? <i /> : null}</button>
        })}
        <button className="mini" title="在画面上点一个颜色，选最接近的一个" aria-label="吸管" onClick={() => ed.pick(([r, g, b]) => pick(nearestColor(r, g, b)))}><Icon n="drop" size={15} /></button>
      </div>
      <Slide label="色相" v={v.h ?? 0} min={-100} max={100} track={TRACK.hue(deg)} on={(x) => put({ h: x })} />
      <Slide label="饱和度" v={v.s ?? 0} min={-100} max={100} track={TRACK.sat(deg)} on={(x) => put({ s: x })} />
      <Slide label="亮度" v={v.l ?? 0} min={-100} max={100} track={TRACK.lum(deg)} on={(x) => put({ l: x })} />
      <p className="tip">只调某一种颜色：例如只让天空更蓝、草更绿、皮肤更亮。</p>
    </Part>
  )
}

// ---------- curves ----------

type Ch = 'm' | 'r' | 'g' | 'b'
type HueCh = 'hue' | 'sat' | 'lum' | 'lumSat' | 'satSat' | 'satLum'
const CH: [Ch, string, string][] = [['m', 'L', '#e6e6e6'], ['r', 'R', '#ff5a5a'], ['g', 'G', '#4fd66a'], ['b', 'B', '#5a9bff']]
/** the six: what is picked along the bottom, and whether it goes round */
const HUE: [HueCh, string, 'hue' | 'lum' | 'sat'][] = [
  ['hue', '色相与色相', 'hue'],
  ['sat', '色相与饱和度', 'hue'],
  ['lum', '色相与亮度', 'hue'],
  ['lumSat', '亮度与饱和度', 'lum'],
  ['satSat', '饱和度与饱和度', 'sat'],
  ['satLum', '饱和度与亮度', 'sat'],
]
const DOTS = [0, 60, 120, 180, 240, 300]

/** a point at x that only moves what is near it: two more either side hold the line */
function addAt(pts: Curve, x: number, at: (x: number) => number, loop: boolean): Curve {
  const w = 0.07
  const list: Curve = [...pts]
  for (const p of [x - w, x, x + w]) {
    const px = loop ? ((p % 1) + 1) % 1 : Math.min(1, Math.max(0, p))
    if (list.some(([a]) => Math.abs(a - px) < 0.02)) continue
    list.push([+px.toFixed(4), +at(px).toFixed(4)])
  }
  return list.sort((a, b) => a[0] - b[0])
}

let lastCh: Ch = 'm'

function Curves({ ed, c, set, off, toggle }: { ed: Editor; c: Color; set: Set_; off: Set<ColorPart>; toggle: (p: ColorPart) => (on: boolean) => void }) {
  const [ch, setCh] = useState<Ch>(lastCh)
  const pts = c.curves?.[ch] ?? STRAIGHT
  const color = CH.find((x) => x[0] === ch)![2]
  return (
    <>
      <Part title="RGB曲线" on={!off.has('curves')} toggle={toggle('curves')} reset={() => set({ curves: undefined }, 'curves')}>
        <div className="chans">
          {CH.map(([k, n, col]) => (
            <button key={k} className={ch === k ? 'on' : ''} style={{ ['--c' as string]: col }} onClick={() => { lastCh = k; setCh(k) }}>{n}{c.curves?.[k] ? <i /> : null}</button>
          ))}
          <button className="mini" title="在画面上点一个地方，在线上加一个点" aria-label="吸管" onClick={() => ed.pick(([r, g, b]) => {
            const x = ch === 'm' ? 0.2126 * r + 0.7152 * g + 0.0722 * b : ch === 'r' ? r : ch === 'g' ? g : b
            set({ curves: { ...c.curves, [ch]: addAt(pts, x, (v) => curveAt(pts, v), false) } }, `curve${ch}`)
          })}><Icon n="drop" size={15} /></button>
        </div>
        <CurvePad pts={pts} color={color} bg="light" on={(v) => set({ curves: { ...c.curves, [ch]: v } }, `curve${ch}`)} />
        <p className="tip">点线上加点，拖动调整，双击点删掉。</p>
      </Part>
      <Part title="色相饱和度曲线" on={!off.has('hues')} toggle={toggle('hues')} reset={() => set({ hues: undefined }, 'hues')}>
        {HUE.map(([k, n, along]) => {
          const loop = along === 'hue'
          const list = c.hues?.[k] ?? []
          const at = (x: number) => (list.length ? (loop ? loopAt(list, x) : curveAt(list, x)) : 0.5)
          const put = (v: Curve) => set({ hues: { ...c.hues, [k]: v } }, `hue${k}`)
          return (
            <div key={k} className="huecurve">
              <h5>{n}
                <span className="h5btns">
                  <button className="mini" title="在画面上点一个颜色，在线上加一个点" aria-label={`${n}吸管`} onClick={() => ed.pick(([r, g, b]) => {
                    const key = keyAt(r, g, b)
                    const x = along === 'hue' ? key.hue / 360 : along === 'lum' ? 0.2126 * r + 0.7152 * g + 0.0722 * b : (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1e-4, Math.max(r, g, b))
                    put(addAt(list, x, at, loop))
                  })}><Icon n="drop" size={14} /></button>
                  <button className="mini" title="重置" aria-label={`重置${n}`} onClick={() => set({ hues: { ...c.hues, [k]: undefined } }, `hue${k}`)}><Icon n="undo" size={14} /></button>
                </span>
              </h5>
              <CurvePad loop={loop} flat pts={list} color="#fff" bg={along === 'hue' ? 'rainbow' : along === 'lum' ? 'light' : 'grey'} on={put} />
              {loop && (
                <div className="huedots">
                  {DOTS.map((d) => <button key={d} style={{ background: `hsl(${d} 85% 55%)` }} aria-label={`加一个 ${d}° 的点`} title="在这个颜色上加一个点" onClick={() => put(addAt(list, d / 360, at, true))} />)}
                </div>
              )}
            </div>
          )
        })}
      </Part>
    </>
  )
}

function CurvePad({ pts, on, loop, flat, color, bg }: { pts: Curve; on: (v: Curve) => void; loop?: boolean; flat?: boolean; color: string; bg: 'rainbow' | 'light' | 'grey' }) {
  const svg = useRef<SVGSVGElement>(null)
  const W = 240
  const H = flat ? 120 : 240
  const sorted = [...pts].sort((a, b) => a[0] - b[0])
  const at = (x: number) => (flat && !sorted.length ? 0.5 : loop ? loopAt(sorted, x) : curveAt(sorted, x))
  const path = Array.from({ length: 97 }, (_, i) => {
    const x = i / 96
    return `${i ? 'L' : 'M'}${(x * W).toFixed(1)},${((1 - Math.min(1, Math.max(0, at(x)))) * H).toFixed(1)}`
  }).join('')
  const down = (e: RP) => {
    e.preventDefault()
    const el = svg.current!
    const r = el.getBoundingClientRect()
    const toX = (cx: number) => Math.min(1, Math.max(0, (cx - r.left) / r.width))
    const toY = (cy: number) => Math.min(1, Math.max(0, 1 - (cy - r.top) / r.height))
    const px = toX(e.clientX)
    const py = toY(e.clientY)
    let list: Curve = sorted.map((p) => [p[0], p[1]])
    let i = list.findIndex(([x, y]) => Math.hypot((x - px) * r.width, (y - py) * r.height) < 9)
    if (i < 0) {
      // on the line: the new point goes where the line is, so nothing jumps
      list.push([+px.toFixed(4), +at(px).toFixed(4)])
      list.sort((a, b) => a[0] - b[0])
      i = list.findIndex(([x]) => x === +px.toFixed(4))
      on(list)
    }
    el.setPointerCapture(e.pointerId)
    const ends = !loop && !flat && (i === 0 || i === list.length - 1)
    const move = (ev: PointerEvent) => {
      const lo = i > 0 ? list[i - 1][0] + 0.01 : 0
      const hi = i < list.length - 1 ? list[i + 1][0] - 0.01 : 1
      const nx = ends ? list[i][0] : Math.min(hi, Math.max(lo, toX(ev.clientX)))
      list = list.map((p, k) => (k === i ? [+nx.toFixed(4), +toY(ev.clientY).toFixed(4)] : p))
      on(list)
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const dbl = (e: React.MouseEvent) => {
    const r = svg.current!.getBoundingClientRect()
    const px = (e.clientX - r.left) / r.width
    const py = 1 - (e.clientY - r.top) / r.height
    const i = sorted.findIndex(([x, y]) => Math.hypot((x - px) * r.width, (y - py) * r.height) < 9)
    if (i < 0) return
    if (!loop && !flat && (i === 0 || i === sorted.length - 1)) return on(sorted.map((p, k) => (k === i ? [p[0], p[0]] : p)))
    on(sorted.filter((_, k) => k !== i))
  }
  const fill = bg === 'rainbow' ? 'url(#cc-rainbow)' : bg === 'light' ? 'url(#cc-light)' : 'url(#cc-grey)'
  return (
    <svg ref={svg} className={flat ? 'curve flat' : 'curve'} viewBox={`0 0 ${W} ${H}`} onPointerDown={down} onDoubleClick={dbl}>
      <defs>
        <linearGradient id="cc-rainbow">{[0, 60, 120, 180, 240, 300, 360].map((h) => <stop key={h} offset={h / 360} stopColor={`hsl(${h} 85% 55%)`} />)}</linearGradient>
        <linearGradient id="cc-light"><stop offset={0} stopColor="#000" /><stop offset={1} stopColor="#fff" /></linearGradient>
        <linearGradient id="cc-grey"><stop offset={0} stopColor="#777" /><stop offset={1} stopColor="hsl(0 90% 55%)" /></linearGradient>
        <linearGradient id="cc-up" x1={0} y1={1} x2={0} y2={0}><stop offset={0} stopColor="#000" /><stop offset={1} stopColor="#fff" /></linearGradient>
      </defs>
      <rect x={0} y={H - 5} width={W} height={5} fill={fill} />
      {!flat && <rect x={0} y={0} width={5} height={H} fill="url(#cc-up)" />}
      {[0.25, 0.5, 0.75].map((g) => <line key={`v${g}`} x1={g * W} x2={g * W} y1={0} y2={H} className="grid" />)}
      {[0.25, 0.5, 0.75].map((g) => <line key={`h${g}`} y1={g * H} y2={g * H} x1={0} x2={W} className={flat && g === 0.5 ? 'grid mid' : 'grid'} />)}
      {!flat && <line x1={0} y1={H} x2={W} y2={0} className="grid" />}
      <path d={path} stroke={color} />
      {sorted.map(([x, y], i) => <circle key={i} cx={x * W} cy={(1 - y) * H} r={4.5} fill={color} />)}
    </svg>
  )
}

// ---------- colour wheels ----------

type WheelMode = 'primary' | 'log'
const PRIMARY: [(typeof import('../engine/grade').WHEELS)[number], string][] = [['lift', '暗部'], ['gamma', '中灰'], ['gain', '亮部'], ['offset', '偏移']]
const LOGW: ['shadow' | 'mid' | 'high' | 'offset', string, string][] = [['shadow', '阴影', 'shadow'], ['mid', '中间调', 'mid'], ['high', '高光', 'high'], ['offset', '偏移', 'logOffset']]

function Wheels({ c, set, paint, off, toggle }: { c: Color; set: Set_; paint: Paint; off: Set<ColorPart>; toggle: (p: ColorPart) => (on: boolean) => void }) {
  const [mode, setMode] = useState<WheelMode>(() => (c.log && !['lift', 'gamma', 'gain', 'offset'].some((k) => moved(c[k as 'lift'])) ? 'log' : 'primary'))
  const log = mode === 'log'
  const part: ColorPart = log ? 'log' : 'wheels'
  const pick = (
    <select className="wheelmode" value={mode} aria-label="色轮种类" onChange={(e) => setMode(e.target.value as WheelMode)} onClick={(e) => e.stopPropagation()}>
      <option value="primary">一级色轮</option>
      <option value="log">log色轮</option>
    </select>
  )
  return (
    <Part title="色轮" on={!off.has(part)} toggle={toggle(part)} extra={pick} reset={() => (log ? set({ log: undefined }, 'log') : paint((o) => ({ ...o, lift: undefined, gamma: undefined, gain: undefined, offset: undefined, wheelMix: undefined }), 'wheels'))}>
      <Slide label="强度" v={log ? (c.log?.mix ?? 100) : (c.wheelMix ?? 100)} min={0} max={100} base={100} on={(v) => (log ? set({ log: { ...c.log, mix: v } }, 'logmix') : set({ wheelMix: v }, 'wheelmix'))} />
      <div className="wheels">
        {log
          ? LOGW.map(([k, n, sc]) => <ColorWheel key={k} label={n} w={c.log?.[k]} scale={WHEEL_SCALE[sc]} on={(w) => set({ log: { ...c.log, [k]: w } }, `log${k}`)} />)
          : PRIMARY.map(([k, n]) => <ColorWheel key={k} label={n} w={c[k]} scale={WHEEL_SCALE[k]} on={(w) => set({ [k]: w }, `wheel${k}`)} />)}
      </div>
      <p className="tip">拖圆点改颜色（⇧ 慢一点），右边的弧改明暗，下面的 R G B 可以直接打数字。双击圆盘还原。</p>
    </Part>
  )
}

/** the wheel's colours: hue 0 (red) to the right, going round the other way from the clock */
const DISC = `radial-gradient(circle, rgba(128,128,128,1) 0%, rgba(128,128,128,0.55) 35%, rgba(128,128,128,0) 72%), conic-gradient(from 90deg, ${Array.from({ length: 13 }, (_, i) => `hsl(${(360 - i * 30) % 360} 75% 52%) ${i * 30}deg`).join(', ')})`

function ColorWheel({ label, w, scale, on }: { label: string; w: Wheel | undefined; scale: [number, number]; on: (w: Wheel | undefined) => void }) {
  const pad = useRef<HTMLDivElement>(null)
  const arc = useRef<SVGSVGElement>(null)
  const x = w?.x ?? 0
  const y = w?.y ?? 0
  const l = w?.l ?? 0
  const down = (e: RP) => {
    e.preventDefault()
    const el = pad.current!
    el.setPointerCapture(e.pointerId)
    const r = el.getBoundingClientRect()
    const start = { cx: e.clientX, cy: e.clientY, x, y }
    const move = (ev: PointerEvent) => {
      const k = (ev.shiftKey ? 0.25 : 1) * (200 / r.width)
      let nx = start.x + (ev.clientX - start.cx) * k
      let ny = start.y - (ev.clientY - start.cy) * k
      const d = Math.hypot(nx, ny)
      if (d > 100) {
        nx = (nx / d) * 100
        ny = (ny / d) * 100
      }
      on({ ...w, x: Math.round(nx), y: Math.round(ny) })
    }
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  // the arc on the right: up is lighter
  const arcDown = (e: RP) => {
    e.preventDefault()
    const el = arc.current!
    el.setPointerCapture(e.pointerId)
    const r = el.getBoundingClientRect()
    const to = (cy: number) => Math.round(Math.max(-100, Math.min(100, (0.5 - (cy - r.top) / r.height) * 220)))
    on({ ...w, l: to(e.clientY) })
    const move = (ev: PointerEvent) => on({ ...w, l: to(ev.clientY) })
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  const hue = wheelHue(x, y)
  const v = wheelVec(w, scale[0], scale[1])
  const setRgb = (i: number, n: number) => {
    const nv = [...v] as [number, number, number]
    nv[i] = n
    on(wheelFrom(nv, scale[0], scale[1]))
  }
  // the knob on the arc: -100 at the bottom, 100 at the top
  const a = (-l / 100) * 0.9
  const R = 50
  const kx = 50 + Math.cos(a) * R
  const ky = 50 + Math.sin(a) * R
  return (
    <div className="cwheel">
      <h5>{label}<span className="h5btns"><button className="mini" title="重置" aria-label={`重置${label}`} onClick={() => on(undefined)}><Icon n="undo" size={13} /></button></span></h5>
      <div className="disc-wrap">
        <div ref={pad} className="disc" style={{ background: DISC }} onPointerDown={down} onDoubleClick={() => on({ ...w, x: 0, y: 0 })} title="拖动改颜色，⇧ 慢一点，双击还原" role="slider" aria-label={`${label}颜色`} aria-valuenow={Math.round(Math.hypot(x, y))}>
          <i className="cross" />
          <i className="dot" style={{ left: `${50 + x / 2}%`, top: `${50 - y / 2}%`, background: x || y ? `hsl(${hue * 360} 90% 60%)` : '#fff' }} />
        </div>
        <svg ref={arc} className="lumarc" viewBox="0 0 100 100" onPointerDown={arcDown} onDoubleClick={() => on({ ...w, l: 0 })} role="slider" aria-label={`${label}明暗`} aria-valuenow={l}>
          <path d={`M ${50 + Math.cos(-0.9) * R} ${50 + Math.sin(-0.9) * R} A ${R} ${R} 0 0 1 ${50 + Math.cos(0.9) * R} ${50 + Math.sin(0.9) * R}`} />
          <circle cx={kx} cy={ky} r={4.5} />
        </svg>
      </div>
      <div className="rgb">
        {(['R', 'G', 'B'] as const).map((n, i) => (
          <label key={n}><span>{n}</span><Box v={+v[i].toFixed(2)} min={-1} max={1} step={0.01} label={`${label} ${n}`} on={(x) => setRgb(i, x)} /></label>
        ))}
      </div>
    </div>
  )
}

// ---------- looks ----------

function Looks({ ed, c, set }: { ed: Editor; c: Color; set: (f: Partial<Color>, key?: string) => void }) {
  const [files, setFiles] = useState<string[]>([])
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    void api<{ files: string[] }>(`luts?p=${q(ed.folder)}`).then((r) => setFiles(r.files)).catch(() => {})
  }, [ed.folder])
  const mix = c.lut?.mix ?? 100
  const bad = c.lut?.file ? lutError(ed.folder, c.lut.file) : null
  const add = (f: File) =>
    void ed.tryIt(async () => {
      const r = await api<{ file: string }>(`lut?p=${q(ed.folder)}&name=${q(f.name)}`, { method: 'PUT', body: f })
      setFiles((x) => [...new Set([...x, r.file])].sort())
      set({ lut: { file: r.file, mix } }, 'lut')
      ed.toast(`LUT「${r.file}」放进项目了`)
    })
  return (
    <Part title="LUT" reset={() => set({ lut: undefined }, 'lut')}>
      <div className="looks">
        {LOOKS.map((l) => (
          <button key={l.id} className={c.lut?.look === l.id && !c.lut.file ? 'on' : ''} style={{ background: `linear-gradient(135deg, ${l.hue[0]}, ${l.hue[1]})` }} onClick={() => set({ lut: { look: l.id, mix } }, 'lut')}>
            <span>{l.name}</span>
          </button>
        ))}
      </div>
      {files.length > 0 && (
        <div className="lutfiles">
          {files.map((f) => <button key={f} className={c.lut?.file === f ? 'on' : ''} onClick={() => set({ lut: { file: f, mix } }, 'lut')} title={f}>{f.replace(/\.cube$/i, '')}</button>)}
        </div>
      )}
      <button className="wide" onClick={() => input.current?.click()}>导入 .cube LUT…</button>
      <input ref={input} type="file" accept=".cube" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) add(f) }} />
      {bad && <p className="warn">{bad}</p>}
      {(c.lut?.look || c.lut?.file) && <Slide label="强度" v={mix} min={0} max={100} base={100} on={(v) => set({ lut: { ...c.lut, mix: v } }, 'lutmix')} />}
      <p className="tip">.cube 会复制到项目里（.cut/luts），换电脑导出也一样。</p>
    </Part>
  )
}

// ---------- one part of the picture ----------

const LOCAL_NAMES: Record<(typeof LOCAL)[number], string> = { exposure: '曝光', contrast: '对比', saturation: '饱和度', temperature: '色温', tint: '色调', hue: '色相' }

function LocalForm({ ed, id, c, set, paint }: { ed: Editor; id: string; c: Color; set: (f: Partial<Color>, key?: string) => void; paint: (f: (c: Color) => Color, key: string) => void }) {
  const l = c.local ?? {}
  const maskOf = useEd(ed, (s) => s.maskOf)
  const showing = maskOf === id
  const put = (f: Partial<Local>, key = `local${Object.keys(f)}`) => paint((o) => ({ ...o, local: { ...o.local, ...f } }), key)
  const k = l.key
  const sh = l.shape
  // the selection is shown while this form is open and the switch is on
  useEffect(() => () => { if (ed.state.maskOf === id) ed.put({ maskOf: null }) }, [ed, id])
  return (
    <Part title="蒙版" reset={() => { set({ local: undefined }, 'local'); ed.put({ maskOf: null }) }}>
      <div className="btns">
        <button className={k ? 'on' : ''} title="在画面上点一个颜色：只调这个颜色" onClick={() => ed.pick(([r, g, b]) => { put({ key: keyAt(r, g, b) }, 'localkey'); ed.put({ maskOf: id }) })}><Icon n="drop" size={13} /> 选颜色</button>
        <button className={sh?.kind === 'circle' ? 'on' : ''} onClick={() => { put({ shape: { kind: 'circle', x: 0.5, y: 0.4, w: 0.25, h: 0.2, soft: 40, ...(sh ? { x: sh.x, y: sh.y, w: sh.w, h: sh.h, soft: sh.soft, rot: sh.rot } : {}) } }, 'localshape'); ed.put({ maskOf: id }) }}>圆形</button>
        <button className={sh?.kind === 'rect' ? 'on' : ''} onClick={() => { put({ shape: { kind: 'rect', x: 0.5, y: 0.4, w: 0.25, h: 0.2, soft: 20, ...(sh ? { x: sh.x, y: sh.y, w: sh.w, h: sh.h, soft: sh.soft, rot: sh.rot } : {}) } }, 'localshape'); ed.put({ maskOf: id }) }}>方形</button>
      </div>
      {(k || sh) && (
        <>
          <div className="btns">
            <label className="check"><input type="checkbox" checked={showing} onChange={(e) => ed.put({ maskOf: e.target.checked ? id : null })} /> 显示选区</label>
            <label className="check"><input type="checkbox" checked={!!l.invert} onChange={(e) => put({ invert: e.target.checked || undefined })} /> 反选</label>
          </div>
          {k && (
            <>
              <h5>颜色 <i className="swatch" style={{ background: `hsl(${k.hue} 80% 55%)` }} /> <button className="mini" onClick={() => put({ key: undefined })}>不用颜色</button></h5>
              <Slide label="色相" v={k.hue} min={0} max={360} on={(v) => put({ key: { ...k, hue: v } })} />
              <Slide label="范围" v={k.width} min={2} max={120} on={(v) => put({ key: { ...k, width: v } })} />
              <Slide label="饱和从" v={k.sat?.[0] ?? 0} min={0} max={100} on={(v) => put({ key: { ...k, sat: [v, k.sat?.[1] ?? 100] } })} />
              <Slide label="饱和到" v={k.sat?.[1] ?? 100} min={0} max={100} on={(v) => put({ key: { ...k, sat: [k.sat?.[0] ?? 0, v] } })} />
              <Slide label="亮度从" v={k.lum?.[0] ?? 0} min={0} max={100} on={(v) => put({ key: { ...k, lum: [v, k.lum?.[1] ?? 100] } })} />
              <Slide label="亮度到" v={k.lum?.[1] ?? 100} min={0} max={100} on={(v) => put({ key: { ...k, lum: [k.lum?.[0] ?? 0, v] } })} />
              <Slide label="边缘柔和" v={k.soft ?? 40} min={0} max={100} base={40} on={(v) => put({ key: { ...k, soft: v } })} />
            </>
          )}
          {sh && (
            <>
              <h5>{sh.kind === 'circle' ? '圆形' : '方形'} <button className="mini" onClick={() => put({ shape: undefined })}>不用形状</button></h5>
              <Slide label="左右" v={Math.round(sh.x * 100)} min={0} max={100} base={50} on={(v) => put({ shape: { ...sh, x: v / 100 } })} />
              <Slide label="上下" v={Math.round(sh.y * 100)} min={0} max={100} base={50} on={(v) => put({ shape: { ...sh, y: v / 100 } })} />
              <Slide label="宽" v={Math.round(sh.w * 100)} min={1} max={100} on={(v) => put({ shape: { ...sh, w: v / 100 } })} />
              <Slide label="高" v={Math.round(sh.h * 100)} min={1} max={100} on={(v) => put({ shape: { ...sh, h: v / 100 } })} />
              <Slide label="旋转" v={sh.rot ?? 0} min={-180} max={180} base={0} on={(v) => put({ shape: { ...sh, rot: v } })} />
              <Slide label="边缘柔和" v={sh.soft ?? 30} min={0} max={100} on={(v) => put({ shape: { ...sh, soft: v } })} />
            </>
          )}
          <h5>选到的地方</h5>
          {LOCAL.map((n) => <Num key={n} label={LOCAL_NAMES[n]} v={l[n] ?? 0} min={-100} max={100} base={0} on={(v) => put({ [n]: v })} />)}
        </>
      )}
      {!k && !sh && <p className="tip">只调一部分：点「选颜色」再点画面（例如皮肤、天空），或用圆形、方形框出一个地方。</p>}
    </Part>
  )
}

// ---------- shot match ----------

function Match({ ed, p, media, ids, c, paint }: { ed: Editor; p: Project; media: MediaClip; ids: string[]; c: Color; paint: (f: (c: Color) => Color, key: string) => void }) {
  const others = p.tracks.flatMap((t) => (t.kind !== 'video' ? [] : t.clips.filter((o): o is MediaClip => isMedia(o) && !ids.includes(o.id) && p.assets[o.asset]?.kind !== 'audio')))
  const [ref, setRef] = useState('')
  const pick = others.find((o) => o.id === ref) ?? others[0]
  if (!others.length) return null
  const name = (o: MediaClip) => `${(p.assets[o.asset]?.name ?? '').replace(/\.[a-z0-9]{2,4}$/i, '')} · ${o.start.toFixed(1)} 秒`
  return (
    <Part title="镜头匹配" shut={!c.match}>
      <select value={pick?.id} onChange={(e) => setRef(e.target.value)} aria-label="参考片段">{others.map((o) => <option key={o.id} value={o.id}>{name(o)}</option>)}</select>
      <div className="btns">
        <button onClick={() => void ed.tryIt(async () => {
          if (!pick || !ed.player) return
          const [a, b] = await Promise.all([ed.player.grab(media, ed.time), ed.player.grab(pick, pick.start + pick.dur / 2)])
          if (!a || !b) throw new Error('画面还没准备好，等一下再试')
          const match = matchOf(stats(a), stats(b))
          // the reference's own grade goes on top, so the two look the same in the end
          const { local: _l, match: _m, ...look } = pick.color ?? {}
          paint((o) => ({ ...look, match, local: o.local }), 'match')
          ed.toast('颜色配好了')
        })}>配合这一段的颜色</button>
        {c.match && <button onClick={() => paint((o) => ({ ...o, match: undefined }), 'match')}>取消匹配</button>}
      </div>
      <p className="tip">把这一段的颜色和亮度配成参考片段那样，参考片段的调色也会一起带过来。</p>
    </Part>
  )
}

// ---------- adjustment layer ----------

export function AdjustForm({ ed, p, list }: { ed: Editor; p: Project; list: AdjustClip[] }) {
  const c = list[0]
  const ids = list.map((x) => x.id)
  const set = (f: Partial<AdjustClip>, k = Object.keys(f).join()) => ed.edit((x) => patchClip(x, ids, (o) => (isAdjust(o) ? { ...o, ...f } : o)), `${k}-${ids[0]}`)
  return (
    <>
      <Sec title="调节图层">
        <input value={c.name ?? ''} placeholder="调节图层" aria-label="名字" onChange={(e) => set({ name: e.target.value || undefined })} />
        <Num label="强度" v={Math.round((c.opacity ?? 1) * 100)} min={0} max={100} unit="%" base={100} on={(v) => set({ opacity: v / 100 })} />
        <Num label="淡入" v={c.fadeIn ?? 0} min={0} max={Math.min(5, Math.max(0.1, c.dur))} step={0.1} unit="秒" base={0} on={(v) => set({ fadeIn: v || undefined })} />
        <Num label="淡出" v={c.fadeOut ?? 0} min={0} max={Math.min(5, Math.max(0.1, c.dur))} step={0.1} unit="秒" base={0} on={(v) => set({ fadeOut: v || undefined })} />
        <p className="tip">它下面所有轨道的画面，在它这段时间里都会用这个调色。拉长、缩短就改变调到哪里。</p>
        {!graded(c.color) && <p className="warn">还没调任何东西。</p>}
      </Sec>
      <GradeForm ed={ed} p={p} ids={ids} color={c.color} adjust />
    </>
  )
}


// ---------- the colour panel: scopes, before/after, adjustment layers ----------

type Scope = 'wave' | 'parade' | 'vector' | 'histo'
let lastScope: Scope = 'wave'

export function ColorPanel({ ed }: { ed: Editor }) {
  const [kind, setKind] = useState<Scope>(lastScope)
  const [split, sel, p] = useEd(ed, (s) => [s.split, s.sel, s.p] as const)
  const out = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    lastScope = kind
    let live = true
    const small = document.createElement('canvas')
    const g = small.getContext('2d', { willReadFrequently: true })!
    const tick = () => {
      if (!live) return
      const src = ed.player?.canvas
      const cv = out.current
      if (src && cv && src.width && !document.hidden) {
        small.width = 256
        small.height = Math.max(1, Math.round((256 * src.height) / src.width))
        g.drawImage(src as CanvasImageSource, 0, 0, small.width, small.height)
        draw(kind, g.getImageData(0, 0, small.width, small.height), cv)
      }
      setTimeout(tick, 160)
    }
    tick()
    return () => void (live = false)
  }, [ed, kind])
  const one = sel.length === 1 ? findClip(p, sel[0])?.clip : undefined
  return (
    <div className="colorpanel">
      <Pick v={kind} all={[['wave', '波形'], ['parade', '分量'], ['vector', '矢量'], ['histo', '直方图']]} on={setKind} />
      <canvas ref={out} className={`scope ${kind}`} width={256} height={kind === 'vector' ? 256 : 170} />
      <p className="tip">{SCOPE_TIP[kind]}</p>
      <div className="btns">
        <button className={split !== null ? 'on' : ''} title="左边是原片，右边是调色后；在画面上拖那条线" onClick={() => ed.put({ split: split === null ? 0.5 : null })}><Icon n="compare" size={14} /> 前后对比</button>
        <button onClick={() => addAdjust(ed)}><Icon n="plus" size={14} /> 调节图层</button>
      </div>
      <p className="tip">{one && (isMedia(one) || isAdjust(one)) ? '在右边的「调色」改这一段。' : '选一段画面，在右边的「调色」改；调节图层会调它下面全部的画面。'}</p>
    </div>
  )
}

const SCOPE_TIP: Record<Scope, string> = {
  wave: '由左到右是画面，越高越亮。贴到最上面或最下面的地方就是过曝或死黑。',
  parade: '红、绿、蓝分开看。白色或灰色的东西三条一样高，颜色就是正的。',
  vector: '离中间越远颜色越浓。斜线是皮肤的颜色，人脸应该落在线上。',
  histo: '左边是暗，右边是亮。堆在两边的就是没有细节的地方。',
}

const Y = [0.2126, 0.7152, 0.0722]

function draw(kind: Scope, img: ImageData, cv: HTMLCanvasElement) {
  const g = cv.getContext('2d')!
  const W = cv.width
  const H = cv.height
  const { data: px, width: sw, height: sh } = img
  g.fillStyle = '#0b0b0d'
  g.fillRect(0, 0, W, H)
  if (kind === 'histo') {
    const bins = [new Float32Array(256), new Float32Array(256), new Float32Array(256), new Float32Array(256)]
    for (let i = 0; i < px.length; i += 4) {
      bins[0][px[i]]++
      bins[1][px[i + 1]]++
      bins[2][px[i + 2]]++
      bins[3][Math.round(px[i] * Y[0] + px[i + 1] * Y[1] + px[i + 2] * Y[2])]++
    }
    const top = Math.max(1, ...bins.slice(0, 3).map((b) => [...b].sort((a, z) => z - a)[3]))
    g.globalCompositeOperation = 'lighter'
    ;(['rgba(255,70,70,0.55)', 'rgba(70,220,90,0.55)', 'rgba(80,130,255,0.6)'] as const).forEach((col, k) => {
      g.fillStyle = col
      g.beginPath()
      g.moveTo(0, H)
      for (let x = 0; x < 256; x++) g.lineTo((x / 255) * W, H - Math.min(1, bins[k][x] / top) * (H - 4))
      g.lineTo(W, H)
      g.fill()
    })
    g.globalCompositeOperation = 'source-over'
    g.strokeStyle = 'rgba(255,255,255,0.7)'
    g.beginPath()
    for (let x = 0; x < 256; x++) g.lineTo((x / 255) * W, H - Math.min(1, bins[3][x] / top) * (H - 4))
    g.stroke()
    return
  }
  const acc = new Float32Array(W * H * 3)
  const add = (x: number, y: number, r: number, gg: number, b: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return
    const i = (Math.floor(y) * W + Math.floor(x)) * 3
    acc[i] += r
    acc[i + 1] += gg
    acc[i + 2] += b
  }
  if (kind === 'wave' || kind === 'parade') {
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4
        const c = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255]
        if (kind === 'wave') add((x / sw) * W, (1 - (c[0] * Y[0] + c[1] * Y[1] + c[2] * Y[2])) * (H - 1), 0.75, 1, 0.8)
        else for (let k = 0; k < 3; k++) add(((x / sw) * W) / 3 + (k * W) / 3, (1 - c[k]) * (H - 1), k === 0 ? 1 : 0.15, k === 1 ? 1 : 0.15, k === 2 ? 1 : 0.15)
      }
  } else {
    const R = W / 2 - 6
    for (let i = 0; i < px.length; i += 4) {
      const [r, gg, b] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255]
      const u = -0.1146 * r - 0.3854 * gg + 0.5 * b
      const v = 0.5 * r - 0.4542 * gg - 0.0458 * b
      add(W / 2 + u * 2 * R, H / 2 - v * 2 * R, r * 0.6 + 0.4, gg * 0.6 + 0.4, b * 0.6 + 0.4)
    }
  }
  const out = g.createImageData(W, H)
  const k = kind === 'vector' ? 60 / Math.sqrt(sw * sh) : kind === 'parade' ? 22 / sh : 14 / sh
  for (let i = 0; i < W * H; i++) {
    const a = acc[i * 3] + acc[i * 3 + 1] + acc[i * 3 + 2]
    if (!a) continue
    for (let c = 0; c < 3; c++) out.data[i * 4 + c] = 255 * (1 - Math.exp(-acc[i * 3 + c] * k * 6)) + 11
    out.data[i * 4 + 3] = 255
  }
  for (let i = 0; i < W * H; i++) if (!out.data[i * 4 + 3]) out.data.set([11, 11, 13, 255], i * 4)
  g.putImageData(out, 0, 0)
  // what to read it against
  g.strokeStyle = 'rgba(255,255,255,0.14)'
  g.fillStyle = 'rgba(255,255,255,0.35)'
  g.font = '9px system-ui'
  g.lineWidth = 1
  if (kind === 'vector') {
    const R = W / 2 - 6
    g.beginPath()
    g.arc(W / 2, H / 2, R, 0, Math.PI * 2)
    g.moveTo(W / 2 - R, H / 2)
    g.lineTo(W / 2 + R, H / 2)
    g.moveTo(W / 2, H / 2 - R)
    g.lineTo(W / 2, H / 2 + R)
    g.stroke()
    const uv = (r: number, gg: number, b: number) => [-0.1146 * r - 0.3854 * gg + 0.5 * b, 0.5 * r - 0.4542 * gg - 0.0458 * b]
    for (const [n, c] of [['R', [0.75, 0, 0]], ['G', [0, 0.75, 0]], ['B', [0, 0, 0.75]], ['C', [0, 0.75, 0.75]], ['M', [0.75, 0, 0.75]], ['Y', [0.75, 0.75, 0]]] as const) {
      const [u, v] = uv(c[0], c[1], c[2])
      const x = W / 2 + u * 2 * R
      const y = H / 2 - v * 2 * R
      g.strokeRect(x - 5, y - 5, 10, 10)
      g.fillText(n, x + 7, y + 3)
    }
    const [su, sv] = uv(0.87, 0.67, 0.55)
    const d = Math.hypot(su, sv)
    g.strokeStyle = 'rgba(255,190,140,0.45)'
    g.beginPath()
    g.moveTo(W / 2, H / 2)
    g.lineTo(W / 2 + (su / d) * R, H / 2 - (sv / d) * R)
    g.stroke()
  } else {
    for (const v of [0, 25, 50, 75, 100]) {
      const y = (1 - v / 100) * (H - 1) + 0.5
      g.beginPath()
      g.moveTo(0, y)
      g.lineTo(W, y)
      g.stroke()
      g.fillText(String(v), 2, Math.min(H - 2, Math.max(9, y - 2)))
    }
    if (kind === 'parade')
      for (const k2 of [1, 2]) {
        g.beginPath()
        g.moveTo((k2 * W) / 3, 0)
        g.lineTo((k2 * W) / 3, H)
        g.stroke()
      }
  }
}
