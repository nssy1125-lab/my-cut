// 什么画面放什么声音。想改就改这里，不用动别的。
// 写法：画面 → 几种叠法，轮流用。一种叠法最多三个声音，第一个是主要的，后面的小声一点。
// 数字是比平常大几 dB、小几 dB。低音（sub、hit）放得太密会自动少放。

/** 平常放多大声：最大那一下是多少 dB */
export const PEAK = {
  pop: -11, soft: -17, tap: -11, click: -10, key: -12, ui: -16, ding: -19, focus: -20, plug: -18,
  swoosh: -10, zoom: -15, slash: -12, gear: -14, back: -16, shutter: -11, burst: -12, loud: -13, flash: -12, flicker: -19,
  riser: -11, punch: -13, charge: -14, power: -18, sub: -11, hit: -12, opener: -9, type: -19, slow: -18, ghost: -20, boost: -14,
}

/** 每个风格都有的 */
const BASE = {
  first: ['sub-3'], // riser 到顶的那一刀，落一个低音
  change: ['swoosh', 'shutter', 'swoosh shutter-5', 'swoosh click-4'],
  flash: ['shutter flash-3', 'loud'],
  pop: ['pop'],
  soft: ['tap'],
  row: ['tap', 'click-3'], // 清单一行一行出来
  img: ['shutter-3', 'burst-3'], // 图一张一张换
  ring: ['focus'], // 圈起来给你看
  'cta:pop': ['pop ding'],
  'type:pop': ['click pop-3'], // 打完字，按下去
}
/** 每个风格自己的 */
export const STYLES = { '*': BASE,
  // 教学、讲工具：干净，多数一次一个
  'clean-talk': {
    change: ['swoosh-2', 'shutter-1', 'swoosh-2', 'shutter-3 click-4'],
    'shot:change': ['swoosh click-4'], 'shot:pop': ['focus'],
    'pics:change': ['burst', 'shutter'], 'card:change': ['swoosh', 'shutter', 'swoosh tap-3'],
    clip: ['swoosh', 'shutter', 'zoom+2 shutter-5'],
  },
  'style-2': { change: ['swoosh', 'shutter', 'swoosh tap-3', 'shutter click-4'] },
  // 像广告：重，每一次变身都有拉高和落下
  'red-glass': {
    first: ['hit'], 'studio:change': ['swoosh sub power', 'back swoosh sub'], 'tile:change': ['zoom+2 flicker', 'swoosh flicker'],
    'glass:change': ['swoosh focus', 'swoosh shutter-5'], 'gold:change': ['swoosh gear-3', 'slash sub-3'], row: ['ui'], soft: ['ui', 'tap'],
    flash: ['loud flash-3', 'shutter flash-3 focus'],
  },
  // 杂志排版：快门、齿轮、小点击，数字才重
  'editorial-grid': {
    change: ['shutter tap-3', 'swoosh', 'burst', 'gear swoosh-4'], 'photo:change': ['shutter focus', 'loud'], 'giant:change': ['punch sub', 'swoosh sub'],
    'compare:change': ['swoosh gear-4'], row: ['key', 'click-3'], 'end:change': ['swoosh sub-3'], clip: ['zoom+2 shutter-4', 'shutter'],
  },
  // 生活片：跟拍子，全部是相机的声音
  lifestyle: {
    first: ['sub-3'], shutter: ['shutter', 'shutter tap-3', 'burst-2'], swoosh: ['swoosh', 'slash', 'swoosh shutter-6'], flash: ['loud flash-3', 'shutter flash-3 focus-2'],
    pop: ['pop sub-3', 'pop'], soft: ['click-4', 'tap-2'],
  },
  // 大字：一刀一个快门，字是主角
  'green-type': {
    'green:change': ['shutter swoosh-4', 'loud', 'swoosh focus', 'shutter tap-3'], 'phone:change': ['swoosh click-3'], img: ['burst-2', 'shutter-3'], clip: ['swoosh shutter-5', 'shutter'],
    'say:pop': ['pop', 'pop', 'pop sub-4'],
  },
  // 纸和格子：机械的小声音
  'paper-grid': {
    change: ['shutter gear-5', 'swoosh tap-3', 'shutter', 'gear swoosh-4'], 'shape:change': ['gear swoosh-3'], img: ['click-2', 'shutter-3'], row: ['key', 'tap'],
    'dots:change': ['charge'], 'dots:flash': ['charge'], 'burn:flash': ['flash'], 'burn:change': ['flash'], 'title:pop': ['pop'],
  },
  // 像素：电脑、游戏的声音
  'pixel-type': {
    first: ['sub-2 flicker'], 'line:pop': ['key', 'tap'], 'word:pop': ['pop', 'ui'], 'burst:pop': ['power pop', 'pop'], 'task:pop': ['ding pop-3'], 'shot:change': ['swoosh click-3', 'shutter'],
    'panel:change': ['swoosh flicker'], 'blocks:change': ['charge', 'flicker+3 swoosh-3'], row: ['ui', 'key'],
  },
  // 拼贴：贴纸、撕纸、相片
  collage: {
    change: ['swoosh tap-2', 'shutter', 'slash-2', 'burst'], 'photos:change': ['burst', 'shutter focus'], img: ['shutter-2', 'tap'], 'notes:soft': ['tap', 'key'], 'strike:pop': ['slash-3'], 'strike:soft': ['slash-4', 'tap'],
    'glow:change': ['charge', 'swoosh flicker'], 'mark:pop': ['pop', 'tap+1'],
  },
  // 九宫格：一格一个快门，铺满和定格才重
  'grid-shutter': {
    'cell:soft': ['shutter'], 'line:soft': ['loud-1'], 'full:soft': ['shutter+1 focus-3', 'shutter+1'],
    'cross:soft': ['shutter focus', 'shutter tap-3'], 'sil:soft': ['flash'], 'hit:soft': ['loud+1 flash-3'], 'shut:soft': ['tap'],
  },
  // 手写字：笔尖的小声音，换页轻轻一下
  'hand-note': {
    change: ['swoosh-2', 'swoosh tap-3', 'shutter-2 tap-4'], 'card:change': ['swoosh tap-2'], 'photo:change': ['shutter-2'], img: ['shutter-3'],
    'title:soft': ['key-4'], 'say:soft': ['key-4'], 'dolls:soft': ['pop-5', 'tap'], clip: ['swoosh', 'shutter'],
  },
  // 白卡片：干净，对的叮一下，错的划掉
  'white-card': {
    change: ['swoosh-2', 'shutter-2', 'swoosh-2 tap-3'], 'pair:soft': ['ding'], 'pair-him:soft': ['ding'], 'pair:slash': ['slash-2'], 'pair-him:slash': ['slash-2'],
    'grade:soft': ['focus', 'tap-3'], 'grade-him:soft': ['focus', 'tap-3'], img: ['tap', 'shutter-5'], row: ['pop-4', 'tap'], hit: ['hit-3 tap-2'], clip: ['swoosh-2', 'shutter-2'], // 连着几下 hit，低音隔 3 秒才放，中间那几下剩 tap
  },
  // 白线：线飞过去是嗖和刀划，字出来是 pop
  'white-line': {
    change: ['swoosh slash-6', 'slash-2', 'swoosh tap-3'], 'say:pop': ['pop', 'pop tap-3'], soft: ['tap', 'key-2'], row: ['key', 'tap'], img: ['shutter-3'],
  },
}
/** 'swoosh shutter-5' → [{ k, db }] */
const parse = (s) => s.split(' ').map((x) => { const [, k, d] = /^([a-z]+)([+-]\d+)?$/.exec(x); return { k, db: PEAK[k] + Number(d ?? 0) } })
/** 这个风格、这种画面用哪几种叠法 */
export function layers(style, card, kind) {
  for (const t of [STYLES[style] ?? {}, BASE]) for (const n of [`${card}:${kind}`, kind]) if (t[n]) return { id: n, list: t[n].map(parse) }
  return PEAK[kind] === undefined ? null : { id: kind, list: [[{ k: kind, db: PEAK[kind] }]] }
}
