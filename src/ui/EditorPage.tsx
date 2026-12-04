import { useCallback, useEffect, useRef, useState, type PointerEvent as RP, type ReactNode } from 'react'
import { duration, end, findClip, frame, remove, split, trim, uid, type Project } from '../shared/model'
import type { ExportResult } from '../server/finish'
import { exportFilm } from '../engine/export'
import { filmName, SIZES } from '../shared/lines'
import { api, openProject, type ExportOptions } from './api'
import { Icon } from './icons'
import { addNote, Inspector } from './Inspector'
import { keys, MAC } from './keys'
import { askPicture } from './film'
import { Panels } from './Panels'
import { Stage } from './Stage'
import { clipsOf, useEd, type Editor } from './store'
import { Columns, NAMES, Pane, useDesk, type Desk, type PaneId } from './Layout'
import { PopMenu, Timeline, type Menu } from './Timeline'
import { find, winOf } from './windows'

const zoomCmd = (what: string) => window.dispatchEvent(new CustomEvent('mycut-zoom', { detail: what }))
const atHead = (ed: Editor) => {
  const p = ed.state.p
  const k = frame(p, ed.time)
  const inside = (id: string) => {
    const c = findClip(p, id)?.clip
    return !!c && frame(p, c.start) < k && k < frame(p, end(c))
  }
  const picked = ed.state.sel.filter(inside)
  if (picked.length) return picked
  return (p.tracks.find((t) => t.main)?.clips ?? []).filter((c) => inside(c.id)).map((c) => c.id)
}
export const doSplit = (ed: Editor) => {
  const ids = atHead(ed)
  if (!ids.length) return ed.toast('播放头下面没有可以分割的片段')
  ed.edit((p) => split(p, ed.time, ids))
}
const doTrim = (ed: Editor, edge: 'l' | 'r') => {
  const [id] = atHead(ed)
  if (!id) return
  const f = findClip(ed.state.p, id)!
  const at = ed.time
  ed.edit((p) => trim(p, id, edge, at))
  if (edge === 'l' && f.track.main) ed.seek(f.clip.start)
}
const doDelete = (ed: Editor) => {
  const ids = ed.state.sel
  if (!ids.length) return
  const first = Math.min(...clipsOf(ed.state.p, ids).map((c) => c.start))
  const main = ids.some((id) => findClip(ed.state.p, id)?.track.main)
  ed.edit((p) => remove(p, ids))
  if (main) ed.seek(Math.min(first, duration(ed.state.p)))
}
const jump = (ed: Editor, way: 1 | -1) => {
  const p = ed.state.p
  const k = frame(p, ed.time)
  const cuts = [...new Set([0, frame(p, duration(p)), ...p.tracks.filter((t) => t.main || t.clips.some((c) => ed.state.sel.includes(c.id))).flatMap((t) => t.clips.flatMap((c) => [frame(p, c.start), frame(p, end(c))]))])].sort((a, b) => a - b)
  const to = way > 0 ? cuts.find((x) => x > k) : cuts.findLast((x) => x < k)
  if (to !== undefined) ed.seek(to / p.fps)
}

