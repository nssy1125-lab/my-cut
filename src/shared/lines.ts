// A project can hold several timelines: other openings, other shapes. They share the
// files; everything else is their own. In cut.json the first one lies open at the top,
// as it always did, the others are in `timelines`. Everybody works on a view: a project
// that looks as if it had only the one timeline.

import { isMedia, isText, newProject, type Project, type TextClip } from './model'

type Shared = 'app' | 'version' | 'id' | 'name' | 'assets'
export type Body = Omit<Project, Shared>
export interface Line {
  id: string
  name: string
}
/** the shapes one films in */
export const SIZES: [string, string, number, number][] = [
  ['9:16', 'Reels、Shorts', 1080, 1920],
  ['4:5', 'IG 贴文', 1080, 1350],
  ['1:1', '方形', 1080, 1080],
  ['16:9', 'YouTube', 1920, 1080],
  ['4:3', '传统横屏', 1440, 1080],
  ['21:9', '电影宽屏', 2520, 1080],
]

/** the sides of a picture: whole, even (video needs that), and of a size a computer can encode */
export const fits = (n: number) => Number.isInteger(n) && n >= 64 && n <= 4096 && n % 2 === 0

export type CutFile = Project & { timeline?: Line; timelines?: (Line & Body)[] }

export const FIRST: Line = { id: '1', name: '时间线01' }
export const linesOf = (f: CutFile): Line[] => [f.timeline ?? FIRST, ...(f.timelines ?? [])].map(({ id, name }) => ({ id, name }))

const bodyOf = (p: CutFile): Body => {
  const { app: _a, version: _v, id: _i, name: _n, assets: _s, timeline: _t, timelines: _l, ...body } = p
  return body
}
const top = (f: CutFile, body: Body, line: Line, rest: (Line & Body)[]): CutFile => ({
  ...{ app: f.app, version: f.version, id: f.id, name: f.name },
  ...body,
  assets: f.assets,
  // a project with one timeline looks as it did before there were several
  ...(rest.length || line.id !== FIRST.id || line.name !== FIRST.name ? { timeline: line } : {}),
  ...(rest.length ? { timelines: rest } : {}),
})

/** what a film is called, when its name is not said */
export const filmName = (name: string, line: Line, lines: Line[]) => (lines.length > 1 ? `${name}_${line.name}` : name)

/** in the project's `out` */
export const coverFile = (id: string) => (id === FIRST.id ? '封面.jpg' : `封面_${id}.jpg`)

/** by its id, or by its name */
export const findLine = (f: CutFile, which?: string): Line | undefined => {
  const all = linesOf(f)
  return which ? (all.find((l) => l.id === which) ?? all.find((l) => l.name === which)) : all[0]
}
/** one timeline as a project of its own */
export function viewOf(f: CutFile, id: string): Project {
  if (id === (f.timeline ?? FIRST).id) return { app: f.app, version: f.version, id: f.id, name: f.name, ...bodyOf(f), assets: f.assets }
  const { id: _i, name: _n, ...body } = f.timelines!.find((l) => l.id === id)!
  return { app: f.app, version: f.version, id: f.id, name: f.name, ...body, assets: f.assets }
}

export const usedIn = (b: Pick<Body, 'tracks'>) => [...new Set(b.tracks.flatMap((t) => t.clips.flatMap((c) => (isMedia(c) ? [c.asset] : []))))]

/** put a view back. `fresh`: nothing else has changed the file since the view was read */
export function putView(f: CutFile, id: string, p: Project, fresh: boolean): CutFile {
  const first = f.timeline ?? FIRST
  const others = [...(id === first.id ? [] : [f]), ...(f.timelines ?? []).filter((l) => l.id !== id)]
  // a file that another timeline still shows stays, whatever this one thinks of it
  const keep = new Set(others.flatMap(usedIn))
  const assets = { ...Object.fromEntries(Object.entries(f.assets).filter(([a]) => !fresh || keep.has(a))), ...p.assets }
  const g = { ...f, name: p.name, assets }
  const body = bodyOf(p)
  if (id === first.id) return top(g, body, first, f.timelines ?? [])
  return top(g, bodyOf(f), first, f.timelines!.map((l) => (l.id === id ? { id: l.id, name: l.name, ...body } : l)))
}

