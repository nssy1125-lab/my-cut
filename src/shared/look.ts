// What a track is for. The colour, the icon and the height of a row come from this,
// and so do the steps of the replay. There is nothing to set: it is read off the
// name of the track, so renaming a track to 特效 turns it into an effects track.

import { isText, type Track } from './model'

export type Look = 'main' | 'broll' | 'fx' | 'trans' | 'title' | 'caption' | 'music' | 'sfx' | 'voice'

export const LOOK: Record<Look, { name: string; icon: string; height: number }> = {
  main: { name: '主画面', icon: 'film', height: 72 },
  broll: { name: 'B-roll', icon: 'layers', height: 52 },
  fx: { name: '特效', icon: 'spark', height: 30 },
  trans: { name: '转场', icon: 'bow', height: 30 },
  title: { name: '文字', icon: 'text', height: 30 },
  caption: { name: '字幕', icon: 'caption', height: 30 },
  music: { name: '音乐', icon: 'music', height: 44 },
  sfx: { name: '音效', icon: 'burst', height: 40 },
  voice: { name: '人声', icon: 'mic', height: 44 },
}

const TRANS = /转场|轉場|transition/i
const FX = /特效|动效|動效|动画|動畫|贴纸|貼紙|滤镜|濾鏡|抠像|摳像|悬浮|懸浮|3d|\bfx\b|effect|cutout|sticker|overlay/i
const TITLE = /大字|标题|標題|文字|字幕|title|caption/i
const BROLL = /b-?roll|画面|畫面|画中画|畫中畫/i
const VOICE = /人声|人聲|配音|旁白|讲话|講話|voice|narrat/i

const isCaptions = (t: Track) =>
  t.clips.length ? t.clips.filter((c) => isText(c) && (c.style ?? 'caption').startsWith('caption')).length * 2 > t.clips.length : /字幕|caption/i.test(`${t.name} ${t.id}`)

export function lookOf(t: Track): Look {
  if (t.main) return 'main'
  if (t.kind === 'text') return isCaptions(t) ? 'caption' : 'title'
  if (t.kind === 'audio') return t.music ? 'music' : VOICE.test(t.name) ? 'voice' : 'sfx'
  // the name first: somebody may have renamed it
  for (const x of [t.name, t.id]) {
    if (TRANS.test(x)) return 'trans'
    if (FX.test(x)) return 'fx'
    if (TITLE.test(x)) return 'title'
    if (BROLL.test(x)) return 'broll'
  }
  return 'broll'
}
/** a bar with a name: pictures of it would only be black */
export const isFlat = (l: Look) => l === 'fx' || l === 'trans' || l === 'title' || l === 'caption'
