import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { duration, joinWords, spoken } from '../shared/model'
import { momentAt, replay, type Phase } from '../shared/replay'
import { EditorPage } from './EditorPage'
import { Icon } from './icons'
import { useEd, type Editor } from './store'

const TAB: Partial<Record<Phase, string>> = { raw: 'media', words: 'words', cut: 'words', captions: 'captions', broll: 'media', titles: 'text', sound: 'sound', look: 'media', done: 'media' }

export interface ReplayOptions {
  seconds: number
  /** upright, for a story */
  story: boolean
  /** do not run by itself: something else sets the time (filming it frame by frame) */
  hold: boolean
}

/** the editor with a copy of the project that is never saved, and the steps running by */
export function ReplayPage({ ed, o, back }: { ed: Editor; o: ReplayOptions; back: () => void }) {
  const film = useRef(ed.state.p).current
  const steps = useMemo(() => replay(film, o.seconds), [film, o.seconds])
  const [at, setAt] = useState(0)
  const [run, setRun] = useState(0)
  const playing = useEd(ed, (s) => s.playing)
  const m = steps.length ? momentAt(steps, at) : null
  const shown = useRef(film)
  // upright there is no transcript beside the picture, so the words run along under the heading
  const heard = useMemo(
    () => (o.story && steps.length ? spoken(steps[0].p, Object.fromEntries(Object.entries(ed.state.derived).map(([id, d]) => [id, d.words ?? []]))) : []),
    [ed, o.story, steps],
  )
  const typed = m?.phase === 'words' ? joinWords(heard.filter((w) => w.ts <= m.t).slice(-9)) : ''

  const pose = (time: number) => {
    const x = momentAt(steps, time)
    const tab = TAB[x.phase] ?? 'media'
    if (shown.current !== x.p || ed.state.sel[0] !== x.sel[0] || ed.state.tab !== tab) {
      shown.current = x.p
      ed.pose(x.p, x.sel, tab)
    }
    if (Math.abs(ed.time - x.t) > 0.001) ed.seek(x.t)
    window.dispatchEvent(new CustomEvent('mycut-zoom', { detail: `span:${x.span}` }))
    setAt(time)
  }

  useEffect(() => {
    if (!steps.length) return
    if (o.hold) {
      const w = window as unknown as { replay?: object }
      w.replay = {
        seconds: o.seconds,
        film: duration(film),
        set: async (t: number, play = -1) => {
          pose(t)
          if (play >= 0) ed.seek(play)
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          await ed.player?.still()
          await ed.player?.quiet()
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        },
      }
      pose(0)
      return () => void delete w.replay
    }
    let raf = 0
    pose(0)
    // a moment to look at the recording before it starts
    const t0 = performance.now() + 900
    const loop = () => {
      const t = (performance.now() - t0) / 1000
      if (t < o.seconds) {
        if (t > 0) pose(t)
        raf = requestAnimationFrame(loop)
      } else {
        pose(o.seconds)
        void ed.player?.play()
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line
  }, [steps, run])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') back()
      else if (e.key === ' ' && at >= o.seconds) {
        e.preventDefault()
        ed.state.playing ? ed.player?.pause() : void ed.player?.play()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [at, back, ed, o.seconds])

  const over = at >= o.seconds
  // the upright page is 720 x 1280 and shrinks to the window
  const [fit, setFit] = useState(1)
  useEffect(() => {
    const f = () => setFit(o.story ? Math.min(window.innerHeight / 1280, window.innerWidth / 720) : 1)
    f()
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [o.story])
  return (
    <div className={`replay ph-${m?.phase ?? 'raw'}${o.story ? ' story' : ''}`} style={{ '--fit': fit } as CSSProperties}>
      <EditorPage
        ed={ed}
        native={false}
        back={back}
        head={
          <header className="replay-head">
            <b>{m ? m.say : '主画面还没有影片'}</b>
            <span>{typed || m?.note}</span>
            {over && !playing && !o.hold && (
              <div>
                <button onClick={() => { ed.player?.pause(); setRun(run + 1) }}><Icon n="undo" size={14} /> 再播一次</button>
                <button onClick={back}>回到项目</button>
              </div>
            )}
          </header>
        }
        story={o.story}
      />
      <div className="replay-veil" />
    </div>
  )
}
