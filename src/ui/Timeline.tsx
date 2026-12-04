import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RP, type ReactNode } from 'react'
import { fileUrl } from '../engine/player'
import { accepts, detachAudio, joinWords, duration, end, findClip, isMedia, isText, move, nudge, patchClip, remove, speedOf, split, trim, uid, type Asset, type Clip, type Project, type Track } from '../shared/model'
import { levelOf } from '../shared/level'
import { isFlat, LOOK, lookOf, type Look } from '../shared/look'
import type { Derived } from './api'
import { Icon } from './icons'
import { useEd, type Editor } from './store'

const HEAD = 172
const RULER = 28
/** the strip with the name, above the pictures or the waveform */
const NAME = 17
const heightOf = (t: Track) => LOOK[lookOf(t)].height
/** front picture on top, sound under the main picture */
export const rows = (p: Project): Track[] => [...p.tracks.filter((t) => t.kind !== 'audio').reverse(), ...p.tracks.filter((t) => t.kind === 'audio')]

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

const WAVE: Partial<Record<Look, string>> = { main: '#5fd0cc', broll: '#8ed69a', music: '#8fbcff', sfx: '#8fbcff', voice: '#8fbcff' }

/** thumbnails and waveform, only for the part that is on screen */
const Inside = memo(function Inside({ look, folder, c, a, d, pps, w, h, x0, x1, quiet, level }: { look: Look; level: number; folder: string; c: Clip; a?: Asset; d?: Derived; pps: number; w: number; h: number; x0: number; x1: number; quiet: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [tick, again] = useState(0)
  useLayoutEffect(() => {
    const cv = ref.current
    if (!cv || !isMedia(c) || !a) return
    const dpr = window.devicePixelRatio || 1
    const cw = Math.max(1, x1 - x0)
    cv.width = Math.round(cw * dpr)
    cv.height = Math.round(h * dpr)
    const g = cv.getContext('2d')!
    g.scale(dpr, dpr)
    const sp = speedOf(c)
    const pic = a.kind !== 'audio' && d?.strip
    const loud = !!d?.peaks && (a.kind === 'audio' || (!!a.hasAudio && !c.muted))
    // the sound has its own strip under the pictures
    const wave = pic && loud ? Math.round(h * 0.28) : 0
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
      const base = h - 1
      g.fillStyle = quiet ? 'rgba(255,255,255,0.3)' : WAVE[look] ?? WAVE.main!
      const gain = 10 ** (((c.gain ?? 0) + level) / 20)
      for (let x = Math.floor(x0 / 2) * 2; x < x1; x += 2) {
        const i0 = Math.floor((c.in + (x / pps) * sp) * 100)
        const i1 = Math.max(i0 + 1, Math.floor((c.in + ((x + 2) / pps) * sp) * 100))
        let m = 0
        for (let i = i0; i < i1; i++) m = Math.max(m, d.peaks[i] ?? 0)
        const t = x / pps
        const f = Math.min(1, c.fadeIn ? t / c.fadeIn : 1, c.fadeOut ? Math.max(0, c.dur - t) / c.fadeOut : 1)
        const v = Math.max(0.6, Math.min(1, Math.sqrt((m / 255) * gain * f)) * tall)
        g.fillRect(x - x0, base - v, 1.4, v)
      }
    }
  }, [c, a, d, pps, w, h, x0, x1, tick, quiet, folder, level, look])
  return <canvas ref={ref} className="inside" style={{ left: x0, width: Math.max(1, x1 - x0), height: h }} />
})