/** the same keys in every window */
function useKeys(ed: Editor, openExport: () => void) {
  const keys = useCallback(
    (e: KeyboardEvent) => {
      if (ed.demo) return
      const el = e.target as HTMLElement
      const typing = el.closest?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select, [contenteditable]')
      const cmd = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (typing) {
        if (e.key === 'Escape') (el as HTMLElement).blur()
        // undo in a text field is the film's undo: every letter was already a change of the film
        if (!(cmd && k === 'z')) return
      }
      if (find('.veil')) return
      const p = ed.state.p
      const run = (g: () => unknown) => {
        e.preventDefault()
        g()
      }
      if (cmd) {
        if (k === 'z') return run(() => (e.shiftKey ? ed.redo() : ed.undo()))
        if (k === 'y') return run(() => ed.redo())
        if (k === 'b') return run(() => doSplit(ed))
        if (k === 'c') return void (!winOf(el).getSelection()?.toString() && run(() => ed.copy()))
        if (k === 'x') return run(() => { ed.copy(); doDelete(ed) })
        if (k === 'v') return run(() => ed.paste())
        if (k === 'd') return run(() => { ed.copy(); ed.paste(Math.max(...clipsOf(p, ed.state.sel).map(end), 0)) })
        if (k === 'a') return run(() => ed.select(p.tracks.filter((t) => !t.locked).flatMap((t) => t.clips.map((c) => c.id))))
        if (k === 'e') return run(openExport)
        if (k === 's') return run(() => void ed.flush())
        if (k === '=' || k === '+') return run(() => zoomCmd('in'))
        if (k === '-') return run(() => zoomCmd('out'))
        return
      }
      if (e.altKey) return
      switch (e.key) {
        case ' ':
          return run(() => (ed.state.playing ? ed.player?.pause() : void ed.player?.play()))
        case 'Backspace':
        case 'Delete':
          return run(() => doDelete(ed))
        case 'ArrowLeft':
        case 'ArrowRight':
          if (el.matches?.('input[type=range]')) return
          return run(() => { ed.player?.pause(); ed.seek(ed.time + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / p.fps)) })
        case 'ArrowUp':
        case 'ArrowDown':
          return run(() => jump(ed, e.key === 'ArrowUp' ? -1 : 1))
        case 'Home':
          return run(() => ed.seek(0))
        case 'End':
          return run(() => ed.seek(duration(p)))
        case 'Escape':
          return run(() => ed.select([]))
        case '=':
        case '+':
          return run(() => zoomCmd('in'))
        case '-':
          return run(() => zoomCmd('out'))
      }
      if (k === 's') run(() => doSplit(ed))
      else if (k === 'q') run(() => doTrim(ed, 'l'))
      else if (k === 'w') run(() => doTrim(ed, 'r'))
      else if (k === 'm') run(() => addNote(ed))
      else if (k === 'n') run(() => ed.put({ snap: !ed.state.snap }))
      else if (k === 'z' && e.shiftKey) run(() => zoomCmd('fit'))
    },
    [ed, openExport],
  )
  useEffect(() => {
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [keys])
  return keys
}

const SAVE: Record<string, string> = { saved: '已保存', waiting: '保存中…', saving: '保存中…', failed: '还没存到', conflict: '两边都改了' }

function TopBar({ ed, desk, back, openExport, openReplay }: { openReplay: () => void; desk: Desk; ed: Editor; back: () => void; openExport: () => void }) {
  const [name, saving, err] = useEd(ed, (s) => [s.p.name, s.saving, s.saveError] as const)
  const [menu, setMenu] = useState<Menu | null>(null)
  const layout = (e: { currentTarget: Element }) => {
    const b = e.currentTarget.getBoundingClientRect()
    const { out } = desk.l
    const one = (id: PaneId): [string, () => void] => (out[id] ? [`把${NAMES[id]}放回来`, () => desk.back(id)] : [`${NAMES[id]}放到单独的窗口`, () => desk.apart(id)])
    setMenu({ x: b.left, y: b.bottom + 4, items: [one('stage'), one('timeline'), one('panels'), one('inspector'), null, ['恢复原本的排法', desk.reset]] })
  }
  return (
    <header className="top">
      <div className="side">
        <button title="回到所有项目" onClick={back}><Icon n="back" /> 项目</button>
      </div>
      <div className="title">
        <input value={name} aria-label="片名" spellCheck={false} size={Math.max(6, [...name].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 2))} onChange={(e) => ed.edit((p) => ({ ...p, name: e.target.value }), 'name')} />
        <small className={saving} title={err}>{SAVE[saving]}</small>
      </div>
      <div className="side end">
        <button title="面板怎么排。也可以直接抓住面板最上面那一排拖：拖到别的面板换位置，拖出窗口就单独打开" onClick={layout}><Icon n="desk" /> 布局</button>
        {menu && <PopMenu menu={menu} close={() => setMenu(null)} />}
        <button title="从原片开始，把这支片怎么剪出来的播一遍（拍片用，不会改到项目）" onClick={openReplay}><Icon n="replay" /> 重播剪辑</button>
        <button className="primary" onClick={openExport}><Icon n="out" /> 导出</button>
      </div>
    </header>
  )
}

