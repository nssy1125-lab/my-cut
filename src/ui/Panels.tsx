import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fileUrl } from '../engine/player'
import { allStyles, ON_WHITE, CAPTION_STYLE, captionsFromWords, cutRanges, duration, end, findClip, isMedia, isText, joinWords, patchClip, pauseCuts, remove, spoken, wordCuts, type Asset, type SpokenWord, type TextClip, type Word } from '../shared/model'
import { api, q, type Derived } from './api'
import { Icon } from './icons'
import { captionTrack, styleName, useEd, type Editor } from './store'
import { stamp } from './Timeline'

const TABS: [string, string, string][] = [
  ['media', '素材', 'film'],
  ['words', '文字稿', 'words'],
  ['captions', '字幕', 'caption'],
  ['text', '文字', 'text'],
  ['sound', '声音', 'music'],
]

export function Panels({ ed, native }: { ed: Editor; native: boolean }) {
  const tab = useEd(ed, (s) => s.tab)
  return (
    <aside className="panels">
      <nav>
        {TABS.map(([id, name, icon]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => ed.put({ tab: id })}>
            <Icon n={icon} size={18} />
            {name}
          </button>
        ))}
      </nav>
      <div className="panel">
        {tab === 'media' && <MediaPanel ed={ed} native={native} />}
        {tab === 'words' && <WordsPanel ed={ed} />}
        {tab === 'captions' && <CaptionsPanel ed={ed} />}
        {tab === 'text' && <TextPanel ed={ed} />}
        {tab === 'sound' && <SoundPanel ed={ed} native={native} />}
      </div>
    </aside>
  )
}

// ---------- media ----------

function Importer({ ed, native, what }: { ed: Editor; native: boolean; what: string }) {
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true)
    await ed.tryIt(f)
    setBusy(false)
  }
  const pick = () =>
    native
      ? void run(async () => {
          const { paths } = await api<{ paths: string[] }>('pick-files', { json: {} })
          if (paths.length) await ed.addFiles(paths)
        })
      : input.current?.click()
  return (
    <>
      <button className="wide primary" disabled={busy} onClick={pick}>
        <Icon n="plus" /> {busy ? '正在加入…' : what}
      </button>
      <input ref={input} type="file" multiple hidden accept="video/*,audio/*,image/*" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void run(() => ed.addDropped(f)) }} />
    </>
  )
}

const dragData = (e: React.DragEvent, x: object) => {
  e.dataTransfer.setData('application/x-mycut', JSON.stringify(x))
  e.dataTransfer.effectAllowed = 'copy'
}

export function Thumb({ folder, a, d }: { folder: string; a: Asset; d?: Derived }) {
  if (a.kind === 'audio') return <div className="thumb audio"><Icon n="music" size={22} /></div>
  if (!d?.strip) return <div className="thumb" />
  const s = d.strip
  const i = Math.min(s.count - 1, Math.floor(s.count * 0.3))
  const k = 76 / s.height
  return <div className="thumb"><i style={{ width: s.width * k, height: 76, backgroundImage: `url("${fileUrl(folder, s.file)}&v=${d.stamp}")`, backgroundSize: `${s.width * s.count * k}px 76px`, backgroundPosition: `-${i * s.width * k}px 0` }} /></div>
}

