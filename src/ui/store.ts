// What is open, how it changes, and how it is saved. Every change is a function
// from one project to the next, so undo is a list of projects.

import { useRef, useSyncExternalStore } from 'react'
import { Player } from '../engine/player'
import { allStyles, ON_WHITE, accepts, CAPTION_STYLE, duration, end, findClip, insert, isMedia, isText, MIN_FRAMES, q as whole, uid, type Asset, type Clip, type MediaClip, type Project, type TextClip, type Track } from '../shared/model'
import { api, ApiError, CLIENT, openProject, q, type Derived, type Imported, type LineInfo, type Opened } from './api'
import { coverFile, type Line } from '../shared/lines'
import { land, type Spot } from '../shared/rows'
import type { Look } from '../shared/look'
import { cover, loadFonts, poster } from './render'

export interface Toast {
  id: number
  text: string
  bad?: boolean
}
export type Saving = 'saved' | 'waiting' | 'saving' | 'conflict' | 'failed'

export interface State {
  /** the open timeline, as if it were the only one */
  p: Project
  line: Line
  lines: LineInfo[]
  derived: Record<string, Derived>
  sel: string[]
  playing: boolean
  saving: Saving
  saveError: string
  canUndo: boolean
  canRedo: boolean
  toasts: Toast[]
  snap: boolean
  /** what a click on a clip does: pick it, or cut it there (剪映的 A / B) */
  tool: 'select' | 'blade'
  /** the picture follows the mouse over the timeline (预览轴, S) */
  skim: boolean
  /** pixels per second on the timeline */
  pps: number
  /** only these tracks are heard; for listening, never in the finished film */
  solo: string[]
  safe: boolean
  /** captions: change them all together, or only this one */
  together: boolean
  tab: string
  /** another program changed the file just now */
  outside: number
  /** before/after: 0..1 of the picture is shown as it was; null = off */
  split: number | null
  /** this clip shows what its local correction picks */
  maskOf: string | null
  /** the next click on the picture picks a colour */
  picking: boolean
}

let toastId = 0

/** a timeline that is not open now: how it was left */
interface Left {
  own: string
  p: Project
  past: Project[]
  future: Project[]
  time: number
  sel: string[]
}
/** a saved version is told by what the timeline looks like and what the file looks like */
const ownOf = (etag: string) => etag.split('-')[0]
const lastKey = (folder: string) => `mycut-line-${folder}`
/** the newest name and files in an older version */
const shared = (x: Project, now: Project): Project => ({ ...x, name: now.name, assets: { ...now.assets, ...x.assets } })

export class Editor {
  readonly folder: string
  readonly dir: string
  state: State
  player: Player | null = null
  time = 0
  volume = 1
  private etag: string
  private past: Project[] = []
  private future: Project[] = []
  private mergeKey = ''
  private mergeAt = 0
  private subs = new Set<() => void>()
  private timeSubs = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private busy: Promise<void> | null = null
  private dirty = false
  private events: EventSource
  clipboard: { clip: Clip; track: string; at: number }[] = []
  private left = new Map<string, Left>()
  /** zoom and place of each timeline */
  views = new Map<string, { pps: number; x: number; y: number }>()
  exportSteps = new Map<string, (step: string, f: number) => void>()

  /** only for looking at: nothing is saved or taken over from outside */
  readonly demo: boolean

  constructor(folder: string, o: Opened, demo = false) {
    this.demo = demo
    this.folder = folder
    this.dir = o.dir
    this.etag = o.etag
    this.state = { p: o.project, line: o.line, lines: o.lines, derived: o.derived, sel: [], playing: false, saving: 'saved', saveError: '', canUndo: false, canRedo: false, toasts: [], snap: true, tool: 'select', skim: false, pps: 0, solo: [], safe: false, together: true, tab: 'media', outside: 0, split: null, maskOf: null, picking: false }
    this.events = new EventSource(`/api/events?p=${q(folder)}`)
    const on = <T>(name: string, f: (d: T) => void) => this.events.addEventListener(name, (e) => f(JSON.parse((e as MessageEvent).data) as T))
    on<{ id: string; d: Derived }>('derived', ({ id, d }) => {
      const had = this.state.derived[id]
      this.put({ derived: { ...this.state.derived, [id]: d } })
      // the sound is there before the picture
      if (d.state !== 'working' || d.audio !== had?.audio || d.raw !== had?.raw) this.player?.set(this.heard(), this.state.derived)
    })
    on<{ etag: string; by: string }>('saved', (d) => d.by !== CLIENT && void this.outside(d.etag))
    on<{ etag: string }>('file', (d) => void this.outside(d.etag))
    on<{ message: string }>('bad', (d) => this.toast(`cut.json 在外面被改坏了：${d.message}`, true))
    on<{ job: string; step: string; f: number }>('export', (d) => this.exportSteps.get('now')?.(d.step, 0.75 + d.f * 0.25))
    if (!demo) for (const bad of o.problems.slice(0, 3)) this.toast(bad, true)
    window.addEventListener('beforeunload', this.leaving)
  }

