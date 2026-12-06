// The face, laid out the way CapCut's 美颜 panel is: skin, skin colour, the shape of the
// face, eyes / nose / mouth / brows, and make-up; plus presets. Every section can be
// switched off and reset. Worked out on this computer from the one face it finds.

import { useEffect, useState } from 'react'
import { BEAUTY_PARTS } from '../engine/face'
import { end, findClip, isMedia, patchClip, type Beauty, type BeautyPart, type MediaClip, type Project, type Track } from '../shared/model'
import { Icon } from './icons'
import { Part, Pills, Slide } from './Parts'
import { useTime, type Editor } from './store'

type Row = [keyof Beauty, string, number]
const SKIN: Row[] = [['smooth', '磨皮', 0], ['white', '美白', 0], ['even', '匀肤', 0], ['plump', '丰盈', 0], ['spots', '祛斑祛痘', 0], ['lines', '祛法令纹', 0], ['circles', '祛黑眼圈', 0], ['clear', '清晰', 0]]
const SHAPE: Row[] = [
  ['fluent', '流畅脸', 0], ['small', '小脸', 0], ['slim', '瘦脸', 0], ['narrow', '窄脸', -100], ['jawline', '下颌线', 0], ['jawbone', '下颌骨', 0], ['cheekbone', '颧骨', 0], ['short', '短脸', 0], ['vface', 'V脸', 0],
  ['chin', '下巴长短', -100], ['lower', '下庭', -100], ['middle', '中庭', -100], ['upper', '上庭', -100], ['hairline', '发际线', -100],
]
type Feat = 'eyes' | 'nose' | 'mouth' | 'brows'
const FEATURES: Record<Feat, Row[]> = {
  eyes: [['eyes', '大眼', 0], ['bright', '亮眼', 0], ['eyeDist', '眼距', -100], ['eyeCorner', '开眼角', 0], ['eyeHeight', '眼高低', -100], ['eyeTilt', '眼倾斜', -100]],
  nose: [['nose', '瘦鼻', 0], ['noseWing', '鼻翼', -100], ['noseTip', '鼻头', -100], ['noseLength', '鼻子长短', -100]],
  mouth: [['mouth', '嘴巴大小', -100], ['mouthHeight', '嘴高低', -100], ['smile', '微笑', 0]],
  brows: [['browHeight', '眉高低', -100], ['browDist', '眉距', -100], ['browTilt', '眉毛倾斜', -100]],
}
const TONES: [string, string][] = [['#a9705c', '小麦'], ['#f8c4b6', '粉白'], ['#fde4de', '冷白'], ['#fbd2ab', '暖白'], ['#d9976a', '健康']]

type Kind = 'suit' | 'lip' | 'blush' | 'contour' | 'highlight'
const LIPS: [string, string][] = [
  ['#c25a6a', '烟粉'], ['#b5776c', '杏仁烤奶'], ['#9a4a4a', '冰萃美式'], ['#c8642e', '南瓜糖'], ['#e8705f', '元气'], ['#ee6b56', '元气甜柚'], ['#c26a6a', '初美'], ['#e89a8e', '珊瑚裸粉'],
  ['#1f8a6e', '美杜莎'], ['#c8223c', '草莓冰茶'], ['#c7867d', '自然裸色'], ['#b97680', '费洛蒙'], ['#2b4fb8', '电光蓝'], ['#6b2f52', '魔女紫'], ['#a8141e', '红宝石'], ['#a9542f', '脏南瓜'], ['#e58a9c', '柔和粉'],
]
const BLUSH: [string, string][] = [['#f7a08c', '蜜桃'], ['#f6a3b5', '樱花'], ['#f2b48c', '杏色'], ['#e07a8a', '玫瑰'], ['#f48b73', '珊瑚'], ['#e27f6a', '晒伤']]
const CONTOUR: [string, string][] = [['#8c6a55', '自然'], ['#7a665e', '冷棕'], ['#9a6b4c', '暖棕'], ['#5e4536', '深棕']]
const GLOW: [number, string][] = [[30, '柔光'], [50, '珍珠'], [75, '水光']]
const SUITS: [string, Partial<Beauty>][] = [
  ['元气', { lip: '#e8705f', blush: '#f7a08c', highlight: 30 }],
  ['清透', { lip: '#e89a8e', blush: '#f6a3b5', highlight: 45 }],
  ['气色', { lip: '#c26a6a', blush: '#e07a8a', highlight: 20 }],
  ['港风', { lip: '#a8141e', contour: '#7a665e', highlight: 35 }],
  ['立体', { lip: '#c7867d', contour: '#8c6a55', highlight: 55 }],
  ['日落', { lip: '#c8642e', blush: '#f48b73', contour: '#9a6b4c' }],
]
const MAKEUP: [Kind, string][] = [['suit', '套装'], ['lip', '口红'], ['blush', '腮红'], ['contour', '修容'], ['highlight', '高光']]