function MediaPanel({ ed, native }: { ed: Editor; native: boolean }) {
  const [p, derived] = useEd(ed, (s) => [s.p, s.derived] as const)
  const used = useMemo(() => new Set(p.tracks.flatMap((t) => t.clips.filter(isMedia).map((c) => c.asset))), [p])
  const [drop, setDrop] = useState(false)
  return (
    <div className={drop ? 'scroll dropping' : 'scroll'} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } }} onDragLeave={() => setDrop(false)} onDrop={(e) => { e.preventDefault(); setDrop(false); const f = [...e.dataTransfer.files]; if (f.length) void ed.tryIt(() => ed.addDropped(f)) }}>
      <Importer ed={ed} native={native} what="加影片、图片、声音" />
      <div className="grid">
        {Object.values(p.assets).map((a) => {
          const d = derived[a.id]
          return (
            <div key={a.id} className="asset" draggable onDragStart={(e) => dragData(e, { asset: a.id })} onDoubleClick={() => ed.place(a)} title={`${a.name}\n双击加到播放头的位置，或拖到轨道上`}>
              <Thumb folder={ed.folder} a={a} d={d} />
              {d?.state === 'working' && <div className="bar"><i style={{ width: `${Math.round((d.progress ?? 0) * 100)}%` }} /></div>}
              {d?.state === 'error' && <div className="err">{d.error}</div>}
              {a.dur > 0 && <span className="len">{stamp(a.dur, 30).slice(0, -3)}</span>}
              {used.has(a.id) && <span className="used" title="时间轴有用到"><Icon n="check" size={11} /></span>}
              <div className="acts">
                <button title="加到播放头的位置" onClick={() => ed.place(a)}><Icon n="plus" size={14} /></button>
                {!used.has(a.id) && <button title="从项目拿掉（原文件不会动）" onClick={() => ed.edit((x) => { const { [a.id]: _, ...rest } = x.assets; return { ...x, assets: rest } })}><Icon n="x" size={14} /></button>}
              </div>
              <div className="name">{a.name}</div>
            </div>
          )
        })}
      </div>
      {!Object.keys(p.assets).length && <p className="tip">把影片直接拖进来也可以。原文件不会被改动。</p>}
      <Libraries ed={ed} kinds={['video']} />
    </div>
  )
}

interface Lib {
  id: string
  name: string
  path: string
  kind: 'music' | 'sfx' | 'video'
}
function Libraries({ ed, kinds }: { ed: Editor; kinds: Lib['kind'][] }) {
  const [libs, setLibs] = useState<Lib[]>([])
  useEffect(() => void api<{ config: { libraries: Lib[] } }>('home').then((h) => setLibs(h.config.libraries)).catch(() => {}), [])
  const mine = libs.filter((l) => kinds.includes(l.kind))
  return (
    <>
      {mine.map((l) => (
        <Library key={l.id} ed={ed} l={l} start={kinds.length > 1 || mine.length === 1 && kinds[0] !== 'video'} />
      ))}
      {!mine.length && <p className="tip">在首页的设定里加{kinds.includes('video') ? ' B-roll ' : '音乐、音效'}资料夹，这里就会出现。</p>}
    </>
  )
}

