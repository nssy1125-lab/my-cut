import { useEffect, useRef, useState } from 'react'
import { fileUrl } from '../engine/player'
import { api, ApiError, q, type Home as HomeData, type ProjectInfo } from './api'
import { askLabel, StylePicker, type StyleCard } from './Styles'
import { count, kindOf, lacking } from '../shared/needs'
import { fits, SIZES } from '../shared/lines'
import type { Way } from '../server/connect'
import type { News } from '../server/update'
import { Icon } from './icons'
import { sortDrop, useInstall } from './Install'

const ago = (t: number) => {
  const m = (Date.now() - t) / 60000
  if (m < 1) return '刚刚'
  if (m < 60) return `${Math.floor(m)} 分钟前`
  if (m < 1440) return `${Math.floor(m / 60)} 小时前`
  const d = new Date(t)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

/** a shape drawn as large as its tile has room for */
const shape = (w: number, h: number) => {
  const k = Math.min(60 / w, 40 / h)
  return { width: w * k, height: h * k }
}

const nameOf = (f: File | string) => (typeof f === 'string' ? f.split(/[\\/]/).at(-1)! : f.name)

/** what was put in, in a line */
function summary(films: (File | string)[]): string {
  if (films.length <= 3) return films.map(nameOf).join('、')
  const n = count(films.map(nameOf))
  return [n.video && `${n.video} 段影片`, n.audio && `${n.audio} 段录音`, n.image && `${n.image} 张照片`].filter(Boolean).join('、')
}

/** a new project with these files on it, waiting for the AI; gives back its folder */
async function give(films: (File | string)[], style: StyleCard): Promise<string> {
  // said before anything is made: a wrong kind of material leaves no project behind
  const no = lacking(style, count(films.map(nameOf)))
  if (no) throw new Error(no)
  const [width, height] = style.size.split('x').map(Number)
  const first = films.find((f) => kindOf(nameOf(f)) !== 'image') ?? films[0]
  const base = nameOf(first).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 60) || '新的片'
  let folder = ''
  for (let i = 1; !folder; i++) {
    try {
      folder = (await api<{ folder: string }>('projects', { json: { name: i > 1 ? `${base} ${i}` : base, width, height } })).folder
    } catch (e) {
      if (!(e instanceof ApiError && /已经有/.test(e.message) && i < 50)) throw e
    }
  }
  const native = (window as unknown as { mycutApp?: { pathOf: (f: File) => string } }).mycutApp
  const paths: string[] = []
  for (const f of films) {
    const on = typeof f === 'string' ? f : native?.pathOf(f)
    // in a browser there is no path: the file itself goes into the project
    paths.push(on || (await api<{ path: string }>(`upload?p=${q(folder)}&name=${q((f as File).name)}`, { method: 'PUT', body: f as File })).path)
  }
  await api(`ask?p=${q(folder)}`, { json: { style: style.id, paths } })
  return folder
}

