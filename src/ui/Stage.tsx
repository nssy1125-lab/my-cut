import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RP } from 'react'
import { placeMedia, placeText, visible } from '../engine/compose'
import { safeZones, CAPTION_STYLE, duration, findClip, frame, isAdjust, isMedia, isText, patchClip, uid, type Clip, type Project } from '../shared/model'
import { Icon } from './icons'
import { useEd, useTime, type Editor } from './store'
import { focusIn, leaveField, winOf } from './windows'
import { timecode } from './Timeline'

interface Box {
  x: number
  y: number
  w: number
  h: number
  rot: number
}
/** where a clip is on the picture, in project pixels from the centre */
export function boxOf(p: Project, c: Clip, t: number): Box | null {
  if (isText(c)) {
    const s = placeText(p, c, Math.min(c.start + c.dur, Math.max(c.start + 0.6, t)))
    return { x: s.cx, y: s.cy, w: s.img.w * s.k + 24, h: s.img.h * s.k + 16, rot: s.rot }
  }
  if (!isMedia(c)) return null
  const a = p.assets[c.asset]
  if (!a?.width || !a.height) return null
  const m = placeMedia(p, c, a.width, a.height, t)
  return { x: m.x, y: m.y, w: m.dw, h: m.dh, rot: c.rot ?? 0 }
}
const contains = (b: Box, x: number, y: number) => {
  const r = (-b.rot * Math.PI) / 180
  const dx = x - b.x
  const dy = y - b.y
  return Math.abs(dx * Math.cos(r) - dy * Math.sin(r)) <= b.w / 2 && Math.abs(dx * Math.sin(r) + dy * Math.cos(r)) <= b.h / 2
}

/** captions share one height unless only this one is being changed */
export const shared = (ed: Editor, c: Clip) => isText(c) && ed.state.together && (c.style ?? CAPTION_STYLE) === CAPTION_STYLE

