// Where the parts of the editor are: their order and width, and which of them lie in a
// window of their own. It is a habit of the person, not of a project, so it is kept here.

import { useCallback, useEffect, useRef, useState, type PointerEvent as RP, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './icons'
import { joined, winOf } from './windows'

export type Side = 'panels' | 'stage' | 'inspector'
export type PaneId = Side | 'timeline'
interface Bounds {
  x?: number
  y?: number
  w: number
  h: number
}
export interface Layout {
  order: Side[]
  /** shares of the width */
  wide: Record<Side, number>
  out: Partial<Record<PaneId, true>>
  /** where its window was */
  at: Partial<Record<PaneId, Bounds>>
}
export const NAMES: Record<PaneId, string> = { panels: '素材', stage: '播放器', inspector: '属性', timeline: '时间线' }
const MIN: Record<Side, number> = { panels: 300, stage: 240, inspector: 270 }
/** of a window that was never open before */
const SIZE: Record<PaneId, { w: number; h: number }> = { panels: { w: 640, h: 640 }, stage: { w: 520, h: 820 }, inspector: { w: 420, h: 720 }, timeline: { w: 1100, h: 480 } }
const PLAIN: Layout = { order: ['panels', 'stage', 'inspector'], wide: { panels: 43, stage: 27, inspector: 29 }, out: {}, at: {} }
const KEY = 'mycut-layout'

const load = (): Layout => {
  try {
    const l = { ...PLAIN, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Layout>) }
    return PLAIN.order.every((id) => l.order.includes(id)) && l.order.length === 3 && PLAIN.order.every((id) => l.wide[id] > 0) ? l : PLAIN
  } catch {
    return PLAIN
  }
}

export interface Desk {
  l: Layout
  /** may things be moved at all */
  free: boolean
  apart: (id: PaneId, at?: Bounds) => void
  back: (id: PaneId) => void
  reset: () => void
  swap: (a: Side, b: Side) => void
  setWide: (w: Layout['wide']) => void
  moved: (id: PaneId, at: Bounds) => void
  onKey: (e: KeyboardEvent) => void
  say: (s: string) => void
}

export function useDesk(free: boolean, onKey: (e: KeyboardEvent) => void, say: (s: string) => void): Desk {
  const [l, setL] = useState(() => (free ? load() : PLAIN))
  const now = useRef(l)
  const put = useCallback(
    (f: (l: Layout) => Layout, draw = true) => {
      now.current = f(now.current)
      if (free) localStorage.setItem(KEY, JSON.stringify(now.current))
      if (draw) setL(now.current)
    },
    [free],
  )
  return {
    l,
    free,
    onKey,
    say,
    apart: (id, at) => put((x) => ({ ...x, out: { ...x.out, [id]: true }, at: at ? { ...x.at, [id]: { ...x.at[id], ...at } } : x.at })),
    back: (id) => put((x) => ({ ...x, out: Object.fromEntries(Object.entries(x.out).filter(([k]) => k !== id)) })),
    reset: () => put(() => PLAIN),
    swap: (a, b) => put((x) => ({ ...x, order: x.order.map((id) => (id === a ? b : id === b ? a : id)) })),
    setWide: (wide) => put((x) => ({ ...x, wide })),
    moved: useCallback((id, at) => put((x) => ({ ...x, at: { ...x.at, [id]: at } }), false), [put]),
  }
}

