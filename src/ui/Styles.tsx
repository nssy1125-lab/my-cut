// 选风格，叫 AI 照着剪。App 自己不剪：它把片放好、记下风格，剪的是他自己的 Claude Code 或 Codex。

import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import type { Ask } from '../server/asks'
import type { Needs } from '../shared/needs'
import { api, q } from './api'
import { Icon } from './icons'
import { sortDrop, useInstall } from './Install'

export interface StyleCard extends Needs {
  id: string
  name: string
  fit: string
  demo: boolean
  other?: boolean
}
/** 学员在 Claude Code 或 Codex 讲的那一句 */
export const SAY = '剪 MY CUT 里等着的片'
/** 复制出去的多带一句：还没接 MCP 的 AI 也知道去哪里看怎么做 */
const COPIED = `${SAY}。（没有 my-cut 工具的话，读我用户文件夹里 my-cut/AGENTS.md 的「等着的片」照做）`

/** 鼠标移上去（或键盘走到）才从头播，移开停回那张封面 */
function play(card: HTMLElement, on: boolean) {
  const v = card.querySelector('video')
  if (!v) return
  if (on) {
    v.currentTime = 0
    void v.play().catch(() => {})
  } else {
    v.pause()
    v.currentTime = 0
  }
}

export function StylePicker({ title, note, go, close }: { title: string; note: string; go: (style: StyleCard) => Promise<void>; close: () => void }) {
  const [styles, setStyles] = useState<StyleCard[] | null>(null)
  const [on, setOn] = useState('')
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState('')
  const [over, setOver] = useState(false)
  // a preview that was replaced under the same name is asked for again
  const [round, setRound] = useState(0)
  const zip = useRef<HTMLInputElement>(null)
  const load = useCallback(() => void api<{ styles: StyleCard[] }>('styles').then((r) => setStyles(r.styles), (e: Error) => setBad(e.message)), [])
  useEffect(load, [load])
  const install = useInstall((fresh) => {
    load()
    setRound((n) => n + 1)
    if (fresh.length === 1) setOn(fresh[0])
  })
  const files = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return false
    // not to the page behind, which takes films
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  const start = async (style: StyleCard) => {
    setBusy(true)
    setBad('')
    try {
      await go(style)
    } catch (e) {
      setBad((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <div
      className="veil"
      onPointerDown={(e) => !busy && e.target === e.currentTarget && close()}
      onKeyDown={(e) => !busy && e.key === 'Escape' && close()}
      onDragOver={(e) => files(e) && setOver(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (!files(e)) return
        setOver(false)
        const { packs } = sortDrop(e.dataTransfer)
        if (packs.length) install.add(packs)
        else setBad('这里是装风格的：拖下载的 zip 或文件夹。影片请在首页拖')
      }}
    >
      <div className={over ? 'dialog chooser over' : 'dialog chooser'} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        <p className="tip">{note}</p>
        <p className="tip">鼠标移到卡片上看示范。</p>
        <div className="skins">
          {styles?.map((s) => (
            <button key={s.id} className={s.id === on ? 'skin on' : 'skin'} disabled={busy} aria-pressed={s.id === on} onPointerEnter={(e) => play(e.currentTarget, true)} onPointerLeave={(e) => play(e.currentTarget, false)} onFocus={(e) => play(e.currentTarget, true)} onBlur={(e) => play(e.currentTarget, false)} onClick={() => setOn(s.id)} onDoubleClick={() => void start(s)}>
              <div className="sample">
                {s.demo ? <video key={round} src={`/api/style-demo?id=${q(s.id)}&v=${round}#t=0.01`} loop muted playsInline preload="metadata" /> : <span>{s.other ? '还没有示范' : s.name}</span>}
              </div>
              <b>{s.name}</b>
              {s.other && <span className="badge">别人的风格</span>}
              <small>{s.fit}</small>
              {s.other && !s.demo && <small className="need">剪过第一支之后才有示范</small>}
              {s.need && <small className="need">要准备：{s.need}</small>}
            </button>
          ))}
        </div>
        {styles && !styles.length && <p className="warn">这台电脑还没有装任何风格。</p>}
        <div className="addstyle">
          <span>把下载的风格包拖进来就装好（zip 或文件夹）</span>
          <button disabled={busy} onClick={() => void install.choose().then((done) => done || zip.current?.click()).catch((e: Error) => setBad(e.message))}>选风格包</button>
          <input ref={zip} type="file" accept=".zip" multiple hidden onChange={(e) => { install.add([...(e.target.files ?? [])]); e.target.value = '' }} />
        </div>
        {bad && <p className="warn">{bad}</p>}
        <div className="buttons">
          <button autoFocus disabled={busy} onClick={close}>取消</button>
          <button className="primary" disabled={!on || busy} onClick={() => void start(styles!.find((s) => s.id === on)!)}>{busy ? '放片中…' : '就用这个'}</button>
        </div>
      </div>
      {install.view}
    </div>
  )
}

/** 这个项目里排队的情况，AI 在外面改，所以一直看 */
export function useAsks(folder: string): Ask[] {
  const [list, setList] = useState<Ask[]>([])
  useEffect(() => {
    let off = false
    const load = () => void api<{ asks: Ask[] }>(`asks?p=${q(folder)}`).then((r) => !off && setList((was) => (JSON.stringify(was) === JSON.stringify(r.asks) ? was : r.asks)), () => {})
    load()
    const every = setInterval(() => document.visibilityState === 'visible' && load(), 2500)
    return () => {
      off = true
      clearInterval(every)
    }
  }, [folder])
  return list
}

export const askLabel = (a: Ask) => (a.state === 'waiting' ? '等 AI 剪' : a.state === 'doing' ? `AI 在剪：${a.step ?? '开始了'}` : '剪好了')

const since = (iso: string) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000)
  return m < 1 ? '刚刚' : m < 60 ? `${m} 分钟前` : `${Math.floor(m / 60)} 小时前`
}

export function AskBar({ a, folder }: { a: Ask; folder: string }) {
  const [copied, setCopied] = useState(false)
  const [help, setHelp] = useState(false)
  const copy = () => void navigator.clipboard.writeText(COPIED).then(() => setCopied(true), () => setCopied(false))
  const stuck = a.state === 'doing' && Date.now() - Date.parse(a.at) > 10 * 60000
  const drop = () => void api(`ask-cancel?p=${q(folder)}`, { json: { line: a.line } }).catch(() => {})
  return (
    <div className={`askbar ${a.state}`}>
      <b>{askLabel(a)}</b>
      <span>{a.name}</span>
      {a.input === 'clips' && a.state !== 'done' && <span>片段都收到了，时间轴空着是对的，AI 会排，不用自己拖。</span>}
      {a.state === 'waiting' && (
        <>
          <span>到 Claude Code 或 Codex 说：</span>
          <code>{SAY}</code>
          <button onClick={copy}><Icon n={copied ? 'check' : 'copy'} size={13} /> {copied ? '复制了' : '复制'}</button>
          <button className="mini" onClick={() => setHelp(true)}>AI 听不懂？</button>
          <button className="mini" title="影片留着，只是不排队了" onClick={drop}>不用 AI 剪</button>
        </>
      )}
      {a.state === 'doing' && <span className="dim">{since(a.at)}{stuck ? `。很久没动静的话，回去再说一次「${SAY}」` : ''}</span>}
      {a.state === 'done' && <span className="dim">按空格就能看。想换风格，按上面的「换风格」。</span>}
      {a.state !== 'waiting' && <button className="mini" onClick={drop}>收起</button>}
      {help && (
        <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && setHelp(false)} onKeyDown={(e) => e.key === 'Escape' && setHelp(false)}>
          <div className="dialog" role="dialog" aria-label="把 MY CUT 接给 AI">
            <h2>第一次要先接一下</h2>
            <p className="tip">在 Claude Code 或 Codex 里打开 my-cut 这个文件夹，说：</p>
            <p><code>把 MY CUT 接给你自己，照 AGENTS.md 做</code></p>
            <p className="tip">接好以后把 AI 关掉再开，再说「{SAY}」。</p>
            <div className="buttons"><button className="primary" autoFocus onClick={() => setHelp(false)}>知道了</button></div>
          </div>
        </div>
      )}
    </div>
  )
}