export function Stage({ ed }: { ed: Editor }) {
  const [p, sel, playing, safe, split, maskOf, picking] = useEd(ed, (s) => [s.p, s.sel, s.playing, s.safe, s.split, s.maskOf, s.picking] as const)
  const k = useTime(ed, (t) => Math.floor(t * ed.state.p.fps + 1e-3))
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 270, h: 480 })
  const [guides, setGuides] = useState<{ x?: boolean; y?: boolean }>({})

  useEffect(() => ed.attach(canvas.current!), [ed])
  // before/after and the local selection are only ever in the preview
  useEffect(() => ed.player?.setView({ split: split === null ? 0 : split * p.width, mask: maskOf ?? undefined }), [ed, split, maskOf, p.width])
  useEffect(() => {
    if (!picking) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && ed.pick(null)
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [ed, picking])
  useLayoutEffect(() => {
    const w = wrap.current!
    const read = () => {
      const s = Math.min((w.clientWidth - 24) / p.width, (w.clientHeight - 16) / p.height)
      setSize({ w: Math.max(40, Math.floor(p.width * s)), h: Math.max(40, Math.floor(p.height * s)) })
    }
    read()
    const ro = new (winOf(w).ResizeObserver)(read)
    ro.observe(w)
    return () => ro.disconnect()
  }, [p.width, p.height])

  const scale = size.w / p.width
  const t = k / p.fps
  const one = sel.length === 1 ? findClip(p, sel[0]) : null
  const showing = one && one.track.kind !== 'audio' && !one.track.hidden && frame(p, one.clip.start) <= k && k < frame(p, one.clip.start + one.clip.dur)
  const box = showing ? boxOf(p, one.clip, t) : null

  const at = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left - r.width / 2) / scale, y: (e.clientY - r.top - r.height / 2) / scale }
  }

  const follow = (e: RP, f: (e: PointerEvent) => void) => {
    e.preventDefault()
    e.stopPropagation()
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    const w = winOf(e.target)
    const go = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      moved = true
      f(ev)
    }
    const up = () => {
      w.removeEventListener('pointermove', go)
      w.removeEventListener('pointerup', up)
      setGuides({})
    }
    w.addEventListener('pointermove', go)
    w.addEventListener('pointerup', up)
  }

  const drag = useCallback(
    (e: RP, c: Clip) => {
      const base = ed.state.p
      const f = findClip(base, c.id)
      if (!f || f.track.locked) return
      const from = at(e)
      const b0 = boxOf(base, c, ed.time)
      if (!b0) return
      const key = `drag-${uid()}`
      const all = shared(ed, c)
      follow(e, (ev) => {
        const to = at(ev)
        let x = (all ? 0 : to.x - from.x) + b0.x
        let y = to.y - from.y + b0.y
        const near = 12 / scale / 2
        const gx = Math.abs(x) < near
        const gy = Math.abs(y) < near
        if (gx) x = 0
        if (gy) y = 0
        setGuides({ x: gx, y: gy })
        x = Math.round(x)
        y = Math.round(y)
        ed.edit(() => (all && isText(c) ? { ...base, styles: { ...base.styles, [c.style ?? CAPTION_STYLE]: { ...base.styles[c.style ?? CAPTION_STYLE], y } } } : patchClip(base, [c.id], (o) => ({ ...o, x, y }))), key)
      })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ed, scale],
  )

  const down = (e: RP) => {
    if (e.button) return
    leaveField(e.target)
    if (ed.picker) {
      e.preventDefault()
      const r = canvas.current!.getBoundingClientRect()
      const f = ed.picker
      ed.pick(null)
      if (playing) ed.player?.pause()
      const rgb = ed.player?.pickColor(((e.clientX - r.left) / r.width) * p.width, ((e.clientY - r.top) / r.height) * p.height)
      if (rgb) f(rgb)
      return
    }
    if (playing) return ed.player?.pause()
    const pt = at(e)
    // what is already selected wins, then the front one
    const front = visible(p, k).reverse()
    const hit = (one && box && contains(box, pt.x, pt.y) && isMedia(one.clip) && !front.some((c) => isText(c) && contains(boxOf(p, c, t)!, pt.x, pt.y)) ? one.clip : undefined) ?? front.find((c) => {
      const b = boxOf(p, c, t)
      return b && contains(b, pt.x, pt.y)
    })
    if (!hit) return ed.select([])
    ed.select([hit.id])
    drag(e, hit)
  }

  const resize = (e: RP) => {
    if (!one || !box) return
    const c = one.clip
    if (one.track.locked) return
    const base = ed.state.p
    const key = `drag-${uid()}`
    if (isAdjust(c)) return
    const s0 = c.scale ?? 1
    const all = shared(ed, c)
    const style = isText(c) ? (c.style ?? CAPTION_STYLE) : ''
    const size0 = base.styles[style]?.size ?? 88
    const sub0 = base.styles[style]?.subSize ?? 40
    const gap0 = base.styles[style]?.subGap ?? 82
    const from = at(e)
    const d0 = Math.max(8, Math.hypot(from.x - box.x, from.y - box.y))
    follow(e, (ev) => {
      const to = at(ev)
      const f = Math.hypot(to.x - box.x, to.y - box.y) / d0
      if (all) {
        const n = Math.round(Math.min(400, Math.max(16, size0 * f)))
        ed.edit(() => ({ ...base, styles: { ...base.styles, [style]: { ...base.styles[style], size: n, subSize: Math.round((sub0 * n) / size0), subGap: Math.round((gap0 * n) / size0) } } }), key)
      } else {
        let s = Math.min(10, Math.max(0.05, s0 * f))
        if (isMedia(c) && Math.abs(s - 1) < 0.02) s = 1
        ed.edit(() => patchClip(base, [c.id], (o) => ({ ...o, scale: +s.toFixed(3) })), key)
      }
    })
  }
  const turn = (e: RP) => {
    if (!one || !box || one.track.locked) return
    const base = ed.state.p
    const key = `drag-${uid()}`
    follow(e, (ev) => {
      const to = at(ev)
      let r = (Math.atan2(to.y - box.y, to.x - box.x) * 180) / Math.PI - 90
      r = ((((r + 180) % 360) + 360) % 360) - 180
      if (Math.abs(r - Math.round(r / 90) * 90) < 3) r = Math.round(r / 90) * 90
      if (r === -180) r = 180
      ed.edit(() => patchClip(base, [one.clip.id], (o) => ({ ...o, rot: Math.round(r) })), key)
    })
  }
  const dbl = (e: React.MouseEvent) => {
    const pt = at(e)
    const c = visible(p, k).reverse().find((x) => isText(x) && contains(boxOf(p, x, t)!, pt.x, pt.y))
    if (!c) return
    ed.select([c.id])
    setTimeout(() => focusIn('textarea[data-main-text]', true), 30)
  }

  return (
    <div className="stage">
      <div className="pane-title">播放器</div>
      <div className="stage-area" ref={wrap} onPointerDown={(e) => e.target === e.currentTarget && ed.select([])}>
        <div className={picking ? 'screen picking' : 'screen'} style={{ width: size.w, height: size.h }} onPointerDown={down} onDoubleClick={dbl}>
          <canvas ref={canvas} />
          {split !== null && <Split ed={ed} at={split} />}
          {picking && <div className="pickhint">点画面选颜色 · Esc 取消</div>}
          {safe && <Safe p={p} />}
          {guides.x && <i className="guide v" />}
          {guides.y && <i className="guide h" />}
          {!duration(p) && <div className="blank">把影片拖进来就可以开始</div>}
        </div>
        {box && !playing && (
          <div className="boxer" style={{ width: size.w, height: size.h }}>
            <div className="box" style={{ left: size.w / 2 + (box.x - box.w / 2) * scale, top: size.h / 2 + (box.y - box.h / 2) * scale, width: box.w * scale, height: box.h * scale, transform: `rotate(${box.rot}deg)` }}>
              {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
                <i key={c} className={`h ${c}`} onPointerDown={resize} title="拖动改大小" />
              ))}
              {!shared(ed, one!.clip) && <i className="h turn" onPointerDown={turn} title="拖动旋转" />}
            </div>
          </div>
        )}
      </div>
      <Transport ed={ed} />
    </div>
  )
}

