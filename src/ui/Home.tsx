import { useEffect, useState } from 'react'
import { fileUrl } from '../engine/player'
import { api, type Home as HomeData, type ProjectInfo } from './api'
import { SIZES } from '../shared/lines'
import { Icon } from './icons'

const ago = (t: number) => {
  const m = (Date.now() - t) / 60000
  if (m < 1) return '刚刚'
  if (m < 60) return `${Math.floor(m)} 分钟前`
  if (m < 1440) return `${Math.floor(m / 60)} 小时前`
  const d = new Date(t)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

export function Home({ open, error }: { open: (folder: string) => void; error: string }) {
  const [h, setH] = useState<HomeData | null>(null)
  const [bad, setBad] = useState(error)
  const [making, setMaking] = useState(false)
  const [settings, setSettings] = useState(false)
  const [dropping, setDropping] = useState<ProjectInfo | null>(null)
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
    <div className="home">
      <header>
        <h1>MY CUT</h1>
        <div>
          <button onClick={() => setSettings(true)}><Icon n="gear" /> 设定</button>
          <button className="primary" onClick={() => setMaking(true)}><Icon n="plus" /> 新项目</button>
        </div>
      </header>
      {bad && <p className="warn">{bad}</p>}
      {h && !h.tools.ffmpeg && <p className="warn">这台电脑还没有 ffmpeg，影片处理不了。打开「终端机」，贴上 <code>{h.tools.how.ffmpeg}</code> 按 Enter，装好后重新打开 MY CUT。</p>}
      <div className="cards">
        {h?.projects.map((p) => <Card key={p.folder} p={p} open={() => open(p.folder)} drop={h.native ? () => setDropping(p) : undefined} />)}
      </div>
      {h && !h.projects.length && (
        <div className="none">
          <p>还没有项目。</p>
          <button className="primary" onClick={() => setMaking(true)}>开一个新项目</button>
        </div>
      )}
      {making && <NewProject close={() => setMaking(false)} made={open} />}
      {dropping && <Drop p={dropping} close={() => { setDropping(null); load() }} />}
      {settings && h && <Settings h={h} close={() => { setSettings(false); load() }} />}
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
  const [bad, setBad] = useState('')
  const go = async () => {
    try {
      const r = await api<{ folder: string }>('projects', { json: { name, width: SIZES[size][2], height: SIZES[size][3], fps } })
      made(r.folder)
    } catch (e) {
      setBad((e as Error).message)
    }
  }
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && close()} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <form className="dialog" onSubmit={(e) => { e.preventDefault(); void go() }}>
        <h2>新项目</h2>
        <label className="field">名字<input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：GPT 做 GIF" /></label>
        <div className="sizes">
          {SIZES.map(([r, n, w, hh], i) => (
            <button type="button" key={r} className={i === size ? 'on' : ''} onClick={() => setSize(i)}>
              <i style={{ aspectRatio: `${w} / ${hh}` }} />
              <b>{r}</b>
              <small>{n}</small>
            </button>
          ))}
        </div>
        <label className="field">每秒格数
          <select value={fps} onChange={(e) => setFps(+e.target.value)}>{[24, 25, 30, 60].map((f) => <option key={f}>{f}</option>)}</select>
        </label>
        {bad && <p className="warn">{bad}</p>}
        <div className="buttons"><button type="button" onClick={close}>取消</button><button className="primary" disabled={!name.trim()}>开始</button></div>
      </form>
    </div>
  )
}

type Lib = HomeData['config']['libraries'][number]
const KINDS: [Lib['kind'], string][] = [['music', '音乐'], ['sfx', '音效'], ['video', 'B-roll']]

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
        {bad && <p className="warn">{bad}</p>}
        <div className="buttons"><button className="primary" onClick={close}>完成</button></div>
      </div>
    </div>
  )
}
