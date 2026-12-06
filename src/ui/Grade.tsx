// Colour, the way DaVinci does it: basic sliders, colour wheels, curves, hue curves,
// a look (built in or a .cube file), a part of the picture on its own, white balance
// and shot match. Used for film and image clips and for adjustment layers.

import { useEffect, useRef, useState, type PointerEvent as RP } from 'react'
import { curveAt, graded, keyAt, LOCAL, LOOKS, loopAt, lutError, matchOf, stats, STRAIGHT, wheelHue, whiteBalance } from '../engine/grade'
import { end, findClip, isAdjust, isMedia, patchClip, uid, type AdjustClip, type Clip, type Color, type Curve, type Local, type MediaClip, type Project, type Wheel } from '../shared/model'
import { land } from '../shared/rows'
import { api, q } from './api'
import { Icon } from './icons'
import { Num, Pick, Sec } from './Inspector'
import { useEd, useTime, type Editor } from './store'

const TONES: [keyof Color & string, string][] = [['exposure', '曝光'], ['contrast', '对比'], ['saturation', '饱和度'], ['temperature', '色温'], ['tint', '色调'], ['highlights', '高光'], ['shadows', '阴影'], ['vignette', '暗角']]
const graded_ = (c: Clip): c is MediaClip | AdjustClip => isMedia(c) || isAdjust(c)

/** the grade copied with 复制调色; kept for the whole session, across clips and timelines */
let copied: Color | null = null