export function Home({ open, error }: { open: (folder: string) => void; error: string }) {
  const [h, setH] = useState<HomeData | null>(null)
  const [bad, setBad] = useState(error)
  const [making, setMaking] = useState(false)
  const [settings, setSettings] = useState(false)
  const [dropping, setDropping] = useState<ProjectInfo | null>(null)
  /** films put in here to be cut in a style: paths from the app's dialog, or dropped files */
  const [films, setFilms] = useState<(File | string)[] | null>(null)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const install = useInstall(() => {})
  const take = (list: File[]) => {
    const media = list.filter((f) => kindOf(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'zh', { numeric: true }))
    setBad(media.length ? '' : '这里只能放影片、录音和照片')
    if (media.length) setFilms(media)
  }
  const choose = async () => {
    if (!h?.native) return input.current?.click()
    const { paths } = await api<{ paths: string[] }>('pick-files', { method: 'POST' })
    const media = paths.filter(kindOf)
    if (media.length) setFilms(media)
  }
  const load = () => void api<HomeData>('home').then(setH).catch((e: Error) => setBad(e.message))
  useEffect(() => {
    load()
    window.addEventListener('focus', load)
    // the AI may open a project while this window sits beside the chat, never clicked
    const every = setInterval(() => document.visibilityState === 'visible' && void api<HomeData>('home').then(setH).catch(() => {}), 3000)
    return () => {
      window.removeEventListener('focus', load)
      clearInterval(every)
    }
  }, [])
  return (
    <div
      className="home"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        // a zip or a folder is a style pack; films and photos are to be cut
        const { packs, rest } = sortDrop(e.dataTransfer)
        if (packs.length) install.add(packs)
        else take(rest)
      }}
    >
      <header>
        <h1>MY CUT</h1>
        <div>
          <button onClick={() => setSettings(true)}><Icon n="gear" /> 设定</button>
          <button className="primary" onClick={() => setMaking(true)}><Icon n="plus" /> 新项目</button>
        </div>
      </header>
      {h?.update && h.update.state !== 'none' && <Newer u={h.update} again={load} />}
      {bad && <p className="warn">{bad}</p>}
      {h && !h.tools.ffmpeg && <p className="warn">这台电脑还没有 ffmpeg，影片处理不了。打开「终端机」，贴上 <code>{h.tools.how.ffmpeg}</code> 按 Enter，装好后重新打开 MY CUT。</p>}
      <div className={over ? 'give over' : 'give'}>
        <Icon n="film" size={26} />
        <div>
          <b>把影片、录音、照片拖进来，选一个风格，AI 照着剪</b>
          <small>几段影片会照档名顺序接在一起，原档不会被改。下载的风格包（zip 或文件夹）也拖进这里装。</small>
        </div>
        <button className="primary" onClick={() => void choose()}>选档案</button>
        <input ref={input} type="file" accept="video/*,audio/*,image/*,.heic,.mkv" multiple hidden onChange={(e) => { take([...(e.target.files ?? [])]); e.target.value = '' }} />
      </div>
      <div className="cards">
        {h?.projects.map((p) => <Card key={p.folder} p={p} open={() => open(p.folder)} drop={h.native ? () => setDropping(p) : undefined} />)}
      </div>
      {h && !h.projects.length && <p className="tip">还没有项目。</p>}
      {films && <StylePicker title="这条片要什么风格？" note={summary(films)} close={() => setFilms(null)} go={async (style) => open(await give(films, style))} />}
      {making && <NewProject close={() => setMaking(false)} made={open} />}
      {dropping && <Drop p={dropping} close={() => { setDropping(null); load() }} />}
      {settings && h && <Settings h={h} close={() => { setSettings(false); load() }} />}
      {install.view}
    </div>
  )
}

/** there is a newer version: one button gets it */
function Newer({ u, again }: { u: News; again: () => void }) {
  const [bad, setBad] = useState('')
  const go = (what: 'start' | 'reopen') => {
    setBad('')
    void api('update', { json: { do: what } }).then(again, (e: Error) => setBad(e.message))
  }
  const say = {
    none: ['', ''],
    new: ['MY CUT 有新版', u.closes ? 'MY CUT 会先关掉，更新大约几分钟，做好自己再打开。项目和设定不会动。' : '更新大约几分钟，这段时间可以继续剪。项目和设定不会动。'],
    working: ['正在更新', u.closes ? `${u.note}。等一下 MY CUT 会自己关掉再打开。` : `${u.note}。可以继续剪，好了会在这里告诉你。`],
    ready: ['新版准备好了', '重新打开 MY CUT 就换成新版，几秒就好。'],
    failed: ['这次没有更新成功', '现在这个版本照样可以用。'],
  }[u.state]
  return (
    <div className="newer" role="status">
      <div>
        <b>{say[0]}</b>
        <small>{say[1]}</small>
        {u.state === 'failed' && <pre className="copyme">{u.note}</pre>}
        {bad && <p className="warn">{bad}</p>}
      </div>
      {u.state === 'new' && <button className="primary" onClick={() => go('start')}>更新</button>}
      {u.state === 'ready' && <button className="primary" onClick={() => go('reopen')}>重新打开</button>}
      {u.state === 'failed' && <button onClick={() => go('start')}>再试一次</button>}
    </div>
  )
}

