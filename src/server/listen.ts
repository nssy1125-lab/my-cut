// Turning a wav into words with Whisper, on this computer. An Apple chip has its own
// fast version with the big model; everywhere else the processor does it with a
// smaller one, which is several times faster and hears names a little worse.

import { execFile } from 'node:child_process'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { ENV, HOW, MAC, tool } from './os'
import { Refused } from './store'

const run = promisify(execFile)

const PY = `import json, sys, wave
import numpy as np
from faster_whisper import WhisperModel
wav, out, model, lang = sys.argv[1:5]
# read here: faster-whisper's own reader breaks with newer versions of PyAV
with wave.open(wav) as f:
    sound = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768
segments, _ = WhisperModel(model, device="cpu", compute_type="int8").transcribe(sound, language=lang, word_timestamps=True, condition_on_previous_text=False)
json.dump({"segments": [{"words": [{"word": w.word, "start": w.start, "end": w.end} for w in s.words or []]} for s in segments]}, open(out, "w", encoding="utf-8"), ensure_ascii=False)
`

export const canListen = () => !!tool('uv')

export const NO_VOICE = '这条片没有声音（或听不到讲话），没有写逐字稿。如果它是配画面的片段，当 B-roll 用；如果本来应该有声音，看一下是不是给错了档案。'

// Given silence or music, Whisper writes lines it picked up from video sites' subtitles
const MADE_UP = [
  /(请|請)?不吝(点赞|點贊)(订阅|訂閱)?(转发|轉發)?(打赏|打賞)?支持?(明镜|明鏡)?(与|與)?(点点|點點)?(栏目|欄目)?/g,
  /(中文)?字幕(由)?Amaraorg社[区區群](提供)?/gi,
  /(中文)?字幕(志愿者|志願者)[\u4e00-\u9fff]{0,4}/g,
  /(优优独播剧场|優優獨播劇場)(YoYoTelevisionSeriesExclusive)?/gi,
]
/** true when all that was "heard" is such a line */
export function madeUp(words: string[]): boolean {
  let left = words.join('').replace(/[\s,.!?:;，。、！？：；—\-]/g, '')
  const before = left.length
  for (const m of MADE_UP) left = left.replace(m, '')
  return left.length < before && !left.replace(/(谢谢|謝謝|感谢|感謝)(观看|觀看|收看)/g, '')
}

/** base.wav in, the words of it out */
export async function listen(base: string, language: string): Promise<{ word: string; start: number; end: number }[]> {
  const uv = tool('uv')
  if (!uv) throw new Refused(`自动听写要先装 uv（终端机：${HOW.uv}）`)
  const opts = { env: { ...ENV, PYTHONUTF8: '1', HF_HUB_DISABLE_SYMLINKS_WARNING: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1' }, maxBuffer: 1 << 26, windowsHide: true }
  try {
    if (MAC && process.arch === 'arm64')
      await run(uv, ['tool', 'run', '--from', 'mlx-whisper', 'mlx_whisper', `${base}.wav`, '--model', process.env.MYCUT_WHISPER ?? 'mlx-community/whisper-large-v3-mlx', '--language', language, '--word-timestamps', 'True', '--condition-on-previous-text', 'False', '--output-format', 'json', '--output-dir', path.dirname(base), '--output-name', path.basename(base)], opts)
    else {
      await writeFile(`${base}.py`, PY)
      await run(uv, ['run', '--no-project', '--python', '3.12', '--with', 'faster-whisper==1.2.*', 'python', `${base}.py`, `${base}.wav`, `${base}.json`, process.env.MYCUT_WHISPER ?? 'large-v3-turbo', language], opts)
    }
    const j = JSON.parse(await readFile(`${base}.json`, 'utf8')) as { segments: { words?: { word: string; start: number; end: number }[] }[] }
    return j.segments.flatMap((s) => s.words ?? [])
  } finally {
    for (const x of ['.json', '.py']) await unlink(base + x).catch(() => {})
  }
}