/** nothing left over that does nothing, so the project file stays readable */
function tidy(c: Color): Color | undefined {
  const o: Color = { ...c }
  for (const k of Object.keys(o) as (keyof Color)[]) {
    const v = o[k]
    if (v === undefined || v === 0) delete o[k]
    else if (k === 'lift' || k === 'gamma' || k === 'gain' || k === 'offset') {
      const w = v as Wheel
      if (!w.x && !w.y && !w.l) delete o[k]
    }
  }
  if (o.curves && Object.values(o.curves).every((x) => !x || (x.length === 2 && x[0][0] === 0 && x[0][1] === 0 && x[1][0] === 1 && x[1][1] === 1))) delete o.curves
  if (o.hues && Object.values(o.hues).every((x) => !x || !x.length)) delete o.hues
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

export function GradeForm({ ed, p, ids, color, adjust }: { ed: Editor; p: Project; ids: string[]; color: Color | undefined; adjust?: boolean }) {
  const c = color ?? {}
  const paint = (f: (c: Color) => Color, key: string) => ed.edit((x) => patchClip(x, ids, (o) => (graded_(o) ? { ...o, color: tidy(f(o.color ?? {})) } : o)), `${key}-${ids[0]}`)
  const set = (f: Partial<Color>, key = `color${Object.keys(f)}`) => paint((o) => ({ ...o, ...f }), key)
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

  return (
    <>
      {!seen && (
        <p className="warn">播放头不在这一段上，看不到调色的变化。<button className="mini" onClick={() => { const f = findClip(p, ids[0]); if (f) ed.seek(f.clip.start + Math.min(f.clip.dur / 2, 1)) }}>跳到这一段</button></p>
      )}
      <div className="gradebar">
        <button className="mini" title="复制这一段的全部调色" onClick={() => { copied = structuredClone(c); ed.toast('调色复制好了，选别的片段再按「粘贴」') }}><Icon n="copy" size={13} /> 复制</button>
        <button className="mini" disabled={!copied} title="把复制的调色放到选中的片段" onClick={() => copied && paint(() => structuredClone(copied!), 'paste')}>粘贴</button>
        <button className="mini" onClick={() => paint(() => ({}), 'reset')}>全部还原</button>
      </div>

      <Sec title="基本" right={<button className="mini" onClick={() => paint((o) => ({ ...o, ...Object.fromEntries(TONES.map(([k]) => [k, 0])) }), 'basic')}>还原</button>}>
        {TONES.map(([k, n]) => <Num key={k} label={n} v={(c[k] as number | undefined) ?? 0} min={k === 'vignette' ? 0 : -100} max={100} base={0} on={(v) => set({ [k]: v })} />)}
        {!adjust && media && (
          <div className="btns">
            <button title="让画面中间调子的平均颜色变成灰，去掉偏黄偏蓝" onClick={() => void ed.tryIt(async () => {
              const px = await ed.player?.grab(media, ed.time)
              if (!px) throw new Error('这一段的画面还没准备好')
              set(whiteBalance(stats(px)), 'wb')
              ed.toast('自动白平衡好了')
            })}>自动白平衡</button>
            <button title="在画面上点一个应该是白色或灰色的地方" onClick={() => ed.pick(([r, g, b]) => {
              const lin = (v: number) => Math.pow(v, 2.2)
              const s = stats(new Uint8ClampedArray([r * 255, g * 255, b * 255, 255]))
              // the picked colour is already graded only by what is before it; start from no white balance
              set(whiteBalance({ ...s, mid: [lin(r), lin(g), lin(b)] }), 'wb')
            })}><Icon n="drop" size={13} /> 点白色</button>
          </div>
        )}
      </Sec>

      <Sec title="色轮" right={<button className="mini" onClick={() => paint((o) => ({ ...o, lift: undefined, gamma: undefined, gain: undefined, offset: undefined }), 'wheels')}>还原</button>}>
        <div className="wheels">
          {([['lift', '暗部'], ['gamma', '中间调'], ['gain', '亮部'], ['offset', '整体']] as const).map(([k, n]) => (
            <WheelPad key={k} label={n} w={c[k]} on={(w) => set({ [k]: w }, `wheel${k}`)} />
          ))}
        </div>
        <p className="tip">拖圆点改颜色，下面的条改明暗。双击圆盘还原。</p>
      </Sec>

      <Curves c={c} set={set} />

      <Looks ed={ed} c={c} set={set} />

      <Sec title="胶片质感" right={<button className="mini" onClick={() => paint((o) => ({ ...o, grain: undefined, grainSize: undefined, halation: undefined, halationSize: undefined }), 'film')}>还原</button>}>
        <Num label="颗粒" v={c.grain ?? 0} min={0} max={100} base={0} on={(v) => set({ grain: v })} />
        <Num label="颗粒粗细" v={c.grainSize ?? 35} min={0} max={100} base={35} on={(v) => set({ grainSize: v })} />
        <Num label="光晕" v={c.halation ?? 0} min={0} max={100} base={0} on={(v) => set({ halation: v })} />
        <Num label="光晕范围" v={c.halationSize ?? 40} min={0} max={100} base={40} on={(v) => set({ halationSize: v })} />
        <p className="tip">颗粒每一格都不同，看得出来要播放。光晕是很亮的地方周围一圈红橙色的光，像 16mm 胶片。</p>
      </Sec>

      <LocalForm ed={ed} id={ids[0]} c={c} set={set} paint={paint} />

      {!adjust && media && <Match ed={ed} p={p} media={media} ids={ids} c={c} paint={paint} />}

      <Sec title="套用">
        {same.length > ids.length && <button className="wide" onClick={() => putAll(same, '（同一支影片）')}>套用到同一支影片的全部 {same.length} 段</button>}
        {every.length > ids.length && <button className="wide" onClick={() => putAll(every, '画面')}>套用到整部片的全部 {every.length} 段画面</button>}
        <p className="tip">只想调一部分时间的全部画面？用「调色」面板里的「加调节图层」。</p>
      </Sec>
    </>
  )
}

// ---------- colour wheels ----------

function WheelPad({ label, w, on }: { label: string; w: Wheel | undefined; on: (w: Wheel) => void }) {
  const pad = useRef<HTMLDivElement>(null)
  const x = w?.x ?? 0
  const y = w?.y ?? 0
  const down = (e: RP) => {
    e.preventDefault()
    const el = pad.current!
    el.setPointerCapture(e.pointerId)
    const r = el.getBoundingClientRect()
    const start = { cx: e.clientX, cy: e.clientY, x, y }
    const move = (ev: PointerEvent) => {
      // fine with ⇧, as in DaVinci a drag moves the dot less than the mouse
      const k = (ev.shiftKey ? 0.25 : 1) * (110 / r.width)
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
  const hue = wheelHue(x, y)
  return (
    <div className="wheel">
      <b>{label}</b>
      <div ref={pad} className="pad" onPointerDown={down} onDoubleClick={() => on({ ...w, x: 0, y: 0 })} title="拖动改颜色，⇧ 慢一点，双击还原">
        <i className="cross" />
        <i className="dot" style={{ left: `${50 + x / 2}%`, top: `${50 - y / 2}%`, background: x || y ? `hsl(${hue * 360} 90% 60%)` : '#fff' }} />
      </div>
      <input type="range" min={-100} max={100} step={1} value={w?.l ?? 0} aria-label={`${label}明暗`} onChange={(e) => on({ ...w, l: +e.target.value })} onDoubleClick={() => on({ ...w, l: 0 })} />
      <span className="val">{Math.round(Math.hypot(x, y))} · {w?.l ?? 0}</span>
    </div>
  )
}

// ---------- curves ----------

type Ch = 'm' | 'r' | 'g' | 'b'
type HueCh = 'hue' | 'sat' | 'lum'
const CH: [Ch, string, string][] = [['m', '亮度', '#ddd'], ['r', '红', '#ff5a5a'], ['g', '绿', '#4fd66a'], ['b', '蓝', '#5a9bff']]
const HUE: [HueCh, string][] = [['hue', '色相 vs 色相'], ['sat', '色相 vs 饱和度'], ['lum', '色相 vs 亮度']]

function Curves({ c, set }: { c: Color; set: (f: Partial<Color>, key?: string) => void }) {
  const [ch, setCh] = useState<Ch>('m')
  const [hc, setHc] = useState<HueCh>('sat')
  const pts = c.curves?.[ch] ?? STRAIGHT
  return (
    <>
      <Sec title="曲线" right={<button className="mini" onClick={() => set({ curves: undefined }, 'curves')}>还原</button>}>
        <div className="subtabs">{CH.map(([k, n, col]) => <button key={k} className={ch === k ? 'on' : ''} style={{ color: ch === k ? col : undefined }} onClick={() => setCh(k)}>{n}{c.curves?.[k] ? ' •' : ''}</button>)}</div>
        <CurvePad pts={pts} color={CH.find((x) => x[0] === ch)![2]} on={(v) => set({ curves: { ...c.curves, [ch]: v } }, `curve${ch}`)} />
        <p className="tip">点线上加点，拖动调整，双击点删掉。</p>
      </Sec>
      <Sec title="色相曲线" shut={!c.hues} right={<button className="mini" onClick={() => set({ hues: undefined }, 'hues')}>还原</button>}>
        <div className="subtabs">{HUE.map(([k, n]) => <button key={k} className={hc === k ? 'on' : ''} onClick={() => setHc(k)}>{n}{c.hues?.[k]?.length ? ' •' : ''}</button>)}</div>
        <CurvePad loop pts={c.hues?.[hc] ?? []} color="#fff" on={(v) => set({ hues: { ...c.hues, [hc]: v } }, `hue${hc}`)} />
        <p className="tip">{hc === 'hue' ? '把某个颜色转成别的颜色，例如草地更绿。' : hc === 'sat' ? '某个颜色更浓或更淡，例如只让天空更蓝。' : '某个颜色更亮或更暗，例如皮肤亮一点。'}</p>
      </Sec>
    </>
  )
}

function CurvePad({ pts, on, loop, color }: { pts: Curve; on: (v: Curve) => void; loop?: boolean; color: string }) {
  const svg = useRef<SVGSVGElement>(null)
  const W = 240
  const H = loop ? 130 : 240
  const sorted = [...pts].sort((a, b) => a[0] - b[0])
  const at = (x: number) => (loop ? loopAt(sorted, x) : curveAt(sorted, x))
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
      list.push([+px.toFixed(4), +(loop ? at(px) : at(px)).toFixed(4)])
      list.sort((a, b) => a[0] - b[0])
      i = list.findIndex(([x]) => x === +px.toFixed(4))
      on(list)
    }
    el.setPointerCapture(e.pointerId)
    const ends = !loop && (i === 0 || i === list.length - 1)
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
    if (!loop && (i === 0 || i === sorted.length - 1)) return on(sorted.map((p, k) => (k === i ? [p[0], p[0]] : p)))
    on(sorted.filter((_, k) => k !== i))
  }
  return (
    <svg ref={svg} className={loop ? 'curve loop' : 'curve'} viewBox={`0 0 ${W} ${H}`} onPointerDown={down} onDoubleClick={dbl}>
      {loop && <rect x={0} y={H - 6} width={W} height={6} fill="url(#rainbow)" />}
      <defs>
        <linearGradient id="rainbow">{[0, 60, 120, 180, 240, 300, 360].map((h) => <stop key={h} offset={h / 360} stopColor={`hsl(${h} 85% 55%)`} />)}</linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((g) => <line key={`v${g}`} x1={g * W} x2={g * W} y1={0} y2={H} className="grid" />)}
      {[0.25, 0.5, 0.75].map((g) => <line key={`h${g}`} y1={g * H} y2={g * H} x1={0} x2={W} className={loop && g === 0.5 ? 'grid mid' : 'grid'} />)}
      {!loop && <line x1={0} y1={H} x2={W} y2={0} className="grid" />}
      <path d={path} stroke={color} />
      {sorted.map(([x, y], i) => <circle key={i} cx={x * W} cy={(1 - y) * H} r={4.5} fill={color} />)}
    </svg>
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
    <Sec title="风格 / LUT" right={<button className="mini" onClick={() => set({ lut: undefined }, 'lut')}>不用</button>}>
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
      {(c.lut?.look || c.lut?.file) && <Num label="强度" v={mix} min={0} max={100} unit="%" base={100} on={(v) => set({ lut: { ...c.lut, mix: v } }, 'lutmix')} />}
      <p className="tip">.cube 会复制到项目里（.cut/luts），换电脑导出也一样。</p>
    </Sec>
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
    <Sec title="局部调整" shut={!c.local} right={<button className="mini" onClick={() => { set({ local: undefined }, 'local'); ed.put({ maskOf: null }) }}>清除</button>}>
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
              <Num label="色相" v={k.hue} min={0} max={360} unit="°" on={(v) => put({ key: { ...k, hue: v } })} />
              <Num label="范围" v={k.width} min={2} max={120} unit="°" on={(v) => put({ key: { ...k, width: v } })} />
              <Num label="饱和从" v={k.sat?.[0] ?? 0} min={0} max={100} on={(v) => put({ key: { ...k, sat: [v, k.sat?.[1] ?? 100] } })} />
              <Num label="饱和到" v={k.sat?.[1] ?? 100} min={0} max={100} on={(v) => put({ key: { ...k, sat: [k.sat?.[0] ?? 0, v] } })} />
              <Num label="亮度从" v={k.lum?.[0] ?? 0} min={0} max={100} on={(v) => put({ key: { ...k, lum: [v, k.lum?.[1] ?? 100] } })} />
              <Num label="亮度到" v={k.lum?.[1] ?? 100} min={0} max={100} on={(v) => put({ key: { ...k, lum: [k.lum?.[0] ?? 0, v] } })} />
              <Num label="边缘柔和" v={k.soft ?? 40} min={0} max={100} base={40} on={(v) => put({ key: { ...k, soft: v } })} />
            </>
          )}
          {sh && (
            <>
              <h5>{sh.kind === 'circle' ? '圆形' : '方形'} <button className="mini" onClick={() => put({ shape: undefined })}>不用形状</button></h5>
              <Num label="左右" v={Math.round(sh.x * 100)} min={0} max={100} base={50} unit="%" on={(v) => put({ shape: { ...sh, x: v / 100 } })} />
              <Num label="上下" v={Math.round(sh.y * 100)} min={0} max={100} base={50} unit="%" on={(v) => put({ shape: { ...sh, y: v / 100 } })} />
              <Num label="宽" v={Math.round(sh.w * 100)} min={1} max={100} unit="%" on={(v) => put({ shape: { ...sh, w: v / 100 } })} />
              <Num label="高" v={Math.round(sh.h * 100)} min={1} max={100} unit="%" on={(v) => put({ shape: { ...sh, h: v / 100 } })} />
              <Num label="旋转" v={sh.rot ?? 0} min={-180} max={180} unit="°" base={0} on={(v) => put({ shape: { ...sh, rot: v } })} />
              <Num label="边缘柔和" v={sh.soft ?? 30} min={0} max={100} on={(v) => put({ shape: { ...sh, soft: v } })} />
            </>
          )}
          <h5>选到的地方</h5>
          {LOCAL.map((n) => <Num key={n} label={LOCAL_NAMES[n]} v={l[n] ?? 0} min={-100} max={100} base={0} on={(v) => put({ [n]: v })} />)}
        </>
      )}
      {!k && !sh && <p className="tip">只调一部分：点「选颜色」再点画面（例如皮肤、天空），或用圆形、方形框出一个地方。</p>}
    </Sec>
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
    <Sec title="镜头匹配" shut={!c.match}>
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
    </Sec>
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