function Conflict({ ed }: { ed: Editor }) {
  const saving = useEd(ed, (s) => s.saving)
  if (saving !== 'conflict') return null
  return (
    <div className="conflict">
      你在改的时候，别的地方（剪辑师或命令行）也存了一版。要留哪一版？另一版会留在历史里。
      <button onClick={() => void ed.resolve('mine')}>留我这边的</button>
      <button onClick={() => void ed.resolve('theirs')}>用对方的</button>
    </div>
  )
}

/** the timelines of this project, like the pages of a notebook */
function Lines({ ed }: { ed: Editor }) {
  const [lines, line, p] = useEd(ed, (s) => [s.lines, s.line, s.p] as const)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [naming, setNaming] = useState('')
  const [going, setGoing] = useState('')
  const below = (e: { currentTarget: Element }) => {
    const b = e.currentTarget.getBoundingClientRect()
    return { x: b.left, y: b.bottom + 4 }
  }
  const shape = (l: { width: number; height: number }) => SIZES.find(([, , w, h]) => w * l.height === h * l.width)?.[0] ?? `${l.width}×${l.height}`
  const now = (id: string) => (id === line.id ? p : lines.find((l) => l.id === id)!)
  const more = (id: string): Menu['items'] => {
    const l = now(id)
    return SIZES.filter(([, , w, h]) => w * l.height !== h * l.width).map(([r, n, width, height]) => [`复制成 ${r}（${n}）`, () => void ed.addLine({ from: id, width, height })])
  }
  const add = (e: { currentTarget: Element }) => setMenu({ ...below(e), items: [[`复制「${line.name}」，做另一个版本`, () => void ed.addLine({ from: line.id })], ['空白时间线', () => void ed.addLine({})], null, ...more(line.id)] })
  const options = (id: string, at: { x: number; y: number }) =>
    setMenu({ ...at, items: [['重命名', () => setNaming(id)], ['复制一条', () => void ed.addLine({ from: id })], ...more(id), ...(lines.length > 1 ? ([null, ['删除', () => setGoing(id)]] as Menu['items']) : [])] })
  const gone = lines.find((l) => l.id === going)
  return (
    <div className="linetabs" role="tablist" aria-label="时间线">
      <button className="add" title="新建时间线：同一支片的另一个开头，或另一个画面比例" onClick={add}><Icon n="plus" size={13} /> 新建</button>
      {lines.map((l) => {
        const on = l.id === line.id
        return (
          <div key={l.id} className={on ? 'tab on' : 'tab'} onContextMenu={(e) => { e.preventDefault(); options(l.id, { x: e.clientX, y: e.clientY }) }}>
            {naming === l.id ? (
              <input
                autoFocus
                defaultValue={l.name}
                aria-label="时间线名字"
                maxLength={40}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => { setNaming(''); void ed.renameLine(l.id, e.target.value) }}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Escape') e.currentTarget.value = l.name
                  if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                }}
              />
            ) : (
              <button role="tab" aria-selected={on} title={`${l.name}，${shape(now(l.id))}（双击改名）`} onClick={() => void ed.go(l.id)} onDoubleClick={() => setNaming(l.id)}>
                {l.name}
                {lines.some((o) => shape(now(o.id)) !== shape(now(l.id))) && <small>{shape(now(l.id))}</small>}
              </button>
            )}
            <button className="more" title="这条时间线的选项" onClick={(e) => options(l.id, below(e))}><Icon n="lines" size={12} /></button>
          </div>
        )
      })}
      {menu && <PopMenu menu={menu} close={() => setMenu(null)} />}
      {gone && (
        <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && setGoing('')} onKeyDown={(e) => e.key === 'Escape' && setGoing('')}>
          <div className="dialog" role="dialog" aria-label="删除时间线">
            <h2>删除「{gone.name}」？</h2>
            <p className="tip">只删这条时间线，别条和素材都不会动。这一步不能按撤销，真的要找回来，项目的 .cut/history 里会留一份。</p>
            <div className="buttons">
              <button autoFocus onClick={() => setGoing('')}>取消</button>
              <button className="primary" onClick={() => { setGoing(''); void ed.dropLine(gone.id) }}>删除</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function ToolBar({ ed }: { ed: Editor }) {
  const [snap, sel, pps, undo, redo] = useEd(ed, (s) => [s.snap, s.sel, s.pps, s.canUndo, s.canRedo] as const)
  return (
    <div className="toolbar">
      <button disabled={!undo} title={`撤销 (${keys('⌘Z')})`} onClick={() => ed.undo()}><Icon n="undo" /></button>
      <button disabled={!redo} title={`重做 (${keys('⇧⌘Z')})`} onClick={() => ed.redo()}><Icon n="redo" /></button>
      <button title="在播放头分割 (S)" onClick={() => doSplit(ed)}><Icon n="split" /></button>
      <button title="剪掉播放头左边 (Q)" onClick={() => doTrim(ed, 'l')}><Icon n="cutL" /></button>
      <button title="剪掉播放头右边 (W)" onClick={() => doTrim(ed, 'r')}><Icon n="cutR" /></button>
      <button title="删除选中的 (Delete)" disabled={!sel.length} onClick={() => doDelete(ed)}><Icon n="trash" /></button>
      <button title="加备注 (M)" onClick={() => addNote(ed)}><Icon n="flag" /></button>
      <span className="gap" />
      <button className={snap ? 'on sw' : 'sw'} title="拖动时自动对齐 (N)" onClick={() => ed.put({ snap: !snap })}><Icon n="magnet" /></button>
      <i className="bar" />
      <button title="缩小 (−)" onClick={() => zoomCmd('out')}><Icon n="zoomOut" /></button>
      <input type="range" className="zoom" aria-label="时间轴放大缩小" title="时间轴放大缩小" min={0} max={1} step={0.001} value={Math.log(Math.max(2, pps) / 2) / Math.log(300)} onChange={(e) => zoomCmd(`to:${2 * 300 ** +e.target.value}`)} />
      <button title="放大 (＋)" onClick={() => zoomCmd('in')}><Icon n="zoomIn" /></button>
      <button title="整条片放进画面 (⇧Z)" onClick={() => zoomCmd('fit')}><Icon n="fit" /></button>
    </div>
  )
}

function Toasts({ ed }: { ed: Editor }) {
  const toasts = useEd(ed, (s) => s.toasts)
  return <div className="toasts" role="status">{toasts.map((t) => <div key={t.id} className={t.bad ? 'bad' : ''}>{t.text}<button aria-label="关闭" onClick={() => ed.put({ toasts: ed.state.toasts.filter((x) => x.id !== t.id) })}><Icon n="x" size={12} /></button></div>)}</div>
}

function ExportDialog({ ed, close }: { ed: Editor; close: () => void }) {
  const p: Project = useEd(ed, (s) => s.p)
  const [line, lines] = useEd(ed, (s) => [s.line, s.lines] as const)
  const [all, setAll] = useState(false)
  const first = filmName(p.name, line, lines)
  const [o, setO] = useState<ExportOptions>(() => {
    try {
      return { nobgm: false, share: true, srt: false, ...(JSON.parse(localStorage.getItem('mycut-export') ?? '{}') as ExportOptions), name: first }
    } catch {
      return { share: true, name: first }
    }
  })
  const [now, setNow] = useState<{ step: string; f: number } | null>(null)
  const [done, setDone] = useState<ExportResult | null>(null)
  const [bad, setBad] = useState('')
  const stop = useRef(false)
  const set = (f: Partial<ExportOptions>) => setO((x) => ({ ...x, ...f }))
  const hasMusic = p.tracks.some((t) => t.music && !t.muted && t.clips.length)
  const go = async () => {
    const { name: _, ...rest } = o
    localStorage.setItem('mycut-export', JSON.stringify(rest))
    stop.current = false
    setBad('')
    setDone(null)
    ed.player?.pause()
    let before = ''
    const say = (step: string, f: number) => setNow({ step: before + step, f })
    ed.exportSteps.set('now', say)
    const out: ExportResult = { files: [], warnings: [] }
    try {
      await ed.flush()
      const todo = all ? lines : [line]
      for (const [i, l] of todo.entries()) {
        const x = l.id === line.id ? { project: ed.state.p, derived: ed.state.derived } : await openProject(ed.folder, l.id)
        if (!duration(x.project)) {
          out.warnings.push(`「${l.name}」是空的，没有导出`)
          continue
        }
        if (todo.length > 1) before = `${l.name}（${i + 1}/${todo.length}）：`
        const music = x.project.tracks.some((t) => t.music && !t.muted && t.clips.length)
        const r = await exportFilm(ed.folder, x.project, x.derived, { ...o, name: l.id === line.id && !all ? o.name : filmName(p.name, l, lines), nobgm: o.nobgm && music }, say, () => stop.current)
        out.files.push(...r.files)
        out.warnings.push(...r.warnings.map((w) => (todo.length > 1 ? `${l.name}：${w}` : w)))
      }
      setDone(out)
    } catch (e) {
      if (!stop.current) setBad((e as Error).message)
    }
    ed.exportSteps.delete('now')
    setNow(null)
  }
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && !now && close()} onKeyDown={(e) => e.key === 'Escape' && !now && close()}>
      <div className="dialog" role="dialog" aria-label="导出">
        <h2>{done ? '导出好了' : '导出成片'}</h2>
        {done ? (
          <>
            <ul className="results">
              {done.files.map((f) => (
                <li key={f.path}>
                  <div>
                    <b>{f.what}</b>
                    <small>{f.path.split(/[\\/]/).at(-1)}，{(f.bytes / 1e6).toFixed(1)} MB{f.lufs !== undefined && f.lufs > -60 ? `，响度 ${f.lufs} LUFS` : ''}</small>
                  </div>
                  <button onClick={() => void ed.tryIt(() => api('reveal', { json: { path: f.path } }))}><Icon n="folder" /> 在文件夹显示</button>
                </li>
              ))}
            </ul>
            {done.warnings.map((w) => <p key={w} className="warn">{w}</p>)}
            <div className="buttons"><button onClick={() => setDone(null)}>再导出一次</button><button className="primary" onClick={close}>完成</button></div>
          </>
        ) : now ? (
          <>
            <div className="progress"><i style={{ width: `${now.f * 100}%` }} /></div>
            <p>{now.step} {Math.round(now.f * 100)}%</p>
            <div className="buttons">{now.f < 0.7 && <button onClick={() => (stop.current = true)}>取消</button>}</div>
          </>
        ) : (
          <>
            {lines.length > 1 && (
              <div className="pick">
                <button className={all ? '' : 'on'} onClick={() => setAll(false)}>只导出「{line.name}」</button>
                <button className={all ? 'on' : ''} onClick={() => setAll(true)}>{lines.length} 条时间线都导出</button>
              </div>
            )}
            <label className="field">文件名<input disabled={all} value={all ? `${p.name}_时间线的名字` : (o.name ?? '')} onChange={(e) => set({ name: e.target.value })} /></label>
            <p className="tip">会存成「名字_v1、_v2…」，不会盖掉以前的。</p>
            <label className="check"><input type="checkbox" checked={!!o.share} onChange={(e) => set({ share: e.target.checked })} />多一个手机版（30 MB 以内，方便传给别人看）</label>
            <label className="check"><input type="checkbox" disabled={!hasMusic} checked={!!o.nobgm && hasMusic} onChange={(e) => set({ nobgm: e.target.checked })} />多一个无音乐版（想在 Instagram 里加歌时用）</label>
            <label className="check"><input type="checkbox" checked={!!o.srt} onChange={(e) => set({ srt: e.target.checked })} />字幕档 .srt</label>
            {p.notes.some((n) => !n.done) && <p className="warn">还有 {p.notes.filter((n) => !n.done).length} 条备注没做完。</p>}
            {bad && <p className="warn">{bad}</p>}
            <div className="buttons"><button onClick={close}>取消</button><button className="primary" disabled={!duration(p)} onClick={() => void go()}>开始导出</button></div>
          </>
        )}
      </div>
    </div>
  )
}