/** what 一键自然 puts on */
const NATURAL: Beauty = { slim: 14, eyes: 10, smooth: 40, white: 15 }
const PRESETS: [string, Beauty][] = [
  ['自然', NATURAL],
  ['精致', { smooth: 50, white: 20, even: 30, slim: 25, small: 15, eyes: 20, nose: 20, vface: 15, bright: 25 }],
  ['清透', { smooth: 35, white: 30, even: 40, circles: 40, clear: 20, bright: 20, highlight: 30 }],
  ['立体', { smooth: 30, cheekbone: 20, jawline: 25, nose: 25, noseWing: 20, contour: '#8c6a55', contourMix: 45, highlight: 45 }],
  ['少年感', { smooth: 25, even: 25, short: 20, small: 10, eyes: 12, clear: 25 }],
]
const MINE = 'mycut-beautyPresets'
const loadMine = (): [string, Beauty][] => {
  try {
    const v = JSON.parse(localStorage.getItem(MINE) ?? '[]') as [string, Beauty][]
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** nothing kept that does nothing */
function tidy(b: Beauty): Beauty | undefined {
  const o: Beauty = { ...b }
  for (const k of Object.keys(o) as (keyof Beauty)[]) if (o[k] === undefined || o[k] === 0 || o[k] === '' || (Array.isArray(o[k]) && !(o[k] as unknown[]).length)) delete o[k]
  return Object.keys(o).length ? o : undefined
}

let lastPage: 'face' | 'presets' = 'face'
let lastFeat: Feat = 'eyes'
let lastKind: Kind = 'lip'

export function BeautyForm({ ed, p, list }: { ed: Editor; p: Project; list: { track: Track; clip: MediaClip }[] }) {
  const c = list[0].clip
  const ids = list.map((x) => x.clip.id)
  const b = c.beauty ?? {}
  const [page, setPage] = useState(lastPage)
  const [feat, setFeat] = useState<Feat>(lastFeat)
  const [kind, setKind] = useState<Kind>(lastKind)
  const [mine, setMine] = useState(loadMine)
  useEffect(() => localStorage.setItem(MINE, JSON.stringify(mine)), [mine])
  const paint = (f: (b: Beauty) => Beauty, key: string) => ed.edit((x) => patchClip(x, ids, (o) => (isMedia(o) ? { ...o, beauty: tidy(f(o.beauty ?? {})) } : o)), `${key}-${ids[0]}`)
  const set = (f: Partial<Beauty>, key = `beauty${Object.keys(f)}`) => paint((o) => ({ ...o, ...f }), key)
  // the player shows the playhead's moment: a change to a clip elsewhere cannot be seen
  const seen = useTime(ed, (t) => list.some(({ clip: x }) => t >= x.start && t < end(x)))
  const same = p.tracks.flatMap((t) => (t.locked ? [] : t.clips.filter((o) => isMedia(o) && o.asset === c.asset && t.kind === 'video')))
  const off = new Set(b.off ?? [])
  const toggle = (part: BeautyPart) => (on: boolean) =>
    paint((o) => {
      const s = new Set(o.off ?? [])
      if (on) s.delete(part)
      else s.add(part)
      return { ...o, off: [...s] }
    }, `off${part}`)
  const clear = (part: BeautyPart) => () => paint((o) => ({ ...o, ...Object.fromEntries(BEAUTY_PARTS[part].map((k) => [k, undefined])) }), `reset${part}`)
  const rows = (r: Row[]) =>
    r.map(([k, n, min]) => {
      const v = (b[k] as number | undefined) ?? 0
      // older projects may have gone below 0 where CapCut does not
      return <Slide key={k} label={n} v={v} min={v < min ? -100 : min} max={100} base={0} on={(x) => set({ [k]: x })} />
    })

  return (
    <div className="beauty">
      {!seen && (
        <p className="warn">播放头不在这一段上，播放器看不到美颜的变化。<button className="mini" onClick={() => { const f = findClip(p, ids[0]); if (f) ed.seek(f.clip.start + Math.min(f.clip.dur / 2, 1)) }}>跳到这一段</button></p>
      )}
      <Pills v={page} all={[['face', '美颜'], ['presets', '美颜预设']]} on={(x) => { lastPage = x; setPage(x) }} />

      {page === 'face' && (
        <>
          <Part title="皮肤管理" on={!off.has('skin')} toggle={toggle('skin')} reset={clear('skin')}>
            {rows(SKIN)}
          </Part>
          <Part title="肤色" on={!off.has('tone')} toggle={toggle('tone')} reset={clear('tone')}>
            <div className="tones">
              <button className={!b.tone ? "tone nil on" : "tone nil"} aria-label="不改肤色" title="不改" onClick={() => set({ tone: undefined }, 'tone')} />
              {TONES.map(([hex, n]) => <button key={hex} className={b.tone === hex ? 'tone on' : 'tone'} style={{ background: hex }} aria-label={n} title={n} onClick={() => set({ tone: hex }, 'tone')} />)}
            </div>
            {b.tone && <Slide label="程度" v={b.toneMix ?? 50} min={0} max={100} base={50} on={(x) => set({ toneMix: x })} />}
          </Part>
          <Part title="脸型" on={!off.has('shape')} toggle={toggle('shape')} reset={clear('shape')}>
            {rows(SHAPE)}
          </Part>
          <Part title="五官精修" on={!off.has('features')} toggle={toggle('features')} reset={clear('features')}>
            <Pills v={feat} all={[['eyes', '眼睛'], ['nose', '鼻子'], ['mouth', '嘴巴'], ['brows', '眉毛']]} on={(x) => { lastFeat = x; setFeat(x) }} />
            {rows(FEATURES[feat])}
          </Part>
          <Part title="美妆" on={!off.has('makeup')} toggle={toggle('makeup')} reset={clear('makeup')}>
            <Pills v={kind} all={MAKEUP} on={(x) => { lastKind = x; setKind(x) }} />
            <Makeup b={b} kind={kind} set={set} />
          </Part>
          {same.length > list.length && (
            <button className="wide" onClick={() => { ed.edit((x) => patchClip(x, same.map((o) => o.id), (o) => (isMedia(o) ? { ...o, beauty: c.beauty } : o))); ed.toast(`${same.length} 段都用这个美颜了`) }}>
              套用到同一支影片的全部 {same.length} 段
            </button>
          )}
          <p className="tip">只认得出一张脸，正面或稍微侧一点。在这台电脑里算，不会上传。</p>
        </>
      )}

      {page === 'presets' && (
        <>
          <Part title="预设">
            <div className="tiles">
              <button className={!c.beauty ? 'tile on' : 'tile'} onClick={() => set({ ...Object.fromEntries(Object.keys(b).map((k) => [k, undefined])) }, 'beautypreset')}><i className="nil" /><span>无</span></button>
              {PRESETS.map(([n, v]) => <button key={n} className="tile" onClick={() => paint(() => structuredClone(v), 'beautypreset')}><i className="face-ico" /><span>{n}</span></button>)}
            </div>
          </Part>
          <Part title="我的预设" extra={<button className="mini" onClick={() => { if (!c.beauty) return ed.toast('还没调任何东西'); const n = `我的 ${mine.length + 1}`; setMine([...mine, [n, structuredClone(c.beauty)]]); ed.toast(`存成「${n}」了`) }}><Icon n="plus" size={13} /> 存成预设</button>}>
            {mine.length ? (
              <div className="presets">
                {mine.map(([n, v], i) => (
                  <span key={i} className="preset">
                    <button onClick={() => paint(() => structuredClone(v), 'beautypreset')}>{n}</button>
                    <button className="mini" aria-label={`删掉${n}`} title="删掉这个预设" onClick={() => setMine(mine.filter((_, k) => k !== i))}><Icon n="x" size={12} /></button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="tip">调好的美颜按「存成预设」，换一段影片也能一键套用。</p>
            )}
          </Part>
        </>
      )}
    </div>
  )
}

function Makeup({ b, kind, set }: { b: Beauty; kind: Kind; set: (f: Partial<Beauty>, key?: string) => void }) {
  const tile = (on: boolean, color: string | null, name: string, pick: () => void, key: string) => (
    <button key={key} className={on ? 'tile on' : 'tile'} onClick={pick}>
      {color ? <i style={{ background: `linear-gradient(135deg, ${color} 0%, ${color} 45%, color-mix(in srgb, ${color} 70%, white) 60%, ${color} 75%)` }} /> : <i className="nil" />}
      <span>{name}</span>
    </button>
  )
  let tiles: React.ReactNode[] = []
  let mix: [number, (v: number) => void] | null = null
  if (kind === 'suit') {
    tiles = [
      tile(!b.suit, null, '无', () => set({ suit: undefined, lip: undefined, blush: undefined, contour: undefined, highlight: undefined }, 'suit'), 'none'),
      ...SUITS.map(([n, v]) => tile(b.suit === n, v.lip ?? v.blush ?? '#999', n, () => set({ lip: undefined, blush: undefined, contour: undefined, highlight: undefined, ...v, suit: n }, 'suit'), n)),
    ]
    if (b.suit) {
      const m = b.lipMix ?? b.blushMix ?? b.contourMix ?? 60
      mix = [m, (v) => set({ lipMix: v, blushMix: v, contourMix: v }, 'suitmix')]
    }
  } else if (kind === 'highlight') {
    tiles = [tile(!b.highlight, null, '无', () => set({ highlight: undefined }, 'highlight'), 'none'), ...GLOW.map(([v, n]) => tile(b.highlight === v, '#f5efe6', n, () => set({ highlight: v }, 'highlight'), n))]
    if (b.highlight) mix = [b.highlight, (v) => set({ highlight: v }, 'highlightmix')]
  } else {
    const all = kind === 'lip' ? LIPS : kind === 'blush' ? BLUSH : CONTOUR
    const now = b[kind]
    const mk = `${kind}Mix` as 'lipMix' | 'blushMix' | 'contourMix'
    tiles = [tile(!now, null, '无', () => set({ [kind]: undefined, suit: undefined }, kind), 'none'), ...all.map(([hex, n]) => tile(now === hex, hex, n, () => set({ [kind]: hex, suit: undefined }, kind), n))]
    if (now) mix = [b[mk] ?? 60, (v) => set({ [mk]: v }, mk)]
  }
  return (
    <>
      <div className="tiles">{tiles}</div>
      {mix && <Slide label="程度" v={mix[0]} min={0} max={100} on={mix[1]} />}
    </>
  )
}