function Card({ p, open, drop }: { p: ProjectInfo; open: () => void; drop?: () => void }) {
  return (
    <div className="card-wrap">
    <button className="card" onClick={open}>
      <div className={p.width && p.height && p.width / p.height > 0.7 ? 'pic wide' : 'pic'}>
        {p.poster ? <img src={`${fileUrl(p.folder, '.cut/poster.jpg')}&v=${p.poster}`} alt="" /> : <Icon n="film" size={28} />}
      </div>
      <b>{p.name}</b>
      {p.ask && <span className={`badge ${p.ask.state}`}>{askLabel(p.ask)}</span>}
      <small>{p.dur ? `${Math.floor(p.dur / 60)}:${String(Math.round(p.dur % 60)).padStart(2, '0')}，` : ''}{p.lines > 1 ? `${p.lines} 条时间线，` : ''}{p.updated ? <span>{ago(p.updated)}</span> : ''}{p.problems ? `，${p.problems} 个问题` : ''}</small>
    </button>
    {drop && <button className="card-drop" title="删除项目" aria-label={`删除「${p.name}」`} onClick={drop}><Icon n="trash" size={14} /></button>}
    </div>
  )
}

function Drop({ p, close }: { p: ProjectInfo; close: () => void }) {
  const [bad, setBad] = useState('')
  const go = async () => {
    try {
      await api('project-trash?p=' + encodeURIComponent(p.folder), { json: {} })
      close()
    } catch (e) {
      setBad((e as Error).message)
    }
  }
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="dialog" role="dialog" aria-label="删除项目">
        <h2>删除「{p.name}」？</h2>
        <p className="tip">整个项目文件夹会移到「废纸篓」。清空废纸篓之前，都可以从那里拿回来。</p>
        {bad && <p className="warn">{bad}</p>}
        <div className="buttons"><button autoFocus onClick={close}>取消</button><button className="danger" onClick={() => void go()}>移到废纸篓</button></div>
      </div>
    </div>
  )
}

function NewProject({ close, made }: { close: () => void; made: (f: string) => void }) {
  const [name, setName] = useState('')
  const [size, setSize] = useState(0)
  const [fps, setFps] = useState(30)
  // one past the presets: the user's own width and height
  const [own, setOwn] = useState(['1080', '1920'])
  const custom = size === SIZES.length
  // an odd number is taken as the even one next to it
  const even = (v: string) => Math.round(Number(v) / 2) * 2
  const [width, height] = custom ? [even(own[0]), even(own[1])] : [SIZES[size][2], SIZES[size][3]]
  const [bad, setBad] = useState('')
  const go = async () => {
    try {
      const r = await api<{ folder: string }>('projects', { json: { name, width, height, fps } })
      made(r.folder)
    } catch (e) {
      setBad((e as Error).message)
    }
  }
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <form className="dialog" noValidate onSubmit={(e) => { e.preventDefault(); void go() }}>
        <h2>新项目</h2>
        <label className="field">名字<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：GPT 做 GIF" /></label>
        <div className="sizes">
          {SIZES.map(([r, n, w, hh], i) => (
            <button type="button" key={r} className={i === size ? 'on' : ''} onClick={() => setSize(i)}>
              <i style={shape(w, hh)} />
              <b>{r}</b>
              <small>{n}</small>
            </button>
          ))}
          <button type="button" className={custom ? 'on' : ''} onClick={() => { if (!custom) { setOwn([String(width), String(height)]); setSize(SIZES.length) } }}>
            <i className="own" style={shape(4, 3)} />
            <b>自定义</b>
            <small>自己填大小</small>
          </button>
        </div>
        {custom && (
          <>
            <div className="field wh">
              <label>宽<input type="number" min={64} max={4096} value={own[0]} onChange={(e) => setOwn([e.target.value, own[1]])} /></label>
              <span>×</span>
              <label>高<input type="number" min={64} max={4096} value={own[1]} onChange={(e) => setOwn([own[0], e.target.value])} /></label>
              <span>像素</span>
            </div>
            {!(fits(width) && fits(height)) && <p className="warn">宽和高都要在 64 到 4096 之间</p>}
          </>
        )}
        <label className="field">每秒格数
          <select value={fps} onChange={(e) => setFps(+e.target.value)}>{[24, 25, 30, 60].map((f) => <option key={f}>{f}</option>)}</select>
        </label>
        {bad && <p className="warn">{bad}</p>}
        <div className="buttons"><button type="button" onClick={close}>取消</button><button className="primary" disabled={!name.trim() || !fits(width) || !fits(height)}>开始</button></div>
      </form>
    </div>
  )
}

type Lib = HomeData['config']['libraries'][number]
const KINDS: [Lib['kind'], string][] = [['music', '音乐'], ['sfx', '音效'], ['video', 'B-roll']]