function Library({ ed, l, start }: { ed: Editor; l: Lib; start: boolean }) {
  const [open, setOpen] = useState(start)
  const [files, setFiles] = useState<{ file: string; name: string }[] | null>(null)
  const [find, setFind] = useState('')
  const [playing, setPlaying] = useState('')
  const [busy, setBusy] = useState('')
  const sound = useRef<HTMLAudioElement | null>(null)
  useEffect(() => {
    if (open && !files) void ed.tryIt(() => api<{ files: { file: string; name: string }[] }>(`library?id=${l.id}`)).then((r) => setFiles(r?.files ?? []))
  }, [open, files, l.id, ed])
  useEffect(() => () => sound.current?.pause(), [])
  const listen = (f: string) => {
    sound.current?.pause()
    if (playing === f) return setPlaying('')
    ed.player?.pause()
    const a = new Audio(`/api/library-file?f=${q(f)}`)
    a.volume = 0.6
    a.onended = () => setPlaying('')
    sound.current = a
    setPlaying(f)
    void a.play().catch(() => setPlaying(''))
  }
  const add = async (f: string) => {
    setBusy(f)
    sound.current?.pause()
    setPlaying('')
    await ed.tryIt(async () => {
      const [a] = await ed.addFiles([f])
      if (a) ed.place(a, ed.time, undefined, l.kind === 'video' ? undefined : l.kind)
    })
    setBusy('')
  }
  const shown = (files ?? []).filter((f) => f.name.toLowerCase().includes(find.trim().toLowerCase()))
  return (
    <section className="lib">
      <h4 onClick={() => setOpen(!open)}>
        <span className={open ? 'arrow open' : 'arrow'}><Icon n="back" size={12} /></span>
        {l.name}
        {files && <small>{files.length}</small>}
      </h4>
      {open && (
        <>
          {(files?.length ?? 0) > 8 && <input className="find" placeholder="找文件名" value={find} onChange={(e) => setFind(e.target.value)} />}
          {l.kind === 'video' ? (
            <div className="grid">
              {shown.slice(0, 300).map((f) => (
                <div key={f.file} className="asset" draggable onDragStart={(e) => dragData(e, { file: f.file })} onDoubleClick={() => void add(f.file)} title={f.name}>
                  <LazyVideo src={`/api/library-file?f=${q(f.file)}`} image={/\.(png|jpe?g|webp|gif)$/i.test(f.file)} />
                  <div className="acts"><button disabled={!!busy} title="加到播放头的位置" onClick={() => void add(f.file)}><Icon n="plus" size={14} /></button></div>
                  <div className="name">{f.name.split('/').at(-1)}</div>
                </div>
              ))}
            </div>
          ) : (
            <ul className="files">
              {shown.map((f) => (
                <li key={f.file} draggable onDragStart={(e) => dragData(e, { file: f.file, kind: l.kind })} className={playing === f.file ? 'on' : ''}>
                  <button title="试听" onClick={() => listen(f.file)}><Icon n={playing === f.file ? 'pause' : 'play'} size={13} /></button>
                  <span onClick={() => listen(f.file)}>{f.name.replace(/\.\w+$/, '')}</span>
                  <button title={l.kind === 'music' ? '当背景音乐加进去' : '加到播放头的位置'} disabled={!!busy} onClick={() => void add(f.file)}><Icon n="plus" size={14} /></button>
                </li>
              ))}
            </ul>
          )}
          {files && !shown.length && <p className="tip">没有文件</p>}
        </>
      )}
    </section>
  )
}

function LazyVideo({ src, image }: { src: string; image: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const o = new IntersectionObserver((e) => e[0].isIntersecting && setNear(true), { rootMargin: '200px' })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return (
    <div className="thumb" ref={ref}>
      {near && (image ? <img src={src} alt="" /> : <video src={`${src}#t=0.5`} muted loop preload="metadata" onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})} onMouseLeave={(e) => e.currentTarget.pause()} />)}
    </div>
  )
}

// ---------- transcript ----------

const useSpoken = (ed: Editor): SpokenWord[] => {
  const [p, derived] = useEd(ed, (s) => [s.p, s.derived] as const)
  return useMemo(() => spoken(p, Object.fromEntries(Object.entries(derived).flatMap(([id, d]) => (d.words ? [[id, d.words] as const] : []))) as Record<string, Word[]>), [p, derived])
}