  static async open(folder: string, demo = false, tl = ''): Promise<Editor> {
    const last = tl || (localStorage.getItem(lastKey(folder)) ?? '')
    // the timeline that was open last may be gone
    const load = openProject(folder, last).catch((e) => (last ? openProject(folder) : Promise.reject(e as Error)))
    const [o] = await Promise.all([load, loadFonts()])
    return new Editor(folder, o, demo)
  }

  private leaving = (e: BeforeUnloadEvent) => {
    if (this.dirty) {
      void this.save()
      e.preventDefault()
    }
  }
  private pictured: Project | null = null
  async picture() {
    const p = this.state.p
    if (p === this.pictured || this.state.line.id !== this.state.lines[0].id) return
    this.pictured = p
    // without it the first page only shows an icon
    await poster(this.folder, p, this.state.derived).catch(() => {})
  }
  async close() {
    await this.flush()
    this.events.close()
    this.player?.dispose()
    this.player = null
    window.removeEventListener('beforeunload', this.leaving)
  }

  /** what the next colour picked off the picture is for */
  picker: ((rgb: [number, number, number]) => void) | null = null
  pick(f: ((rgb: [number, number, number]) => void) | null) {
    this.picker = f
    this.put({ picking: !!f })
  }

  attach(canvas: HTMLCanvasElement) {
    const pl = new Player(canvas, this.folder, this.state.p)
    pl.onTime = (t) => {
      this.time = t
      for (const f of this.timeSubs) f()
    }
    pl.onState = (playing) => this.put({ playing })
    pl.onError = (e) => this.toast(e.message, true)
    pl.setVolume(this.volume)
    this.player = pl
    pl.set(this.heard(), this.state.derived)
    pl.seek(this.time)
    return () => {
      if (this.player === pl) this.player = null
      pl.dispose()
    }
  }

  // ---------- subscribing ----------
  sub = (f: () => void) => {
    this.subs.add(f)
    return () => void this.subs.delete(f)
  }
  subTime = (f: () => void) => {
    this.timeSubs.add(f)
    return () => void this.timeSubs.delete(f)
  }
  put(s: Partial<State>) {
    this.state = { ...this.state, ...s }
    for (const f of this.subs) f()
  }
  toast(text: string, bad = false) {
    const t = { id: ++toastId, text, bad }
    this.put({ toasts: [...this.state.toasts.filter((x) => x.text !== text), t].slice(-4) })
    setTimeout(() => this.put({ toasts: this.state.toasts.filter((x) => x.id !== t.id) }), bad ? 9000 : 3500)
  }
  /** run something that may fail, and say so */
  async tryIt<T>(f: () => Promise<T>): Promise<T | undefined> {
    try {
      return await f()
    } catch (e) {
      this.toast((e as Error).message, true)
      return undefined
    }
  }

