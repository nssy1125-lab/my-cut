import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RP, type ReactNode } from 'react'
import { fileUrl } from '../engine/player'
import { detachAudio, duration, end, findClip, isAdjust, isMedia, isText, nudge, patchClip, remove, speedOf, split, trim, uid, type Asset, type Clip, type Project, type Track } from '../shared/model'
import { levelOf } from '../shared/level'
import { isFlat, LOOK, lookOf, type Look } from '../shared/look'
import type { Derived } from './api'
import { carry, isSound, rows, shownRows, type Spot } from '../shared/rows'
import { dragged } from './drag'
import { coverFile } from '../shared/lines'
import { Icon } from './icons'
import { useEd, type Editor } from './store'
import { leaveField, winOf } from './windows'

/** the icons in front of a row */
const HEAD = 122
/** where the film starts: behind the icons and the cover */
const X0 = HEAD + 66
const RULER = 28
/** the strip with the name, above the pictures or the waveform */
const NAME = 18
const heightOf = (t: Track) => LOOK[lookOf(t)].height
const sum = (list: Track[]) => list.reduce((n, t) => n + heightOf(t), 0)

const images = new Map<string, HTMLImageElement>()
function picture(url: string, then: () => void): HTMLImageElement | null {
  const had = images.get(url)
  if (had) {
    if (had.complete) return had.naturalWidth ? had : null
    had.addEventListener('load', then, { once: true })
    return null
  }
  const i = new Image()
  i.src = url
  images.set(url, i)
  i.addEventListener('load', then, { once: true })
  return null
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
export const stamp = (t: number, fps: number) => `${fmt(t + 1e-6)}.${String(Math.floor(((t + 1e-6) % 1) * fps)).padStart(2, '0')}`

const WAVE: Partial<Record<Look, string>> = { main: '#12888a', music: '#0077a6', sfx: '#3c6eb3', voice: '#3c6eb3' }

/** thumbnails and waveform, only for the part that is on screen */
const Inside = memo(function Inside({ look, folder, c, a, d, pps, w, h, x0, x1, quiet, level }: { look: Look; level: number; folder: string; c: Clip; a?: Asset; d?: Derived; pps: number; w: number; h: number; x0: number; x1: number; quiet: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [tick, again] = useState(0)
  useLayoutEffect(() => {
    const cv = ref.current
    if (!cv || !isMedia(c) || !a) return
    const dpr = winOf(cv).devicePixelRatio || 1
    const cw = Math.max(1, x1 - x0)
    cv.width = Math.round(cw * dpr)
    cv.height = Math.round(h * dpr)
    const g = cv.getContext('2d')!
    g.scale(dpr, dpr)
    const sp = speedOf(c)
    const pic = a.kind !== 'audio' && d?.strip
    const loud = !!d?.peaks && (a.kind === 'audio' || (!!a.hasAudio && !c.muted))
    // the sound has its own strip under the pictures
    const wave = Math.round(h * 0.24)
    if (pic) {
      const ph = h - NAME - wave
      const img = picture(`${fileUrl(folder, pic.file)}&v=${d.stamp}`, () => again((n) => n + 1))
      if (img) {
        const tw = Math.max(6, pic.width * (ph / pic.height))
        for (let x = Math.floor(x0 / tw) * tw; x < x1; x += tw) {
          const t = c.in + ((x + tw / 2) / pps) * sp
          const i = Math.min(pic.count - 1, Math.max(0, Math.floor(t / pic.every)))
          g.drawImage(img, i * pic.width, 0, pic.width, pic.height, x - x0, NAME, tw + 0.5, ph)
        }
      }
    }
    if (loud && d?.peaks) {
      const tall = pic ? wave - 3 : h - NAME - 2
      const base = h
      g.fillStyle = quiet ? 'rgba(255,255,255,0.2)' : WAVE[look] ?? WAVE.main!
      const gain = 10 ** (((c.gain ?? 0) + level) / 20)
      for (let x = Math.floor(x0); x < x1; x++) {
        const i0 = Math.floor((c.in + (x / pps) * sp) * 100)
        const i1 = Math.max(i0 + 1, Math.floor((c.in + ((x + 1) / pps) * sp) * 100))
        let m = 0
        for (let i = i0; i < i1; i++) m = Math.max(m, d.peaks[i] ?? 0)
        const t = x / pps
        const f = Math.min(1, c.fadeIn ? t / c.fadeIn : 1, c.fadeOut ? Math.max(0, c.dur - t) / c.fadeOut : 1)
        const v = Math.max(0.6, Math.min(1, Math.sqrt((m / 255) * gain * f)) * tall)
        g.fillRect(x - x0, base - v, 1, v)
      }
    }
  }, [c, a, d, pps, w, h, x0, x1, tick, quiet, folder, level, look])
  return <canvas ref={ref} className="inside" style={{ left: x0, width: Math.max(1, x1 - x0), height: h }} />
})

/** where the line with the volume is in a sound clip, and back */
const LOW = -40
const HIGH = 12
const volY = (h: number, gain: number) => {
  const mid = NAME + (h - NAME) * 0.5
  return gain >= 0 ? mid - (Math.min(gain, HIGH) / HIGH) * (mid - NAME - 2) : mid + (Math.max(gain, LOW) / LOW) * (h - 3 - mid)
}
const volAt = (h: number, y: number) => {
  const mid = NAME + (h - NAME) * 0.5
  const g = y <= mid ? ((mid - y) / (mid - NAME - 2)) * HIGH : ((y - mid) / (h - 3 - mid)) * LOW
  return Math.abs(g) < 0.8 ? 0 : Math.round(Math.min(HIGH, Math.max(LOW, g)) * 2) / 2
}
const long = (t: number, fps: number) => {
  const f = Math.round(t * fps)
  const n = Math.round(fps)
  return [Math.floor(f / n / 3600), Math.floor(f / n / 60) % 60, Math.floor(f / n) % 60, f % n].map((x) => String(x).padStart(2, '0')).join(':')
}
export { long as timecode }

interface ClipProps {
  folder: string
  c: Clip
  t: Track
  a?: Asset
  d?: Derived
  fps: number
  pps: number
  va: number
  vb: number
  sel: boolean
  ghost: number
  /** dB added by itself */
  level: number
  onDown: (e: RP, c: Clip, t: Track, part: 'body' | 'l' | 'r' | 'vol') => void
  onMenu: (e: React.MouseEvent, c: Clip, t: Track) => void
}
const ClipView = memo(function ClipView({ folder, c, t, a, d, fps, pps, va, vb, sel, ghost, level, onDown, onMenu }: ClipProps) {
  const left = c.start * pps
  // a hair of space, so that two pieces never look like one
  const w = Math.max(2, c.dur * pps - 1)
  const h = heightOf(t) - (t.main ? 3 : 5)
  const x0 = Math.max(0, Math.floor((va - left) / 200) * 200 - 100)
  const x1 = Math.min(w, Math.ceil((vb - left) / 200) * 200 + 100)
  const look = lookOf(t)
  const flat = isFlat(look)
  if (x1 <= x0 && !ghost) return null
  const name = isAdjust(c) ? c.name || '调节图层' : isText(c) ? c.text.replace(/\n/g, ' ') : a ? a.name.replace(/\.[a-z0-9]{2,4}$/i, '') : ''
  const lost = isMedia(c) && (!a || d?.state === 'error')
  const sound = t.kind === 'audio' && isMedia(c)
  return (
    <div
      className={`clip k-${look}${isAdjust(c) ? ' adjust' : ''}${flat ? ' flat' : ''}${lost ? ' lost' : ''}${sel ? ' sel' : ''}${ghost ? ' ghost' : ''}${t.hidden || t.muted || c.off ? ' off' : ''}`}
      style={{ left, width: w, height: h, transform: ghost ? `translateX(${ghost}px)` : undefined }}
      data-clip={c.id}
      onPointerDown={(e) => onDown(e, c, t, 'body')}
      onContextMenu={(e) => onMenu(e, c, t)}
      title={name}
    >
      {isMedia(c) && w > 4 && !flat && !lost && <Inside look={look} folder={folder} c={c} a={a} d={d} pps={pps} w={w} h={h} x0={x0} x1={Math.max(x0 + 1, x1)} quiet={!!t.muted} level={level} />}
      {w > 14 && (
        <span className="lab" style={{ left: HEAD + 3 }}>
          {look === 'caption' && <b className="sign">A<Icon n="lines" size={9} /></b>}
          {isAdjust(c) ? <b className="sign"><Icon n="palette" size={12} /></b> : look === 'fx' && <b className="sign"><Icon n="spark" size={12} /></b>}
          {look === 'trans' && <b className="sign"><Icon n="bow" size={12} /></b>}
          {isMedia(c) && c.speed && c.speed !== 1 ? <b><Icon n="gauge" size={11} /> {c.speed}x</b> : null}
          {isMedia(c) && d?.state === 'working' ? <b>{Math.round((d.progress ?? 0) * 100)}%</b> : null}
          {c.off && <b>已停用</b>}
          {name && <b>{name}</b>}
          {t.kind === 'video' && !flat && <b>{long(c.dur, fps)}</b>}
        </span>
      )}
      {lost && <span className="gone">媒体丢失</span>}
      {sound && !lost && w > 10 && <i className="vol" title={`音量 ${c.gain ?? 0} dB，上下拖`} style={{ top: volY(h, c.gain ?? 0) - 4 }} onPointerDown={(e) => onDown(e, c, t, 'vol')} />}
      <i className="edge l" onPointerDown={(e) => onDown(e, c, t, 'l')} />
      <i className="edge r" onPointerDown={(e) => onDown(e, c, t, 'r')} />
    </div>
  )
})

function Playhead({ ed, pps, height, from = X0, grip }: { ed: Editor; pps: number; height: number; from?: number; grip?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const go = () => ref.current && (ref.current.style.transform = `translateX(${from + ed.time * pps}px)`)
    go()
    return ed.subTime(go)
  }, [ed, pps, from])
  return <div className={grip ? 'playhead grip' : 'playhead'} ref={ref} style={{ height }} />
}

const clock = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
function Ruler({ pps, va, vb, total, fps }: { pps: number; va: number; vb: number; total: number; fps: number }) {
  // in frames, so that a closer look counts them
  const f = Math.round(fps)
  const step = [...[1, 2, 5, 10, 15].filter((n) => n < f && f % n === 0), ...[1, 2, 5, 10, 15, 30, 60, 120, 300, 600].map((s) => s * f)].find((n) => (n / f) * pps >= 70) ?? 1200 * f
  const px = (step / f) * pps
  const out: ReactNode[] = []
  for (let i = Math.max(0, Math.floor(va / px)); i * px < vb; i++) {
    const k = i * step
    out.push(
      <span key={i} className={k / f > total + 1e-6 ? 'tick past' : 'tick'} style={{ left: i * px, width: px }}>
        {k % f ? `${k % f} 格` : clock(k / f)}
      </span>,
    )
  }
  return <>{out}</>
}

export type Menu = { x: number; y: number; items: ([string, () => void] | null)[] }

export function Timeline({ ed }: { ed: Editor }) {
  const [real, sel, derived, solo, tool] = useEd(ed, (s) => [s.p, s.sel, s.derived, s.solo, s.tool] as const)
  const box = useRef<HTMLDivElement>(null)
  const hoverLine = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ left: 0, w: 1000, h: 350 })
  /** what it would be like if it were let go of now */
  const [guess, setGuess] = useState<{ p: Project; id: string; key: string } | null>(null)
  const p = guess?.p ?? real
  const total = duration(real)
  const was = useRef(ed.views.get(ed.state.line.id)).current
  const [pps, setPps] = useState(was?.pps ?? 0)
  const [ghost, setGhost] = useState<{ id: string; dx: number } | null>(null)
  const [line, setLine] = useState<number | null>(null)
  const [band, setBand] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  /** while something is dragged, the rows are asked for where they were when it started */
  const [held, setHeld] = useState<{ list: Track[]; ids: Set<string>; top: number; main: number } | null>(null)
  const heldRef = useRef(held)
  const [menu, setMenu] = useState<Menu | null>(null)
  const list = useMemo(() => (ed.demo ? rows(p) : shownRows(p, held?.ids)), [ed, p, held])
  const all = useMemo(() => new Set(sel), [sel])
  const above = sum(list.slice(0, list.findIndex((t) => t.main)))
  // the rows sit in the middle; during a drag the main row stays where it is
  const top = held ? Math.max(0, held.main - above) : ed.demo ? 0 : Math.max(30, Math.floor((view.h - RULER - sum(list)) / 2))
  const height = RULER + top + sum(list)
  const now = useRef({ list, top, main: top + above })
  now.current = { list, top, main: top + above }
  const hold = (on: boolean) => {
    const x = now.current
    heldRef.current = on ? { ...x, ids: new Set(x.list.map((t) => t.id)) } : null
    setHeld(heldRef.current)
  }

  const fit = useCallback(() => {
    const w = (box.current?.clientWidth ?? 1000) - X0 - 60
    setPps(Math.min(160, Math.max(2, w / Math.max(4, duration(ed.state.p)))))
    const b = box.current
    if (!b) return
    b.scrollLeft = 0
    // the main picture is what one starts from, so it is never below the edge
    const list = ed.demo ? rows(ed.state.p) : shownRows(ed.state.p)
    b.scrollTop = Math.max(0, RULER + sum(list.slice(0, list.findIndex((t) => t.main) + 1)) + 110 - b.clientHeight)
  }, [ed])
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current && was?.pps) box.current!.scrollTo(was.x, was.y)
    else if (first.current || (pps === 0 && total)) fit()
    first.current = false
  }, [fit, pps, total, was])
  // the next time this timeline is opened it is where it was
  const mine = useRef(ed.state.line.id).current
  useLayoutEffect(() => {
    const b = box.current!
    const save = () => void ed.views.set(mine, { pps, x: b.scrollLeft, y: b.scrollTop })
    save()
    b.addEventListener('scroll', save, { passive: true })
    return () => b.removeEventListener('scroll', save)
  }, [ed, mine, pps])

  useLayoutEffect(() => {
    const b = box.current!
    const read = () => setView((v) => (v.left === b.scrollLeft && v.w === b.clientWidth && v.h === b.clientHeight ? v : { left: b.scrollLeft, w: b.clientWidth, h: b.clientHeight }))
    read()
    const ro = new (winOf(b).ResizeObserver)(read)
    ro.observe(b)
    b.addEventListener('scroll', read, { passive: true })
    return () => {
      ro.disconnect()
      b.removeEventListener('scroll', read)
    }
  }, [])

  // zoom around the mouse (pinch, or cmd + wheel)
  const zoomRef = useRef(pps)
  zoomRef.current = pps
  useEffect(() => ed.put({ pps }), [ed, pps])
  const keep = useRef<{ t: number; x: number } | null>(null)
  const zoom = useCallback((to: number, x?: number) => {
    const b = box.current!
    const at = x ?? Math.min(b.clientWidth - 80, Math.max(HEAD, X0 + ed.time * zoomRef.current - b.scrollLeft))
    const next = Math.min(600, Math.max(2, to))
    keep.current = { t: (b.scrollLeft + at - X0) / zoomRef.current, x: at }
    setPps(next)
  }, [ed])
  useLayoutEffect(() => {
    if (!keep.current || !box.current) return
    box.current.scrollLeft = keep.current.t * pps + X0 - keep.current.x
    keep.current = null
  }, [pps])
  useEffect(() => {
    const b = box.current!
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoom(zoomRef.current * Math.exp(-e.deltaY * 0.008), e.clientX - b.getBoundingClientRect().left)
    }
    b.addEventListener('wheel', wheel, { passive: false })
    const cmd = (e: Event) => {
      const what = (e as CustomEvent<string>).detail
      if (what === 'in') zoom(zoomRef.current * 1.400)
      else if (what === 'out') zoom(zoomRef.current / 1.400)
      else if (what === 'fit') fit()
      else if (what.startsWith('to:')) zoom(+what.slice(3))
      else if (what.startsWith('span:')) {
        setPps(Math.max(2, (b.clientWidth - X0 - 24) / Math.max(4, +what.slice(5))))
        b.scrollLeft = 0
      }
    }
    window.addEventListener('mycut-zoom', cmd)
    return () => {
      b.removeEventListener('wheel', wheel)
      window.removeEventListener('mycut-zoom', cmd)
    }
  }, [zoom, fit])

  // keep the playhead in sight
  useEffect(
    () =>
      ed.subTime(() => {
        const b = box.current
        if (!b || dragging.current || ed.demo) return
        const x = X0 + ed.time * zoomRef.current - b.scrollLeft
        if (x > b.clientWidth - 40) b.scrollLeft += ed.state.playing ? x - HEAD - 60 : x - b.clientWidth + 120
        else if (x < HEAD) b.scrollLeft += x - HEAD - 40
      }),
    [ed],
  )

  const dragging = useRef(false)
  const timeAt = (clientX: number) => (clientX - inner.current!.getBoundingClientRect().left - X0) / zoomRef.current
  /** on which row this is, or between which two */
  const spotAt = (clientY: number, what: 'sound' | 'text' | 'picture'): Spot => {
    const { list, top } = heldRef.current ?? now.current
    const main = list.find((t) => t.main)!
    const firstSound = list.find((t) => t.kind === 'audio')?.id ?? null
    let y = clientY - inner.current!.getBoundingClientRect().top - RULER - top
    if (y < 0) return { before: what === 'sound' ? firstSound : list[0].id }
    for (const [i, t] of list.entries()) {
      const h = heightOf(t)
      if (y < h) {
        if ((t.kind === 'audio') !== (what === 'sound')) return what === 'sound' ? { before: firstSound } : what === 'text' ? { before: main.id } : { on: main.id }
        const lip = Math.min(5, h * 0.2)
        if (y < lip) return { before: t.id }
        const next = list[i + 1]
        if (y > h - lip && !t.main && (what === 'sound' || next)) return { before: next?.id ?? null }
        return { on: t.id }
      }
      y -= h
    }
    return what === 'sound' ? { before: null } : what === 'text' ? { before: list[0].id } : { on: main.id }
  }
  /** nearest edge, playhead or note within 8 px */
  const near = (base: Project, ignore: Set<string>, times: number[]): { d: number; at: number } | null => {
    if (!ed.state.snap) return null
    let best: { d: number; at: number } | null = null
    const points = [0, ed.time, ...base.notes.map((n) => n.t), ...base.tracks.flatMap((t) => t.clips.filter((c) => !ignore.has(c.id)).flatMap((c) => [c.start, end(c)]))]
    for (const t of times)
      for (const at of points) {
        const d = at - t
        if (Math.abs(d) * zoomRef.current < 8 && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at }
      }
    return best
  }

  /** follow the mouse until it is let go; scrolls when it nears the side */
  const follow = (e: RP, onMove: (e: PointerEvent) => void, onEnd: (moved: boolean) => void) => {
    e.preventDefault()
    leaveField(e.target)
    const w = winOf(e.target)
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    let last: PointerEvent | null = null
    const go = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      moved = true
      dragging.current = true
      last = ev
      onMove(ev)
    }
    const side = setInterval(() => {
      const b = box.current
      if (!b || !last) return
      const r = b.getBoundingClientRect()
      const push = last.clientX > r.right - 30 ? 14 : last.clientX < r.left + HEAD + 20 ? -14 : 0
      if (push && (push > 0 || b.scrollLeft > 0)) {
        b.scrollLeft += push
        onMove(last)
      }
    }, 30)
    const up = () => {
      clearInterval(side)
      w.removeEventListener('pointermove', go)
      w.removeEventListener('pointerup', up)
      w.removeEventListener('pointercancel', up)
      dragging.current = false
      setLine(null)
      setGhost(null)
      setBand(null)
      onEnd(moved)
    }
    w.addEventListener('pointermove', go)
    w.addEventListener('pointerup', up)
    w.addEventListener('pointercancel', up)
  }

  const scrub = (e: RP) => {
    if (e.button) return
    ed.seek(timeAt(e.clientX))
    follow(e, (ev) => ed.seek(timeAt(ev.clientX)), () => {})
  }

  const onDown = useCallback(
    (e: RP, c: Clip, t: Track, part: 'body' | 'l' | 'r' | 'vol') => {
      if (e.button) return
      e.stopPropagation()
      if (ed.state.tool === 'blade' && part === 'body' && !t.locked) {
        // 分割模式: the click cuts there; with shift every row is cut
        const at = timeAt(e.clientX)
        const ids = e.shiftKey ? ed.state.p.tracks.filter((o) => !o.locked).flatMap((o) => o.clips.map((x) => x.id)) : [c.id]
        ed.edit((p) => split(p, at, ids))
        return
      }
      const was = ed.state.sel
      const many = e.shiftKey || e.metaKey || e.ctrlKey
      const had = was.includes(c.id)
      const ids = many ? (had ? was.filter((x) => x !== c.id) : [...was, c.id]) : had ? was : [c.id]
      ed.select(ids)
      const base = ed.state.p
      const x0 = timeAt(e.clientX)
      const key = `drag-${uid()}`
      const back = ed.time
      if (t.locked) return follow(e, () => {}, (moved) => void (!moved && ed.seek(x0)))
      if (part === 'vol' && isMedia(c)) {
        const from = c.gain ?? 0
        const h = heightOf(t) - 5
        const y0 = volY(h, from)
        return follow(
          e,
          (ev) => {
            const gain = volAt(h, y0 + ev.clientY - e.clientY)
            ed.edit(() => patchClip(base, ids, (o) => (isMedia(o) ? { ...o, gain } : o)), key)
          },
          (moved) => void (!moved && ed.seek(x0)),
        )
      }
      if (part === 'l' || part === 'r') {
        follow(
          e,
          (ev) => {
            const edge = part === 'l' ? c.start : end(c)
            let to = edge + timeAt(ev.clientX) - x0
            const s = near(base, new Set([c.id]), [to])
            if (s) to += s.d
            setLine(s && !(t.main && part === 'l') ? s.at : null)
            const next = trim(base, c.id, part, to)
            ed.edit(() => next, key)
            const now = findClip(next, c.id)?.clip
            if (now) ed.seek(part === 'l' ? now.start : end(now) - 1 / next.fps)
          },
          (moved) => ed.seek(moved ? Math.min(back, duration(ed.state.p)) : x0),
        )
        return
      }
      follow(
        e,
        (ev) => {
          const dt = timeAt(ev.clientX) - x0
          if (ids.length > 1 && ids.includes(c.id)) {
            const group = ids.map((id) => findClip(base, id)!.clip)
            const s = near(base, new Set(ids), group.flatMap((g) => [g.start + dt, end(g) + dt]))
            setLine(s?.at ?? null)
            return ed.edit(() => nudge(base, ids, dt + (s?.d ?? 0)), key)
          }
          if (!heldRef.current) hold(true)
          // sideways it stays on its row
          const spot: Spot = Math.abs(ev.clientY - e.clientY) < 8 ? { on: t.id } : spotAt(ev.clientY, isText(c) ? 'text' : isSound(base, c, t) ? 'sound' : 'picture')
          const onMain = 'on' in spot && !!base.tracks.find((o) => o.id === spot.on)?.main
          const s = onMain ? null : near(base, new Set([c.id]), [c.start + dt, end(c) + dt])
          const want = Math.max(0, c.start + dt + (s?.d ?? 0))
          setLine(s?.at ?? null)
          const next = carry(base, c.id, want, spot)
          ed.edit(() => next, key)
          const at = findClip(next, c.id)
          setGhost(at?.track.main ? { id: c.id, dx: (c.start + dt - at.clip.start) * zoomRef.current } : null)
        },
        (moved) => {
          hold(false)
          if (moved) return
          if (!many) {
            ed.select([c.id])
            ed.seek(x0)
          }
        },
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ed],
  )

  const onMenu = useCallback(
    (e: React.MouseEvent, c: Clip, t: Track) => {
      e.preventDefault()
      e.stopPropagation()
      if (!ed.state.sel.includes(c.id)) ed.select([c.id])
      const ids = ed.state.sel
      const at = timeAt(e.clientX)
      const a = isMedia(c) ? ed.state.p.assets[c.asset] : undefined
      setMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          ['在这里分割', () => ed.edit((x) => split(x, at, [c.id]))],
          ['复制', () => ed.copy()],
          null,
          ...(isMedia(c) && a?.hasAudio ? ([[c.muted ? '打开声音' : '静音', () => ed.edit((x) => patchClip(x, ids, (o) => (isMedia(o) ? { ...o, muted: !c.muted } : o)))]] as [string, () => void][]) : []),
          ...(isMedia(c) && a?.hasAudio && t.kind === 'video' ? ([['分离声音到音轨', () => ed.edit((x) => detachAudio(x, c.id))]] as [string, () => void][]) : []),
          [c.off ? '启用片段 (V)' : '停用片段 (V)', () => ed.edit((x) => patchClip(x, ids, (o) => ({ ...o, off: c.off ? undefined : true })))],
          ['删除', () => ed.edit((x) => remove(x, ids))],
        ],
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ed],
  )

  const empty = (e: RP) => {
    if (e.button) return
    const r = inner.current!.getBoundingClientRect()
    const x0 = e.clientX - r.left
    const y0 = e.clientY - r.top
    if (x0 < HEAD) return
    const keepSel = e.shiftKey || e.metaKey || e.ctrlKey ? ed.state.sel : []
    const t0 = timeAt(e.clientX)
    follow(
      e,
      (ev) => {
        const rr = inner.current!.getBoundingClientRect()
        const b = { x: Math.min(x0, ev.clientX - rr.left), y: Math.min(y0, ev.clientY - rr.top), w: Math.abs(ev.clientX - rr.left - x0), h: Math.abs(ev.clientY - rr.top - y0) }
        setBand(b)
        const ta = (b.x - X0) / zoomRef.current
        const tb = (b.x + b.w - X0) / zoomRef.current
        let y = RULER + now.current.top
        const hit: string[] = []
        for (const t of now.current.list) {
          const h = heightOf(t)
          if (!t.locked && b.y < y + h && b.y + b.h > y) for (const c of t.clips) if (c.start < tb && end(c) > ta) hit.push(c.id)
          y += h
        }
        ed.select([...new Set([...keepSel, ...hit])])
      },
      (moved) => {
        if (moved) return
        ed.select([])
        ed.seek(t0)
      },
    )
  }

  // ---------- dropping ----------
  const aim = useRef<{ spot: Spot; at: number } | null>(null)
  const leave = () => {
    aim.current = null
    setGuess(null)
    setLine(null)
    if (heldRef.current) hold(false)
  }
  /** clips make room under the pointer, which the browser also calls leaving */
  const left = (e: React.DragEvent) => {
    const r = box.current!.getBoundingClientRect()
    if (e.clientX <= r.left || e.clientX >= r.right || e.clientY <= r.top || e.clientY >= r.bottom) leave()
  }
  const dragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    const file = e.dataTransfer.items[0]
    const x = dragged ?? (file?.kind === 'file' ? { kind: file.type.startsWith('audio') ? ('music' as const) : undefined, dur: file.type.startsWith('image') ? 3 : 5 } : null)
    if (!x) return
    if (!heldRef.current) hold(true)
    const base = ed.state.p
    const known = x.asset ? base.assets[x.asset] : undefined
    const kind = x.kind === 'video' ? undefined : x.kind
    // a file nobody has measured yet is shown with a length that is only a guess
    const a: Asset = known ?? { id: 'guess', name: x.name ?? '', kind: kind ? 'audio' : 'video', path: '', dur: x.dur ?? (kind === 'sfx' ? 1 : kind ? Math.max(5, duration(base)) : 4) }
    const spot = spotAt(e.clientY, a.kind === 'audio' ? 'sound' : 'picture')
    let at = Math.max(0, timeAt(e.clientX))
    const onMain = 'on' in spot && base.tracks.find((t) => t.id === spot.on)?.main
    const s = onMain ? null : near(base, new Set(), [at])
    at += s?.d ?? 0
    aim.current = { spot, at }
    const key = `${JSON.stringify(spot)}${Math.round(at * base.fps)}`
    if (guess?.key === key) return
    const r = ed.landing(a, at, spot, kind)
    setGuess(r && { ...r, key })
    setLine(s?.at ?? null)
  }
  const drop = async (e: React.DragEvent) => {
    e.preventDefault()
    if (!aim.current) dragOver(e)
    const to = aim.current
    const data = e.dataTransfer.getData('application/x-mycut')
    const files = [...e.dataTransfer.files]
    leave()
    if (!to) return
    await ed.tryIt(async () => {
      const x = data ? (JSON.parse(data) as { asset?: string; file?: string; kind?: 'music' | 'sfx' | 'video' }) : null
      const assets = x?.asset ? [ed.state.p.assets[x.asset]] : x?.file ? await ed.addFiles([x.file]) : files.length ? await ed.addDropped(files) : []
      let { at, spot } = to
      for (const a of assets) {
        ed.place(a, at, a.kind === 'audio' && 'on' in spot && ed.state.p.tracks.find((t) => t.id === (spot as { on: string }).on)?.kind !== 'audio' ? { before: null } : spot, x?.kind === 'video' ? undefined : x?.kind)
        const c = findClip(ed.state.p, ed.state.sel[0])
        if (!c) continue
        // the next one goes behind it, on the same row
        at = end(c.clip)
        spot = { on: c.track.id }
      }
    })
  }

  const patchTrack = (id: string, f: (t: Track) => Track) => ed.edit((x) => ({ ...x, tracks: x.tracks.map((t) => (t.id === id ? f(t) : t)) }))
  const trackMenu = (e: React.MouseEvent, t: Track) => {
    e.preventDefault()
    const i = p.tracks.indexOf(t)
    const swap = (j: number) => ed.edit((x) => ({ ...x, tracks: x.tracks.map((o, k) => (k === i ? x.tracks[j] : k === j ? x.tracks[i] : o)) }))
    const same = (j: number) => p.tracks[j] && !p.tracks[j].main && !t.main && (p.tracks[j].kind === 'audio') === (t.kind === 'audio')
    const up = t.kind === 'audio' ? i - 1 : i + 1
    const down = t.kind === 'audio' ? i + 1 : i - 1
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        ['选中这条轨道全部', () => ed.select(t.clips.map((c) => c.id))],
        ...(t.kind === 'video' && !t.main ? (['broll', 'fx', 'trans', 'title'] as const).filter((l) => l !== lookOf(t)).map((l): [string, () => void] => [`当作${{ broll: '画面', fx: '特效', trans: '转场', title: '文字' }[l]}`, () => patchTrack(t.id, (o) => ({ ...o, name: LOOK[l].name }))]) : []),
        ...(same(up) ? ([['往上移', () => swap(up)]] as [string, () => void][]) : []),
        ...(same(down) ? ([['往下移', () => swap(down)]] as [string, () => void][]) : []),
        ...(t.kind === 'audio' ? ([[t.music ? '当一般声音（不会自动压低）' : '当音乐（讲话时自动压低）', () => patchTrack(t.id, (o) => ({ ...o, music: !o.music }))]] as [string, () => void][]) : []),
        ...(t.main ? [] : ([null, ['删除轨道', () => ed.edit((x) => ({ ...x, tracks: x.tracks.filter((o) => o.id !== t.id) }))]] as Menu['items'])),
      ],
    })
  }
  // a thin line under the mouse: where the blade cuts, and the moment 预览轴 shows
  const hover = (e: RP) => {
    const l = hoverLine.current
    if (!l) return
    const st = ed.state
    const x = e.clientX - box.current!.getBoundingClientRect().left
    if (!(st.tool === 'blade' || st.skim) || e.buttons || x <= HEAD || guess) {
      l.style.display = 'none'
      if (st.skim) ed.player?.skim(null)
      return
    }
    const p = st.p
    const t = Math.min(duration(p), Math.max(0, Math.round(timeAt(e.clientX) * p.fps) / p.fps))
    l.style.display = 'block'
    l.style.transform = `translateX(${X0 + t * zoomRef.current}px)`
    if (st.skim) ed.player?.skim(t)
  }
  const unhover = () => {
    if (hoverLine.current) hoverLine.current.style.display = 'none'
    if (ed.state.skim) ed.player?.skim(null)
  }
  const va = Math.max(0, view.left - (X0 - HEAD) - 50)
  const vb = view.left + view.w - X0 + 50
  const width = X0 + Math.max(view.w - X0, Math.max(total, duration(p)) * pps + 300)

  return (
    <div className={`timeline${guess ? ' dropping' : ''}${tool === 'blade' ? ' blade' : ''}`} ref={box} onPointerMove={hover} onPointerLeave={unhover} onDragEnter={dragOver} onDragOver={dragOver} onDragLeave={left} onDrop={(e) => void drop(e)}>
      <div className="tl-inner" ref={inner} style={{ width, minHeight: '100%' }} onPointerDown={empty}>
        <div className="ruler" style={{ height: RULER }} onPointerDown={(e) => { e.stopPropagation(); if (e.clientX - box.current!.getBoundingClientRect().left > HEAD) scrub(e) }}>
          <div className="corner" style={{ width: HEAD }} />
          <div className="marks" style={{ left: X0 }}>
            <Ruler pps={pps} va={va} vb={vb} total={total} fps={p.fps} />
            {p.notes.map((n) => (
              <button key={n.id} className={n.done ? 'note done' : 'note'} style={{ left: n.t * pps }} title={n.text || '备注'} onPointerDown={(e) => e.stopPropagation()} onClick={() => { ed.select([]); ed.seek(n.t) }}>
                <Icon n="flag" size={12} />
              </button>
            ))}
            <Playhead ed={ed} pps={pps} height={RULER} from={0} grip />
          </div>
        </div>
        <div className="side-fill" style={{ height: top, width: HEAD }} />
        {list.map((t) => {
          const look = lookOf(t)
          return (
            <div key={t.id} className={`row${t.locked ? ' locked' : ''}${t.main ? ' main' : ''}`} style={{ height: heightOf(t) }}>
              <div className="head" style={{ width: HEAD }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => trackMenu(e, t)}>
                <span className="kind" title={`${t.name}（按右键有更多）`}>
                  <Icon n={LOOK[look].icon} size={14} />
                </span>
                <button title={t.locked ? '解锁' : '锁定，不会被改到'} onClick={() => patchTrack(t.id, (o) => ({ ...o, locked: !o.locked }))}>
                  <Icon n={t.locked ? 'lock' : 'unlock'} size={14} />
                </button>
                {t.kind !== 'audio' ? (
                  <button className={t.hidden ? 'on' : ''} title={t.hidden ? '显示' : '隐藏'} onClick={() => patchTrack(t.id, (o) => ({ ...o, hidden: !o.hidden }))}>
                    <Icon n={t.hidden ? 'eyeOff' : 'eye'} size={14} />
                  </button>
                ) : <i />}
                {t.kind !== 'text' && !isFlat(look) && (
                  <>
                    <button className={t.muted ? 'on' : ''} title={t.muted ? '打开声音' : '静音'} onClick={() => patchTrack(t.id, (o) => ({ ...o, muted: !o.muted }))}>
                      <Icon n={t.muted ? 'mute' : 'sound'} size={14} />
                    </button>
                    <button className={solo.includes(t.id) ? 'on s' : 's'} title="只听这条（不影响成片）" onClick={() => ed.toggleSolo(t.id)}>
                      S
                    </button>
                  </>
                )}
              </div>
              <div className="lane" style={{ left: X0 }}>
                {t.main && !ed.demo && t.clips.length > 0 && (
                  <button className="cover" title="把播放头这一格当封面" onPointerDown={(e) => e.stopPropagation()} onClick={() => void ed.setCover()} style={p.cover !== undefined ? { backgroundImage: `linear-gradient(rgba(0,0,0,.35),rgba(0,0,0,.35)), url("${fileUrl(ed.folder, `out/${coverFile(ed.state.line.id)}`)}&v=${p.cover}")` } : undefined}>
                    <Icon n="pen" size={12} />
                    封面
                  </button>
                )}
                {pps > 0 &&
                  t.clips.map((c) => (
                    <ClipView key={c.id} folder={ed.folder} c={c} t={t} a={isMedia(c) ? p.assets[c.asset] : undefined} d={isMedia(c) ? derived[c.asset] : undefined} fps={p.fps} pps={pps} va={Math.floor(va / 100) * 100} vb={Math.ceil(vb / 100) * 100} sel={guess ? c.id === guess.id : all.has(c.id)} level={isMedia(c) && !c.muted ? levelOf(p, t, c.asset, derived[c.asset]) : 0} ghost={ghost?.id === c.id ? ghost.dx || 0.01 : 0} onDown={onDown} onMenu={onMenu} />
                  ))}
                {t.main && !t.clips.length && <div className="hint"><Icon n="clip" size={18} />把视频拖到这里，开始剪</div>}
              </div>
            </div>
          )
        })}
        {line !== null && <div className="snapline" style={{ left: X0 + line * pps, height }} />}
        <div className="hoverline" ref={hoverLine} style={{ height, display: 'none' }} />
        {band && <div className="band" style={{ left: band.x, top: band.y, width: band.w, height: band.h }} />}
        <Playhead ed={ed} pps={pps} height={height} />
      </div>
      {menu && <PopMenu menu={menu} close={() => setMenu(null)} />}
    </div>
  )
}

export function PopMenu({ menu, close }: { menu: Menu; close: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const shut = useRef(close)
  shut.current = close
  useEffect(() => {
    // before the editor's own keys: Esc is for the menu while it is open
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      shut.current()
    }
    const w = winOf(box.current)
    w.addEventListener('keydown', esc, true)
    return () => w.removeEventListener('keydown', esc, true)
  }, [])
  return (
    <div className="menu-veil" ref={box} onPointerDown={(e) => { e.stopPropagation(); close() }} onContextMenu={(e) => e.preventDefault()}>
      <div className="menu" style={{ left: `min(${menu.x}px, 100vw - 240px)`, top: `max(8px, min(${menu.y}px, 100vh - ${menu.items.length * 30 + 20}px))` }} onPointerDown={(e) => e.stopPropagation()}>
        {menu.items.map((it, i) =>
          it ? (
            <button key={i} onClick={() => { close(); it[1]() }}>
              {it[0]}
            </button>
          ) : (
            <hr key={i} />
          ),
        )}
      </div>
    </div>
  )
}
