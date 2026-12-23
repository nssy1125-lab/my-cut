import { useCallback, useEffect, useRef, useState, type PointerEvent as RP, type ReactNode } from 'react'
import { detachAudio, duration, end, findClip, frame, isMedia, patchClip, remove, split, trim, uid, type Project } from '../shared/model'
import type { ExportResult } from '../server/finish'
import { exportFilm } from '../engine/export'
import { filmName, SIZES } from '../shared/lines'
import { api, openProject, q, type ExportOptions } from './api'
import { AskBar, StylePicker, useAsks } from './Styles'
import { Icon } from './icons'
import { addNote, Inspector, showTab } from './Inspector'
import { keys, MAC, SHORTCUTS } from './keys'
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
/** the clips one may change: not on a locked track */
const free = (p: Project) => p.tracks.filter((t) => !t.locked).flatMap((t) => t.clips)
const splitAll = (ed: Editor) => {
  const t = ed.time
  const ids = free(ed.state.p).filter((c) => c.start < t && t < end(c)).map((c) => c.id)
  if (!ids.length) return ed.toast('播放头下面没有可以分割的片段')
  ed.edit((p) => split(p, t, ids))
}
/** V: off and on again, like 剪映's 启用 / 停用 */
const toggleOff = (ed: Editor) => {
  const ids = ed.state.sel
  if (!ids.length) return ed.toast('先选中要停用的片段')
  const off = !clipsOf(ed.state.p, ids).every((c) => c.off)
  ed.edit((p) => patchClip(p, ids, (c) => ({ ...c, off: off || undefined })))
  ed.toast(off ? '已停用：看不到也听不到，导出也不会有（再按 V 启用）' : '已启用')
}
const sounding = (ed: Editor) => clipsOf(ed.state.p, ed.state.sel).filter(isMedia)
const louder = (ed: Editor, db: number) => {
  const ids = sounding(ed).map((c) => c.id)
  if (!ids.length) return ed.toast('先选中有声音的片段')
  ed.edit((p) => patchClip(p, ids, (c) => (isMedia(c) ? { ...c, gain: Math.min(12, Math.max(-40, Math.round((c.gain ?? 0) + db))) || undefined } : c)), `gain-${ids[0]}`)
  const g = (sounding(ed)[0]?.gain ?? 0)
  ed.toast(`音量 ${g > 0 ? '+' : ''}${g} dB`)
}
const separate = (ed: Editor) => {
  const p = ed.state.p
  const ids = sounding(ed).filter((c) => findClip(p, c.id)?.track.kind === 'video' && p.assets[c.asset]?.hasAudio).map((c) => c.id)
  if (!ids.length) return ed.toast('先选中有声音的视频片段')
  ed.edit((x) => ids.reduce(detachAudio, x))
}
const toNote = (ed: Editor, way: 1 | -1) => {
  const p = ed.state.p
  const ts = p.notes.map((n) => n.t).sort((a, b) => a - b)
  const eps = 0.5 / p.fps
  const to = way > 0 ? ts.find((t) => t > ed.time + eps) : ts.findLast((t) => t < ed.time - eps)
  if (to === undefined) return ed.toast(p.notes.length ? `${way > 0 ? '后面' : '前面'}没有备注了` : '还没有备注（按 M 加）')
  ed.player?.pause()
  ed.seek(to)
}
export const setSkim = (ed: Editor, on: boolean) => {
  ed.put({ skim: on })
  if (!on) ed.player?.skim(null)
}