interface ClipProps {
  folder: string
  c: Clip
  t: Track
  a?: Asset
  d?: Derived
  pps: number
  va: number
  vb: number
  sel: boolean
  ghost: number
  /** empty pixels after it */
  free: number
  /** dB added by itself */
  level: number
  onDown: (e: RP, c: Clip, t: Track, part: 'body' | 'l' | 'r') => void
  onMenu: (e: React.MouseEvent, c: Clip, t: Track) => void
}
const ClipView = memo(function ClipView({ folder, c, t, a, d, pps, va, vb, sel, ghost, free, level, onDown, onMenu }: ClipProps) {
  const left = c.start * pps
  const w = Math.max(3, c.dur * pps)
  const h = heightOf(t) - 4
  const x0 = Math.max(0, Math.floor((va - left) / 200) * 200 - 100)
  const x1 = Math.min(w, Math.ceil((vb - left) / 200) * 200 + 100)
  const look = lookOf(t)
  const state = isMedia(c) && d?.state
  // a piece of talking shows what is said in it
  const said = useMemo(() => {
    if (!isMedia(c) || !d?.words || c.muted) return ''
    const b = c.in + c.dur * speedOf(c)
    return joinWords(d.words.filter((x) => (x.s + x.e) / 2 >= c.in && (x.s + x.e) / 2 < b))
  }, [c, d?.words])
  if (x1 <= x0 && !ghost) return null
  const name = isText(c) ? c.text.replace(/\n/g, ' ') || '（空）' : said || (a ? a.name.replace(/\.[a-z0-9]{2,4}$/i, '') : '找不到素材')
  // too narrow for its name: the name goes beside it when there is room
  const beside = w < 30 && free > 26 && !ghost
  return (
    <>
      <div
        className={`clip k-${look}${isFlat(look) ? ' flat' : ''}${sel ? ' sel' : ''}${ghost ? ' ghost' : ''}${t.hidden || t.muted ? ' off' : ''}`}
        style={{ left, width: w, height: h, transform: ghost ? `translateX(${ghost}px)` : undefined }}
        data-clip={c.id}
        onPointerDown={(e) => onDown(e, c, t, 'body')}
        onContextMenu={(e) => onMenu(e, c, t)}
        title={`${isText(c) ? c.text : a?.name ?? '找不到素材'}\n${LOOK[look].name}，${c.dur.toFixed(1)} 秒`}
      >
        {isMedia(c) && w > 5 && !isFlat(look) && <Inside look={look} folder={folder} c={c} a={a} d={d} pps={pps} w={w} h={h} x0={x0} x1={Math.max(x0 + 1, x1)} quiet={!!t.muted} level={level} />}
        {!beside && w > 8 && (
          <span className="lab" style={{ left: HEAD, paddingInline: w < 30 ? 2 : sel ? 11 : w < 70 ? 4 : 6 }}>
            {w > (look === 'caption' ? 110 : 72) && !t.main && <Icon n={LOOK[look].icon} size={12} />}
            {isMedia(c) && (
              <>
                {c.muted && a?.hasAudio && w > 44 && <Icon n="mute" size={11} />}
                {c.speed && c.speed !== 1 ? `${c.speed}× ` : ''}
                {state === 'working' ? `处理中 ${Math.round((d?.progress ?? 0) * 100)}% ` : state === 'error' || !a ? '⚠ ' : ''}
              </>
            )}
            <b>{name}</b>
            {w > 120 && !isText(c) && <small>{c.dur.toFixed(1)}s</small>}
          </span>
        )}
        <i className="edge l" onPointerDown={(e) => onDown(e, c, t, 'l')} />
        <i className="edge r" onPointerDown={(e) => onDown(e, c, t, 'r')} />
      </div>
      {beside && (
        <span className={`beside k-${look}`} style={{ left: left + w + 3, maxWidth: free - 6, lineHeight: `${h}px` }}>
          {name}
        </span>
      )}
    </>
  )
})