/** before and after: drag the line */
function Split({ ed, at }: { ed: Editor; at: number }) {
  const down = (e: RP) => {
    e.preventDefault()
    e.stopPropagation()
    const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
    const w = winOf(e.target)
    const move = (ev: PointerEvent) => ed.put({ split: Math.min(1, Math.max(0, (ev.clientX - box.left) / box.width)) })
    const up = () => {
      w.removeEventListener('pointermove', move)
      w.removeEventListener('pointerup', up)
    }
    w.addEventListener('pointermove', move)
    w.addEventListener('pointerup', up)
  }
  return (
    <div className="split" style={{ left: `${at * 100}%` }} onPointerDown={down} onDoubleClick={(e) => { e.stopPropagation(); ed.put({ split: null }) }} title="拖动比较，双击关掉">
      <span className="l">原片</span>
      <span className="r">调色后</span>
    </div>
  )
}

/** what Instagram and Facebook put on top of a reel */
function Safe({ p }: { p: Project }) {
  return (
    <div className="safe">
      {safeZones(p).map((z) => <i key={z.name} title={z.name} style={{ left: `${(z.l / p.width) * 100}%`, top: `${(z.t / p.height) * 100}%`, width: `${((z.r - z.l) / p.width) * 100}%`, height: `${((z.b - z.t) / p.height) * 100}%` }} />)}
    </div>
  )
}

function Transport({ ed }: { ed: Editor }) {
  const [p, playing, safe, split] = useEd(ed, (s) => [s.p, s.playing, s.safe, s.split] as const)
  const now = useTime(ed, (t) => timecode(t, ed.state.p.fps))
  const [vol, setVol] = useState(ed.volume)
  return (
    <div className="transport">
      <div className="clock">
        <b>{now}</b> / {timecode(duration(p), p.fps)}
      </div>
      <div className="mid">
        <button className="playbtn" title="播放 / 暂停（空格）" onClick={() => (playing ? ed.player?.pause() : void ed.player?.play())}>
          <Icon n={playing ? 'pause' : 'play'} size={20} />
        </button>
      </div>
      <div className="right">
        <button className={split !== null ? 'on' : ''} title="前后对比：左边原片，右边调色后（不会出现在成片）" onClick={() => ed.put({ split: split === null ? 0.5 : null })}>
          <Icon n="compare" />
        </button>
        <button className={safe ? 'on' : ''} disabled={!safeZones(p).length} title="显示 Instagram / Facebook 会挡住的地方（不会出现在成片）" onClick={() => ed.put({ safe: !safe })}>
          <Icon n="safe" />
        </button>
        <button title="监听音量（不影响成片）" onClick={() => { const v = vol ? 0 : 1; setVol(v); ed.volume = v; ed.player?.setVolume(v) }}>
          <Icon n={vol ? 'sound' : 'mute'} />
        </button>
        <input type="range" min={0} max={1} step={0.01} value={vol} aria-label="监听音量" onChange={(e) => { const v = +e.target.value; setVol(v); ed.volume = v; ed.player?.setVolume(v) }} />
        <button title="全屏看（再按一次或 Esc 回来）" onClick={(e) => { const d = e.currentTarget.ownerDocument; void (d.fullscreenElement ? d.exitFullscreen() : e.currentTarget.closest('.stage')!.requestFullscreen()) }}>
          <Icon n="fit" />
        </button>
      </div>
    </div>
  )
}