  // ---------- changing ----------
  /** changes with the same key close together are one step for undo */
  edit(f: (p: Project) => Project, key = '') {
    const before = this.state.p
    const p = f(before)
    if (p === before) return
    const merge = !!key && key === this.mergeKey && (key.startsWith('drag') || Date.now() - this.mergeAt < 1200)
    if (!merge) this.past = [...this.past.slice(-199), before]
    this.mergeKey = key
    this.mergeAt = Date.now()
    this.future = []
    this.show(p)
  }
  /** put another version on the table without it being a change */
  pose(p: Project, sel: string[], tab: string) {
    this.put({ p, sel, tab })
    this.player?.set(this.heard(p), this.state.derived)
  }
  /** what the player gets: with a solo on, the other tracks are silent */
  private heard(p = this.state.p): Project {
    const solo = this.state.solo.filter((id) => p.tracks.some((t) => t.id === id))
    return solo.length ? { ...p, tracks: p.tracks.map((t) => (solo.includes(t.id) ? t : { ...t, muted: true })) } : p
  }
  toggleSolo(id: string) {
    const { solo } = this.state
    this.put({ solo: solo.includes(id) ? solo.filter((x) => x !== id) : [...solo, id] })
    this.player?.set(this.heard(), this.state.derived)
  }
  private show(p: Project, dirty = true) {
    const ids = new Set(p.tracks.flatMap((t) => t.clips.map((c) => c.id)))
    this.put({ p, sel: this.state.sel.filter((id) => ids.has(id)), canUndo: this.past.length > 0, canRedo: this.future.length > 0 })
    this.player?.set(this.heard(p), this.state.derived)
    if (dirty) this.later()
  }
  undo() {
    const p = this.past.at(-1)
    if (!p) return
    this.past = this.past.slice(0, -1)
    this.future = [...this.future, this.state.p]
    this.mergeKey = ''
    this.show(p)
  }
  redo() {
    const p = this.future.at(-1)
    if (!p) return
    this.future = this.future.slice(0, -1)
    this.past = [...this.past, this.state.p]
    this.mergeKey = ''
    this.show(p)
  }
  select(ids: string[]) {
    if (ids.length !== this.state.sel.length || ids.some((x, i) => x !== this.state.sel[i])) this.put({ sel: ids })
  }
  seek(t: number) {
    const p = this.state.p
    t = Math.min(Math.max(0, whole(p, t)), duration(p))
    if (this.player) this.player.seek(t)
    else this.time = t
  }