/** J: backwards, picture by picture and silent; each J again goes faster */
const shuttle = { timer: 0, speed: 0, at: 0 }
const stopBack = () => {
  clearInterval(shuttle.timer)
  shuttle.timer = 0
  shuttle.speed = 0
}
const playBack = (ed: Editor) => {
  ed.player?.pause()
  shuttle.speed = shuttle.speed ? Math.min(8, shuttle.speed * 2) : 1
  if (shuttle.timer) return
  const fps = ed.state.p.fps
  shuttle.at = ed.time
  let last = performance.now()
  shuttle.timer = window.setInterval(() => {
    // moved by hand meanwhile: that wins
    if (Math.abs(ed.time - shuttle.at) > 2.5 / fps) return stopBack()
    const now = performance.now()
    shuttle.at = Math.max(0, shuttle.at - ((now - last) / 1000) * shuttle.speed)
    last = now
    ed.seek(shuttle.at)
    shuttle.at = ed.time
    if (shuttle.at <= 0) stopBack()
  }, 1000 / fps)
}

/** the same keys in every window; they follow 剪映 */
function useKeys(ed: Editor, openExport: () => void, openKeys: () => void) {
  const keys = useCallback(
    (e: KeyboardEvent) => {
      if (ed.demo) return
      if (['Shift', 'Meta', 'Control', 'Alt', 'CapsLock'].includes(e.key)) return
      const el = e.target as HTMLElement
      const typing = el.closest?.('input:not([type=range]):not([type=checkbox]):not([type=color]), textarea, select, [contenteditable]')
      const cmd = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      // by the key itself, so ⌥ (which changes the letter on a Mac) and other layouts still work
      const code = e.code
      const kc = code.startsWith('Key') ? code.slice(3).toLowerCase() : ({ Slash: '/', Period: '.', Comma: ',' } as Record<string, string>)[code] ?? k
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
      if (kc !== 'j' && shuttle.timer) {
        stopBack()
        if (e.key === ' ' || kc === 'k') return run(() => {})
      }
      if (cmd) {
        if (k === 'z') return run(() => (e.shiftKey ? ed.redo() : ed.undo()))
        if (k === 'y') return run(() => ed.redo())
        if (kc === 'b') return run(() => (e.shiftKey ? splitAll(ed) : doSplit(ed)))
        if (k === 'c') return void (!winOf(el).getSelection()?.toString() && run(() => ed.copy()))
        if (k === 'x') return run(() => { ed.copy(); doDelete(ed) })
        if (k === 'v') return run(() => ed.paste())
        if (k === 'd') return run(() => { ed.copy(); ed.paste(Math.max(...clipsOf(p, ed.state.sel).map(end), 0)) })
        if (k === 'a') return run(() => ed.select(free(p).map((c) => c.id)))
        if (kc === 'e') return run(openExport)
        if (kc === 's') return run(() => (e.shiftKey ? separate(ed) : void ed.flush()))
        if (kc === 'r') return run(() => (sounding(ed).length ? showTab('变速') : ed.toast('先选中一段视频或声音')))
        if (kc === 'i') return run(() => { ed.put({ tab: 'media' }); setTimeout(() => window.dispatchEvent(new Event('mycut-import')), 30) })
        if (kc === 'f' && e.shiftKey) return run(() => void find<HTMLElement>('.stage')?.requestFullscreen?.().catch(() => {}))
        if (kc === '.') return run(() => louder(ed, 1))
        if (kc === ',') return run(() => louder(ed, -1))
        if (kc === '/') return run(openKeys)
        if (k === '=' || k === '+') return run(() => zoomCmd('in'))
        if (k === '-') return run(() => zoomCmd('out'))
        return
      }
      if (kc === 'm' && e.shiftKey) return run(() => toNote(ed, e.altKey ? -1 : 1))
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
        case '[':
        case ']': {
          const t = ed.time
          const eps = 0.5 / p.fps
          return run(() => ed.select(free(p).filter((c) => (e.key === '[' ? c.start < t - eps : end(c) > t + eps)).map((c) => c.id)))
        }
        case '?':
          return run(openKeys)
      }
      if (e.repeat && (kc === 'j' || kc === 'l' || kc === 's' || kc === 'v')) return run(() => {})
      if (kc === 'j') run(() => playBack(ed))
      else if (kc === 'k') run(() => ed.player?.pause())
      else if (kc === 'l') run(() => void (!ed.state.playing && ed.player?.play()))
      else if (kc === 's') run(() => { setSkim(ed, !ed.state.skim); ed.toast(ed.state.skim ? '预览轴开了：鼠标划过时间轴就看到那一格（分割是 ⌘B）' : '预览轴关了') })
      else if (kc === 'a') run(() => ed.put({ tool: 'select' }))
      else if (kc === 'b') run(() => ed.put({ tool: ed.state.tool === 'blade' ? 'select' : 'blade' }))
      else if (kc === 'v') run(() => toggleOff(ed))
      else if (kc === 'q') run(() => doTrim(ed, 'l'))
      else if (kc === 'w') run(() => doTrim(ed, 'r'))
      else if (kc === 'm') run(() => addNote(ed))
      else if (kc === 'n') run(() => ed.put({ snap: !ed.state.snap }))
      else if (kc === 'z' && e.shiftKey) run(() => zoomCmd('fit'))
    },
    [ed, openExport, openKeys],
  )
  useEffect(() => {
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('keydown', keys)
      stopBack()
    }
  }, [keys])
  return keys
}