function ReplayDialog({ ed, close }: { ed: Editor; close: () => void }) {
  const [seconds, setSeconds] = useState(30)
  const [story, setStory] = useState(false)
  const [film, setFilm] = useState(true)
  const [error, setError] = useState('')
  const start = async () => {
    if (film) {
      try {
        await askPicture()
      } catch (e) {
        return setError((e as Error).name === 'NotAllowedError' ? '这里没有拿到录画面的许可' : (e as Error).message)
      }
    }
    await ed.flush()
    location.hash = `#/p/${encodeURIComponent(ed.folder)}?replay=${seconds}${story ? '&story=1' : ''}&tl=${ed.state.line.id}`
  }
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog">
        <h2>重播剪辑过程</h2>
        <p className="tip">从原片开始，把剪掉的、字幕、B-roll、特效、声音和调色一步步加上去，最后播成片。这是照现在的时间轴重演的，不会改到项目。</p>
        <h3>多长（不算最后的成片）</h3>
        <div className="pick">{[15, 30, 60].map((s) => <button key={s} className={seconds === s ? 'on' : ''} onClick={() => setSeconds(s)}>{s} 秒</button>)}</div>
        <h3>画面</h3>
        <div className="pick"><button className={story ? '' : 'on'} onClick={() => setStory(false)}>整个 App</button><button className={story ? 'on' : ''} onClick={() => setStory(true)}>直式（Story）</button></div>
        <h3>影片</h3>
        <label className="check"><input type="checkbox" checked={film} onChange={(e) => setFilm(e.target.checked)} /> 自动录成影片（有成片的声音）</label>
        <p className="tip">{film ? '播完自己存到这个项目的 out 文件夹，不会盖掉之前的。录的时候窗口不要缩小或盖住；窗口越大越清楚。中途按 Esc 就不存。' : '只在画面上播，不存。按 Esc 回到项目。'}</p>
        {error && <p className="warn">{error}。可以取消勾选，自己{MAC ? '按 ⇧⌘5' : '用 Win + G 或 OBS'} 录屏幕。</p>}
        <div className="buttons">
          <button onClick={close}>取消</button>
          <button className="primary" onClick={() => void start()}>开始</button>
        </div>
      </div>
    </div>
  )
}

