import { useEffect, useRef, useState, type ReactNode } from 'react'
import { shared } from './Stage'
import { allStyles, CAPTION_STYLE, detachAudio, duration, findClip, isMedia, isText, patchClip, setSpeed, styleOf, uid, type Beauty, type Color, type MediaClip, type Project, type TextClip, type TextStyle, type Track } from '../shared/model'
import { covered } from '../engine/safe'
import { CHANNELS, EFFECTS, hasVoice, TIMBRES, type Channels, type Voice } from '../shared/voice'
import { levelOf } from '../shared/level'
import { api } from './api'
import { resize, SIZES } from '../shared/lines'
import { Icon } from './icons'
import { keys, MAC, SHORTCUTS } from './keys'
import { fixHl } from './Panels'
import { styleName, useEd, useTime, type Editor } from './store'
import { focusIn } from './windows'
import { stamp, timecode } from './Timeline'

function Num({ label, v, min, max, step = 1, unit = '', base, on, log }: { label: string; v: number; min: number; max: number; step?: number; unit?: string; base?: number; on: (v: number) => void; log?: boolean }) {
  const [typed, setTyped] = useState<string | null>(null)
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2
  const done = () => {
    if (typed !== null && typed.trim() !== '' && Number.isFinite(+typed)) on(Math.min(max, Math.max(min, +typed)))
    setTyped(null)
  }
  const pos = log ? Math.log(Math.max(min, v) / min) / Math.log(max / min) : (v - min) / (max - min)
  const from = log ? (x: number) => min * (max / min) ** x : (x: number) => min + x * (max - min)
  const snapBase = (x: number) => (base !== undefined && Math.abs(pos - x) > 0 && Math.abs(from(x) - base) < (max - min) * 0.008 ? base : +(Math.round(from(x) / step) * step).toFixed(3))
  return (
    <div className={label.length > 4 ? 'num long' : 'num'}>
      <span onDoubleClick={() => base !== undefined && on(base)} title={base !== undefined ? '双击还原' : undefined}>{label}</span>
      <input type="range" min={0} max={1} step={0.001} value={Math.min(1, Math.max(0, pos))} aria-label={label} onChange={(e) => on(snapBase(+e.target.value))} onDoubleClick={() => base !== undefined && on(base)} />
      <label>
        <input value={typed ?? String(+v.toFixed(digits))} inputMode="decimal" aria-label={label} onFocus={(e) => { setTyped(String(+v.toFixed(digits))); e.target.select() }} onChange={(e) => setTyped(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const n = +(v + (e.key === 'ArrowUp' ? step : -step)).toFixed(3); on(Math.min(max, Math.max(min, n))); setTyped(String(n)) } }} />
        {unit}
      </label>
    </div>
  )
}
function Sec({ title, children, right, shut }: { title: string; children: ReactNode; right?: ReactNode; shut?: boolean }) {
  const [open, setOpen] = useState(!shut)
  return (
    <section className="sec">
      <h4>
        <button onClick={() => setOpen(!open)}><span className={open ? 'arrow open' : 'arrow'}><Icon n="back" size={11} /></span>{title}</button>
        {right}
      </h4>
      {open && children}
    </section>
  )
}
function Pick<T extends string>({ v, all, on }: { v: T; all: [T, string][]; on: (v: T) => void }) {
  return <div className="pick">{all.map(([id, n]) => <button key={id} className={v === id ? 'on' : ''} onClick={() => on(id)}>{n}</button>)}</div>
}
function Hue({ label, v, on }: { label: string; v: string; on: (v: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff'
  return (
    <label className="hue">
      {label}
      <input type="color" value={hex} onChange={(e) => on(e.target.value.toUpperCase())} />
    </label>
  )
}

/** one part at a time; it stays on the same part when another clip is picked */
let lastTab = ''
/** open a part from outside, e.g. ⌘R for 变速 */
export function showTab(name: string) {
  lastTab = name
  window.dispatchEvent(new CustomEvent('mycut-tab', { detail: name }))
}
function Tabs({ all }: { all: ([string, ReactNode] | false)[] }) {
  const [tab, setTab] = useState(lastTab)
  useEffect(() => {
    const go = (e: Event) => setTab((e as CustomEvent<string>).detail)
    window.addEventListener('mycut-tab', go)
    return () => window.removeEventListener('mycut-tab', go)
  }, [])
  const list = all.filter((x) => !!x)
  const now = list.find(([n]) => n === tab) ?? list[0]
  return (
    <>
      <nav className="tabs">{list.map(([n]) => <button type="button" key={n} className={n === now?.[0] ? 'on' : ''} onClick={() => { lastTab = n; setTab(n) }}>{n}</button>)}</nav>
      {now?.[1]}
    </>
  )
}

export function Inspector({ ed }: { ed: Editor }) {
  const [p, sel] = useEd(ed, (s) => [s.p, s.sel] as const)
  const found = sel.map((id) => findClip(p, id)).filter((x) => !!x)
  if (!found.length) return <aside className="inspector"><FilmSettings ed={ed} p={p} /></aside>
  const media = found.filter((x) => isMedia(x.clip))
  const text = found.filter((x) => isText(x.clip))
  const locked = found.some((x) => x.track.locked)
  return (
    <aside className="inspector">
      {locked && <p className="warn">这条轨道锁定了，先解锁才能改。</p>}
      <fieldset disabled={locked}>
        {media.length === found.length ? <MediaForm ed={ed} p={p} list={media as { track: Track; clip: MediaClip }[]} /> : text.length === found.length ? <TextForm ed={ed} p={p} list={text.map((x) => x.clip as TextClip)} /> : <p className="tip">选了 {found.length} 段（有画面也有文字）。可以一起移动、复制或删除。</p>}
      </fieldset>
    </aside>
  )
}

// ---------- film, image, sound ----------

const TONES: [keyof Color, string][] = [['exposure', '曝光'], ['contrast', '对比'], ['saturation', '饱和度'], ['temperature', '色温'], ['tint', '色调'], ['highlights', '高光'], ['shadows', '阴影'], ['vignette', '暗角']]

const FACE: [keyof Beauty, string, string, number][] = [
  ['slim', '瘦脸', '往左是胖脸', -100],
  ['eyes', '大眼', '往左是小眼', -100],
  ['nose', '瘦鼻', '往左是宽鼻', -100],
  ['chin', '下巴', '往左短，往右长', -100],
  ['mouth', '嘴巴', '往左小，往右大', -100],
  ['smooth', '磨皮', '', 0],
  ['white', '美白', '', 0],
]
// the face controls go twice as far as they used to; this stays as natural as it was
const NATURAL: Beauty = { slim: 14, eyes: 10, smooth: 40, white: 15 }

function MediaForm({ ed, p, list }: { ed: Editor; p: Project; list: { track: Track; clip: MediaClip }[] }) {
  const c = list[0].clip
  const ids = list.map((x) => x.clip.id)
  const a = p.assets[c.asset]
  const picture = list.every((x) => x.track.kind === 'video')
  const sound = list.some((x) => p.assets[x.clip.asset]?.hasAudio || p.assets[x.clip.asset]?.kind === 'audio')
  const set = (f: Partial<MediaClip>, k = Object.keys(f).join()) => ed.edit((x) => patchClip(x, ids, (o) => (isMedia(o) ? { ...o, ...f } : o)), `${k}-${ids[0]}`)
  const tone = (f: Color) => ed.edit((x) => patchClip(x, ids, (o) => (isMedia(o) ? { ...o, color: { ...o.color, ...f } } : o)), `color${Object.keys(f)}-${ids[0]}`)
  const face = (f: Beauty) => ed.edit((x) => patchClip(x, ids, (o) => (isMedia(o) ? { ...o, beauty: { ...o.beauty, ...f } } : o)), `beauty${Object.keys(f)}-${ids[0]}`)
  const derived = useEd(ed, (s) => s.derived)
  // the player shows the playhead's moment: a change to a clip elsewhere cannot be seen
  const seen = useTime(ed, (t) => list.some(({ clip: x }) => t >= x.start && t < x.start + x.dur))
  const auto = levelOf(p, list[0].track, c.asset, derived[c.asset])
  const same = p.tracks.flatMap((t) => (t.locked ? [] : t.clips.filter((o) => isMedia(o) && o.asset === c.asset && t.kind === 'video')))
  return (
    <>
      <Tabs all={[
      picture && ['画面', (
        <Sec title={list.length > 1 ? `位置大小（${list.length} 段）` : '位置大小'} right={<button className="mini" onClick={() => set({ x: 0, y: 0, scale: 1, rot: 0, opacity: 1, zoomTo: 1 })}>还原</button>}>
          <Num label="大小" v={Math.round((c.scale ?? 1) * 100)} min={10} max={500} unit="%" base={100} log on={(v) => set({ scale: v / 100 })} />
          <Num label="左右" v={c.x ?? 0} min={-p.width} max={p.width} base={0} on={(v) => set({ x: v })} />
          <Num label="上下" v={c.y ?? 0} min={-p.height} max={p.height} base={0} on={(v) => set({ y: v })} />
          <Num label="旋转" v={c.rot ?? 0} min={-180} max={180} unit="°" base={0} on={(v) => set({ rot: v })} />
          <Num label="不透明" v={Math.round((c.opacity ?? 1) * 100)} min={0} max={100} unit="%" base={100} on={(v) => set({ opacity: v / 100 })} />
          <Num label="慢慢推近" v={Math.round(((c.zoomTo ?? 1) - 1) * 100)} min={-30} max={60} unit="%" base={0} on={(v) => set({ zoomTo: +(1 + v / 100).toFixed(3) })} />
          <div className="two">
            <Pick v={c.fit ?? 'cover'} all={[['cover', '填满'], ['contain', '完整显示']]} on={(v) => set({ fit: v })} />
            {c.fit === 'contain' && <Pick v={c.backdrop ?? 'none'} all={[['none', '透明'], ['blur', '模糊底'], ['black', '黑底']]} on={(v) => set({ backdrop: v })} />}
          </div>
        </Sec>
      )],
      picture && ['调节', (
        <Sec title="调色" right={<button className="mini" onClick={() => set({ color: undefined }, 'color')}>还原</button>}>
          {TONES.map(([k, n]) => <Num key={k} label={n} v={c.color?.[k] ?? 0} min={k === 'vignette' ? 0 : -100} max={100} base={0} on={(v) => tone({ [k]: v })} />)}
          {same.length > list.length && (
            <button className="wide" onClick={() => { ed.edit((x) => patchClip(x, same.map((o) => o.id), (o) => (isMedia(o) ? { ...o, color: c.color } : o))); ed.toast(`${same.length} 段都用这个颜色了`) }}>
              套用到同一支影片的全部 {same.length} 段
            </button>
          )}
        </Sec>
      )],
      picture && ['美颜', (
        <Sec title="美颜" right={<button className="mini" onClick={() => set({ beauty: undefined }, 'beauty')}>还原</button>}>
          {!seen && (
            <p className="warn">播放头不在这一段上，播放器看不到美颜的变化。<button className="mini" onClick={() => ed.seek(c.start + Math.min(c.dur / 2, 1))}>跳到这一段</button></p>
          )}
          <button className="wide" onClick={() => set({ beauty: NATURAL }, 'beauty')}>一键自然</button>
          {FACE.map(([k, n, tip, min]) => <div key={k} title={tip}><Num label={n} v={c.beauty?.[k] ?? 0} min={min} max={100} base={0} on={(v) => face({ [k]: v })} /></div>)}
          {same.length > list.length && (
            <button className="wide" onClick={() => { ed.edit((x) => patchClip(x, same.map((o) => o.id), (o) => (isMedia(o) ? { ...o, beauty: c.beauty } : o))); ed.toast(`${same.length} 段都用这个美颜了`) }}>
              套用到同一支影片的全部 {same.length} 段
            </button>
          )}
          <p className="tip">只认得出一张脸，正面或稍微侧一点。在这台电脑里算，不会上传。</p>
        </Sec>
      )],
      sound && ['音频', <AudioPanel ed={ed} p={p} list={list} auto={auto} />],
      ['变速', (<>
      <Sec title="速度">
        {a?.kind !== 'image' && list.length === 1 && (
          <>
            <Num label="速度" v={c.speed ?? 1} min={0.25} max={4} step={0.05} unit="×" base={1} log on={(v) => ed.edit((x) => setSpeed(x, c.id, v), `speed-${c.id}`)} />
            <div className="pick">{[0.5, 1, 1.1, 1.25, 1.5, 2].map((s) => <button key={s} className={(c.speed ?? 1) === s ? 'on' : ''} onClick={() => ed.edit((x) => setSpeed(x, c.id, s))}>{s}×</button>)}</div>
          </>
        )}
        <p className="tip">{stamp(c.start, p.fps)} 起，长 {c.dur.toFixed(2)} 秒</p>
      </Sec>
      <Sec title="淡入淡出">
        <Num label="淡入" v={c.fadeIn ?? 0} min={0} max={Math.min(5, Math.max(0.1, c.dur))} step={0.1} unit="秒" base={0} on={(v) => set({ fadeIn: v || undefined })} />
        <Num label="淡出" v={c.fadeOut ?? 0} min={0} max={Math.min(5, Math.max(0.1, c.dur))} step={0.1} unit="秒" base={0} on={(v) => set({ fadeOut: v || undefined })} />
      </Sec>
      </>)],
      ]} />
    </>
  )
}

// ---------- sound ----------

/** a row that is on or off; what it needs shows under it while it is on */
function Toggle({ label, on, set, tip, children }: { label: string; on: boolean; set: (v: boolean) => void; tip?: string; children?: ReactNode }) {
  return (
    <div className="toggle">
      <label title={tip}>
        <span>{label}</span>
        <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} aria-label={label} />
      </label>
      {on && children}
    </div>
  )
}

function Cards({ none, all, v, on }: { none: string; all: { id: string; name: string; hue: [string, string] }[]; v: string | undefined; on: (id: string | undefined) => void }) {
  return (
    <div className="fxcards">
      <button className={!v ? 'on' : ''} onClick={() => on(undefined)}>
        <i className="fx-off"><Icon n="x" size={18} /></i>
        <span>{none}</span>
      </button>
      {all.map((x) => (
        <button key={x.id} className={v === x.id ? 'on' : ''} onClick={() => on(x.id)} title={x.name}>
          <i style={{ background: `linear-gradient(135deg, ${x.hue[0]}, ${x.hue[1]})` }}>{x.name.slice(0, 1)}</i>
          <span>{x.name}</span>
        </button>
      ))}
    </div>
  )
}

let lastPart = '基础'
function AudioPanel({ ed, p, list, auto }: { ed: Editor; p: Project; list: { track: Track; clip: MediaClip }[]; auto: number }) {
  const [part, setPart] = useState(lastPart)
  const c = list[0].clip
  const a = p.assets[c.asset]
  const ids = list.map((x) => x.clip.id)
  const picture = list.every((x) => x.track.kind === 'video')
  const v = c.voice ?? {}
  const set = (f: Partial<MediaClip>, k = Object.keys(f).join()) => ed.edit((x) => patchClip(x, ids, (o) => (isMedia(o) ? { ...o, ...f } : o)), `${k}-${ids[0]}`)
  const voice = (f: Partial<Voice>) =>
    ed.edit(
      (x) =>
        patchClip(x, ids, (o) => {
          if (!isMedia(o)) return o
          const n: Voice = { ...o.voice, ...f }
          for (const k of Object.keys(n) as (keyof Voice)[]) if (n[k] === undefined || n[k] === 0 || n[k] === false || n[k] === 'stereo') delete n[k]
          return { ...o, voice: hasVoice(n) ? n : undefined }
        }),
      `voice${Object.keys(f)}-${ids[0]}`,
    )
  const go = (n: string) => {
    lastPart = n
    setPart(n)
  }
  const fadeMax = Math.min(5, Math.max(0.1, c.dur))
  const effect = EFFECTS.find((e) => e.id === v.effect)
  return (
    <>
      <nav className="subtabs">
        {['基础', '换音色', '声音效果'].map((n) => <button type="button" key={n} className={n === part ? 'on' : ''} onClick={() => go(n)}>{n}</button>)}
        <button className="mini" title="把这段的声音设定都还原" onClick={() => { set({ gain: undefined, fadeIn: undefined, fadeOut: undefined, voice: undefined }, 'voice'); }}>全部还原</button>
      </nav>
      {c.muted && <p className="warn">这段是静音的。<button className="mini" onClick={() => set({ muted: false })}>打开声音</button></p>}
      {part === '基础' && (
        <>
          <Sec title="基础" right={<button className="mini" onClick={() => set({ muted: !c.muted })}>{c.muted ? '打开' : '静音'}</button>}>
            {auto !== 0 && <p className="tip">已经自动调了 {auto > 0 ? '+' : ''}{auto} dB，下面是再加减。</p>}
            <Num label="音量" v={c.gain ?? 0} min={-40} max={12} step={0.5} unit="dB" base={0} on={(x) => set({ gain: x || undefined })} />
            <Num label="淡入时长" v={c.fadeIn ?? 0} min={0} max={fadeMax} step={0.1} unit="秒" base={0} on={(x) => set({ fadeIn: x || undefined })} />
            <Num label="淡出时长" v={c.fadeOut ?? 0} min={0} max={fadeMax} step={0.1} unit="秒" base={0} on={(x) => set({ fadeOut: x || undefined })} />
          </Sec>
          <Sec title="处理">
            <Toggle label="响度统一" on={!!v.even} set={(x) => voice({ even: x || undefined })} tip="把这段里忽大忽小的声音拉平" />
            <Toggle label="音频降噪" on={!!v.denoise} set={(x) => voice({ denoise: x ? 50 : undefined })} tip="去掉冷气、电流这类一直在的底噪">
              <Num label="降噪强度" v={v.denoise ?? 0} min={10} max={100} step={10} base={50} on={(x) => voice({ denoise: x })} />
            </Toggle>
            <Toggle label="人声美化" on={!!v.enhance} set={(x) => voice({ enhance: x ? 75 : undefined })} tip="人声更清楚、更饱满，齿音小一点">
              <Num label="美化强度" v={v.enhance ?? 0} min={5} max={100} step={5} base={75} on={(x) => voice({ enhance: x })} />
            </Toggle>
            <Toggle label="变调" on={!!v.pitch} set={(x) => voice({ pitch: x ? 2 : undefined })} tip="声音变高或变低，速度不变">
              <Num label="音调" v={v.pitch ?? 0} min={-12} max={12} unit="半音" base={0} on={(x) => voice({ pitch: x })} />
            </Toggle>
            {(v.even || v.denoise || v.enhance || v.pitch) && <p className="tip">这几项要先在电脑里处理一下，长的片段要等几秒才听得到。</p>}
          </Sec>
          <Sec title="声道">
            <Num label="立体声平衡" v={v.pan ?? 0} min={-100} max={100} base={0} on={(x) => voice({ pan: x })} />
            <label className="line">声道配置
              <select value={v.channels ?? 'stereo'} onChange={(e) => voice({ channels: e.target.value as Channels })}>
                {CHANNELS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
              </select>
            </label>
          </Sec>
          <Sec title="其他">
            {picture && list.length === 1 && <button className="wide" onClick={() => ed.edit((x) => detachAudio(x, c.id))}>分离声音到音轨</button>}
            {a?.kind === 'audio' && <label className="check"><input type="checkbox" checked={!!a.speech} onChange={(e) => { const speech = e.target.checked; ed.edit((x) => ({ ...x, assets: { ...x.assets, [a.id]: { ...x.assets[a.id], speech } } })) }} />里面有人讲话（剪主画面时一起剪）</label>}
            <p className="tip">人声和背景音乐分开、视频翻译要另外的 AI 模型，这一版还没有。</p>
          </Sec>
        </>
      )}
      {part === '换音色' && (
        <Sec title="换音色" right={v.timbre && <button className="mini" onClick={() => voice({ timbre: undefined })}>还原</button>}>
          <Cards none="原声" all={TIMBRES} v={v.timbre} on={(id) => voice({ timbre: id })} />
          <p className="tip">在这台电脑里处理，不会上传。换了以后要等几秒才听得到；可以和「变调」一起用。</p>
        </Sec>
      )}
      {part === '声音效果' && (
        <Sec title="声音效果" right={v.effect && <button className="mini" onClick={() => voice({ effect: undefined, mix: undefined })}>还原</button>}>
          <Cards none="无" all={EFFECTS} v={v.effect} on={(id) => voice({ effect: id })} />
          {effect && <Num label={`${effect.name}强度`} v={v.mix ?? 70} min={0} max={100} base={70} on={(x) => voice({ mix: x === 70 ? undefined : x })} />}
        </Sec>
      )}
    </>
  )
}

// ---------- text ----------

const SYSTEM_FONTS = !MAC ? ['Microsoft YaHei', 'SimSun', 'KaiTi', 'SimHei', 'Segoe UI', 'Arial', 'Georgia'] : ['PingFang SC', 'Songti SC', 'Kaiti SC', 'Heiti SC', 'Helvetica Neue', 'Arial', 'Georgia']
let fontList: Promise<string[]> | null = null
const useFonts = () => {
  const [f, set] = useState<string[]>(SYSTEM_FONTS)
  useEffect(() => void (fontList ??= api<{ fonts: { family: string }[] }>('fonts').then((r) => [...new Set([...r.fonts.map((x) => x.family), ...SYSTEM_FONTS])])).then(set).catch(() => {}), [])
  return f
}

function TextForm({ ed, p, list }: { ed: Editor; p: Project; list: TextClip[] }) {
  const together = useEd(ed, (s) => s.together)
  const fonts = useFonts()
  const c = list[0]
  const ids = list.map((x) => x.id)
  const style = c.style ?? CAPTION_STYLE
  const s = styleOf(p, c)
  const all = shared(ed, c)
  const area = useRef<HTMLTextAreaElement>(null)
  const [marked, setMarked] = useState('')
  const set = (f: Partial<TextClip>) => ed.edit((x) => patchClip(x, ids, (o) => (isText(o) ? fixHl({ ...o, ...f }) : o)), `${Object.keys(f)}-${ids[0]}`)
  /** the look: of every caption, or of this text */
  const look = (f: TextStyle & { y?: number; anim?: TextClip['anim'] }) => {
    const key = `look${Object.keys(f)}-${ids[0]}`
    if (all) ed.edit((x) => ({ ...x, styles: { ...x.styles, [style]: { ...x.styles[style], ...f } } }), key)
    else {
      const { y, anim, ...over } = f
      ed.edit((x) => patchClip(x, ids, (o) => (isText(o) ? { ...o, ...(y !== undefined ? { y } : {}), ...(anim ? { anim } : {}), ...(Object.keys(over).length ? { over: { ...o.over, ...over } } : {}) } : o)), key)
    }
  }
  const others = p.tracks.flatMap((t) => t.clips).filter((o) => isText(o) && (o.style ?? CAPTION_STYLE) === style).length
  const zones = [...new Set(list.slice(0, 30).flatMap((o) => covered(p, o)))]
  const own = list.some((o) => o.over || (style === CAPTION_STYLE && (o.y !== undefined || o.x !== undefined || o.scale !== undefined)))
  return (
    <>
      <Tabs all={[['文本', (<>
      {list.length === 1 && (
        <Sec title="内容">
          <textarea ref={area} data-main-text rows={Math.min(5, c.text.split('\n').length + 1)} value={c.text} onChange={(e) => set({ text: e.target.value })} onSelect={(e) => setMarked(e.currentTarget.value.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd))} />
          <div className="line">
            <button disabled={!marked.trim()} onClick={() => set({ hl: marked.trim() })}>高亮选中的字</button>
            {c.hl && <button onClick={() => set({ hl: undefined })}>取消「{c.hl}」</button>}
          </div>
          <input placeholder={style === 'cta' ? '上面的小字' : '英文小字（可以不写）'} value={c.sub ?? ''} onChange={(e) => set({ sub: e.target.value || undefined })} />
        </Sec>
      )}
      {zones.length > 0 && <p className="warn">IG / FB 会挡住这条：{zones.join('、')}</p>}
      <label className="line">样式
        <select value={style} onChange={(e) => { const to = e.target.value; ed.edit((x) => patchClip({ ...x, styles: { ...x.styles, [to]: allStyles(x)[to] } }, ids, (o) => { if (!isText(o)) return o; const { over: _o, x: _x, y: _y, scale: _s, anim: _a, ...rest } = o; return { ...rest, style: to } })) }}>
          {Object.keys(allStyles(p)).map((k) => <option key={k} value={k}>{styleName(k)}</option>)}
        </select>
      </label>
      {style === CAPTION_STYLE && (
        <div className="scope">
          <Pick v={together ? 'all' : 'one'} all={[['all', `一起改全部字幕（${others}）`], ['one', '只改选中的']]} on={(v) => ed.put({ together: v === 'all' })} />
          {own && <button className="mini" onClick={() => ed.edit((x) => patchClip(x, ids, (o) => { if (!isText(o)) return o; const { over: _o, x: _x, y: _y, scale: _s, rot: _r, ...rest } = o; return rest }))}>这条跟回统一样式</button>}
        </div>
      )}
      <Sec title="样子">
        <div className="line">
          <select value={s.font} onChange={(e) => look({ font: e.target.value })} aria-label="字体">
            {[...new Set([s.font ?? '', ...fonts])].map((f) => <option key={f}>{f}</option>)}
          </select>
          <select value={String(s.weight ?? 600)} onChange={(e) => look({ weight: +e.target.value })} aria-label="粗细">
            {[[300, '细'], [400, '一般'], [500, '中'], [600, '半粗'], [700, '粗'], [800, '很粗'], [900, '最粗']].map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
        </div>
        <Num label="字大小" v={s.size ?? 88} min={16} max={400} base={undefined} on={(v) => look({ size: v })} />
        <Num label="字距" v={Math.round((s.spacing ?? 0) * 100)} min={-20} max={40} unit="%" base={0} on={(v) => look({ spacing: v / 100 })} />
        <Num label="最宽" v={s.maxWidth ?? 860} min={200} max={p.width} on={(v) => look({ maxWidth: v })} />
        <Num label="上下" v={Math.round((all ? undefined : c.y) ?? s.y ?? 0)} min={-p.height / 2} max={p.height / 2} on={(v) => look({ y: v })} />
        {!all && <Num label="左右" v={c.x ?? 0} min={-p.width / 2} max={p.width / 2} base={0} on={(v) => set({ x: v })} />}
        <div className="hues">
          <Hue label="字" v={s.color ?? '#FFFFFF'} on={(color) => look({ color })} />
          <Hue label="高亮" v={s.hlColor ?? '#B4E600'} on={(hlColor) => look({ hlColor })} />
          <Hue label="英文" v={s.subColor ?? '#FFFFFF'} on={(subColor) => look({ subColor })} />
        </div>
        <label className="check"><input type="checkbox" checked={!!s.dim} onChange={(e) => look({ dim: e.target.checked ? '#7C7C7C' : undefined })} />讲到哪个字，哪个字才亮</label>
        <Num label="高亮放大" v={Math.round((s.hlScale ?? 1) * 100)} min={80} max={200} unit="%" base={100} on={(v) => look({ hlScale: v / 100 })} />
        {(c.sub || all) && (
          <>
            <Num label="英文大小" v={s.subSize ?? 40} min={12} max={160} on={(v) => look({ subSize: v })} />
            <Num label="英文距离" v={s.subGap ?? 82} min={20} max={400} on={(v) => look({ subGap: v })} />
          </>
        )}
      </Sec>
      <Sec title="描边、阴影、底色" shut>
        <label className="check"><input type="checkbox" checked={!!s.stroke} onChange={(e) => look({ stroke: e.target.checked ? { color: '#000000', width: 6 } : null })} />描边</label>
        {s.stroke && <><Num label="粗细" v={s.stroke.width} min={1} max={30} on={(width) => look({ stroke: { ...s.stroke!, width } })} /><Hue label="颜色" v={s.stroke.color} on={(color) => look({ stroke: { ...s.stroke!, color } })} /></>}
        <label className="check"><input type="checkbox" checked={!!s.shadow} onChange={(e) => look({ shadow: e.target.checked ? { color: 'rgba(0,0,0,0.8)', blur: 8, x: 4, y: 4 } : null })} />阴影</label>
        {s.shadow && <><Num label="模糊" v={s.shadow.blur} min={0} max={60} on={(blur) => look({ shadow: { ...s.shadow!, blur } })} /><Num label="距离" v={s.shadow.y} min={0} max={40} on={(y) => look({ shadow: { ...s.shadow!, y, x: s.shadow!.x ? y : 0 } })} /></>}
        <label className="check"><input type="checkbox" checked={!!s.box} onChange={(e) => look({ box: e.target.checked ? { color: '#B4E600', padX: 34, padY: 18, radius: 22 } : null })} />底色块</label>
        {s.box && <><Hue label="颜色" v={s.box.color} on={(color) => look({ box: { ...s.box!, color } })} /><Num label="留边" v={s.box.padX} min={0} max={120} on={(v) => look({ box: { ...s.box!, padX: v, padY: Math.round(v * 0.55) } })} /><Num label="圆角" v={s.box.radius} min={0} max={120} on={(radius) => look({ box: { ...s.box!, radius } })} /></>}
      </Sec>
      </>)], ['动画', (
      <Sec title="出现方式">
        <Pick v={(all ? undefined : c.anim) ?? s.anim ?? 'none'} all={[['none', '直接'], ['fade', '淡入'], ['pop', '弹出'], ['up', '上浮']]} on={(anim) => look({ anim })} />
        {!all && <Num label="淡出" v={c.fadeOut ?? 0} min={0} max={2} step={0.1} unit="秒" base={0} on={(v) => set({ fadeOut: v || undefined })} />}
      </Sec>
      )]]} />
    </>
  )
}

// ---------- nothing selected ----------

function FilmSettings({ ed, p }: { ed: Editor; p: Project }) {
  const notes = [...p.notes].sort((a, b) => a.t - b.t)
  const setNote = (id: string, f: Partial<Project['notes'][number]>) => ed.edit((x) => ({ ...x, notes: x.notes.map((n) => (n.id === id ? { ...n, ...f } : n)) }), `note-${id}`)
  return (
    <>
      <div className="pane-title">草稿参数</div>
      <dl className="facts">
        {[['草稿名称', p.name], ['项目文件夹', ed.folder], ['画面', `${p.width} × ${p.height}`], ['帧率', `${p.fps} 帧/秒`], ['时长', timecode(duration(p), p.fps)]].map(([k, v]) => (<div key={k}><dt>{k}：</dt><dd>{v}</dd></div>))}
      </dl>
      <div className="pick" role="group" aria-label="画面比例">
        {SIZES.map(([r, n, w, h]) => <button key={r} className={w === p.width && h === p.height ? 'on' : ''} title={`${n}，${w} × ${h}`} onClick={() => ed.edit((x) => resize(x, w, h))}>{r}</button>)}
      </div>
      <Sec title="备注" right={<button className="mini" onClick={() => addNote(ed)}>＋ 在播放头加备注</button>}>
        {notes.map((n) => (
          <div key={n.id} className={n.done ? 'noteline done' : 'noteline'}>
            <button className="mini" onClick={() => ed.seek(n.t)}>{stamp(n.t, p.fps)}</button>
            <textarea data-note={n.id} rows={1 + Math.floor(n.text.length / 18)} value={n.text} placeholder="写要改什么，剪辑师会看到" onChange={(e) => setNote(n.id, { text: e.target.value })} />
            <button title={n.done ? '改回没做' : '做好了'} onClick={() => setNote(n.id, { done: !n.done })}><Icon n="check" size={13} /></button>
            <button title="删除备注" onClick={() => ed.edit((x) => ({ ...x, notes: x.notes.filter((o) => o.id !== n.id) }))}><Icon n="x" size={13} /></button>
          </div>
        ))}
        {!notes.length && <p className="tip">看片时按 M 就在那一秒留备注，剪辑师打开项目会看到。</p>}
      </Sec>
      <Sec title="声音">
        <label className="check"><input type="checkbox" checked={p.audio.voice !== undefined} onChange={(e) => { const voice = e.target.checked ? -14 : undefined; ed.edit((x) => ({ ...x, audio: { ...x.audio, voice } })) }} />讲话自动调到一样大声</label>
        <label className="check"><input type="checkbox" checked={p.audio.bgm !== undefined} onChange={(e) => { const bgm = e.target.checked ? -19.4 : undefined; ed.edit((x) => ({ ...x, audio: { ...x.audio, bgm }, tracks: x.tracks.map((t) => (t.music && !t.locked ? { ...t, clips: t.clips.map((c) => ({ ...c, gain: bgm === undefined ? -15 : 0 })) } : t)) })) }} />每首音乐自动调到一样大声</label>
        {p.audio.bgm !== undefined && <Num label="音乐大小" v={p.audio.bgm} min={-40} max={-8} step={0.1} unit="LUFS" base={-19.4} on={(bgm) => ed.edit((x) => ({ ...x, audio: { ...x.audio, bgm } }), 'bgm')} />}
        <Num label="讲话时音乐降低" v={p.audio.duck} min={0} max={24} step={0.1} unit="dB" base={6.3} on={(duck) => ed.edit((x) => ({ ...x, audio: { ...x.audio, duck } }), 'duck')} />
        <Num label="成片响度" v={p.audio.loudness} min={-23} max={-9} step={0.5} unit="LUFS" base={-14} on={(loudness) => ed.edit((x) => ({ ...x, audio: { ...x.audio, loudness } }), 'loud')} />
      </Sec>
      <Sec title="快捷键" shut>
        <dl className="keys">
          {SHORTCUTS.flatMap(([, l]) => l).filter(([k]) => ['空格', '⌘B', 'Q / W', 'B', 'J / K / L', 'S', 'V', '⌘Z / ⇧⌘Z'].includes(k)).map(([k, v]) => (<div key={k}><dt>{keys(k)}</dt><dd>{v}</dd></div>))}
        </dl>
        <button className="wide" onClick={() => window.dispatchEvent(new Event('mycut-keys'))}>看全部快捷键（{keys('⌘/')}）</button>
      </Sec>
    </>
  )
}

export function addNote(ed: Editor) {
  const id = uid('n')
  ed.player?.pause()
  ed.select([])
  ed.edit((x) => ({ ...x, notes: [...x.notes, { id, t: Math.round(ed.time * x.fps) / x.fps, text: '' }] }))
  setTimeout(() => focusIn(`textarea[data-note="${id}"]`), 40)
}