/** every key at once, like 剪映's 快捷键 window */
function KeysDialog({ close }: { close: () => void }) {
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && (e.code === 'Slash' || e.key === '/'))) && close()}>
      <div className="dialog big keysheet" role="dialog" aria-label="快捷键">
        <div className="keyshead">
          <h2>快捷键</h2>
          <button autoFocus aria-label="关闭" onClick={close}><Icon n="x" /></button>
        </div>
        <p className="tip">跟剪映一样。{MAC ? '' : 'Windows 用 Ctrl 代替 ⌘。'}在打字的时候不会触发。</p>
        <div className="keygroups">
          {SHORTCUTS.map(([g, list]) => (
            <section key={g}>
              <h3>{g}</h3>
              <dl className="keys">{list.map(([k, v]) => (<div key={k}><dt><kbd>{keys(k)}</kbd></dt><dd>{v}</dd></div>))}</dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}

const SAVE: Record<string, string> = { saved: '已保存', waiting: '保存中…', saving: '保存中…', failed: '还没存到', conflict: '两边都改了' }

function TopBar({ ed, desk, back, openExport, openReplay, openKeys, restyle }: { restyle: () => void; openReplay: () => void; openKeys: () => void; desk: Desk; ed: Editor; back: () => void; openExport: () => void }) {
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
        <button title={`所有快捷键 (${keys('⌘/')})`} onClick={openKeys}><Icon n="keyboard" /> 快捷键</button>
        <button title="从原片开始，把这支片怎么剪出来的播一遍（拍片用，不会改到项目）" onClick={openReplay}><Icon n="replay" /> 重播剪辑</button>
        <button title="照另一个风格让 AI 再剪一版，另开一条时间线" onClick={restyle}><Icon n="film" /> 换风格</button>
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
              <button role="tab" aria-selected={on} title={`${l.name}，${shape(now(l.id))}（双击改名）`} onClick={(e) => { e.currentTarget.blur(); void ed.go(l.id) }} onDoubleClick={() => setNaming(l.id)}>
                {l.name}
                {lines.some((o) => shape(now(o.id)) !== shape(now(l.id))) && <small>{shape(now(l.id))}</small>}
              </button>
            )}
            <button className="more" title="这条时间线的选项" onClick={(e) => { options(l.id, below(e)); e.currentTarget.blur() }}><Icon n="lines" size={12} /></button>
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
  const [snap, sel, pps, undo, redo, tool, skim] = useEd(ed, (s) => [s.snap, s.sel, s.pps, s.canUndo, s.canRedo, s.tool, s.skim] as const)
  return (
    <div className="toolbar">
      <button className={tool === 'select' ? 'on sw' : 'sw'} title="选择模式 (A)" onClick={() => ed.put({ tool: 'select' })}><Icon n="pointer" /></button>
      <button className={tool === 'blade' ? 'on sw' : 'sw'} title="分割模式 (B)：点到片段哪里就切哪里，按住 ⇧ 切所有轨道" onClick={() => ed.put({ tool: tool === 'blade' ? 'select' : 'blade' })}><Icon n="blade" /></button>
      <i className="bar" />
      <button disabled={!undo} title={`撤销 (${keys('⌘Z')})`} onClick={() => ed.undo()}><Icon n="undo" /></button>
      <button disabled={!redo} title={`重做 (${keys('⇧⌘Z')})`} onClick={() => ed.redo()}><Icon n="redo" /></button>
      <button title={`在播放头分割 (${keys('⌘B')})`} onClick={() => doSplit(ed)}><Icon n="split" /></button>
      <button title="向左裁剪：剪掉播放头左边 (Q)" onClick={() => doTrim(ed, 'l')}><Icon n="cutL" /></button>
      <button title="向右裁剪：剪掉播放头右边 (W)" onClick={() => doTrim(ed, 'r')}><Icon n="cutR" /></button>
      <button title="删除选中的 (Delete)" disabled={!sel.length} onClick={() => doDelete(ed)}><Icon n="trash" /></button>
      <button title="加备注 (M)" onClick={() => addNote(ed)}><Icon n="flag" /></button>
      <span className="gap" />
      <button className={skim ? 'on sw' : 'sw'} title="预览轴 (S)：鼠标划过时间轴就看到那一格" onClick={() => setSkim(ed, !skim)}><Icon n="skim" /></button>
      <button className={snap ? 'on sw' : 'sw'} title="自动吸附 (N)" onClick={() => ed.put({ snap: !snap })}><Icon n="magnet" /></button>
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
  const ask = useAsks(ed.folder).find((a) => a.line === line)
  const [restyling, setRestyling] = useState(false)
  const [replaying, setReplaying] = useState(false)
  const [exporting, setExporting] = useState(false)
  const openExport = useCallback(() => setExporting(true), [])
  const [keysOpen, setKeysOpen] = useState(false)
  const openKeys = useCallback(() => setKeysOpen(true), [])
  useEffect(() => {
    window.addEventListener('mycut-keys', openKeys)
    return () => window.removeEventListener('mycut-keys', openKeys)
  }, [openKeys])
  const [tall, setTall] = useState(() => Math.min(Math.max(200, +(localStorage.getItem('mycut-timeline') ?? window.innerHeight * 0.6)), 1400))
  const keys = useKeys(ed, openExport, openKeys)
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
  const plain = story ? '236px minmax(0, 1fr) 354px 130px' : out.timeline ? '38px minmax(0, 1fr) 0 0' : none ? '38px 0 0 minmax(0, 1fr)' : `38px minmax(0, 1fr) 5px ${low}`
  const asked = !!ask && !story && !ed.demo
  const rows = asked ? plain.replace('38px ', '38px auto ') : plain
  return (
    <div className="editor" key={uidOf(ed)} style={{ gridTemplateRows: rows }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
      {head ?? <TopBar ed={ed} desk={desk} back={back} openExport={openExport} openReplay={() => setReplaying(true)} openKeys={openKeys} restyle={() => setRestyling(true)} />}
      {asked && <AskBar a={ask} folder={ed.folder} />}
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
      {keysOpen && <KeysDialog close={() => setKeysOpen(false)} />}
      {restyling && (
        <StylePicker
          title="换一个风格"
          note="会另开一条时间线，只带剪好的讲话过去；现在这条不动。"
          close={() => setRestyling(false)}
          go={async (style) => {
            await ed.flush()
            const r = await api<{ line: string }>(`ask?p=${q(ed.folder)}`, { json: { style: style.id, from: line } })
            setRestyling(false)
            await ed.go(r.line)
          }}
        />
      )}
      <Toasts ed={ed} />
    </div>
  )
}
const ids = new WeakMap<Editor, string>()
const uidOf = (ed: Editor) => ids.get(ed) ?? (ids.set(ed, uid()), ids.get(ed)!)