export function EditorPage({ ed, native, back, head, story }: { ed: Editor; native: boolean; back: () => void; head?: ReactNode; story?: boolean }) {
  const line = useEd(ed, (s) => s.line.id)
  const [replaying, setReplaying] = useState(false)
  const [exporting, setExporting] = useState(false)
  const openExport = useCallback(() => setExporting(true), [])
  const [tall, setTall] = useState(() => Math.min(Math.max(200, +(localStorage.getItem('mycut-timeline') ?? window.innerHeight * 0.6)), 1400))
  const keys = useKeys(ed, openExport)
  const say = useCallback((x: string) => ed.toast(x, true), [ed])
  const desk = useDesk(!ed.demo, keys, say)
  const { out } = desk.l
  const bar = (e: RP) => {
    e.preventDefault()
    const y = e.clientY
    const go = (ev: PointerEvent) => setTall(Math.min(window.innerHeight - 360, Math.max(170, tall + y - ev.clientY)))
    const up = () => {
      window.removeEventListener('pointermove', go)
      window.removeEventListener('pointerup', up)
      setTall((t) => { localStorage.setItem('mycut-timeline', String(t)); return t })
    }
    window.addEventListener('pointermove', go)
    window.addEventListener('pointerup', up)
  }
  const none = (['panels', 'stage', 'inspector'] as const).every((id) => out[id])
  const low = `${Math.min(tall, window.innerHeight - 360) + (ed.demo ? 36 : 66)}px`
  const rows = story ? '236px minmax(0, 1fr) 354px 130px' : out.timeline ? '38px minmax(0, 1fr) 0 0' : none ? '38px 0 0 minmax(0, 1fr)' : `38px minmax(0, 1fr) 5px ${low}`
  return (
    <div className="editor" key={uidOf(ed)} style={{ gridTemplateRows: rows }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
      {head ?? <TopBar ed={ed} desk={desk} back={back} openExport={openExport} openReplay={() => setReplaying(true)} />}
      <Columns desk={desk} parts={{ panels: <Panels ed={ed} native={native} />, stage: <Stage ed={ed} />, inspector: <Inspector ed={ed} /> }} />
      <div className="splitter" onPointerDown={bar} />
      <Pane id="timeline" desk={desk}>
        {!ed.demo && <Lines ed={ed} />}
        <ToolBar ed={ed} />
        <Timeline key={line} ed={ed} />
      </Pane>
      <Conflict ed={ed} />
      {replaying && <ReplayDialog ed={ed} close={() => setReplaying(false)} />}
      {exporting && <ExportDialog ed={ed} close={() => setExporting(false)} />}
      <Toasts ed={ed} />
    </div>
  )
}
const ids = new WeakMap<Editor, string>()
const uidOf = (ed: Editor) => ids.get(ed) ?? (ids.set(ed, uid()), ids.get(ed)!)