function WordsPanel({ ed }: { ed: Editor }) {
  const [p, derived] = useEd(ed, (s) => [s.p, s.derived] as const)
  const all = useSpoken(ed)
  const [pick, setPick] = useState<[number, number] | null>(null)
  const [gap, setGap] = useState(0.35)
  const box = useRef<HTMLDivElement>(null)
  const down = useRef(false)
  const main = p.tracks.find((t) => t.main)!
  const talkers = [...new Set(main.clips.filter(isMedia).map((c) => c.asset))].map((id) => p.assets[id]).filter((a) => a?.hasAudio)
  const missing = talkers.filter((a) => !derived[a.id]?.words)
  const range = pick ? [Math.min(...pick), Math.max(...pick)] : null
  useEffect(() => setPick(null), [p])
  useEffect(() => {
    const up = () => (down.current = false)
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [])

  // the word being said, without drawing the whole text again
  useEffect(() => {
    let last: Element | null = null
    const go = () => {
      const i = all.findLastIndex((w) => w.ts <= ed.time + 0.02)
      const el = box.current?.querySelector(`[data-i="${i}"]`) ?? null
      if (el === last) return
      last?.classList.remove('now')
      el?.classList.add('now')
      if (el && (ed.state.playing || ed.demo)) el.scrollIntoView({ block: 'nearest' })
      last = el
    }
    go()
    const off = ed.subTime(go)
    return () => {
      last?.classList.remove('now')
      off()
    }
  }, [all, ed])

  const cut = () => {
    if (!range) return
    const set = new Set<number>()
    for (let i = range[0]; i <= range[1]; i++) set.add(i)
    const at = all[range[0]].ts
    ed.edit((x) => cutRanges(x, wordCuts(all, set)))
    ed.seek(at)
  }
  const listen = async (a: Asset) => {
    await ed.tryIt(async () => {
      await ed.flush()
      await api(`transcribe?p=${q(ed.folder)}`, { json: { asset: a.id } })
      ed.edit((x) => ({ ...x, assets: { ...x.assets, [a.id]: { ...x.assets[a.id], speech: true } } }))
    })
  }
  const pauses = pauseCuts(ed.state.p, all, gap)
  const saved = pauses.reduce((n, [a, b]) => n + b - a, 0)
  const [fix, setFix] = useState<{ i: number; v: string } | null>(null)
  const saveFix = async () => {
    if (!fix) return
    const w = all[fix.i]
    const v = fix.v.trim()
    setFix(null)
    if (!v || v === w.w) return
    const words = derived[w.asset]!.words!.map((x, i) => (i === w.i ? { ...x, w: v } : x))
    await ed.tryIt(() => api(`words?p=${q(ed.folder)}&asset=${w.asset}`, { method: 'PUT', json: words }))
  }

  if (!main.clips.length) return <div className="scroll"><p className="tip">主画面轨道放了影片以后，这里会变成逐字稿：删掉文字，画面就跟着剪掉。</p></div>
  return (
    <div className="col">
      <div className="tools">
        {missing.map((a) => {
          const d = derived[a.id]
          return (
            <button key={a.id} className="wide primary" disabled={d?.transcribing || d?.state !== 'ready'} onClick={() => void listen(a)}>
              <Icon n="words" /> {d?.transcribing ? `正在听写 ${a.name}…` : d?.state !== 'ready' ? `${a.name} 处理中…` : `听写 ${a.name}`}
            </button>
          )
        })}
        {all.length > 0 && (
          <>
            <div className="line">
              <button disabled={!pauses.length} onClick={() => ed.edit((x) => cutRanges(x, pauses))}>去停顿{pauses.length ? `（${pauses.length} 处，省 ${saved.toFixed(1)} 秒）` : '（没有了）'}</button>
              <label title="超过几秒才算停顿">超过<input type="number" min={0.15} max={3} step={0.05} value={gap} onChange={(e) => setGap(Math.max(0.15, +e.target.value || 0.35))} />秒</label>
            </div>
            <button onClick={() => makeCaptions(ed, all)}><Icon n="caption" size={14} /> 用文字稿生成字幕</button>
          </>
        )}
      </div>
      <div
        className="words"
        ref={box}
        tabIndex={0}
        onKeyDown={(e) => {
          if (fix) return
          if ((e.key === 'Backspace' || e.key === 'Delete') && range) {
            e.preventDefault()
            e.stopPropagation()
            cut()
          } else if (e.key === 'Escape') setPick(null)
        }}
      >
        {all.map((w, i) => {
          const rest = pauses.find(([a, b]) => b <= w.ts + 0.001 && a >= (all[i - 1]?.te ?? 0) - 0.001)
          const on = range && i >= range[0] && i <= range[1]
          return (
            <span key={`${w.clip}-${w.i}`} data-clip={w.clip}>
              {rest && (
                <i className="pause" title="点一下剪掉这个停顿" onClick={() => ed.edit((x) => cutRanges(x, [rest]))}>
                  {(rest[1] - rest[0]).toFixed(1)}s
                </i>
              )}
              {fix?.i === i ? (
                <input autoFocus className="fix" value={fix.v} size={Math.max(2, fix.v.length * 2)} onChange={(e) => setFix({ i, v: e.target.value })} onBlur={() => void saveFix()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void saveFix(); if (e.key === 'Escape') setFix(null) }} />
              ) : (
                <b
                  data-i={i}
                  className={on ? 'on' : ''}
                  onPointerDown={(e) => {
                    down.current = true
                    if (e.shiftKey && pick) return setPick([pick[0], i])
                    setPick([i, i])
                    ed.player?.pause()
                    ed.seek(w.ts)
                  }}
                  onPointerEnter={() => down.current && setPick((x) => (x ? [x[0], i] : [i, i]))}
                  onDoubleClick={() => setFix({ i, v: w.w })}
                >
                  {i && /[A-Za-z0-9]$/.test(all[i - 1].w) && /^[A-Za-z0-9]/.test(w.w) ? ' ' : ''}
                  {w.w}
                </b>
              )}
            </span>
          )
        })}
      </div>
      <div className="foot">
        {range ? (
          <>
            <span>{joinWords(all.slice(range[0], range[1] + 1)).slice(0, 14)}{range[1] - range[0] > 12 ? '…' : ''}</span>
            <button className="danger" onClick={cut}>剪掉选中的话</button>
          </>
        ) : all.length ? (
          <span>拖选文字再按 Delete = 剪掉那段画面；双击一个字可以改错字</span>
        ) : null}
      </div>
    </div>
  )
}

