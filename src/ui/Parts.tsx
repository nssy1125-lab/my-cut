// The controls of the 调整 and 美颜 panels, made to look and work like CapCut's:
// a section with a switch, a fold and a reset; a slider with a white handle and a
// number box with arrows.

import { useRef, useState, type KeyboardEvent, type PointerEvent as RP, type ReactNode } from 'react'
import { Icon } from './icons'

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** a number to type in, with arrows up and down */
export function Box({ v, min, max, step = 1, on, label }: { v: number; min: number; max: number; step?: number; on: (v: number) => void; label: string }) {
  const [typed, setTyped] = useState<string | null>(null)
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2
  const show = (x: number) => x.toFixed(digits)
  const done = () => {
    if (typed !== null && typed.trim() !== '' && Number.isFinite(+typed)) on(clamp(+typed, min, max))
    setTyped(null)
  }
  const bump = (d: number) => on(clamp(+(v + d * step).toFixed(3), min, max))
  return (
    <span className="numbox">
      <input
        value={typed ?? show(v)}
        inputMode="decimal"
        aria-label={label}
        onFocus={(e) => { setTyped(show(v)); e.target.select() }}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const n = clamp(+(v + (e.key === 'ArrowUp' ? step : -step)).toFixed(3), min, max)
            on(n)
            setTyped(show(n))
          }
        }}
      />
      <span className="arrows">
        <button tabIndex={-1} aria-label={`${label}加`} onClick={() => bump(1)}><i className="up" /></button>
        <button tabIndex={-1} aria-label={`${label}减`} onClick={() => bump(-1)}><i className="down" /></button>
      </span>
    </span>
  )
}

/**
 * A slider: label, track, number. `track` paints the track (a CSS gradient) instead of
 * filling it from the middle; a mark shows the middle when it is not at the start.
 */
export function Slide({ label, v, min = 0, max = 100, base, step = 1, on, track, tip }: { label: ReactNode; v: number; min?: number; max?: number; base?: number; step?: number; on: (v: number) => void; track?: string; tip?: string }) {
  const el = useRef<HTMLDivElement>(null)
  const b = base ?? (min < 0 ? 0 : min)
  const pos = (x: number) => (clamp(x, min, max) - min) / (max - min)
  const name = typeof label === 'string' ? label : ''
  const to = (cx: number, r: DOMRect) => {
    const x = min + clamp((cx - r.left) / r.width, 0, 1) * (max - min)
    // it stops at the middle on its way past
    if (Math.abs(x - b) < (max - min) * 0.012) return b
    return clamp(+(Math.round(x / step) * step).toFixed(3), min, max)
  }
  const down = (e: RP) => {
    if (e.button !== 0) return
    e.preventDefault()
    const t = el.current!
    t.focus()
    t.setPointerCapture(e.pointerId)
    const r = t.getBoundingClientRect()
    on(to(e.clientX, r))
    const move = (ev: PointerEvent) => on(to(ev.clientX, r))
    const up = () => {
      t.removeEventListener('pointermove', move)
      t.removeEventListener('pointerup', up)
    }
    t.addEventListener('pointermove', move)
    t.addEventListener('pointerup', up)
  }
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
    if (!d) return
    e.preventDefault()
    on(clamp(+(v + d * step * (e.shiftKey ? 10 : 1)).toFixed(3), min, max))
  }
  const p = pos(v)
  const q = pos(b)
  return (
    <div className="slide" title={tip}>
      <span className="lbl" onDoubleClick={() => on(b)}>{label}</span>
      <div ref={el} className={track ? 'track painted' : 'track'} role="slider" tabIndex={0} aria-label={name} aria-valuemin={min} aria-valuemax={max} aria-valuenow={v} onPointerDown={down} onKeyDown={key} onDoubleClick={() => on(b)}>
        <i className="rail" style={track ? { background: track } : undefined} />
        {!track && <i className="fill" style={{ left: `${Math.min(p, q) * 100}%`, width: `${Math.abs(p - q) * 100}%` }} />}
        {q > 0 && <i className="tick" style={{ left: `${q * 100}%` }} />}
        <i className="thumb" style={{ left: `${p * 100}%` }} />
      </div>
      <Box v={v} min={min} max={max} step={step} on={on} label={name} />
    </div>
  )
}

/** a section: switch it off, fold it, reset it */
export function Part({ title, on, toggle, reset, children, shut, extra }: { title: string; on?: boolean; toggle?: (on: boolean) => void; reset?: () => void; children: ReactNode; shut?: boolean; extra?: ReactNode }) {
  const [open, setOpen] = useState(!shut)
  return (
    <section className={on === false ? 'part off' : 'part'}>
      <h4>
        {toggle && (
          <label className="tick-box">
            <input type="checkbox" checked={on !== false} onChange={(e) => toggle(e.target.checked)} aria-label={`${title}开关`} />
            <i />
          </label>
        )}
        <button className="ttl" onClick={() => setOpen(!open)} aria-expanded={open}>
          {title}
          <span className={open ? 'caret open' : 'caret'} />
        </button>
        {extra}
        {reset && (
          <button className="mini reset" title="重置" aria-label={`重置${title}`} onClick={reset}>
            <Icon n="undo" size={15} />
          </button>
        )}
      </h4>
      {open && <div className="body">{children}</div>}
    </section>
  )
}

/** round buttons in a row, CapCut's pills */
export function Pills<T extends string>({ v, all, on }: { v: T; all: [T, string][]; on: (v: T) => void }) {
  return (
    <div className="pills">
      {all.map(([id, n]) => (
        <button key={id} className={v === id ? 'on' : ''} onClick={() => on(id)}>{n}</button>
      ))}
    </div>
  )
}

/** what the tracks are painted with */
export const TRACK = {
  temperature: 'linear-gradient(90deg, #3d7bff, #d8d8d8 50%, #ffc22e)',
  tint: 'linear-gradient(90deg, #35c759, #d8d8d8 50%, #e040d0)',
  saturation: 'linear-gradient(90deg, #8a8a8a, #ff3b30)',
  vibrance: 'linear-gradient(90deg, #8a8a8a, #ff9f0a 60%, #ff2d55)',
  light: 'linear-gradient(90deg, #000, #fff)',
  hue: (h: number) => `linear-gradient(90deg, ${[-30, -15, 0, 15, 30].map((d) => `hsl(${h + d} 90% 55%)`).join(', ')})`,
  sat: (h: number) => `linear-gradient(90deg, hsl(${h} 0% 55%), hsl(${h} 95% 52%))`,
  lum: (h: number) => `linear-gradient(90deg, #000, hsl(${h} 90% 50%), #fff)`,
}