function Playhead({ ed, pps, height, from = HEAD, grip }: { ed: Editor; pps: number; height: number; from?: number; grip?: boolean }) {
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

type Menu = { x: number; y: number; items: ([string, () => void] | null)[] }

export function Timeline({ ed }: { ed: Editor }) {
  const [p, sel, derived] = useEd(ed, (s) => [s.p, s.sel, s.derived] as const)
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ left: 0, w: 1000 })
  const total = duration(p)
  const [pps, setPps] = useState(0)
  const [ghost, setGhost] = useState<{ id: string; dx: number } | null>(null)
  const [line, setLine] = useState<number | null>(null)
  const [band, setBand] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const list = useMemo(() => rows(p), [p])
  const all = useMemo(() => new Set(sel), [sel])
  const height = RULER + list.reduce((n, t) => n + heightOf(t), 0)

  const fit = useCallback(() => {
    const w = (box.current?.clientWidth ?? 1000) - HEAD - 60
    setPps(Math.min(160, Math.max(2, w / Math.max(4, duration(ed.state.p)))))
    const b = box.current
    if (!b) return
    b.scrollLeft = 0
    // the main picture is what one starts from, so it is never below the edge
    const list = rows(ed.state.p)
    const below = list.slice(0, list.findIndex((t) => t.main) + 1).reduce((n, t) => n + heightOf(t), RULER)
    b.scrollTop = Math.max(0, below + 90 - b.clientHeight)
  }, [ed])
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current || (pps === 0 && total)) fit()
    first.current = false
  }, [fit, pps, total])

  useLayoutEffect(() => {
    const b = box.current!
    const read = () => setView((v) => (v.left === b.scrollLeft && v.w === b.clientWidth ? v : { left: b.scrollLeft, w: b.clientWidth }))
    read()
    const ro = new ResizeObserver(read)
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
    const at = x ?? Math.min(b.clientWidth - 80, Math.max(HEAD, HEAD + ed.time * zoomRef.current - b.scrollLeft))
    const next = Math.min(600, Math.max(2, to))
    keep.current = { t: (b.scrollLeft + at - HEAD) / zoomRef.current, x: at }
    setPps(next)
  }, [ed])
  useLayoutEffect(() => {
    if (!keep.current || !box.current) return
    box.current.scrollLeft = keep.current.t * pps + HEAD - keep.current.x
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
        setPps(Math.max(2, (b.clientWidth - HEAD - 24) / Math.max(4, +what.slice(5))))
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
        const x = HEAD + ed.time * zoomRef.current - b.scrollLeft
        if (x > b.clientWidth - 40) b.scrollLeft += ed.state.playing ? x - HEAD - 60 : x - b.clientWidth + 120
        else if (x < HEAD) b.scrollLeft += x - HEAD - 40
      }),
    [ed],
  )

  const dragging = useRef(false)
  const timeAt = (clientX: number) => (clientX - inner.current!.getBoundingClientRect().left - HEAD) / zoomRef.current
  const trackAt = (clientY: number): Track | null => {
    let y = clientY - inner.current!.getBoundingClientRect().top - RULER
    for (const t of rows(ed.state.p)) {
      if (y < heightOf(t)) return y >= 0 ? t : null
      y -= heightOf(t)
    }
    return null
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
    ;(document.activeElement as HTMLElement | null)?.blur?.()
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
      window.removeEventListener('pointermove', go)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      dragging.current = false
      setLine(null)
      setGhost(null)
      setBand(null)
      onEnd(moved)
    }
    window.addEventListener('pointermove', go)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const scrub = (e: RP) => {
    if (e.button) return
    ed.seek(timeAt(e.clientX))
    follow(e, (ev) => ed.seek(timeAt(ev.clientX)), () => {})
  }

  const onDown = useCallback(
    (e: RP, c: Clip, t: Track, part: 'body' | 'l' | 'r') => {
      if (e.button) return
      e.stopPropagation()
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
      if (part !== 'body') {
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
          const target = trackAt(ev.clientY)
          const to = target && !target.locked && accepts(target, c, base) ? target : t
          const s = to.main ? null : near(base, new Set([c.id]), [c.start + dt, end(c) + dt])
          const want = Math.max(0, c.start + dt + (s?.d ?? 0))
          setLine(s?.at ?? null)
          const next = move(base, c.id, want, to.id)
          ed.edit(() => next, key)
          const now = findClip(next, c.id)
          setGhost(now?.track.main ? { id: c.id, dx: (c.start + dt - now.clip.start) * zoomRef.current } : null)
        },
        (moved) => {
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
    const keepSel = e.shiftKey || e.metaKey ? ed.state.sel : []
    const t0 = timeAt(e.clientX)
    follow(
      e,
      (ev) => {
        const rr = inner.current!.getBoundingClientRect()
        const b = { x: Math.min(x0, ev.clientX - rr.left), y: Math.min(y0, ev.clientY - rr.top), w: Math.abs(ev.clientX - rr.left - x0), h: Math.abs(ev.clientY - rr.top - y0) }
        setBand(b)
        const ta = (b.x - HEAD) / zoomRef.current
        const tb = (b.x + b.w - HEAD) / zoomRef.current
        let y = RULER
        const hit: string[] = []
        for (const t of rows(ed.state.p)) {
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
  const drop = async (e: React.DragEvent) => {
    e.preventDefault()
    setOver(null)
    setLine(null)
    const at = Math.max(0, timeAt(e.clientX))
    const t = trackAt(e.clientY)
    const data = e.dataTransfer.getData('application/x-mycut')
    const files = [...e.dataTransfer.files]
    const kind = t?.music ? 'music' : undefined
    await ed.tryIt(async () => {
      const x = data ? (JSON.parse(data) as { asset?: string; file?: string; kind?: 'music' | 'sfx' }) : null
      const assets = x?.asset ? [ed.state.p.assets[x.asset]] : x?.file ? await ed.addFiles([x.file]) : files.length ? await ed.addDropped(files) : []
      let pos = at
      for (const a of assets) {
        ed.place(a, pos, t?.id, x?.kind ?? kind)
        pos += a.kind === 'image' ? 3 : a.dur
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
        ...(same(up) ? ([['往上移', () => swap(up)]] as [string, () => void][]) : []),
        ...(same(down) ? ([['往下移', () => swap(down)]] as [string, () => void][]) : []),
        ...(t.kind === 'audio' ? ([[t.music ? '当一般声音（不会自动压低）' : '当音乐（讲话时自动压低）', () => patchTrack(t.id, (o) => ({ ...o, music: !o.music }))]] as [string, () => void][]) : []),
        ...(t.main ? [] : ([null, ['删除轨道', () => ed.edit((x) => ({ ...x, tracks: x.tracks.filter((o) => o.id !== t.id) }))]] as Menu['items'])),
      ],
    })
  }
  const addTrack = (e: React.MouseEvent) => {
    const add = (kind: Track['kind'], name: string, music?: boolean) => () =>
      ed.edit((x) => {
        const had = new Set(x.tracks.map((t) => t.name))
        let n = 1
        while (had.has(n === 1 ? name : `${name} ${n}`)) n++
        const t: Track = { id: uid('t'), name: n === 1 ? name : `${name} ${n}`, kind, ...(music ? { music } : {}), clips: [] }
        // pictures go under the texts
        const at = kind === 'video' ? Math.max(0, x.tracks.findLastIndex((o) => o.kind === 'video')) + 1 : kind === 'text' ? Math.max(0, x.tracks.findLastIndex((o) => o.kind !== 'audio')) + 1 : x.tracks.length
        return { ...x, tracks: [...x.tracks.slice(0, at), t, ...x.tracks.slice(at)] }
      })
    setMenu({ x: e.clientX, y: e.clientY - 170, items: [['加 B-roll 轨道', add('video', 'B-roll')], ['加特效轨道', add('video', '特效')], ['加文字轨道', add('text', '文字')], ['加音效轨道', add('audio', '音效')], ['加音乐轨道', add('audio', '音乐', true)]] })
  }

  const va = Math.max(0, view.left - 50)
  const vb = view.left + view.w - HEAD + 50
  const width = HEAD + Math.max(view.w - HEAD, total * pps + 300)

  return (
    <div className="timeline" ref={box} onDragOver={(e) => { e.preventDefault(); setOver(trackAt(e.clientY)?.id ?? null); setLine(Math.max(0, timeAt(e.clientX))) }} onDragLeave={() => { setOver(null); setLine(null) }} onDrop={(e) => void drop(e)}>
      <div className="tl-inner" ref={inner} style={{ width, minHeight: '100%' }} onPointerDown={empty}>
        <div className="ruler" style={{ height: RULER }} onPointerDown={(e) => { e.stopPropagation(); if (e.clientX - box.current!.getBoundingClientRect().left > HEAD) scrub(e) }}>
          <div className="corner" style={{ width: HEAD }} />
          <div className="marks" style={{ left: HEAD }}>
            <Ruler pps={pps} va={va} vb={vb} total={total} fps={p.fps} />
            {p.notes.map((n) => (
              <button key={n.id} className={n.done ? 'note done' : 'note'} style={{ left: n.t * pps }} title={n.text || '备注'} onPointerDown={(e) => e.stopPropagation()} onClick={() => { ed.select([]); ed.seek(n.t) }}>
                <Icon n="flag" size={12} />
              </button>
            ))}
            <div className="film-end" style={{ left: total * pps }} />
            <Playhead ed={ed} pps={pps} height={RULER} from={0} grip />
          </div>
        </div>
        {list.map((t) => (
          <div key={t.id} className={`row${over === t.id ? ' over' : ''}${t.locked ? ' locked' : ''}${t.main ? ' main' : ''}`} style={{ height: heightOf(t) }}>
            <div className="head" style={{ width: HEAD }} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => trackMenu(e, t)}>
              <span className={`kind k-${lookOf(t)}`} title={LOOK[lookOf(t)].name}>
                <Icon n={LOOK[lookOf(t)].icon} size={14} />
              </span>
              <input
                className="tname"
                defaultValue={t.name}
                title={`${t.name}（点一下可以改名）`}
                key={t.name}
                spellCheck={false}
                onBlur={(e) => e.target.value.trim() && e.target.value !== t.name && patchTrack(t.id, (o) => ({ ...o, name: e.target.value.trim() }))}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              {t.kind !== 'audio' && (
                <button className={t.hidden ? 'on' : ''} title={t.hidden ? '显示' : '隐藏'} onClick={() => patchTrack(t.id, (o) => ({ ...o, hidden: !o.hidden }))}>
                  <Icon n={t.hidden ? 'eyeOff' : 'eye'} size={13} />
                </button>
              )}
              {t.kind !== 'text' && (
                <button className={t.muted ? 'on' : ''} title={t.muted ? '打开声音' : '静音'} onClick={() => patchTrack(t.id, (o) => ({ ...o, muted: !o.muted }))}>
                  <Icon n={t.muted ? 'mute' : 'sound'} size={13} />
                </button>
              )}
              <button className={t.locked ? 'on' : ''} title={t.locked ? '解锁' : '锁定，不会被改到'} onClick={() => patchTrack(t.id, (o) => ({ ...o, locked: !o.locked }))}>
                <Icon n={t.locked ? 'lock' : 'unlock'} size={13} />
              </button>
              <button className="more" title="更多" onClick={(e) => trackMenu(e, t)}>
                <Icon n="dots" size={13} />
              </button>
            </div>
            <div className="lane" style={{ left: HEAD }}>
              {pps > 0 &&
                t.clips.map((c, i) => (
                  <ClipView key={c.id} folder={ed.folder} c={c} t={t} a={isMedia(c) ? p.assets[c.asset] : undefined} d={isMedia(c) ? derived[c.asset] : undefined} pps={pps} va={Math.floor(va / 100) * 100} vb={Math.ceil(vb / 100) * 100} sel={all.has(c.id)} level={isMedia(c) && !c.muted ? levelOf(p, t, c.asset, derived[c.asset]) : 0} ghost={ghost?.id === c.id ? ghost.dx || 0.01 : 0} free={Math.min(160, ((t.clips[i + 1]?.start ?? Infinity) - end(c)) * pps)} onDown={onDown} onMenu={onMenu} />
                ))}
              {t.main && !t.clips.length && <div className="hint">把影片拖到这里</div>}
            </div>
          </div>
        ))}
        <button className="addtrack" onPointerDown={(e) => e.stopPropagation()} onClick={addTrack}>
          <Icon n="plus" size={13} /> 加轨道
        </button>
        {line !== null && <div className="snapline" style={{ left: HEAD + line * pps, height }} />}
        {band && <div className="band" style={{ left: band.x, top: band.y, width: band.w, height: band.h }} />}
        <Playhead ed={ed} pps={pps} height={height} />
      </div>
      {menu && <PopMenu menu={menu} close={() => setMenu(null)} />}
    </div>
  )
}

export function PopMenu({ menu, close }: { menu: Menu; close: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [close])
  return (
    <div className="menu-veil" onPointerDown={(e) => { e.stopPropagation(); close() }} onContextMenu={(e) => e.preventDefault()}>
      <div className="menu" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.max(8, Math.min(menu.y, window.innerHeight - menu.items.length * 30 - 20)) }} onPointerDown={(e) => e.stopPropagation()}>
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