function makeCaptions(ed: Editor, all: SpokenWord[]) {
  const t = captionTrack(ed.state.p)
  if (!t) return ed.toast('没有文字轨道', true)
  if (t.locked) return ed.toast('字幕轨道锁定了', true)
  const clips = captionsFromWords(ed.state.p, all)
  ed.edit((x) => ({ ...x, tracks: x.tracks.map((o) => (o.id === t.id ? { ...o, clips } : o)) }))
  ed.put({ tab: 'captions' })
  ed.toast(`生成了 ${clips.length} 条字幕${t.clips.length ? '，原来的换掉了（可以撤销）' : ''}`)
}

// ---------- captions ----------

function CaptionsPanel({ ed }: { ed: Editor }) {
  const [p, sel] = useEd(ed, (s) => [s.p, s.sel] as const)
  const all = useSpoken(ed)
  const t = captionTrack(p)
  const list = (t?.clips ?? []).filter(isText)
  const box = useRef<HTMLDivElement>(null)
  const [find, setFind] = useState('')
  const [to, setTo] = useState('')
  const hits = find ? list.filter((c) => c.text.includes(find) || c.sub?.includes(find)).length : 0
  useEffect(() => {
    let last: Element | null = null
    const go = () => {
      const c = list.find((c) => ed.time >= c.start - 1e-3 && ed.time < end(c) - 1e-3)
      const el = c ? (box.current?.querySelector(`[data-id="${c.id}"]`) ?? null) : null
      if (el === last) return
      last?.classList.remove('now')
      el?.classList.add('now')
      if (el && !box.current?.contains(document.activeElement)) el.scrollIntoView({ block: 'nearest' })
      last = el
    }
    go()
    return ed.subTime(go)
  }, [list, ed])
  const set = useCallback((id: string, f: Partial<TextClip>, k: string) => ed.edit((x) => patchClip(x, [id], (c) => (isText(c) ? fixHl({ ...c, ...f }) : c)), `${k}-${id}`), [ed])
  const swap = () => {
    if (!find) return
    ed.edit((x) => patchClip(x, list.map((c) => c.id), (c) => (isText(c) ? fixHl({ ...c, text: c.text.replaceAll(find, to), ...(c.hl ? { hl: c.hl.replaceAll(find, to) } : {}), ...(c.sub ? { sub: c.sub.replaceAll(find, to) } : {}) }) : c)))
    ed.toast(`改了 ${hits} 条`)
  }
  return (
    <div className="col">
      <div className="tools">
        <div className="line">
          <button onClick={() => ed.addText(CAPTION_STYLE, '新字幕')}><Icon n="plus" size={14} /> 加一条</button>
          <button disabled={!all.length} title={all.length ? '' : '先到「文字稿」听写'} onClick={() => makeCaptions(ed, all)}>从文字稿生成</button>
        </div>
        {list.length > 0 && (
          <div className="line">
            <input placeholder="找字" value={find} onChange={(e) => setFind(e.target.value)} />
            <input placeholder="换成" value={to} onChange={(e) => setTo(e.target.value)} />
            <button disabled={!hits} onClick={swap}>换{hits ? ` ${hits}` : ''}</button>
          </div>
        )}
      </div>
      <div className="caps" ref={box}>
        {list.map((c, i) => (
          <div key={c.id} data-id={c.id} className={sel.includes(c.id) ? 'cap sel' : 'cap'} onPointerDown={() => { ed.select([c.id]); if (ed.time < c.start || ed.time >= end(c)) ed.seek(c.start) }}>
            <time>{stamp(c.start, p.fps)}</time>
            <div>
              <input
                value={c.text.replace(/\n/g, '⏎')}
                onChange={(e) => set(c.id, { text: e.target.value.replace(/⏎/g, '\n') }, 'text')}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                  const n = list[i + (e.key === 'ArrowUp' ? -1 : 1)]
                  if (!n) return
                  e.preventDefault()
                  ed.select([n.id])
                  ed.seek(n.start)
                  box.current?.querySelector<HTMLInputElement>(`[data-id="${n.id}"] input`)?.focus()
                }}
              />
              <input className="sub" placeholder="英文小字" value={c.sub ?? ''} onChange={(e) => set(c.id, { sub: e.target.value || undefined }, 'sub')} />
            </div>
            <button title="删除这条字幕" onClick={(e) => { e.stopPropagation(); ed.edit((x) => remove(x, [c.id])) }}><Icon n="x" size={13} /></button>
          </div>
        ))}
        {!list.length && <p className="tip">还没有字幕。到「文字稿」听写之后，一键生成；或自己加一条。</p>}
      </div>
    </div>
  )
}
/** a highlight that is no longer in the text goes away */
export const fixHl = (c: TextClip): TextClip => {
  if (!c.hl || c.text.includes(c.hl)) return c
  const { hl: _, ...rest } = c
  return rest
}