/** the lines that connect Claude or Codex, made for this computer, ready to copy */
function Connect() {
  const [ways, setWays] = useState<Way[]>([])
  const [on, setOn] = useState('claude')
  const [copied, setCopied] = useState('')
  useEffect(() => void api<{ ways: Way[] }>('connect').then((r) => setWays(r.ways), () => {}), [])
  const way = ways.find((w) => w.id === on)
  if (!way) return null
  const copy = () => void navigator.clipboard.writeText(way.text).then(() => setCopied(way.id), () => setCopied(''))
  return (
    <>
      <h3>接给 AI（MCP）</h3>
      <p className="tip">接一次，之后在任何对话说「帮我剪桌面那条片」就行。</p>
      <div className="pick" role="group" aria-label="用哪一个 AI">
        {ways.map((w) => <button key={w.id} className={w.id === on ? 'on' : ''} onClick={() => setOn(w.id)}>{w.name}</button>)}
      </div>
      <p className="tip">{way.where}</p>
      <pre className="copyme">{way.text}</pre>
      <div className="buttons tight">
        <span className="dim">贴好后，把 AI 关掉再打开一次。</span>
        <button onClick={copy}><Icon n={copied === way.id ? 'check' : 'copy'} size={13} /> {copied === way.id ? '复制了' : '复制'}</button>
      </div>
    </>
  )
}

function Settings({ h, close }: { h: HomeData; close: () => void }) {
  const [c, setC] = useState(h.config)
  const [bad, setBad] = useState('')
  const save = async (patch: Partial<HomeData['config']>) => {
    setC((x) => ({ ...x, ...patch }))
    await api('config', { json: patch }).catch((e: Error) => setBad(e.message))
  }
  const pick = async (then: (p: string) => void) => {
    if (h.native) {
      const { path } = await api<{ path: string | null }>('pick-folder', { json: {} })
      if (path) then(path)
    } else {
      const path = window.prompt('文件夹的完整路径')
      if (path?.trim()) then(path.trim())
    }
  }
  const row = (p: string, extra: React.ReactNode, drop?: () => void) => (
    <div className="path" key={p}>
      {extra}
      <span title={p}>{p.replace(/^\/Users\/[^/]+/, '~')}</span>
      {drop && <button title="拿掉（文件夹不会被删）" onClick={drop}><Icon n="x" size={13} /></button>}
    </div>
  )
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="dialog big" role="dialog" aria-label="设定">
        <h2>设定</h2>
        <Connect />
        <h3>项目放在哪里</h3>
        {row(c.root, <button onClick={() => void pick((root) => void save({ root }))}>换文件夹</button>)}
        <h3>素材资料夹</h3>
        {c.libraries.map((l) =>
          row(
            l.path,
            <>
              <input value={l.name} aria-label="名字" onChange={(e) => void save({ libraries: c.libraries.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)) })} />
              <select value={l.kind} aria-label="种类" onChange={(e) => void save({ libraries: c.libraries.map((x) => (x.id === l.id ? { ...x, kind: e.target.value as Lib['kind'] } : x)) })}>{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
            </>,
            () => void save({ libraries: c.libraries.filter((x) => x.id !== l.id) }),
          ),
        )}
        <button onClick={() => void pick((p) => void save({ libraries: [...c.libraries, { id: `l${Date.now().toString(36)}`, name: p.split(/[\\/]/).at(-1) ?? '资料夹', path: p, kind: /sfx|音效/i.test(p) ? 'sfx' : /music|bgm|音乐/i.test(p) ? 'music' : 'video' }] }))}><Icon n="plus" size={13} /> 加资料夹</button>
        <h3>字体文件夹</h3>
        {c.fonts.map((f) => row(f, null, () => void save({ fonts: c.fonts.filter((x) => x !== f) })))}
        <button onClick={() => void pick((p) => void save({ fonts: [...new Set([...c.fonts, p])] }))}><Icon n="plus" size={13} /> 加字体文件夹</button>
        <p className="tip">自动听写：{h.tools.words ? '可以用（在这台电脑上跑，不上传）' : `还不能用，要在终端机装 uv（${h.tools.how.uv}）`}</p>
        {h.update && <label className="check"><input type="checkbox" checked={c.updates !== false} onChange={(e) => void save({ updates: e.target.checked })} /> 有新版的时候告诉我（会连去 GitHub 看，不会传任何资料）</label>}
        {bad && <p className="warn">{bad}</p>}
        <div className="buttons"><button className="primary" onClick={close}>完成</button></div>
      </div>
    </div>
  )
}