const free = (f: CutFile) => String(Math.max(0, ...linesOf(f).map((l) => +l.id || 0)) + 1)
/** a name nobody has yet */
export const nameFor = (f: CutFile, want?: string): string => {
  const had = new Set(linesOf(f).map((l) => l.name))
  if (want?.trim()) {
    let n = want.trim()
    for (let i = 2; had.has(n); i++) n = `${want.trim()} ${i}`
    return n
  }
  for (let i = had.size + 1; ; i++) if (!had.has(`时间线${String(i).padStart(2, '0')}`)) return `时间线${String(i).padStart(2, '0')}`
}

/** another timeline: a copy of `from`, or an empty one that looks like the first */
export function addLine(f: CutFile, o: { from?: string; name?: string; width?: number; height?: number }): { file: CutFile; line: Line } {
  const line = { id: free(f), name: nameFor(f, o.name) }
  const was = viewOf(f, o.from ?? linesOf(f)[0].id)
  let p = structuredClone(was)
  if (!o.from) {
    const { cover: _c, ...rest } = p
    p = { ...rest, tracks: newProject('').tracks, notes: [] }
  } else delete p.cover
  if (o.width && o.height) p = resize(p, o.width, o.height)
  return { line, file: top(f, bodyOf(f), f.timeline ?? FIRST, [...(f.timelines ?? []), { ...line, ...bodyOf(p) }]) }
}
export function renameLine(f: CutFile, id: string, name: string): CutFile {
  const first = f.timeline ?? FIRST
  const n = name.trim()
  if (!n || linesOf(f).some((l) => l.id !== id && l.name === n)) return f
  return top(f, bodyOf(f), id === first.id ? { ...first, name: n } : first, (f.timelines ?? []).map((l) => (l.id === id ? { ...l, name: n } : l)))
}
/** the last one cannot go */
export function dropLine(f: CutFile, id: string): CutFile {
  const rest = f.timelines ?? []
  if (!rest.length) return f
  if (id !== (f.timeline ?? FIRST).id) return top(f, bodyOf(f), f.timeline ?? FIRST, rest.filter((l) => l.id !== id))
  const { id: i, name, ...body } = rest[0]
  return top(f, body, { id: i, name }, rest.slice(1))
}

/** the same film in another shape: nothing is moved that still fits */
export function resize(p: Project, width: number, height: number): Project {
  if (p.width === width && p.height === height) return p
  const y = (v: number | undefined, room: number) => (v === undefined ? v : Math.round(Math.min(height / 2 - room, Math.max(room - height / 2, v))))
  const x = (v: number | undefined, room: number) => (v === undefined ? v : Math.round(Math.min(width / 2 - room, Math.max(room - width / 2, v))))
  const size = (c: TextClip) => c.over?.size ?? p.styles[c.style ?? 'caption']?.size ?? 80
  const shape = width / height
  return {
    ...p,
    width,
    height,
    styles: Object.fromEntries(Object.entries(p.styles).map(([k, s]) => [k, { ...s, ...(s.y === undefined ? {} : { y: y(s.y, Math.min(height / 3, (s.size ?? 80) * 0.8)) }), ...(s.maxWidth && s.maxWidth > width * 0.95 ? { maxWidth: Math.round(width * 0.9) } : {}) }])),
    tracks: p.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => {
        if (isText(c)) return { ...c, ...(c.x === undefined ? {} : { x: x(c.x, 60) }), ...(c.y === undefined ? {} : { y: y(c.y, Math.min(height / 3, size(c) * 0.8)) }) }
        if (!isMedia(c)) return c
        const a = p.assets[c.asset]
        if (!a?.width || !a.height || c.fit) return c
        // filling would cut away more than half of the picture: show it whole instead
        const r = a.width / a.height / shape
        return Math.min(r, 1 / r) < 0.5 ? { ...c, fit: 'contain' as const, ...(a.alpha ? {} : { backdrop: c.backdrop ?? ('blur' as const) }) } : c
      }),
    })),
  }
}