  // ---------- saving ----------
  private later() {
    if (this.demo) return
    this.dirty = true
    if (this.state.saving === 'conflict') return
    this.put({ saving: 'waiting' })
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.save(), 500)
  }
  async flush() {
    clearTimeout(this.timer)
    while (this.dirty && this.state.saving !== 'conflict' && this.state.saving !== 'failed') await this.save()
  }
  private async save(): Promise<void> {
    if (this.busy) return this.busy
    if (!this.dirty) return
    this.busy = (async () => {
      this.dirty = false
      this.put({ saving: 'saving' })
      try {
        const r = await api<{ etag: string; merged: boolean }>(`project?p=${q(this.folder)}&tl=${this.state.line.id}&etag=${this.etag}`, { method: 'PUT', json: this.state.p })
        // something else in the file had changed: this window has not seen that yet
        this.etag = r.merged ? `${ownOf(r.etag)}-old` : r.etag
        if (r.merged) setTimeout(() => void this.outside(r.etag))
        this.put({ saving: this.dirty ? 'waiting' : 'saved' })
      } catch (e) {
        this.dirty = true
        const conflict = e instanceof ApiError && e.status === 409
        this.put({ saving: conflict ? 'conflict' : 'failed', saveError: (e as Error).message })
        if (!conflict) this.timer = setTimeout(() => void this.save(), 4000)
      }
    })()
    await this.busy
    this.busy = null
    if (this.dirty && this.state.saving === 'waiting') this.later()
  }
  /** somebody else (Claude, the command line) saved */
  private async outside(etag: string) {
    if (this.demo) return
    if (this.busy) await this.busy
    if (etag === this.etag || this.state.saving === 'conflict') return
    const { line } = this.state
    const o = await openProject(this.folder, line.id).catch((e) => (e instanceof ApiError && e.status === 404 ? openProject(this.folder).catch(() => null) : null))
    if (!o || this.state.line.id !== line.id || o.etag === this.etag) return
    if (o.line.id !== line.id) {
      this.left.delete(line.id)
      this.land(o)
      return this.toast(`「${line.name}」在别的地方被删掉了`)
    }
    if (this.busy) return void this.outside(etag)
    if (ownOf(o.etag) === ownOf(this.etag)) return this.beside(o)
    if (this.dirty) return void this.put({ saving: 'conflict' })
    this.take(o)
  }
  /** something changed, but not on this timeline */
  private beside(o: Opened) {
    this.etag = o.etag
    const was = this.state.p
    const p = { ...was, name: this.dirty ? was.name : o.project.name, assets: this.dirty ? { ...o.project.assets, ...was.assets } : o.project.assets }
    this.past = this.past.map((x) => shared(x, p))
    this.future = this.future.map((x) => shared(x, p))
    this.put({ lines: o.lines, line: o.line, derived: { ...this.state.derived, ...o.derived } })
    if (JSON.stringify([was.name, was.assets]) !== JSON.stringify([p.name, p.assets])) this.show(p, false)
  }
  private take(o: Opened) {
    this.etag = o.etag
    this.past = [...this.past.slice(-199), this.state.p]
    this.future = []
    this.mergeKey = ''
    this.dirty = false
    this.put({ derived: { ...this.state.derived, ...o.derived }, line: o.line, lines: o.lines, saving: 'saved', outside: Date.now() })
    this.show(o.project, false)
    this.toast('项目在外面被改了，已经载入新版本（按撤销可以回到刚才）')
  }
  async resolve(whose: 'mine' | 'theirs') {
    await this.tryIt(async () => {
      const o = await openProject(this.folder, this.state.line.id)
      if (whose === 'theirs') return this.take(o)
      // theirs stays in .cut/history
      this.etag = o.etag
      this.put({ saving: 'waiting' })
      await this.save()
    })
  }

  // ---------- timelines ----------
  /** saved, so that another timeline can be opened or the list changed */
  private async settle(): Promise<boolean> {
    this.player?.pause()
    await this.flush()
    if (!this.dirty) return true
    this.toast(this.state.saving === 'conflict' ? '两边都改了，先在上面选要留哪一版' : `还没存到，先不能切换：${this.state.saveError}`, true)
    return false
  }
  /** put another timeline on the table; the open one is kept as it is */
  private land(o: Opened) {
    const { line, p, sel } = this.state
    if (line.id !== o.line.id && o.lines.some((l) => l.id === line.id)) this.left.set(line.id, { own: ownOf(this.etag), p, past: this.past, future: this.future, time: this.time, sel })
    const had = this.left.get(o.line.id)
    // changed by somebody else meanwhile: one undo goes back to how it was left
    const past = had ? (had.own === ownOf(o.etag) ? had.past : [...had.past, had.p]) : []
    this.past = past.map((x) => shared(x, o.project))
    this.future = had && had.own === ownOf(o.etag) ? had.future.map((x) => shared(x, o.project)) : []
    this.mergeKey = ''
    this.etag = o.etag
    this.dirty = false
    localStorage.setItem(lastKey(this.folder), o.line.id)
    this.put({ line: o.line, lines: o.lines, derived: { ...this.state.derived, ...o.derived }, sel: had?.sel ?? [], solo: [], saving: 'saved' })
    this.show(o.project, false)
    this.seek(had?.time ?? 0)
  }
  /** one at a time: a second click while one is being opened counts after it */
  private turn: Promise<unknown> = Promise.resolve()
  private inTurn<T>(f: () => Promise<T>): Promise<T | undefined> {
    const next = this.turn.then(() => this.tryIt(f))
    this.turn = next
    return next
  }
  go(id: string) {
    return this.inTurn(async () => {
      if (id === this.state.line.id) return
      if (this.state.line.id === this.state.lines[0].id) void this.picture()
      let o: Opened
      do {
        if (!(await this.settle())) return
        o = await openProject(this.folder, id)
      } while (this.dirty)
      this.land(o)
    })
  }
  /** `from`: which one to copy; none = an empty timeline */
  addLine(x: { from?: string; name?: string; width?: number; height?: number }) {
    return this.inTurn(async () => {
      if (!(await this.settle())) return
      const o = await api<Opened>(`timelines?p=${q(this.folder)}`, { json: { do: 'add', ...x } })
      this.land(o)
      this.toast(`已新建「${o.line.name}」${x.from ? '，改这条不会动到原来那条' : ''}`)
    })
  }
  renameLine(id: string, name: string) {
    return this.inTurn(async () => {
      if (!name.trim() || this.state.lines.find((l) => l.id === id)?.name === name.trim()) return
      const o = await api<Opened>(`timelines?p=${q(this.folder)}`, { json: { do: 'rename', id, name } })
      this.put({ lines: o.lines, line: o.lines.find((l) => l.id === this.state.line.id) ?? this.state.line })
      await this.outside(o.etag)
    })
  }
  dropLine(id: string) {
    return this.inTurn(async () => {
      if (!(await this.settle())) return
      const { name } = this.state.lines.find((l) => l.id === id)!
      const o = await api<Opened>(`timelines?p=${q(this.folder)}`, { json: { do: 'delete', id } })
      this.left.delete(id)
      this.views.delete(id)
      if (id === this.state.line.id) this.land(o)
      else await this.outside(o.etag)
      this.toast(`已删除「${name}」`)
    })
  }

  // ---------- media ----------
  async addFiles(paths: string[], o: { speech?: boolean } = {}): Promise<Asset[]> {
    const known = Object.values(this.state.p.assets)
    const have = paths.flatMap((f) => known.filter((a) => a.path === f || `${this.dir}/${a.path}` === f).slice(0, 1))
    const fresh = paths.filter((f) => !known.some((a) => a.path === f || `${this.dir}/${a.path}` === f))
    if (!fresh.length) return have
    const r = await api<Imported>(`import?p=${q(this.folder)}`, { json: { paths: fresh } })
    for (const e of r.errors) this.toast(e, true)
    const added = r.assets.map((a) => (o.speech ? { ...a, speech: true } : a))
    this.put({ derived: { ...this.state.derived, ...r.derived } })
    this.edit((p) => ({ ...p, assets: { ...p.assets, ...Object.fromEntries(added.map((a) => [a.id, a])) } }))
    return [...have, ...added]
  }
  async addDropped(files: File[]): Promise<Asset[]> {
    const native = (window as unknown as { mycutApp?: { pathOf: (f: File) => string } }).mycutApp
    const paths: string[] = []
    for (const f of files) {
      const p = native?.pathOf(f)
      if (p) paths.push(p)
      else {
        this.toast(`正在复制 ${f.name}…`)
        paths.push((await api<{ path: string }>(`upload?p=${q(this.folder)}&name=${q(f.name)}`, { method: 'PUT', body: f })).path)
      }
    }
    return this.addFiles(paths)
  }

  /** a clip made from an asset, with the settings it usually needs */
  clipFor(a: Asset, start: number, track?: Track): MediaClip {
    const p = this.state.p
    const film = duration(p)
    const t = track
    const c: MediaClip = { id: uid(), type: 'media', asset: a.id, start, in: 0, dur: a.kind === 'image' ? 3 : Math.max(MIN_FRAMES / p.fps, Math.floor(a.dur * p.fps + 1e-3) / p.fps) }
    if (a.kind === 'audio') {
      if (t?.music) {
        Object.assign(c, { gain: p.audio.bgm === undefined ? -15 : 0, fadeIn: 0.6, fadeOut: 2 })
        if (film > start + 0.5) c.dur = Math.min(c.dur, whole(p, film - start))
      } else c.gain = a.speech ? 0 : -8
    } else if (t && !t.main) {
      c.muted = true
      // b-roll rarely stays longer than a few seconds
      if (a.kind === 'video') c.dur = Math.min(c.dur, 4)
    }
    return c
  }
  trackFor(a: Asset, kind?: 'music' | 'sfx'): Track | undefined {
    const ts = this.state.p.tracks.filter((t) => !t.locked)
    if (a.kind === 'audio') return kind === 'music' ? ts.find((t) => t.music) : kind === 'sfx' || a.dur < 12 ? ts.find((t) => t.kind === 'audio' && !t.music) : (ts.find((t) => t.music) ?? ts.find((t) => t.kind === 'audio'))
    const main = ts.find((t) => t.main)
    if (main && !main.clips.length) return main
    return a.kind === 'video' && (a.speech || a.dur > 20) ? main : (ts.find((t) => t.kind === 'video' && !t.main) ?? main)
  }
  /** the project with this on it, where it was let go of */
  landing(a: Asset, at: number, spot?: Spot, kind?: 'music' | 'sfx'): { p: Project; id: string } | null {
    const was = this.state.p
    const p = was.assets[a.id] ? was : { ...was, assets: { ...was.assets, [a.id]: a } }
    const look: Look = a.kind !== 'audio' ? 'broll' : kind === 'music' || (!kind && !a.speech && a.dur >= 12) ? 'music' : a.speech ? 'voice' : 'sfx'
    const main = p.tracks.find((t) => t.main)!
    // the first film is what everything hangs on, wherever it is let go of
    if (a.kind !== 'audio' && !main.clips.length && !main.locked) spot = { on: main.id }
    const t = spot ? ('on' in spot ? p.tracks.find((x) => x.id === spot!.on) : undefined) : this.trackFor(a, kind)
    if (!spot && !t) return null
    const music = look === 'music'
    const c = this.clipFor(a, whole(p, music && !spot ? 0 : at), t?.main ? t : { id: '', name: '', kind: a.kind === 'audio' ? 'audio' : 'video', music, clips: [] })
    return { p: land(p, c, spot ?? { on: t!.id }, look), id: c.id }
  }
  place(a: Asset, at = this.time, spot?: Spot, kind?: 'music' | 'sfx') {
    const x = this.landing(a, at, spot, kind)
    if (!x) return this.toast('没有可以放的轨道（可能锁定了）', true)
    this.edit(() => x.p)
    this.select([x.id])
  }
  async setCover() {
    await this.tryIt(async () => {
      const t = this.time
      const { id } = this.state.line
      await cover(this.folder, this.state.p, this.state.derived, t, id)
      if (id !== this.state.line.id) return
      this.edit((p) => ({ ...p, cover: t }))
      this.toast(`这一格当封面了，图片存在项目的 out/${coverFile(id)}`)
    })
  }
  addText(style: string, text: string, sub?: string) {
    const p = this.state.p
    const t = p.tracks.find((x) => x.kind === 'text' && !x.locked && (style.startsWith(CAPTION_STYLE) ? x.id === 'captions' : x.id !== 'captions')) ?? p.tracks.find((x) => x.kind === 'text' && !x.locked)
    if (!t) return this.toast('文字轨道都锁定了', true)
    const c: TextClip = { id: uid(), type: 'text', text, ...(sub ? { sub } : {}), start: whole(p, this.time), dur: 2, style }
    this.edit((x) => insert({ ...x, styles: { ...x.styles, [style]: allStyles(x)[style] } }, t.id, c))
    this.select([c.id])
  }
  copy() {
    const p = this.state.p
    const list = this.state.sel.map((id) => findClip(p, id)).filter((x) => !!x)
    if (!list.length) return
    const first = Math.min(...list.map((x) => x.clip.start))
    this.clipboard = list.map((x) => ({ clip: structuredClone(x.clip), track: x.track.id, at: x.clip.start - first })).sort((a, b) => a.at - b.at)
    this.toast(list.length > 1 ? `已复制 ${list.length} 段` : '已复制')
  }
  paste(at = this.time) {
    if (!this.clipboard.length) return
    const ids: string[] = []
    this.edit((p) => {
      for (const x of this.clipboard) {
        const c = { ...structuredClone(x.clip), id: uid(), start: whole(p, at + x.at) }
        if (isMedia(c) && !p.assets[c.asset]) continue
        const t = p.tracks.find((t) => t.id === x.track && !t.locked) ?? p.tracks.find((t) => accepts(t, c, p) && !t.locked)
        if (!t) continue
        p = insert(p, t.id, c)
        ids.push(c.id)
      }
      return p
    })
    this.select(ids)
  }
}

export const clipsOf = (p: Project, ids: string[]): Clip[] => ids.map((id) => findClip(p, id)?.clip).filter((c) => !!c)
export const captionTrack = (p: Project) => p.tracks.find((t) => t.kind === 'text' && t.id === 'captions') ?? p.tracks.find((t) => t.kind === 'text')
export const styleName = (s: string) => ({ caption: '字幕', [ON_WHITE]: '白底字幕', title: '大字', label: '标签', cta: '结尾关键字' })[s] ?? s
export { duration, end, isMedia, isText }

const same = (a: unknown, b: unknown) => {
  if (Object.is(a, b)) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every((x, i) => Object.is(x, b[i]))
}
/** part of the state; arrays are compared item by item */
export function useEd<T>(ed: Editor, pick: (s: State) => T): T {
  const last = useRef<{ v: T } | null>(null)
  return useSyncExternalStore(ed.sub, () => {
    const v = pick(ed.state)
    if (last.current && same(last.current.v, v)) return last.current.v
    last.current = { v }
    return v
  })
}
/** the current time, rounded by `f` so a component is drawn only when that changes */
export const useTime = <T extends string | number | boolean>(ed: Editor, f: (t: number) => T): T => useSyncExternalStore(ed.subTime, () => f(ed.time))
