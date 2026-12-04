import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api, type Home as HomeData } from './api'
import { EditorPage } from './EditorPage'
import { Home } from './Home'
import { mycut } from './render'
import { ReplayPage, type ReplayOptions } from './Replay'
import { Editor } from './store'
import './style.css'

const here = () => {
  const m = location.hash.match(/^#\/p\/([^?]+)/)
  return m ? decodeURIComponent(m[1]) : null
}
/** #/p/<project>?tl=2 opens that timeline */
const lineOf = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('tl') ?? ''
const replayOf = (): ReplayOptions | null => {
  const s = new URLSearchParams(location.hash.split('?')[1] ?? '')
  return s.has('replay') ? { seconds: Math.min(300, Math.max(5, +s.get('replay')! || 30)), story: s.has('story'), hold: s.has('hold') } : null
}

function App() {
  const [folder, setFolder] = useState(here)
  const [show, setShow] = useState(replayOf)
  const [ed, setEd] = useState<Editor | null>(null)
  const [native, setNative] = useState(false)
  const [error, setError] = useState('')
  const open = useRef<Editor | null>(null)
  useEffect(() => {
    const f = () => {
      setFolder(here())
      const e = open.current
      if (e && !e.demo && e.folder === here() && lineOf() && !replayOf()) void e.go(lineOf())
      setShow((was) => {
        const now = replayOf()
        return JSON.stringify(now) === JSON.stringify(was) ? was : now
      })
    }
    window.addEventListener('hashchange', f)
    void api<HomeData>('home').then((h) => setNative(h.native)).catch(() => {})
    return () => window.removeEventListener('hashchange', f)
  }, [])
  useEffect(() => {
    let off = false
    document.title = folder ? `${folder} - MY CUT` : 'MY CUT'
    setEd(null)
    if (!folder) return
    void Editor.open(folder, !!show, lineOf()).then(
      (e) => {
        if (off) return void e.close()
        open.current = e
        ;(window as unknown as { ed: Editor }).ed = e
        setError('')
        setEd(e)
      },
      (e: Error) => {
        if (off) return
        setError(e.message)
        location.hash = ''
      },
    )
    return () => {
      off = true
      void open.current?.close()
      open.current = null
    }
  }, [folder, show])
  const go = useCallback((f: string) => (location.hash = f ? `#/p/${encodeURIComponent(f)}` : ''), [])
  if (!folder) return <Home open={go} error={error} />
  if (!ed) return <div className="opening">正在打开 {folder}…</div>
  if (show && ed.demo) return <ReplayPage key={JSON.stringify(show)} ed={ed} o={show} back={() => go(folder)} />
  return <EditorPage ed={ed} native={native} back={() => void ed.flush().then(() => ed.picture()).then(() => go(''))} />
}

;(window as unknown as { mycut: typeof mycut }).mycut = mycut
if ('mycutApp' in window && /Mac/.test(navigator.platform)) document.documentElement.classList.add('mac')
// the hidden window that only films has no page
if (!new URLSearchParams(location.search).has('render'))
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