/** the three parts above the timeline, side by side */
export function Columns({ desk, parts }: { desk: Desk; parts: Record<Side, ReactNode> }) {
  const { l } = desk
  const box = useRef<HTMLDivElement>(null)
  const here = l.order.filter((id) => !l.out[id])
  const widen = (e: RP, a: Side, b: Side) => {
    e.preventDefault()
    const w = winOf(e.target)
    const px = Object.fromEntries(here.map((id) => [id, box.current!.querySelector(`[data-pane="${id}"]`)!.getBoundingClientRect().width])) as Record<Side, number>
    const all = here.reduce((n, id) => n + px[id], 0)
    const shares = here.reduce((n, id) => n + l.wide[id], 0)
    const x = e.clientX
    const go = (ev: PointerEvent) => {
      const d = Math.min(Math.max(ev.clientX - x, MIN[a] - px[a]), px[b] - MIN[b])
      // the ones that are away keep their share for when they come back
      desk.setWide({ ...l.wide, ...Object.fromEntries(here.map((id) => [id, ((px[id] + (id === a ? d : id === b ? -d : 0)) / all) * shares])) })
    }
    const up = () => {
      w.removeEventListener('pointermove', go)
      w.removeEventListener('pointerup', up)
      w.removeEventListener('pointercancel', up)
    }
    w.addEventListener('pointermove', go)
    w.addEventListener('pointerup', up)
    w.addEventListener('pointercancel', up)
  }
  return (
    <div className="middle" ref={box} style={{ gridTemplateColumns: here.map((id) => `minmax(${MIN[id]}px, ${l.wide[id]}fr)`).join(' 5px ') }}>
      {PLAIN.order.map((id) => (
        <Pane key={id} id={id} desk={desk} column={here.indexOf(id) * 2 + 1}>
          {parts[id]}
        </Pane>
      ))}
      {here.slice(1).map((b, i) => (
        <div key={i} className="upright" style={{ gridColumn: i * 2 + 2 }} onPointerDown={(e) => widen(e, here[i], b)} />
      ))}
    </div>
  )
}