// ---------- titles ----------

function TextPanel({ ed }: { ed: Editor }) {
  const styles = useEd(ed, (s) => s.p.styles)
  return (
    <div className="scroll">
      <p className="tip">点一下，加到播放头的位置。</p>
      <div className="styles">
        {Object.entries(allStyles({ styles })).map(([id, s]) => (
          <button key={id} onClick={() => id === 'cta' ? ed.addText(id, 'GIF', 'Comment') : ed.addText(id, id === 'title' ? '大字标题' : id === 'label' ? '标签' : '字幕')}>
            <span style={{ fontFamily: `"${s.font}"`, fontWeight: s.weight, color: s.box ? s.color : s.color, background: s.box?.color ?? (id === ON_WHITE ? '#FFFFFF' : undefined), borderRadius: 6, padding: s.box || id === ON_WHITE ? '2px 10px' : 0, fontSize: id === 'title' ? 26 : id === 'label' ? 16 : 20 }}>{styleName(id)}</span>
          </button>
        ))}
      </div>
      <p className="tip">字体、大小、颜色在右边改。想让以后的新项目都用现在这套样子：</p>
      <button className="wide" onClick={() => void ed.tryIt(async () => { await api('config', { json: { styles: ed.state.p.styles } }); ed.toast('以后的新项目都会用这套文字样式') })}>存成新项目的默认样式</button>
    </div>
  )
}

// ---------- sound ----------

function SoundPanel({ ed, native }: { ed: Editor; native: boolean }) {
  return (
    <div className="scroll">
      <Importer ed={ed} native={native} what="加音乐或声音文件" />
      <Libraries ed={ed} kinds={['music', 'sfx']} />
    </div>
  )
}