/** one part, with a handle: let go of on another part they change places, outside the window it gets its own */
export function Pane({ id, desk, column, children }: { id: PaneId; desk: Desk; column?: number; children: ReactNode }) {
  const [drag, setDrag] = useState<{ x: number; y: number; over: Side | null; outside: boolean } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  if (!desk.free)
    return (
      <div className={`pane p-${id}`} data-pane={id} style={column ? { gridColumn: column, gridRow: 1 } : undefined}>
        {children}
      </div>
    )
  const out = !!desk.l.out[id]
  const button = (
    <button className="apart-button" title={out ? '放回主窗口' : `把${NAMES[id]}放到单独的窗口（也可以抓住这一排拖出去）`} aria-label={out ? '放回主窗口' : '放到单独的窗口'} onClick={() => (out ? desk.back(id) : desk.apart(id))}>
      <Icon n={out ? 'dock' : 'undock'} size={14} />
    </button>
  )
  if (out)
    return (
      <Apart key="apart" id={id} desk={desk}>
        {button}
        {children}
      </Apart>
    )
  const grab = (e: RP) => {
    const el = e.target as Element
    if (e.button || !el.closest('.pane-title, .panels > nav, .tabs, .linetabs') || el.closest('button, input, .dialog, .menu-veil, .veil')) return
    e.preventDefault()
    const x0 = e.clientX
    const y0 = e.clientY
    const own = box.current!
    own.setPointerCapture(e.pointerId)
    let state: typeof drag = null
    const go = (ev: PointerEvent) => {
      if (!state && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return
      const outside = ev.clientX < 0 || ev.clientY < 0 || ev.clientX > innerWidth || ev.clientY > innerHeight
      const under = outside || id === 'timeline' ? null : (document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.middle [data-pane]')?.dataset.pane as Side | undefined)
      setDrag((state = { x: ev.clientX, y: ev.clientY, outside, over: under && under !== id ? under : null }))
    }
    const end = (ev: PointerEvent) => {
      own.removeEventListener('pointermove', go)
      own.removeEventListener('pointerup', end)
      own.removeEventListener('pointercancel', end)
      setDrag(null)
      if (!state || ev.type === 'pointercancel') return
      if (state.over) return desk.swap(id as Side, state.over)
      if (!state.outside) return
      const r = own.getBoundingClientRect()
      const was = desk.l.at[id]
      desk.apart(id, { x: Math.round(ev.screenX - 120), y: Math.round(ev.screenY - 14), w: was?.w ?? Math.round(Math.max(r.width, SIZE[id].w)), h: was?.h ?? Math.round(Math.max(r.height, SIZE[id].h)) })
    }
    own.addEventListener('pointermove', go)
    own.addEventListener('pointerup', end)
    own.addEventListener('pointercancel', end)
  }
  return (
    <div ref={box} className={`pane p-${id}${drag ? ' lifted' : ''}`} data-pane={id} style={column ? { gridColumn: column, gridRow: 1 } : undefined} onPointerDown={grab}>
      {button}
      {children}
      {drag && (
        <>
          {drag.over && <Target id={drag.over} />}
          {drag.outside ? <div className="lift-hint">放开，{NAMES[id]}就变成单独的窗口</div> : <div className="lift-tag" style={{ left: drag.x + 12, top: drag.y + 10 }}>{NAMES[id]}{drag.over ? ` ⇄ ${NAMES[drag.over]}` : '：拖到别的面板换位置，拖出窗口就单独打开'}</div>}
        </>
      )}
    </div>
  )
}
function Target({ id }: { id: Side }) {
  const r = document.querySelector(`.middle [data-pane="${id}"]`)?.getBoundingClientRect()
  return r ? <div className="lift-target" style={{ left: r.left, top: r.top, width: r.width, height: r.height }} /> : null
}

let n = 0
/** a window of its own; closing it puts the part back */
function Apart({ id, desk, children }: { id: PaneId; desk: Desk; children: ReactNode }) {
  const [into, setInto] = useState<HTMLElement | null>(null)
  const now = useRef(desk)
  now.current = desk
  useEffect(() => {
    const b = now.current.l.at[id]
    const size = b ?? SIZE[id]
    const w = window.open('about:blank', `mycut-${id}-${++n}`, `popup=1,width=${size.w},height=${size.h}${b?.x === undefined ? '' : `,left=${b.x},top=${b.y}`}`)
    if (!w) {
      now.current.back(id)
      now.current.say('这里开不了单独的窗口，请在 MY CUT App 里用')
      return
    }
    const d = w.document
    d.title = `${NAMES[id]} - MY CUT`
    d.documentElement.lang = 'zh-CN'
    d.documentElement.style.background = '#171717'
    const sheets = [...document.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')].map((s) => {
      const c = d.importNode(s, true)
      if (s instanceof HTMLLinkElement) (c as HTMLLinkElement).href = s.href
      const done = s instanceof HTMLLinkElement ? new Promise((ok) => ((c.onload = ok), (c.onerror = ok))) : null
      d.head.append(c)
      return done
    })
    const root = d.createElement('div')
    root.id = 'root'
    root.className = `apart p-${id}`
    d.body.append(root)
    const off = joined(w)
    const key = (e: KeyboardEvent) => now.current.onKey(e)
    w.addEventListener('keydown', key)
    // a file let go of beside its target must not open here
    for (const t of ['dragover', 'drop']) w.addEventListener(t, (e) => e.preventDefault())
    const shut = () => w.close()
    window.addEventListener('pagehide', shut)
    let on = true
    void Promise.all(sheets).then(() => on && setInto(root))
    let gone = 0
    let was = ''
    const watch = setInterval(() => {
      // twice: when the whole app quits the windows go one by one, and it stays apart for the next time
      if (w.closed) return void (++gone > 1 && now.current.back(id))
      const at = { x: w.screenX, y: w.screenY, w: w.innerWidth, h: w.innerHeight }
      if (JSON.stringify(at) === was || !at.w) return
      was = JSON.stringify(at)
      now.current.moved(id, at)
    }, 300)
    return () => {
      on = false
      clearInterval(watch)
      window.removeEventListener('pagehide', shut)
      off()
      // after React has taken its things out
      setTimeout(shut)
    }
  }, [id])
  return into && createPortal(children, into)
}
